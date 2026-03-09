import 'dart:async';
import 'blockchain/blockchain.dart';
import 'p2p.dart';
import 'types.dart';
import 'utils.dart';

class SDKOptions {
  final bool isRootNode;
  SDKOptions({this.isRootNode = false});
}

class VotingChainSDK implements VotingChainEvents {
  final Blockchain chain;
  late final P2PSync p2p;
  final SimpleEventEmitter _eventEmitter = SimpleEventEmitter();
  final bool isRootNode;
  final Completer<void> _initCompleter = Completer<void>();

  VotingChainSDK([SDKOptions? options])
      : chain = Blockchain(),
        isRootNode = options?.isRootNode ?? false {
    final p2pPort = isRootNode ? 3002 : 0;
    p2p = P2PSync(chain, isRootNode: isRootNode, p2pPort: p2pPort);
    
    _init();
  }

  Future<void> get ready => _initCompleter.future;

  // Compatibility method for server.dart
  Future<void> init() async => ready;

  Future<void> _init() async {
    try {
      await chain.ready;
      chain.on(VotingEventTypes.newBlock, (block) => _eventEmitter.emit(VotingEventTypes.newBlock, block));
      chain.on(VotingEventTypes.chainUpdated, (block) => _eventEmitter.emit(VotingEventTypes.chainUpdated, block));
      chain.on(VotingEventTypes.error, (err) => _eventEmitter.emit(VotingEventTypes.error, err));
      chain.on(VotingEventTypes.queueProcessed, (_) => _eventEmitter.emit(VotingEventTypes.queueProcessed, null));
      chain.on(VotingEventTypes.syncComplete, (_) => _eventEmitter.emit(VotingEventTypes.syncComplete, null));
      _initCompleter.complete();
    } catch (e) {
      _initCompleter.completeError(e);
    }
  }

  @override
  void on(String event, EventListener listener) {
    _eventEmitter.on(event, listener);
  }

  @override
  void emit(String event, dynamic args) {
    _eventEmitter.emit(event, args);
  }

  Future<void> submitResult(SubmissionBody data, {String unitId = 'default', String? deviceKey, int? nonce}) async {
    await ready;
    if (deviceKey != null && nonce != null) {
       // Server-side submission with provided key/nonce
       // For now, we'll use the internal key manager but this signature would normally be checked
       await chain.createSubmission(data);
    } else {
       await chain.createSubmission(data);
    }
  }

  Future<void> voteOnSubmission(String submissionId, int value, {String? deviceKey, int? nonce}) async {
    await ready;
    await chain.createVote(submissionId, value);
  }

  ConsensusResult getResults(String unitId) {
    return chain.getResults(unitId);
  }

  Future<void> startP2P() async {
    await ready;
    await p2p.start();
  }

  Future<void> syncWithPeers([List<dynamic>? peers]) async {
    await ready;
    await p2p.syncWithPeers();
  }

  Future<void> shutdown() async {
    await p2p.stop();
  }

  void setOnline(bool online) {
    chain.setOnline(online);
  }

  String getDevicePublicKey() {
    return chain.getKeyManager().getPublicKey();
  }

  String getNormalizedDeviceKey() {
    return chain.getKeyManager().normalizeKeyInstance(getDevicePublicKey());
  }

  List<dynamic> getDiscoveredPeers() {
    return []; // P2P implementation doesn't track discovered peers yet
  }

  List<String> getP2PMultiaddrs() {
    return p2p.isStarted ? ['/ip4/127.0.0.1/tcp/${p2p.p2pPort}'] : [];
  }

  Future<List<dynamic>> fetchPeersFromRegistry() async {
    return []; // Peer registry not implemented in this version
  }
}
