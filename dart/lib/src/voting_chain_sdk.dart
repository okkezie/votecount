import 'blockchain/blockchain.dart';
import 'p2p.dart';
import 'types.dart';
import 'utils.dart';

// VotingChainSDK retained from v2: clean class for offline, P2P, events, mobile compat
// Adapted for combined Blockchain (with main's election Submission, validations)
// SDK methods use x-device-key for deviceKey param in API (replaces id; validations/dupes in blockchain)
// Retain submitResult(data=election, unitId=pollingUnitId), voteOnSubmission etc.
// Maintain design pattern.

// SDK configuration options
class SDKOptions {
  final bool isRootNode;

  SDKOptions({this.isRootNode = false});
}

class VotingChainSDK implements VotingChainEvents {
  final Blockchain chain;
  late final P2PSync p2p;
  final SimpleEventEmitter _eventEmitter = SimpleEventEmitter();
  final bool isRootNode;

  VotingChainSDK([SDKOptions? options])
      : chain = Blockchain(),
        isRootNode = options?.isRootNode ?? false {
    // Lazy P2P init for test/build compat (as v2)
    // Root node uses a fixed P2P port 3002 for discovery by others
    final p2pPort = isRootNode ? 3002 : 0;
    p2p = P2PSync(chain, isRootNode: isRootNode, p2pPort: p2pPort);
    // Forward events
    chain.on(VotingEventTypes.newBlock, (block) => _eventEmitter.emit(VotingEventTypes.newBlock, block));
    chain.on(VotingEventTypes.chainUpdated, (block) {
      _eventEmitter.emit(VotingEventTypes.chainUpdated, block);
      print('Chain updated, triggering peer sync...');
      syncWithPeers();
    });
    chain.on(VotingEventTypes.syncComplete, (data) => _eventEmitter.emit(VotingEventTypes.syncComplete, data));
    chain.on(VotingEventTypes.error, (err) => _eventEmitter.emit(VotingEventTypes.error, err));
    chain.on(VotingEventTypes.queueProcessed, (_) => _eventEmitter.emit(VotingEventTypes.queueProcessed, null));
  }

  // init: load (already in ctor)
  Future<void> init() async {
    return Future.value();
  }

  // submitResult: API extended for x-device-key + x-nonce (dupe/auth)
  // data: election body (SubmissionBody)
  // unitId: pollingUnitId
  // deviceKey/nonce from x-device-key / x-nonce header
  // Uses KM.createSignedSubmission for rich Submission
  Future<void> submitResult(SubmissionBody data, {String unitId = 'default', String? deviceKey, int? nonce}) async {
    final km = chain.getKeyManager();
    // Validate x-device-key vs device (normalize PEM)
    final normHeaderKey = km.normalizeKeyInstance(deviceKey ?? '');
    final normDeviceKey = km.normalizeKeyInstance(km.getPublicKey());
    if (normHeaderKey.isNotEmpty && normHeaderKey != normDeviceKey) {
      throw Exception('Invalid x-device-key (mismatch with device key)');
    }
    // nonce
    final useNonce = nonce ?? km.generateNonce();
    if (!km.isValidNonce(useNonce)) {
      throw Exception('Duplicate or invalid nonce (prevents replay/dupe)');
    }
    // Infer pollingUnitId if not, use for election data
    final electionData = data;
    // KM creates signed rich Submission (main fields)
    final submission = km.createSignedSubmission(electionData, useNonce);
    await chain.addSubmission(submission);
  }

  // voteOnSubmission: similar, x-device-key + nonce
  Future<void> voteOnSubmission(String submissionId, int value, {String? deviceKey, int? nonce}) async {
    final km = chain.getKeyManager();
    // Normalize for x-device-key PEM quirks
    final normHeaderKey = km.normalizeKeyInstance(deviceKey ?? '');
    final normDeviceKey = km.normalizeKeyInstance(km.getPublicKey());
    if (normHeaderKey.isNotEmpty && normHeaderKey != normDeviceKey) {
      throw Exception('Invalid x-device-key (mismatch with device key)');
    }
    final useNonce = nonce ?? km.generateNonce();
    if (!km.isValidNonce(useNonce)) {
      throw Exception('Duplicate or invalid nonce (prevents replay/dupe)');
    }
    final vote = km.createSignedVote(submissionId, value, useNonce);
    await chain.addVote(vote);
  }

  // getResults: merged ConsensusResult
  ConsensusResult getResults(String unitId) {
    return chain.getResults(unitId);
  }

  // syncWithPeers retained (P2P merge)
  Future<void> syncWithPeers([List<String>? peerMultiaddrs]) async {
    print('Syncing with peers...');
    await p2p.syncWithPeers(peerMultiaddrs ?? []);
    print('Peer sync complete');
  }

  // setOnline toggle offline mode retained
  void setOnline(bool online) {
    chain.setOnline(online);
  }

  // Events impl
  @override
  void on(String event, EventListener listener) {
    _eventEmitter.on(event, listener);
  }

  @override
  void emit(String event, dynamic args) {
    _eventEmitter.emit(event, args);
  }

  // Expose for API/tests
  String? getP2PMultiaddr() {
    return p2p.getMultiaddr();
  }

  // Get all P2P multiaddrs
  List<String> getP2PMultiaddrs() {
    return p2p.getMultiaddrs();
  }

  // Get discovered peers
  List<String> getDiscoveredPeers() {
    return p2p.getDiscoveredPeers();
  }

  // Start P2P node explicitly (for auto-discovery)
  Future<void> startP2P() async {
    await p2p.start();
  }

  // Fetch peers from root node registry
  Future<List<String>> fetchPeersFromRegistry() async {
    return p2p.fetchPeersFromRegistry();
  }

  // Check if this is a root node
  bool isRoot() {
    return isRootNode;
  }

  // Device public key for /api/device-key endpoint (clients use in x-device-key)
  String getDevicePublicKey() {
    return chain.getKeyManager().getPublicKey();
  }

  // Normalized for header compat
  String getNormalizedDeviceKey() {
    return chain.getKeyManager().normalizeKeyInstance(getDevicePublicKey());
  }

  // Shutdown
  Future<void> shutdown() async {
    await p2p.stop();
  }
}
