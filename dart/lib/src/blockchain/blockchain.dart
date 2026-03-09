import 'dart:async';
import 'dart:convert';
import '../types.dart';
import '../utils.dart';
import '../security.dart';

class Blockchain {
  ChainData? _chainData;
  final SimpleEventEmitter _events = SimpleEventEmitter();
  bool _online = true;
  Future<void> _miningQueue = Future.value();
  DeviceKeyManager? _keyManager;
  final Completer<void> _initCompleter = Completer<void>();

  Blockchain() {
    _init();
  }

  Future<void> get ready => _initCompleter.future;

  Future<void> _init() async {
    try {
      _chainData = await loadChainData();
      _keyManager = DeviceKeyManager();
      await _keyManager!.ready;
      _initCompleter.complete();
    } catch (e) {
      print('Blockchain init error: $e');
      _initCompleter.completeError(e);
    }
  }

  DeviceKeyManager getKeyManager() {
    if (_keyManager == null) throw Exception('Blockchain not ready');
    return _keyManager!;
  }

  Block _mineBlock(List<dynamic> transactions) {
    final previousBlock = getLatestBlock();
    int nonce = 0;
    final timestamp = DateTime.now().millisecondsSinceEpoch;
    String hash;
    
    final startTime = DateTime.now();
    
    do {
      nonce++;
      final blockData = Block(
        index: previousBlock.index + 1,
        timestamp: timestamp,
        transactions: transactions,
        previousHash: previousBlock.hash,
        hash: '',
        nonce: nonce,
      );
      hash = calculateHash(blockData);
      
      if (nonce % 1000 == 0 && DateTime.now().difference(startTime).inSeconds > 5) {
         break;
      }
      
    } while (!hash.startsWith('000'));

    return Block(
      index: previousBlock.index + 1,
      timestamp: timestamp,
      transactions: transactions,
      previousHash: previousBlock.hash,
      hash: hash,
      nonce: nonce,
    );
  }

  Block getLatestBlock() {
    if (_chainData == null) throw Exception('Blockchain not ready');
    return _chainData!.chain.last;
  }

  Future<Block> _addBlock(List<dynamic> transactions) async {
    final completer = Completer<Block>();
    
    _miningQueue = _miningQueue.then((_) async {
      try {
        final newBlock = _mineBlock(transactions);
        if (isValidBlock(newBlock, getLatestBlock())) {
          _chainData!.chain.add(newBlock);
          await saveChainData(_chainData!);
          _events.emit(VotingEventTypes.newBlock, newBlock);
          _events.emit(VotingEventTypes.chainUpdated, newBlock);
          completer.complete(newBlock);
        } else {
          completer.complete(getLatestBlock());
        }
      } catch (e) {
        completer.completeError(e);
      }
    });
    
    return completer.future;
  }

  Future<void> addSubmission(Submission submission) async {
    await ready;
    if (!_isValidSubmission(submission)) {
      throw Exception('Invalid submission');
    }
    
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
    
    if (!_keyManager!.verifySignature(baseData, submission.signature, submission.publicKey)) {
      throw Exception('Invalid signature');
    }
    
    if (_isDuplicateNonce(submission.nonce, submission.publicKey)) {
      throw Exception('Duplicate nonce');
    }
    
    final calculatedTotal = submission.partyVotes.fold<int>(0, (sum, pv) => sum + pv.votes) + submission.invalidVotes;
    if (calculatedTotal != submission.totalVotes) {
      throw Exception('Submission validation failed: totalVotes mismatch');
    }
    
    final existing = findMatchingSubmission(submission);
    if (existing != null) {
      if (existing.publicKey == submission.publicKey) {
        throw Exception('Submission validation failed: already submitted identical data');
      } else {
        final autoVote = _keyManager!.createSignedVote(existing.id, 1, _keyManager!.generateNonce());
        await addVote(autoVote);
        return;
      }
    }
    
    _chainData!.pendingSubmissions.add(submission);
    _chainData!.nonceCounter++;
    await saveChainData(_chainData!);
    if (_online) {
      await _processQueues();
    }
  }

  Future<void> addVote(Vote vote) async {
    await ready;
    if (!_isValidVote(vote)) {
      throw Exception('Invalid vote');
    }
    
    final baseData = {
      'submissionId': vote.submissionId,
      'value': vote.value,
      'timestamp': vote.timestamp,
      'nonce': vote.nonce,
      'publicKey': vote.publicKey,
    };
    
    if (!_keyManager!.verifySignature(baseData, vote.signature, vote.publicKey)) {
      throw Exception('Invalid signature');
    }
    
    if (_isDuplicateNonce(vote.nonce, vote.publicKey)) {
      throw Exception('Duplicate nonce');
    }
    
    if (!hasSubmission(vote.submissionId)) {
      throw Exception('Vote validation failed: submission does not exist');
    }
    
    if (hasVoteFromPublicKey(vote.publicKey, vote.submissionId)) {
      throw Exception('Vote validation failed: already voted');
    }
    
    _chainData!.pendingVotes.add(vote);
    _chainData!.nonceCounter++;
    await saveChainData(_chainData!);
    if (_online) {
      await _processQueues();
    }
  }

  Future<void> _processQueues() async {
    final txns = <dynamic>[
      ..._chainData!.pendingSubmissions,
      ..._chainData!.pendingVotes,
    ];
    if (txns.isNotEmpty) {
      _chainData!.pendingSubmissions.clear();
      _chainData!.pendingVotes.clear();
      await _addBlock(txns);
      _events.emit(VotingEventTypes.queueProcessed, null);
    }
  }

  List<Block> getChain() {
    if (_chainData == null) return [];
    return List<Block>.from(_chainData!.chain);
  }

  bool replaceChain(List<Block> newChain) {
    if (isValidChain(newChain) && newChain.length > _chainData!.chain.length) {
      _chainData!.chain = newChain;
      saveChainData(_chainData!);
      _events.emit(VotingEventTypes.chainUpdated, getLatestBlock());
      return true;
    }
    if (newChain.length == _chainData!.chain.length) {
      final newTs = newChain.last.timestamp;
      final currTs = getLatestBlock().timestamp;
      if (newTs < currTs && isValidChain(newChain)) {
        _chainData!.chain = newChain;
        saveChainData(_chainData!);
        _events.emit(VotingEventTypes.chainUpdated, getLatestBlock());
        return true;
      }
    }
    return false;
  }

  void mergeTransactionsConservatively(List<List<Block>> peerChains) {
    final seenIds = <String>{};
    for (final block in _chainData!.chain) {
      for (final tx in block.transactions) {
        if (tx is Submission) seenIds.add(tx.id);
        else if (tx is Vote) seenIds.add(tx.id);
      }
    }
    
    int merged = 0;

    for (final pchain in peerChains) {
      for (final block in pchain) {
        if (isValidChain([block])) {
          for (final tx in block.transactions) {
            String? txId;
            if (tx is Submission) txId = tx.id;
            else if (tx is Vote) txId = tx.id;
            
            if (txId != null && !seenIds.contains(txId)) {
              seenIds.add(txId);
              merged++;
              if (tx is Submission) _chainData!.pendingSubmissions.add(tx);
              else if (tx is Vote) _chainData!.pendingVotes.add(tx);
            }
          }
        }
      }
    }

    if (merged > 0) {
      _processQueues();
      _events.emit(VotingEventTypes.chainUpdated, getLatestBlock());
    }
  }

  void setOnline(bool online) {
    _online = online;
    if (online) {
      _processQueues();
    }
  }

  void on(String event, EventListener listener) {
    _events.on(event, listener);
  }

  void emit(String event, dynamic args) {
    _events.emit(event, args);
  }

  bool validateChain() {
    return isValidChain(getChain());
  }

  bool _isDuplicateNonce(int nonce, String pubKey) {
    for (final block in _chainData!.chain) {
      for (final tx in block.transactions) {
        if (tx is Submission) {
          if (tx.nonce == nonce && tx.publicKey == pubKey) return true;
        } else if (tx is Vote) {
          if (tx.nonce == nonce && tx.publicKey == pubKey) return true;
        }
      }
    }
    final allPending = [..._chainData!.pendingSubmissions, ..._chainData!.pendingVotes];
    for (final tx in allPending) {
        if (tx is Submission) {
            if (tx.nonce == nonce && tx.publicKey == pubKey) return true;
        } else if (tx is Vote) {
            if (tx.nonce == nonce && tx.publicKey == pubKey) return true;
        }
    }
    return false;
  }

  bool hasSubmission(String submissionId) {
    for (final block in _chainData!.chain) {
      for (final tx in block.transactions) {
        if (tx is Submission && tx.id == submissionId) return true;
      }
    }
    return _chainData!.pendingSubmissions.any((s) => s.id == submissionId);
  }

  bool hasVoteFromPublicKey(String publicKey, String submissionId) {
    for (final block in _chainData!.chain) {
      for (final tx in block.transactions) {
        if (tx is Vote && tx.publicKey == publicKey && tx.submissionId == submissionId) return true;
      }
    }
    return _chainData!.pendingVotes.any((v) => v.publicKey == publicKey && v.submissionId == submissionId);
  }

  Submission? findMatchingSubmission(Submission submission) {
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

    final allSubs = <Submission>[
      ..._chainData!.chain.expand((b) => b.transactions.whereType<Submission>()),
      ..._chainData!.pendingSubmissions,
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
      if (subCanonical == canonical) return sub;
    }
    return null;
  }

  ConsensusResult getResults(String pollingUnitId) {
    if (_chainData == null) return ConsensusResult(submissions: [], votes: [], consensusSubmission: null, verified: false, netScore: 0, aggregatedResult: []);
    
    final subs = <Submission>[];
    final votes = <Vote>[];
    
    for (final block in _chainData!.chain) {
      for (final tx in block.transactions) {
        if (tx is Submission && tx.pollingUnitId == pollingUnitId) subs.add(tx);
        else if (tx is Vote) votes.add(tx);
      }
    }
    
    for (final s in _chainData!.pendingSubmissions.where((s) => s.pollingUnitId == pollingUnitId)) subs.add(s);
    for (final v in _chainData!.pendingVotes) votes.add(v);
    
    final voteMap = <String, int>{};
    for (final v in votes) voteMap[v.submissionId] = (voteMap[v.submissionId] ?? 0) + v.value;
    
    int netScoreTotal = 0;
    final verifiedSubs = subs.map((sub) {
      final net = voteMap[sub.id] ?? 0;
      netScoreTotal += net;
      return SubmissionWithMeta(submission: sub, netScore: net, verified: net >= 3);
    }).toList();
    
    final verified = netScoreTotal >= 3;
    
    Submission? consensusSubmission;
    int maxNet = 0;
    for (final sub in subs) {
      final net = voteMap[sub.id] ?? 0;
      if (net > maxNet || (net == maxNet && net > 0 && sub.submittedAt.compareTo(consensusSubmission?.submittedAt ?? '') > 0)) {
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
      aggregatedResult: verifiedSubs.where((s) => s.verified == true).map((s) => s.submission.partyVotes.map((p) => p.toJson()).toList()).toList(),
    );
  }

  Future<Block> createSubmission(SubmissionBody submissionData) async {
    await ready;
    final km = getKeyManager();
    final nonce = km.generateNonce();
    final submission = km.createSignedSubmission(submissionData, nonce);
    await addSubmission(submission);
    await _miningQueue;
    return getLatestBlock();
  }

  Future<Block> createVote(String submissionId, int value) async {
    await ready;
    final km = getKeyManager();
    final nonce = km.generateNonce();
    final vote = km.createSignedVote(submissionId, value, nonce);
    await addVote(vote);
    await _miningQueue;
    return getLatestBlock();
  }

  void reset() {
    if (_chainData != null) {
      _chainData!.chain = _chainData!.chain.sublist(0, 1);
      _chainData!.pendingSubmissions = [];
      _chainData!.pendingVotes = [];
      _chainData!.nonceCounter = 0;
      saveChainData(_chainData!);
    }
  }

  bool _isValidSubmission(Submission sub) {
    return sub.id.isNotEmpty && sub.stateId.isNotEmpty && sub.pollingUnitId.isNotEmpty && sub.electionId.isNotEmpty && sub.office.isNotEmpty && sub.partyVotes.isNotEmpty;
  }

  bool _isValidVote(Vote vote) {
    return vote.id.isNotEmpty && vote.submissionId.isNotEmpty && vote.value >= -1 && vote.value <= 1;
  }
}
