import 'dart:convert';
import 'dart:io';
import 'package:crypto/crypto.dart';
import 'package:uuid/uuid.dart';
import 'package:path/path.dart' as path;
import 'types.dart';

// Merged utils: best from main (mineBlock, load/saveChain compat for tests, getTimestamp, isChainValid) + v2 (load/saveChainData for offline/ChainData, SimpleEventEmitter, isValidBlock etc, calculateHash flexible)
// - Persist: chain.json at root (main) wrapping ChainData (v2 offline/pending); no data/ dir for simplicity/optimal
// - Genesis: timestamp number (v2) but compat ISO string in tests via getTimestamp
// - Exports keep main names for test structure; internal use ChainData
// - Retain PoW "000", SHA hash, id, validate integrity

// Session ID for unique chain/keys files per node instance
String? _sessionId;

void setSessionId(String id) {
  _sessionId = id;
}

String? getSessionId() {
  return _sessionId;
}

String _getChainFile() {
  final dataDir = path.join(Directory.current.path, 'data');
  final dir = Directory(dataDir);
  if (!dir.existsSync()) {
    dir.createSync(recursive: true);
  }
  if (_sessionId != null) {
    return path.join(dataDir, 'chain-$_sessionId.json');
  }
  return path.join(dataDir, 'chain.json');
}

String _getKeysFile() {
  final dataDir = path.join(Directory.current.path, 'data');
  final dir = Directory(dataDir);
  if (!dir.existsSync()) {
    dir.createSync(recursive: true);
  }
  if (_sessionId != null) {
    return path.join(dataDir, 'keys-$_sessionId.json');
  }
  return path.join(dataDir, 'keys.json');
}

// calculateHash: flexible for Block/Omit/v2 compat (accepts any for timestamp string/number)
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
  return hash.startsWith('000'); // PoW from v2/main
}

// isValidBlock: v2 + PoW/link (for blockchain internal)
bool isValidBlock(Block block, Block previousBlock) {
  // Calc hash ignoring hash field
  final hash = calculateHash(Block(
    index: block.index,
    timestamp: block.timestamp,
    transactions: block.transactions,
    previousHash: block.previousHash,
    hash: '',
    nonce: block.nonce,
  ));
  if (hash != block.hash) return false;
  if (!isValidHash(block.hash)) return false; // except genesis handled outside
  if (block.previousHash != previousBlock.hash) return false;
  if (block.index != previousBlock.index + 1) return false;
  return true;
}

// isValidChain: v2 style loop + main's checks (full compat)
bool isValidChain(List<Block> chain) {
  if (chain.isEmpty) return true;
  // genesis check loose
  for (int i = 1; i < chain.length; i++) {
    if (!isValidBlock(chain[i], chain[i - 1])) {
      return false;
    }
  }
  return true;
}

// isChainValid: alias/export for main tests/utils.test compat
bool isChainValid(List<Block> chain) {
  return isValidChain(chain);
}

// Persistence: ChainData in data/chain.json (task/v2 style; mkdir above)
// Migrate old root chain.json or array format for compat
ChainData loadChainData() {
  final chainFile = _getChainFile();
  print('Loading chain data from: $chainFile');
  final file = File(chainFile);
  
  // Migrate from old root location if exists
  final oldRootFile = File(path.join(Directory.current.path, 'chain.json'));
  if (oldRootFile.existsSync() && !file.existsSync()) {
    try {
      print('Migrating old root chain.json to data/chain.json');
      oldRootFile.copySync(chainFile);
    } catch (err) {
      print('Root chain migrate failed: $err');
    }
  }
  
  if (file.existsSync()) {
    try {
      final content = file.readAsStringSync();
      print('Loaded chain file (${content.length} bytes)');
      final data = jsonDecode(content);
      // Migrate if old main format (array): wrap to ChainData
      if (data is List) {
        print('Migrating old array format to ChainData');
        return ChainData(
          chain: data.map((b) => Block.fromJson(b as Map<String, dynamic>)).toList(),
          pendingSubmissions: [],
          pendingVotes: [],
          nonceCounter: 0,
        );
      }
      final chainData = ChainData.fromJson(data as Map<String, dynamic>);
      print('Loaded chain with ${chainData.chain.length} blocks, ${chainData.pendingSubmissions.length} pending submissions, ${chainData.pendingVotes.length} pending votes');
      return chainData;
    } catch (error) {
      print('Error loading chain data, starting fresh: $error');
    }
  } else {
    print('Chain file not found, creating fresh genesis');
  }
  // Fresh genesis via v2 style (number ts)
  return createGenesisChainData();
}

void saveChainData(ChainData data) {
  try {
    final filePath = _getChainFile();
    final file = File(filePath);
    final jsonData = jsonEncode(data.toJson());
    file.writeAsStringSync(jsonData);
    print('Chain data saved to: $filePath (${jsonData.length} bytes)');
  } catch (error) {
    print('Error saving chain data: $error');
  }
}

// Compat wrappers for main tests/Blockchain (export loadChain returns chain arr)
List<Block> loadChain() {
  return loadChainData().chain;
}

void saveChain(List<Block> chain) {
  final data = ChainData(
    chain: chain,
    pendingSubmissions: [],
    pendingVotes: [],
    nonceCounter: 0,
  );
  saveChainData(data);
}

// Genesis for ChainData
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

// Compat genesis creator if needed
Block createGenesisBlock() {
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
  return genesis;
}

// Generate unique ID (same both)
String generateId() {
  return const Uuid().v4();
}

// Get ISO timestamp (main compat for submittedAt/votedAt)
String getTimestamp() {
  return DateTime.now().toUtc().toIso8601String();
}

// Proof-of-work mineBlock: main style + v2 (accepts Omit, returns full Block; PoW "000")
Block mineBlock(Block block) {
  int nonce = 0;
  String hash = '';
  // Use number ts; if string convert for calc compat
  final ts = block.timestamp;
  final blockBase = Block(
    index: block.index,
    timestamp: ts,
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

// SimpleEventEmitter from v2 for events in SDK/Blockchain/P2P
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

// Other v2 helpers if needed (queues stub)
({List<Submission> submissions, List<Vote> votes}) loadQueues() {
  // Integrated in ChainData; stub for compat
  return (submissions: [], votes: []);
}

// Save key state to file
void saveKeyState(KeyPair kp, Set<int> usedNonces, int nonceCounter) {
  final keyFile = _getKeysFile();
  try {
    final state = {
      'keyPair': kp.toJson(),
      'usedNonces': usedNonces.toList(),
      'nonceCounter': nonceCounter,
    };
    File(keyFile).writeAsStringSync(jsonEncode(state));
  } catch (err) {
    print('Failed to save key state: $err');
  }
}

// Load key state from file
({KeyPair? keyPair, Set<int> usedNonces, int nonceCounter}) loadKeyState() {
  final keyFile = _getKeysFile();
  final file = File(keyFile);
  if (file.existsSync()) {
    try {
      final loaded = jsonDecode(file.readAsStringSync()) as Map<String, dynamic>;
      final usedNonces = (loaded['usedNonces'] as List?)?.cast<int>().toSet() ?? <int>{};
      final nonceCounter = loaded['nonceCounter'] as int? ?? 0;
      final keyPairData = loaded['keyPair'] ?? loaded;
      final keyPair = KeyPair.fromJson(keyPairData as Map<String, dynamic>);
      return (keyPair: keyPair, usedNonces: usedNonces, nonceCounter: nonceCounter);
    } catch (err) {
      print('No existing data/keys.json, generating new device keypair');
    }
  }
  return (keyPair: null, usedNonces: <int>{}, nonceCounter: 0);
}
