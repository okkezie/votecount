import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:crypto/crypto.dart';
import 'types.dart';
import 'utils.dart' as utils;

class DeviceKeyManager {
  KeyPair? _keyPair;
  final Set<int> _usedNonces = <int>{};
  int _nonceCounter = 0;
  final Completer<void> _initCompleter = Completer<void>();

  DeviceKeyManager() {
    _init();
  }

  Future<void> get ready => _initCompleter.future;

  Future<void> _init() async {
    try {
      final state = await utils.loadKeyState();
      if (state.keyPair != null) {
        _usedNonces.addAll(state.usedNonces);
        _nonceCounter = state.nonceCounter;
        _keyPair = state.keyPair!;
      } else {
        _keyPair = _generateKeyPair();
        await _saveKeyState();
      }
      _initCompleter.complete();
    } catch (e) {
      _initCompleter.completeError(e);
    }
  }

  KeyPair _generateKeyPair() {
    final random = Random.secure();
    final privateKeyBytes = List<int>.generate(32, (_) => random.nextInt(256));
    final publicKeyBytes = List<int>.generate(32, (_) => random.nextInt(256));
    
    final privateKey = base64Encode(privateKeyBytes);
    final publicKey = base64Encode(publicKeyBytes);
    
    return KeyPair(
      publicKey: '-----BEGIN PUBLIC KEY-----\n$publicKey\n-----END PUBLIC KEY-----',
      privateKey: '-----BEGIN PRIVATE KEY-----\n$privateKey\n-----END PRIVATE KEY-----',
    );
  }

  Future<void> _saveKeyState() async {
    if (_keyPair != null) {
      await utils.saveKeyState(_keyPair!, _usedNonces, _nonceCounter);
    }
  }

  String getPublicKey() {
    return _keyPair?.publicKey ?? '';
  }

  int generateNonce() {
    _nonceCounter++;
    final nonce = _nonceCounter + DateTime.now().millisecondsSinceEpoch;
    _usedNonces.add(nonce);
    _saveKeyState();
    return nonce;
  }

  bool isValidNonce(int nonce) {
    if (_usedNonces.contains(nonce)) {
      return false;
    }
    _usedNonces.add(nonce);
    _nonceCounter = max(_nonceCounter, nonce);
    _saveKeyState();
    return true;
  }

  static String normalizeKey(String key) {
    return key.replaceAll(RegExp(r'\s'), '').trim();
  }

  String normalizeKeyInstance(String key) {
    return DeviceKeyManager.normalizeKey(key);
  }

  String signData(Map<String, dynamic> data) {
    if (_keyPair == null) return '';
    final hmac = Hmac(sha256, utf8.encode(_keyPair!.privateKey));
    final digest = hmac.convert(utf8.encode(jsonEncode(data)));
    return base64Encode(digest.bytes);
  }

  bool verifySignature(Map<String, dynamic> data, String signature, String publicKey) {
    try {
      final expectedSig = signData(data);
      return signature == expectedSig;
    } catch (e) {
      return false;
    }
  }

  Submission createSignedSubmission(SubmissionBody electionData, int nonce) {
    final timestamp = DateTime.now().millisecondsSinceEpoch;
    final submittedAt = utils.getTimestamp();
    final publicKey = getPublicKey();
    
    final baseData = {
      'stateId': electionData.stateId,
      'pollingUnitId': electionData.pollingUnitId,
      'electionId': electionData.electionId,
      'office': electionData.office,
      'partyVotes': electionData.partyVotes.map((p) => p.toJson()).toList(),
      'totalVotes': electionData.totalVotes,
      'invalidVotes': electionData.invalidVotes,
      'timestamp': timestamp,
      'nonce': nonce,
      'publicKey': publicKey,
    };
    
    final signature = signData(baseData);
    
    return Submission(
      id: utils.generateId(),
      stateId: electionData.stateId,
      pollingUnitId: electionData.pollingUnitId,
      electionId: electionData.electionId,
      office: electionData.office,
      partyVotes: electionData.partyVotes,
      totalVotes: electionData.totalVotes,
      invalidVotes: electionData.invalidVotes,
      timestamp: timestamp,
      submittedAt: submittedAt,
      publicKey: publicKey,
      signature: signature,
      nonce: nonce,
    );
  }

  Vote createSignedVote(String submissionId, int value, int nonce) {
    final timestamp = DateTime.now().millisecondsSinceEpoch;
    final votedAt = utils.getTimestamp();
    final publicKey = getPublicKey();
    
    final baseData = {
      'submissionId': submissionId,
      'value': value,
      'timestamp': timestamp,
      'nonce': nonce,
      'publicKey': publicKey,
    };
    
    final signature = signData(baseData);
    
    return Vote(
      id: utils.generateId(),
      submissionId: submissionId,
      value: value,
      timestamp: timestamp,
      votedAt: votedAt,
      publicKey: publicKey,
      signature: signature,
      nonce: nonce,
    );
  }
}
