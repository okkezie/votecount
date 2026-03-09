import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:uuid/uuid.dart';
import 'package:path/path.dart' as path;
import 'types.dart';
import 'platform/platform.dart';

final PlatformInterface _platform = getPlatformInterface();

String? _sessionId;

void setSessionId(String id) {
  _sessionId = id;
}

String? getSessionId() {
  return _sessionId;
}

String _getChainFile() {
  if (_platform.isWeb) return 'chain${_sessionId != null ? "-$_sessionId" : ""}.json';
  final currentPath = _platform.getCurrentPath();
  final dataDir = path.join(currentPath, 'data');
  _platform.createDirectorySync(dataDir);
  if (_sessionId != null) {
    return path.join(dataDir, 'chain-$_sessionId.json');
  }
  return path.join(dataDir, 'chain.json');
}

String _getKeysFile() {
  if (_platform.isWeb) return 'keys${_sessionId != null ? "-$_sessionId" : ""}.json';
  final currentPath = _platform.getCurrentPath();
  final dataDir = path.join(currentPath, 'data');
  _platform.createDirectorySync(dataDir);
  if (_sessionId != null) {
    return path.join(dataDir, 'keys-$_sessionId.json');
  }
  return path.join(dataDir, 'keys.json');
}

String calculateHash(dynamic block) {
  final data = jsonEncode({
    'index': block.index,
    'timestamp': block.timestamp,
    'transactions': block.transactions,
    'previousHash': block.previousHash,
    'nonce': block.nonce,
  });
  final bytes = utf8.encode(data);
  final digest = sha256.convert(bytes);
  return digest.toString();
}

bool isValidHash(String hash) {
  return hash.startsWith('000');
}

bool isValidBlock(Block block, Block previousBlock) {
  final hash = calculateHash(Block(
    index: block.index,
    timestamp: block.timestamp,
    transactions: block.transactions,
    previousHash: block.previousHash,
    hash: '',
    nonce: block.nonce,
  ));
  if (hash != block.hash) return false;
  if (!isValidHash(block.hash)) return false;
  if (block.previousHash != previousBlock.hash) return false;
  if (block.index != previousBlock.index + 1) return false;
  return true;
}

bool isValidChain(List<Block> chain) {
  if (chain.isEmpty) return true;
  for (int i = 1; i < chain.length; i++) {
    if (!isValidBlock(chain[i], chain[i - 1])) {
      return false;
    }
  }
  return true;
}

bool isChainValid(List<Block> chain) {
  return isValidChain(chain);
}

// We need to make loadChainData async to support platform reading
Future<ChainData> loadChainData() async {
  final chainFile = _getChainFile();
  print('Loading chain data from: $chainFile');
  
  final content = await _platform.readFile(chainFile);
  if (content == null) {
    print('Chain file not found, creating fresh genesis');
    return createGenesisChainData();
  }
  
  try {
    print('Loaded chain file (${content.length} bytes)');
    final data = jsonDecode(content);
    if (data is List) {
      return ChainData(
        chain: data.map((b) => Block.fromJson(b as Map<String, dynamic>)).toList(),
        pendingSubmissions: [],
        pendingVotes: [],
        nonceCounter: 0,
      );
    }
    return ChainData.fromJson(data as Map<String, dynamic>);
  } catch (error) {
    print('Error loading chain data, starting fresh: $error');
    return createGenesisChainData();
  }
}

Future<void> saveChainData(ChainData data) async {
  try {
    final filePath = _getChainFile();
    final jsonData = jsonEncode(data.toJson());
    await _platform.writeFile(filePath, jsonData);
    print('Chain data saved to: $filePath (${jsonData.length} bytes)');
  } catch (error) {
    print('Error saving chain data: $error');
  }
}

Future<List<Block>> loadChain() async {
  final data = await loadChainData();
  return data.chain;
}

Future<void> saveChain(List<Block> chain) async {
  final data = ChainData(
    chain: chain,
    pendingSubmissions: [],
    pendingVotes: [],
    nonceCounter: 0,
  );
  await saveChainData(data);
}

ChainData createGenesisChainData() {
  final genesisTimestamp = DateTime.now().millisecondsSinceEpoch;
  final genesis = Block(
    index: 0,
    timestamp: genesisTimestamp,
    transactions: [],
    previousHash: '0',
    hash: calculateHash(Block(
      index: 0,
      timestamp: genesisTimestamp,
      transactions: [],
      previousHash: '0',
      hash: '',
      nonce: 0,
    )),
    nonce: 0,
  );
  return ChainData(chain: [genesis], pendingSubmissions: [], pendingVotes: [], nonceCounter: 0);
}

Block createGenesisBlock() {
  final genesisTimestamp = DateTime.now().millisecondsSinceEpoch;
  return Block(
    index: 0,
    timestamp: genesisTimestamp,
    transactions: [],
    previousHash: '0',
    hash: calculateHash(Block(
      index: 0,
      timestamp: genesisTimestamp,
      transactions: [],
      previousHash: '0',
      hash: '',
      nonce: 0,
    )),
    nonce: 0,
  );
}

String generateId() {
  return const Uuid().v4();
}

String getTimestamp() {
  return DateTime.now().toUtc().toIso8601String();
}

Block mineBlock(Block block) {
  int nonce = 0;
  String hash = '';
  final blockBase = Block(
    index: block.index,
    timestamp: block.timestamp,
    transactions: block.transactions,
    previousHash: block.previousHash,
    hash: '',
    nonce: block.nonce,
  );
  while (!hash.startsWith('000')) {
    nonce++;
    final blockToHash = Block(
      index: blockBase.index,
      timestamp: blockBase.timestamp,
      transactions: blockBase.transactions,
      previousHash: blockBase.previousHash,
      hash: '',
      nonce: nonce,
    );
    hash = calculateHash(blockToHash);
  }
  return Block(
    index: blockBase.index,
    timestamp: blockBase.timestamp,
    transactions: blockBase.transactions,
    previousHash: blockBase.previousHash,
    hash: hash,
    nonce: nonce,
  );
}

class SimpleEventEmitter {
  final Map<String, List<EventListener>> _listeners = {};

  void on(String event, EventListener listener) {
    _listeners.putIfAbsent(event, () => []);
    _listeners[event]!.add(listener);
  }

  void emit(String event, dynamic args) {
    final ls = _listeners[event] ?? [];
    for (final l in ls) {
      l(args);
    }
  }

  void off(String event, EventListener listener) {
    final ls = _listeners[event];
    if (ls != null) {
      ls.remove(listener);
    }
  }
}

Future<void> saveKeyState(KeyPair kp, Set<int> usedNonces, int nonceCounter) async {
  final keyFile = _getKeysFile();
  try {
    final state = {
      'keyPair': kp.toJson(),
      'usedNonces': usedNonces.toList(),
      'nonceCounter': nonceCounter,
    };
    await _platform.writeFile(keyFile, jsonEncode(state));
  } catch (err) {
    print('Failed to save key state: $err');
  }
}

Future<({KeyPair? keyPair, Set<int> usedNonces, int nonceCounter})> loadKeyState() async {
  final keyFile = _getKeysFile();
  final content = await _platform.readFile(keyFile);
  if (content != null) {
    try {
      final loaded = jsonDecode(content) as Map<String, dynamic>;
      final usedNonces = (loaded['usedNonces'] as List?)?.cast<int>().toSet() ?? <int>{};
      final nonceCounter = loaded['nonceCounter'] as int? ?? 0;
      final keyPairData = loaded['keyPair'] ?? loaded;
      final keyPair = KeyPair.fromJson(keyPairData as Map<String, dynamic>);
      return (keyPair: keyPair, usedNonces: usedNonces, nonceCounter: nonceCounter);
    } catch (err) {
      print('Error parsing keys: $err');
    }
  }
  return (keyPair: null, usedNonces: <int>{}, nonceCounter: 0);
}
