import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'blockchain/blockchain.dart';
import 'types.dart';
import 'utils.dart';
import 'peer_registry.dart';

// P2P sync using simple TCP sockets for reliability
// No libp2p dependency - uses Dart built-in Socket/ServerSocket
// Root node registry for centralized peer discovery

class P2PSync {
  final Blockchain chain;
  final String protocol = '/voting-chain/1.0.0';
  final Set<String> _discoveredPeers = <String>{};
  Timer? _syncInterval;
  final int _syncIntervalMs = 30000; // Sync every 30 seconds
  bool _syncInProgress = false;
  bool _syncQueued = false;
  List<String>? _queuedPeers;

  // TCP server for incoming connections
  ServerSocket? _server;
  int _port = 0;

  // Root node registry integration
  final PeerClient peerClient;
  final bool isRootNode;
  String? _peerId;

  P2PSync(this.chain, {this.isRootNode = false, int p2pPort = 0})
      : peerClient = PeerClient(),
        _port = p2pPort;

  // Start TCP server for P2P communication
  Future<void> start() async {
    try {
      _server = await ServerSocket.bind('0.0.0.0', _port);
      _port = _server!.port;
      _peerId = 'peer-${DateTime.now().millisecondsSinceEpoch}-${DateTime.now().hashCode}';

      print('P2P node started, ID: $_peerId');
      print('P2P listening on port: $_port');

      // Register with root node if not root
      if (!isRootNode) {
        try {
          await _registerWithRootNode();
          // Start periodic sync
          _startPeriodicSync();
        } catch (err) {
          print('Failed to register with root node: $err');
          // Still continue - node can work without registry
          _startPeriodicSync();
        }
      } else {
        _startPeriodicSync();
      }

      // Handle incoming connections
      await for (final socket in _server!) {
        _handleConnection(socket);
      }
    } catch (err) {
      print('P2P start error: $err');
      rethrow;
    }
  }

  // Handle incoming P2P connections
  void _handleConnection(Socket socket) {
    final buffer = <int>[];
    bool handled = false;

    socket.listen(
      (data) {
        buffer.addAll(data);
        if (!handled && buffer.isNotEmpty) {
          try {
            final message = jsonDecode(utf8.decode(buffer));
            handled = true;
            _handleMessage(message, socket);
          } catch (_) {
            // Wait for more data if JSON is incomplete
          }
        }
      },
      onDone: () {
        if (!handled && buffer.isNotEmpty) {
          try {
            final message = jsonDecode(utf8.decode(buffer));
            _handleMessage(message, socket);
          } catch (err) {
            print('Error parsing P2P message: $err');
          }
        }
      },
      onError: (err) {
        print('P2P connection error: $err');
      },
    );

    // Timeout after 5 seconds
    Future.delayed(const Duration(seconds: 5), () {
      if (!handled) {
        socket.destroy();
      }
    });
  }

  // Handle incoming P2P messages
  void _handleMessage(Map<String, dynamic> message, Socket socket) {
    final type = message['type'] as String?;

    switch (type) {
      case 'getChain':
        // Send our chain
        final chainData = chain.getChain();
        final response = jsonEncode({
          'type': 'chainResponse',
          'chain': chainData.map((b) => b.toJson()).toList(),
        });
        socket.write(response);
        socket.close();
        break;

      case 'chainResponse':
        // Handle chain response from peer
        final receivedChain = message['chain'] as List?;
        if (receivedChain != null) {
          final blocks = receivedChain.map((b) => Block.fromJson(b as Map<String, dynamic>)).toList();
          _mergeChains([blocks]);
        }
        break;

      default:
        socket.write(jsonEncode({'type': 'error', 'message': 'Unknown message type'}));
        socket.close();
    }
  }

  // Register this node with the root node registry
  Future<void> _registerWithRootNode() async {
    final multiaddr = '/ip4/127.0.0.1/tcp/$_port';
    print('Registering with root node at $ROOT_NODE_HOST:$ROOT_NODE_PORT...');

    final peers = await peerClient.register(_peerId!, multiaddr);
    print('Registered with root node. Discovered ${peers.length} peers from registry.');

    // Add registry peers to discovered peers
    for (final peer in peers) {
      if (peer.id != _peerId && peer.multiaddr.isNotEmpty) {
        _discoveredPeers.add(peer.multiaddr);
        print('Registry peer: ${peer.id} at ${peer.multiaddr}');
      }
    }

    // Root node doesn't need to register but other nodes should know about it
    // Add the root node itself to discovered peers if we're not the root
    if (!isRootNode) {
      const rootMultiaddr = '/ip4/$ROOT_NODE_HOST/tcp/3002'; // P2P port of root node
      _discoveredPeers.add(rootMultiaddr);
    }

    // Start heartbeat to maintain presence
    peerClient.startHeartbeat(_peerId!, const Duration(milliseconds: 30000));
  }

  // Fetch peers from root node registry
  Future<List<String>> fetchPeersFromRegistry() async {
    try {
      final peers = await peerClient.getPeers();
      final peerAddrs = <String>[];
      for (final peer in peers) {
        if (peer.id != _peerId && peer.multiaddr.isNotEmpty) {
          _discoveredPeers.add(peer.multiaddr);
          peerAddrs.add(peer.multiaddr);
        }
      }
      return peerAddrs;
    } catch (err) {
      print('Failed to fetch peers from registry: $err');
      return [];
    }
  }

  // Start periodic sync with discovered peers
  void _startPeriodicSync() {
    // Initial sync after 2 seconds
    Future.delayed(const Duration(seconds: 2), () async {
      print('Initial peer fetch and sync...');
      await _fetchPeersAndSync();
    });

    // Periodic sync
    _syncInterval = Timer.periodic(Duration(milliseconds: _syncIntervalMs), (_) async {
      await _fetchPeersAndSync();
    });
  }

  // Fetch peers from registry and sync
  Future<void> _fetchPeersAndSync() async {
    // First, fetch latest peers from registry
    if (!isRootNode) {
      try {
        final registryPeers = await fetchPeersFromRegistry();
        if (registryPeers.isNotEmpty) {
          print('Periodic sync: Fetched ${registryPeers.length} peers from registry');
        }
      } catch (err) {
        // Ignore registry fetch errors during periodic sync
      }
    }

    // Then sync with all discovered peers
    if (_discoveredPeers.isNotEmpty) {
      print('Auto-syncing with ${_discoveredPeers.length} discovered peers...');
      await syncWithPeers(_discoveredPeers.toList());
    }
  }

  // Stop periodic sync
  void _stopPeriodicSync() {
    _syncInterval?.cancel();
    _syncInterval = null;
  }

  // Get list of discovered peers
  List<String> getDiscoveredPeers() {
    return _discoveredPeers.toList();
  }

  // Parse multiaddr to get host and port
  ({String host, int port})? _parseMultiaddr(String multiaddr) {
    // Parse multiaddr format: /ip4/127.0.0.1/tcp/3001
    final regex = RegExp(r'/ip4/([^/]+)/tcp/(\d+)');
    final match = regex.firstMatch(multiaddr);
    if (match != null && match.groupCount >= 2) {
      return (host: match.group(1)!, port: int.parse(match.group(2)!));
    }
    return null;
  }

  // Sync with peers: merge using Blockchain's replaceChain/merge
  Future<void> syncWithPeers([List<String>? peerMultiaddrs]) async {
    if (_syncInProgress) {
      _syncQueued = true;
      if (peerMultiaddrs != null && peerMultiaddrs.isNotEmpty) {
        _queuedPeers = peerMultiaddrs;
      }
      return;
    }

    _syncInProgress = true;
    final peersToSync = peerMultiaddrs != null && peerMultiaddrs.isNotEmpty
        ? peerMultiaddrs
        : _discoveredPeers.toList();

    if (peersToSync.isEmpty) {
      _syncInProgress = false;
      print('No peers to sync with');
      return;
    }

    final chains = <List<Block>>[];
    int successfulSyncs = 0;

    for (final addr in peersToSync) {
      try {
        final peerAddr = _parseMultiaddr(addr);
        if (peerAddr == null) {
          print('Invalid multiaddr format: $addr');
          continue;
        }

        // Don't sync with ourselves
        final myAddr = getMultiaddr();
        if (myAddr == addr) {
          continue;
        }

        final chain = await _fetchChainFromPeer(peerAddr.host, peerAddr.port);
        if (chain != null) {
          chains.add(chain);
          successfulSyncs++;
        }
      } catch (err) {
        print('Sync peer error for $addr: $err');
      }
    }

    // Merge via blockchain (longest etc)
    if (chains.isNotEmpty) {
      _mergeChains(chains);
    }

    chain.emit(VotingEventTypes.syncComplete, {
      'peersSynced': successfulSyncs,
      'totalPeers': peersToSync.length,
      'chainsMerged': chains.length,
    });

    _syncInProgress = false;
    if (_syncQueued) {
      _syncQueued = false;
      final queued = _queuedPeers;
      _queuedPeers = null;
      await syncWithPeers(queued ?? []);
    }
  }

  // Fetch chain from a peer via TCP
  Future<List<Block>?> _fetchChainFromPeer(String host, int port) async {
    try {
      final socket = await Socket.connect(host, port, timeout: const Duration(seconds: 5));
      final completer = Completer<List<Block>?>();
      final buffer = <int>[];
      bool handled = false;

      // Request chain
      socket.write(jsonEncode({'type': 'getChain'}));

      socket.listen(
        (data) {
          buffer.addAll(data);
        },
        onDone: () {
          if (!handled) {
            handled = true;
            try {
              if (buffer.isEmpty) {
                completer.complete(null);
                return;
              }
              final response = jsonDecode(utf8.decode(buffer));
              if (response['type'] == 'chainResponse' && response['chain'] is List) {
                final blocks = (response['chain'] as List)
                    .map((b) => Block.fromJson(b as Map<String, dynamic>))
                    .toList();
                completer.complete(blocks);
              } else {
                completer.complete(null);
              }
            } catch (err) {
              print('Error parsing chain response from $host:$port: $err');
              completer.complete(null);
            }
          }
        },
        onError: (err) {
          if (!handled) {
            handled = true;
            // ignore: unnecessary_cast
            (completer as dynamic).completeError(err);
          }
        },
      );

      // Timeout
      Future.delayed(const Duration(seconds: 5), () {
        if (!handled) {
          handled = true;
          socket.destroy();
          completer.complete(null);
        }
      });

      return await completer.future;
    } catch (err) {
      print('Error fetching chain from $host:$port: $err');
      return null;
    }
  }

  // Merge: delegate to blockchain.replaceChain + conservative
  void _mergeChains(List<List<Block>> peerChains) {
    var bestChain = chain.getChain();
    for (final peerChain in peerChains) {
      if (peerChain.length > bestChain.length && isValidChain(peerChain)) {
        bestChain = peerChain;
      } else if (peerChain.length == bestChain.length && isValidChain(peerChain)) {
        final peerTs = peerChain.last.timestamp;
        final bestTs = bestChain.last.timestamp;
        if (peerTs < bestTs) {
          bestChain = peerChain;
        }
      }
    }
    if (bestChain != chain.getChain()) {
      chain.replaceChain(bestChain);
    } else {
      // Conservative merge unique txns
      chain.mergeTransactionsConservatively(peerChains);
    }
  }

  Future<void> stop() async {
    _stopPeriodicSync();
    peerClient.stopHeartbeat();
    await _server?.close();
  }

  String? getMultiaddr() {
    if (_port > 0) {
      return '/ip4/127.0.0.1/tcp/$_port';
    }
    return null;
  }

  // Get all multiaddrs
  List<String> getMultiaddrs() {
    final addr = getMultiaddr();
    return addr != null ? [addr] : [];
  }
}
