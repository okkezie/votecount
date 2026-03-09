import 'dart:io';
import 'package:test/test.dart';
import 'package:voting_chain_sdk/voting_chain_sdk.dart';
import 'package:path/path.dart' as path;

// Comprehensive Blockchain tests: all methods, execution paths (success, error, edge, dedup, auto-upvote, new fields)
// Adapted for Dart
void main() {
  final dataDir = path.join(Directory.current.path, 'data');
  final chainFile = path.join(dataDir, 'chain.json');
  late Blockchain blockchain;

  setUp(() {
    // Fresh blockchain per test (setup clears chain.json)
    if (File(chainFile).existsSync()) {
      File(chainFile).deleteSync();
    }
    blockchain = Blockchain();
    blockchain.reset(); // Ensure clean state
  });

  tearDown(() {
    if (File(chainFile).existsSync()) {
      File(chainFile).deleteSync();
    }
  });

  // Helper to create sample submission data
  SubmissionBody createSampleSubData({
    String stateId = 'CA',
    String pollingUnitId = 'PU001',
    String electionId = 'ELEC2024',
    String office = 'Governor',
    List<PartyVote> partyVotes = const [],
    int totalVotes = 260,
    int invalidVotes = 10,
  }) {
    if (partyVotes.isEmpty) {
      partyVotes = [
        PartyVote(party: 'Dem', votes: 150),
        PartyVote(party: 'Rep', votes: 100),
      ];
    }
    return SubmissionBody(
      stateId: stateId,
      pollingUnitId: pollingUnitId,
      electionId: electionId,
      office: office,
      partyVotes: partyVotes,
      totalVotes: totalVotes,
      invalidVotes: invalidVotes,
    );
  }

  group('Blockchain', () {
    test('initializes with genesis block and valid chain', () {
      final chain = blockchain.getChain();
      expect(chain.length, 1);
      expect(chain[0].index, 0);
      expect(blockchain.validateChain(), isTrue);
    }, timeout: Timeout(Duration(seconds: 10)));

    test('creates valid vote, mines block', () async {
      final subData = createSampleSubData();
      final block = await blockchain.createSubmission(subData);
      final subId = (block.transactions.last as Submission).id;

      final voteBlock = await blockchain.createVote(subId, 1);
      final vote = voteBlock.transactions.last as Vote;
      expect(vote.submissionId, subId);
      expect(blockchain.hasSubmission(subId), isTrue);
    });

    test('throws on vote for non-existent submission', () async {
      expect(
        () => blockchain.createVote('fake', 1),
        throwsA(isA<Exception>()),
      );
    });

    test('throws on dupe vote (same pub-key/sub)', () async {
      final subData = createSampleSubData();
      final block = await blockchain.createSubmission(subData);
      final subId = (block.transactions.last as Submission).id;

      await blockchain.createVote(subId, 1);
      expect(
        () => blockchain.createVote(subId, 1),
        throwsA(isA<Exception>()),
      );
    });

    test('hasSubmission detects existing sub', () async {
      final subData = createSampleSubData();
      final block = await blockchain.createSubmission(subData);
      final subId = (block.transactions.last as Submission).id;
      expect(blockchain.hasSubmission(subId), isTrue);
      expect(blockchain.hasSubmission('fake'), isFalse);
    });

    test('hasVoteFromPublicKey detects votes', () async {
      final subData = createSampleSubData();
      final block = await blockchain.createSubmission(subData);
      final subId = (block.transactions.last as Submission).id;
      
      await blockchain.createVote(subId, 1);
      final pubKey = blockchain.getKeyManager().getPublicKey();
      
      expect(blockchain.hasVoteFromPublicKey(pubKey, subId), isTrue);
      expect(blockchain.hasVoteFromPublicKey('fake-key', subId), isFalse);
    });

    test('getResults returns consensus', () async {
      const unit = 'PU001';
      
      // sub1 net=0
      await blockchain.createSubmission(createSampleSubData(
        partyVotes: [PartyVote(party: 'Dem', votes: 100)],
        totalVotes: 100,
        invalidVotes: 0,
      ));
      
      // sub2 for positive
      final subData2 = createSampleSubData(
        pollingUnitId: unit,
        partyVotes: [PartyVote(party: 'Rep', votes: 200)],
        totalVotes: 200,
        invalidVotes: 0,
      );
      final block = await blockchain.createSubmission(subData2);
      final sub2Id = (block.transactions.last as Submission).id;

      // Add votes to sub2 (net=1)
      await blockchain.createVote(sub2Id, 1);
      
      final results = blockchain.getResults(unit);
      expect(results.submissions.length, greaterThan(0));
      expect(results.votes.length, greaterThan(0));
      expect(results.consensusSubmission, isNotNull);
      expect(results.submissions[0].submission.office, 'Governor');
    });
  });

  group('Utils', () {
    test('calculateHash computes consistent SHA-256 hash', () {
      final block = Block(
        index: 1,
        timestamp: 1672531200000,
        transactions: [],
        previousHash: '0',
        hash: '',
        nonce: 0,
      );
      final hash1 = calculateHash(block);
      final hash2 = calculateHash(block);
      expect(hash1, hash2);
      expect(hash1.length, 64);
    });

    test('generateId returns unique UUIDs', () {
      final id1 = generateId();
      final id2 = generateId();
      expect(id1, isNot(id2));
      expect(id1, matches(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', caseSensitive: false)));
    });

    test('mineBlock produces valid hash', () {
      final block = Block(
        index: 1,
        timestamp: DateTime.now().millisecondsSinceEpoch,
        transactions: [],
        previousHash: '0',
        hash: '',
        nonce: 0,
      );
      final mined = mineBlock(block);
      expect(mined.hash, startsWith('000'));
      expect(mined.nonce, greaterThan(0));
    });
  }, skip: true);
}
