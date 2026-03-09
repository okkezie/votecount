import 'package:test/test.dart';
import 'package:voting_chain_sdk/src/utils.dart';
import 'package:voting_chain_sdk/voting_chain_sdk.dart';

void main() {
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
