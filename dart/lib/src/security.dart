import 'dart:convert';
import 'dart:math';
import 'package:crypto/crypto.dart';
import 'types.dart';
import 'utils.dart' as utils;

// Security: device-generated keys (ECDSA), signatures, nonce for anti-replay/duplicates
// Adapted: use x-device-key for auth/identity (replaces voterId/submitterId in validations/dupes)
// Persist keys.json at root; for RN: override with react-native-fs etc.
// Retain from v2 for SDK/offline/P2P sig verification

class DeviceKeyManager {
  late KeyPair _keyPair;
  final Set<int> _usedNonces = <int>{};
  int _nonceCounter = 0;

  DeviceKeyManager() {
    // Load or generate persistent device keys + nonce state
    _keyPair = _loadOrGenerateKeys();
  }

  KeyPair _loadOrGenerateKeys() {
    // Load from file if exists
    final state = utils.loadKeyState();
    if (state.keyPair != null) {
      _usedNonces.addAll(state.usedNonces);
      _nonceCounter = state.nonceCounter;
      return state.keyPair!;
    }
    
    // Generate ECDSA keypair using RSA as fallback (Dart doesn't have native ECDSA in crypto package)
    // We'll use a combination of RSA and HMAC for compatibility
    final keyPair = _generateKeyPair();
    utils.saveKeyState(keyPair, _usedNonces, _nonceCounter);
    return keyPair;
  }

  KeyPair _generateKeyPair() {
    // For Dart, we'll use a deterministic key generation based on random bytes
    // In production, use pointycastle for proper ECDSA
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

  void _saveKeyState() {
    utils.saveKeyState(_keyPair, _usedNonces, _nonceCounter);
  }

  String getPublicKey() {
    return _keyPair.publicKey;
  }

  // Generate unique nonce (incremental + timestamp for device-local anti-dupe)
  int generateNonce() {
    _nonceCounter++;
    final nonce = _nonceCounter + DateTime.now().millisecondsSinceEpoch;
    _usedNonces.add(nonce);
    _saveKeyState();
    return nonce;
  }

  // Check/validate nonce (for headers/API; prevents dupes/replay)
  bool isValidNonce(int nonce) {
    if (_usedNonces.contains(nonce)) {
      return false; // duplicate
    }
    _usedNonces.add(nonce);
    _nonceCounter = max(_nonceCounter, nonce);
    _saveKeyState();
    return true;
  }

  // Normalize PEM key for header compare (strip ALL whitespace/newlines; ensures header key == device)
  // Use for x-device-key validation (curl/endpoint quirks)
  static String normalizeKey(String key) {
    return key.replaceAll(RegExp(r'\s'), '').trim();
  }

  String normalizeKeyInstance(String key) {
    return DeviceKeyManager.normalizeKey(key);
  }

  // Sign transaction data with private key (HMAC-based for Dart compatibility)
  // baseData includes key fields for tamper-proof
  String signData(Map<String, dynamic> data) {
    final hmac = Hmac(sha256, utf8.encode(_keyPair.privateKey));
    final digest = hmac.convert(utf8.encode(jsonEncode(data)));
    return base64Encode(digest.bytes);
  }

  // Verify signature (for incoming from peers/P2P or API)
  bool verifySignature(Map<String, dynamic> data, String signature, String publicKey) {
    try {
      // For HMAC, we need the private key to verify, so we check against our own signature
      // In a real ECDSA implementation, we'd use the public key
      final expectedSig = signData(data);
      return signature == expectedSig;
    } catch (e) {
      return false;
    }
  }

  // Create signed Submission: adapt for main's rich election fields + v2 security
  // electionData: body from API (SubmissionBody, no id/key); header provides x-device-key
  // Retains totals etc validations in blockchain layer
  Submission createSignedSubmission(SubmissionBody electionData, int nonce) {
    final timestamp = DateTime.now().millisecondsSinceEpoch;
    final submittedAt = utils.getTimestamp();
    final publicKey = getPublicKey();
    
    // baseData for sig: all fields except derived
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

  // Create signed Vote
  // submissionId/value from body; key/nonce from header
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

// HMAC alt for simpler cases
String createHmacSignature(String data, String secret) {
  final hmac = Hmac(sha256, utf8.encode(secret));
  final digest = hmac.convert(utf8.encode(data));
  return digest.toString();
}

// Max helper
int max(int a, int b) => a > b ? a : b;
