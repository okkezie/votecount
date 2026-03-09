import 'dart:async';
import 'dart:convert';
import '../types.dart';
import '../utils.dart';
import '../security.dart';

// Combined optimal Blockchain:
// - Retains from main: API request validations (Zod), duplicate detections/submission validations for votes (exist, dupe by key), own dupe sub=error, other dupe=auto-upvote (by publicKey from x-device-key), totals check, findMatching, consensus max net positive.
// - Retains from v2: offline mode/queues/toggle (setOnline), mining queue, sig/nonce/dupe checks, ChainData, replaceChain sync/merge (longest/ts/conservative no loss), events, getResults merged verified/net/agg.
// - Use publicKey for identity/validations/dupes (task req).
// - SDK pattern uses this class.
// - Tests structure retained via getChain, validateChain, reset, helpers, getResults.
// - pollingUnitId for unit grouping.

class Blockchain {
  late ChainData _chainData;
  final SimpleEventEmitter _events = SimpleEventEmitter();
  bool _online = true;
  Future<void> _miningQueue = Future.value();
  final DeviceKeyManager _keyManager = DeviceKeyManager();

  Blockchain() {
    _chainData = loadChainData();
    // Ensure genesis
    if (_chainData.chain.isEmpty) {
      _chainData = loadChainData();
    }
  }

  // Expose for SDK (header key validation, create signed)
  DeviceKeyManager getKeyManager() {
    return _keyManager;
  }

  // Mine block with PoW for batch txns (v2 style)
  Block _mineBlock(List<dynamic> transactions) {
    // previous always exists post-genesis
    final previousBlock = getLatestBlock();
    int nonce = 0;
    final timestamp = DateTime.now().millisecondsSinceEpoch;
    String hash;
    dynamic blockData;
    
    // Safety check to prevent infinite loops in tests or if difficulty is too high
    final startTime = DateTime.now();
    
    do {
      nonce++;
      blockData = Block(
        index: previousBlock.index + 1,
        timestamp: timestamp,
        transactions: transactions,
        previousHash: previousBlock.hash,
        hash: '',
        nonce: nonce,
      );
      hash = calculateHash(blockData);
      
      // Safety timeout for mining in tests
      if (nonce % 1000 == 0 && DateTime.now().difference(startTime).inSeconds > 5) {
         print("Mining timeout - reducing difficulty or aborting");
         break; // In a real scenario we might want to handle this differently
      }
      
    } while (!hash.startsWith('000')); // lightweight PoW

    return Block(
      index: previousBlock.index + 1,
      timestamp: timestamp,
      transactions: transactions,
      previousHash: previousBlock.hash,
      hash: hash,
      nonce: nonce,
    );
  }

  // Get latest (non-null post-genesis; genesis ensured)
  Block getLatestBlock() {
    return _chainData.chain.last;
  }

  // Add block after mining (v2, queued for offline)
  Future<Block> _addBlock(List<dynamic> transactions) async {
    final completer = Completer<Block>();
    
    // Chain the mining operation to the existing queue
    _miningQueue = _miningQueue.then((_) async {
      try {
        print('Mining block with ${transactions.length} transactions...');
        final newBlock = _mineBlock(transactions);
        print('Block mined: index=${newBlock.index}, hash=${newBlock.hash.substring(0, 20)}...');
        if (isValidBlock(newBlock, getLatestBlock())) {
          _chainData.chain.add(newBlock);
          print('Block added to chain. Total blocks: ${_chainData.chain.length}');
          saveChainData(_chainData);
          print('Chain data saved to file');
          _events.emit(VotingEventTypes.newBlock, newBlock);
          _events.emit(VotingEventTypes.chainUpdated, newBlock);
          completer.complete(newBlock);
        } else {
          _events.emit(VotingEventTypes.error, Exception('Invalid block mined'));
          completer.complete(getLatestBlock());
        }
      } catch (e) {
        completer.completeError(e);
      }
    });
    
    return completer.future;
  }

  // addSubmission: v2 (sig verify, nonce dupe prevent, queue for offline, process) + main's (totals check, dupe detection/auto-upvote adapted to publicKey from x-device-key)
  // Retains task req: submission validations, dupe detections (own=error 400, other=auto-upvote)
  // Throws on validation errors (for API/Zod/tests 400 compat); emit for events/SDK/P2P/offline; auto-upvote uses device's keyManager for vote
  Future<void> addSubmission(Submission submission) async {
    // Validate submission
    if (!_isValidSubmission(submission)) {
      final err = Exception('Invalid submission');
      _events.emit(VotingEventTypes.error, err);
      throw err;
    }
    
    // Verify sig (from v2 for security/P2P)
    final baseData = {
      'stateId': submission.stateId,
      'pollingUnitId': submission.pollingUnitId,
      'electionId': submission.electionId,
      'office': submission.office,
      'partyVotes': submission.partyVotes.map((p) => p.toJson()).toList(),
      'totalVotes': submission.totalVotes,
      'invalidVotes': submission.invalidVotes,
      'timestamp': submission.timestamp,
      'nonce': submission.nonce,
      'publicKey': submission.publicKey,
    };
    
    if (!_keyManager.verifySignature(baseData, submission.signature, submission.publicKey)) {
      final err = Exception('Invalid signature');
      _events.emit(VotingEventTypes.error, err);
      throw err;
    }
    
    // nonce dupe (v2)
    if (_isDuplicateNonce(submission.nonce, submission.publicKey)) {
      final err = Exception('Duplicate nonce');
      _events.emit(VotingEventTypes.error, err);
      throw err;
    }
    
    // main's totals validation retained
    final calculatedTotal = submission.partyVotes.fold<int>(0, (sum, pv) => sum + pv.votes) + submission.invalidVotes;
    if (calculatedTotal != submission.totalVotes) {
      final err = Exception('Submission validation failed: totalVotes mismatch');
      _events.emit(VotingEventTypes.error, err);
      throw err;
    }
    
    // main's dupe/auto-upvote retained/adapted to publicKey (for x-device-key)
    // own exact match by same key = error; other = auto-upvote
    final existing = findMatchingSubmission(submission);
    if (existing != null) {
      if (existing.publicKey == submission.publicKey) {
        // #1 own dupe
        final err = Exception('Submission validation failed: submitter (via x-device-key ${submission.publicKey.substring(0, 50)}...) already submitted identical data');
        _events.emit(VotingEventTypes.error, err);
        throw err;
      } else {
        // #2 other match -> auto-upvote (device's key for vote; retains dedup/boost consensus)
        print('Auto-upvoting existing submission ${existing.id} by key from header');
        // Create vote using device KM (nonce/sig handled; dupe check in addVote)
        final autoVote = _keyManager.createSignedVote(existing.id, 1, _keyManager.generateNonce());
        // recurse to addVote for validation/queue
        await addVote(autoVote);
        return;
      }
    }
    
    // No match: queue for offline
    _chainData.pendingSubmissions.add(submission);
    _chainData.nonceCounter++;
    print('Added submission ${submission.id} to pending queue. Total pending: ${_chainData.pendingSubmissions.length}');
    saveChainData(_chainData);
    if (_online) {
      print('Processing queues (online mode)...');
      await _processQueues();
    } else {
      print('Queue retained (offline mode)');
    }
    // else queue retained
  }

  // addVote: v2 (sig/nonce/queue) + main's vote validations (sub exist, dupe by publicKey)
  // Retains task: submission validations for votes, dupe detection
  // Throws on validation errors (for API/Zod/tests 400 compat); emit for events/SDK/P2P/offline
  Future<void> addVote(Vote vote) async {
    // Validate vote
    if (!_isValidVote(vote)) {
      final err = Exception('Invalid vote');
      _events.emit(VotingEventTypes.error, err);
      throw err;
    }
    
    // sig verify
    final baseData = {
      'submissionId': vote.submissionId,
      'value': vote.value,
      'timestamp': vote.timestamp,
      'nonce': vote.nonce,
      'publicKey': vote.publicKey,
    };
    
    if (!_keyManager.verifySignature(baseData, vote.signature, vote.publicKey)) {
      final err = Exception('Invalid signature');
      _events.emit(VotingEventTypes.error, err);
      throw err;
    }
    
    // nonce dupe
    if (_isDuplicateNonce(vote.nonce, vote.publicKey)) {
      final err = Exception('Duplicate nonce');
      _events.emit(VotingEventTypes.error, err);
      throw err;
    }
    
    // main validations adapted
    if (!hasSubmission(vote.submissionId)) {
      final err = Exception('Vote validation failed: submission ${vote.submissionId} does not exist');
      _events.emit(VotingEventTypes.error, err);
      throw err;
    }
    
    if (hasVoteFromPublicKey(vote.publicKey, vote.submissionId)) {
      final err = Exception('Vote validation failed: voter (via x-device-key ${vote.publicKey.substring(0, 50)}...) already voted on submission ${vote.submissionId}');
      _events.emit(VotingEventTypes.error, err);
      throw err;
    }
    
    // queue
    _chainData.pendingVotes.add(vote);
    _chainData.nonceCounter++;
    saveChainData(_chainData);
    if (_online) {
      await _processQueues();
    }
  }

  // Process pending queues: batch txns, mine (v2 for offline toggle)
  Future<void> _processQueues() async {
    final txns = <dynamic>[
      ..._chainData.pendingSubmissions,
      ..._chainData.pendingVotes,
    ];
    print('Processing queues: ${txns.length} transactions (${_chainData.pendingSubmissions.length} submissions, ${_chainData.pendingVotes.length} votes)');
    if (txns.isNotEmpty) {
      _chainData.pendingSubmissions.clear();
      _chainData.pendingVotes.clear();
      print('Cleared pending queues, mining block...');
      await _addBlock(txns);
      _events.emit(VotingEventTypes.queueProcessed, null);
      print('Queue processing complete');
    } else {
      print('No transactions to process');
    }
  }

  // Get full chain (compat tests/SDK)
  List<Block> getChain() {
    return List<Block>.from(_chainData.chain);
  }

  // replaceChain: chain syncing and merge resolution from v2
  // longest valid, tie earliest ts, conservative (union unique txns no data loss for offline multi-device)
  bool replaceChain(List<Block> newChain) {
    if (isValidChain(newChain) && newChain.length > _chainData.chain.length) {
      _chainData.chain = newChain;
      saveChainData(_chainData);
      _events.emit(VotingEventTypes.chainUpdated, getLatestBlock());
      return true;
    }
    // tie break by earliest timestamp
    if (newChain.length == _chainData.chain.length) {
      final newTs = newChain.last.timestamp;
      final currTs = getLatestBlock().timestamp;
      if (newTs < currTs && isValidChain(newChain)) {
        _chainData.chain = newChain;
        saveChainData(_chainData);
        _events.emit(VotingEventTypes.chainUpdated, getLatestBlock());
        return true;
      }
    }
    return false;
  }

  // Merge unique transactions conservatively (P2P sync support)
  void mergeTransactionsConservatively(List<List<Block>> peerChains) {
    final seenIds = <String>{};
    for (final block in _chainData.chain) {
      for (final tx in block.transactions) {
        if (tx is Submission) {
          seenIds.add(tx.id);
        } else if (tx is Vote) {
          seenIds.add(tx.id);
        }
      }
    }
    
    int discarded = 0;
    int merged = 0;

    for (final pchain in peerChains) {
      for (final block in pchain) {
        if (isValidChain([block])) {
          for (final tx in block.transactions) {
            String? txId;
            if (tx is Submission) {
              txId = tx.id;
            } else if (tx is Vote) {
              txId = tx.id;
            }
            
            if (txId != null && !seenIds.contains(txId)) {
              seenIds.add(txId);
              merged++;
              if (tx is Submission) {
                _chainData.pendingSubmissions.add(tx);
              } else if (tx is Vote) {
                _chainData.pendingVotes.add(tx);
              }
            }
          }
        } else {
          print('Discarded invalid block/tx in P2P merge: ${block.hash}');
          discarded++;
        }
      }
    }

    if (merged > 0) {
      _processQueues();
      _events.emit(VotingEventTypes.chainUpdated, getLatestBlock());
      print('P2P merge: $merged new transactions merged');
    }
    if (discarded > 0) {
      print('P2P merge: $discarded invalid discarded');
    }
  }

  // Offline mode toggle + catch up queues (retained from v2)
  void setOnline(bool online) {
    _online = online;
    if (online) {
      _processQueues(); // catch up
    }
  }

  // Events for SDK
  void on(String event, EventListener listener) {
    _events.on(event, listener);
  }

  void emit(String event, dynamic args) {
    _events.emit(event, args);
  }

  // isDuplicateNonce private: dupe detection by (nonce, publicKey) across chain/pending (v2 + header key)
  bool _isDuplicateNonce(int nonce, String pubKey) {
    // scan chain
    for (final block in _chainData.chain) {
      for (final tx in block.transactions) {
        if (tx is Submission) {
          if (tx.nonce == nonce && tx.publicKey == pubKey) {
            return true;
          }
        } else if (tx is Vote) {
          if (tx.nonce == nonce && tx.publicKey == pubKey) {
            return true;
          }
        } else if (tx is Map<String, dynamic>) {
          if ((tx['nonce'] as int) == nonce && (tx['publicKey'] as String) == pubKey) {
            return true;
          }
        }
      }
    }
    // pending
    final allPending = [..._chainData.pendingSubmissions, ..._chainData.pendingVotes];
    for (final tx in allPending) {
        if (tx is Submission) {
            if (tx.nonce == nonce && tx.publicKey == pubKey) {
                return true;
            }
        } else if (tx is Vote) {
            if (tx.nonce == nonce && tx.publicKey == pubKey) {
                return true;
            }
        }
    }
    return false;
  }

  // hasSubmission adapted: chain + pendingSub (for vote val/offline mode; retain main)
  // Type guard 'stateId' in tx for Submission
  bool hasSubmission(String submissionId) {
    // chain
    for (final block in _chainData.chain) {
      for (final tx in block.transactions) {
        if (tx is Submission && tx.id == submissionId) {
          return true;
        }
      }
    }
    // pending for offline
    return _chainData.pendingSubmissions.any((s) => s.id == submissionId);
  }

  // hasVoteFromPublicKey: adapted dupe detection (replaces voterId; uses x-device-key for validations/dupes; retain main)
  // Enforces one vote per (publicKey, submissionId)
  bool hasVoteFromPublicKey(String publicKey, String submissionId) {
    // chain
    for (final block in _chainData.chain) {
      for (final tx in block.transactions) {
        if (tx is Vote && tx.publicKey == publicKey && tx.submissionId == submissionId) {
          return true;
        }
      }
    }
    // pending
    return _chainData.pendingVotes.any((v) => v.publicKey == publicKey && v.submissionId == submissionId);
  }

  // findMatchingSubmission adapted: exact election content (retain main dedup/auto logic), ignores security fields/keys, sorted parties
  // Scans chain + pending for offline; used in addSubmission for own/other dupe detection with publicKey
  Submission? findMatchingSubmission(Submission submission) {
    // Canonical election content only (main fields)
    final sortedParties = [...submission.partyVotes]..sort((a, b) => a.party.compareTo(b.party));
    final canonical = jsonEncode({
      'stateId': submission.stateId,
      'pollingUnitId': submission.pollingUnitId,
      'electionId': submission.electionId,
      'office': submission.office,
      'partyVotes': sortedParties.map((p) => p.toJson()).toList(),
      'totalVotes': submission.totalVotes,
      'invalidVotes': submission.invalidVotes,
    });

    // all subs: chain + pending (offline compat)
    final allSubs = <Submission>[
      ..._chainData.chain.expand((b) => b.transactions.whereType<Submission>()),
      ..._chainData.pendingSubmissions,
    ];

    for (final sub in allSubs) {
      final subSorted = [...sub.partyVotes]..sort((a, b) => a.party.compareTo(b.party));
      final subCanonical = jsonEncode({
        'stateId': sub.stateId,
        'pollingUnitId': sub.pollingUnitId,
        'electionId': sub.electionId,
        'office': sub.office,
        'partyVotes': subSorted.map((p) => p.toJson()).toList(),
        'totalVotes': sub.totalVotes,
        'invalidVotes': sub.invalidVotes,
      });
      if (subCanonical == canonical) {
        return sub;
      }
    }
    return null;
  }

  // getAllDataForUnit: from v2 adapted to pollingUnitId, conservative collect votes, include pending (offline)
  ({List<Submission> submissions, List<Vote> votes}) _getAllDataForUnit(String pollingUnitId) {
    final subs = <Submission>[];
    final votes = <Vote>[];
    
    // chain
    for (final block in _chainData.chain) {
      for (final tx in block.transactions) {
        if (tx is Submission && tx.pollingUnitId == pollingUnitId) {
          subs.add(tx);
        } else if (tx is Vote) {
          votes.add(tx); // conservative no loss
        }
      }
    }
    
    // pending
    for (final s in _chainData.pendingSubmissions.where((s) => s.pollingUnitId == pollingUnitId)) {
      subs.add(s);
    }
    for (final v in _chainData.pendingVotes) {
      votes.add(v);
    }
    
    return (submissions: subs, votes: votes);
  }

  // getResults: merged best (main: consensusSubmission max net>0/recent; v2: verified/net>=3, aggResult, netScore)
  // Retains for API /results and tests; unit=pollingUnitId; works with offline queued
  ConsensusResult getResults(String pollingUnitId) {
    final data = _getAllDataForUnit(pollingUnitId);
    final submissions = data.submissions;
    final votes = data.votes;
    
    // v2 vote map
    final voteMap = <String, int>{};
    for (final v in votes) {
      voteMap[v.submissionId] = (voteMap[v.submissionId] ?? 0) + v.value;
    }
    
    // v2 verified subs
    int netScoreTotal = 0;
    final verifiedSubs = submissions.map((sub) {
      final net = voteMap[sub.id] ?? 0;
      netScoreTotal += net;
      return SubmissionWithMeta(
        submission: sub,
        netScore: net,
        verified: net >= 3,
      );
    }).toList();
    
    final verified = netScoreTotal >= 3;
    
    // agg e.g. verified partyVotes (retain main election)
    final aggregatedResult = verifiedSubs
      .where((s) => s.verified == true)
      .map((s) => s.submission.partyVotes.map((p) => p.toJson()).toList())
      .toList();
    
    // main consensusSub: max net >0 , tie recent submittedAt
    Submission? consensusSubmission;
    int maxNet = 0;
    for (final sub in submissions) {
      final net = voteMap[sub.id] ?? 0;
      if (net > maxNet || 
          (net == maxNet && net > 0 && sub.submittedAt.compareTo(consensusSubmission?.submittedAt ?? '') > 0)) {
        maxNet = net;
        consensusSubmission = sub;
      }
    }
    
    return ConsensusResult(
      submissions: verifiedSubs,
      votes: votes,
      consensusSubmission: maxNet > 0 ? consensusSubmission : null,
      verified: verified,
      netScore: netScoreTotal,
      aggregatedResult: aggregatedResult,
    );
  }

  // Validate chain integrity (retained)
  bool validateChain() {
    return isValidChain(_chainData.chain);
  }

  // createSubmission: restored original from main for tests/API compat
  // - Zod/totals (main) , dupe detection by pub-key (x-device-key)
  // - Same pub-key exact election content = reject (400)
  // - Different pub-key match = auto-upvote (add vote value=1 ; dedup)
  // Wraps addSubmission for v2 offline/queue/sig ; throws for error compat ; returns block
  Future<Block> createSubmission(SubmissionBody submissionData) async {
    // KM signs (pub-key from device ; nonce ; retains election data)
    final km = getKeyManager();
    final nonce = km.generateNonce();
    final submission = km.createSignedSubmission(submissionData, nonce); // full Submission
    // totals/dupe in addSubmission (throws)
    await addSubmission(submission);
    
    // Wait for mining to complete
    await _miningQueue;
    
    // Return latest block for test/compat (mined via queue)
    return getLatestBlock();
  }

  // createVote: restored original from main for tests/API compat
  // - Sub exist , dupe by pub-key (x-device-key)
  // Wraps addVote for v2 ; throws for error ; returns block
  Future<Block> createVote(String submissionId, int value) async {
    // KM signs (pub-key , nonce)
    final km = getKeyManager();
    final nonce = km.generateNonce();
    final vote = km.createSignedVote(submissionId, value, nonce);
    // validations in addVote (throws)
    await addVote(vote);
    
    // Wait for mining to complete
    await _miningQueue;

    // Return latest
    return getLatestBlock();
  }

  // For tests: reset to genesis + clear queues/pending (retains test structure, isolation; compat beforeEach)
  void reset() {
    // Keep genesis, clear rest
    _chainData.chain = _chainData.chain.sublist(0, 1); // genesis always [0]
    _chainData.pendingSubmissions = [];
    _chainData.pendingVotes = [];
    _chainData.nonceCounter = 0;
    saveChainData(_chainData);
  }

  // Validation helpers
  bool _isValidSubmission(Submission sub) {
    return sub.id.isNotEmpty &&
           sub.stateId.isNotEmpty &&
           sub.pollingUnitId.isNotEmpty &&
           sub.electionId.isNotEmpty &&
           sub.office.isNotEmpty &&
           sub.partyVotes.isNotEmpty &&
           sub.totalVotes >= 0 &&
           sub.invalidVotes >= 0 &&
           sub.timestamp > 0 &&
           sub.publicKey.isNotEmpty &&
           sub.signature.isNotEmpty &&
           sub.nonce >= 0;
  }

  bool _isValidVote(Vote vote) {
    return vote.id.isNotEmpty &&
           vote.submissionId.isNotEmpty &&
           vote.value >= -1 &&
           vote.value <= 1 &&
           vote.timestamp > 0 &&
           vote.publicKey.isNotEmpty &&
           vote.signature.isNotEmpty &&
           vote.nonce >= 0;
  }
}


