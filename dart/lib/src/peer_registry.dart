import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'types.dart';

// Root node configuration - hardcoded address and port
// ignore: constant_identifier_names
const String ROOT_NODE_HOST = '127.0.0.1';
// ignore: constant_identifier_names
const int ROOT_NODE_PORT = 3001;

// Registry protocol messages
class RegistryMessage {
  final String type;
  final String? peerId;
  final String? multiaddr;
  final List<PeerInfo>? peers;

  RegistryMessage({
    required this.type,
    this.peerId,
    this.multiaddr,
    this.peers,
  });

  Map<String, dynamic> toJson() => {
    'type': type,
    if (peerId != null) 'peerId': peerId,
    if (multiaddr != null) 'multiaddr': multiaddr,
    if (peers != null) 'peers': peers!.map((p) => p.toJson()).toList(),
  };

  factory RegistryMessage.fromJson(Map<String, dynamic> json) => RegistryMessage(
    type: json['type'] as String,
    peerId: json['peerId'] as String?,
    multiaddr: json['multiaddr'] as String?,
    peers: (json['peers'] as List?)?.map((p) => PeerInfo.fromJson(p as Map<String, dynamic>)).toList(),
  );
}

/// Root Node Registry Server
/// Acts as a central registry for all peers in the network
/// Nodes register themselves and can query for other peers
class RootNodeRegistry {
  HttpServer? _server;
  final Map<String, PeerInfo> _peers = {};
  final int port;

  RootNodeRegistry({this.port = ROOT_NODE_PORT});

  /// Start the root registry server
  Future<void> start() async {
    _server = await HttpServer.bind('0.0.0.0', port);
    print('Root registry server listening on port $port');

    await for (final request in _server!) {
      await _handleRequest(request);
    }
  }

  Future<void> _handleRequest(HttpRequest request) async {
    if (request.method == 'POST' && request.uri.path == '/registry') {
      final body = await utf8.decoder.bind(request).join();
      try {
        final msg = RegistryMessage.fromJson(jsonDecode(body) as Map<String, dynamic>);
        final response = _handleMessage(msg);
        request.response
          ..statusCode = HttpStatus.ok
          ..headers.contentType = ContentType.json
          ..write(jsonEncode(response.toJson()));
      } catch (err) {
        request.response
          ..statusCode = HttpStatus.badRequest
          ..headers.contentType = ContentType.json
          ..write(jsonEncode({'error': 'Invalid message'}));
      }
    } else if (request.method == 'GET' && request.uri.path == '/registry') {
      // GET request to retrieve peer list
      final response = RegistryMessage(type: 'peerList', peers: _getPeersList());
      request.response
        ..statusCode = HttpStatus.ok
        ..headers.contentType = ContentType.json
        ..write(jsonEncode(response.toJson()));
    } else {
      request.response
        ..statusCode = HttpStatus.notFound
        ..write('Not found');
    }
    await request.response.close();
  }

  /// Handle incoming registry messages
  RegistryMessage _handleMessage(RegistryMessage msg) {
    switch (msg.type) {
      case 'register':
        if (msg.peerId != null && msg.multiaddr != null) {
          _peers[msg.peerId!] = PeerInfo(
            id: msg.peerId!,
            multiaddr: msg.multiaddr!,
            lastSeen: DateTime.now().millisecondsSinceEpoch,
          );
          print('Peer registered: ${msg.peerId} at ${msg.multiaddr}');
          return RegistryMessage(type: 'peerList', peers: _getPeersList());
        }
        return RegistryMessage(type: 'peerList', peers: []);

      case 'getPeers':
        return RegistryMessage(type: 'peerList', peers: _getPeersList());

      case 'heartbeat':
        if (msg.peerId != null) {
          final peer = _peers[msg.peerId!];
          if (peer != null) {
            _peers[msg.peerId!] = PeerInfo(
              id: peer.id,
              multiaddr: peer.multiaddr,
              lastSeen: DateTime.now().millisecondsSinceEpoch,
            );
          }
        }
        return RegistryMessage(type: 'peerList', peers: _getPeersList());

      default:
        return RegistryMessage(type: 'peerList', peers: []);
    }
  }

  /// Get list of all registered peers
  List<PeerInfo> _getPeersList() {
    return _peers.values.toList();
  }

  /// Clean up stale peers (not seen in last 60 seconds)
  void startCleanupInterval() {
    Timer.periodic(const Duration(seconds: 30), (_) {
      final now = DateTime.now().millisecondsSinceEpoch;
      final toRemove = <String>[];
      for (final entry in _peers.entries) {
        if (now - entry.value.lastSeen > 60000) {
          print('Removing stale peer: ${entry.key}');
          toRemove.add(entry.key);
        }
      }
      for (final id in toRemove) {
        _peers.remove(id);
      }
    });
  }

  /// Stop the registry server
  Future<void> stop() async {
    await _server?.close();
  }

  /// Get all registered peers (for testing)
  List<PeerInfo> getRegisteredPeers() {
    return _getPeersList();
  }
}

/// Peer Client
/// Used by non-root nodes to register with and query the root registry
class PeerClient {
  final String rootHost;
  final int rootPort;
  Timer? _heartbeatInterval;

  PeerClient({this.rootHost = ROOT_NODE_HOST, this.rootPort = ROOT_NODE_PORT});

  /// Register this peer with the root node
  /// Returns the list of other registered peers
  Future<List<PeerInfo>> register(String peerId, String multiaddr) async {
    final msg = RegistryMessage(
      type: 'register',
      peerId: peerId,
      multiaddr: multiaddr,
    );
    final response = await _sendMessage(msg);
    return response.peers ?? [];
  }

  /// Get list of all peers from root node
  Future<List<PeerInfo>> getPeers() async {
    final msg = RegistryMessage(type: 'getPeers');
    final response = await _sendMessage(msg);
    return response.peers ?? [];
  }

  /// Send heartbeat to root node to indicate this peer is still alive
  Future<List<PeerInfo>> heartbeat(String peerId) async {
    final msg = RegistryMessage(
      type: 'heartbeat',
      peerId: peerId,
    );
    final response = await _sendMessage(msg);
    return response.peers ?? [];
  }

  /// Start periodic heartbeat to maintain presence in registry
  void startHeartbeat(String peerId, Duration interval) {
    _heartbeatInterval = Timer.periodic(interval, (_) async {
      try {
        await heartbeat(peerId);
      } catch (err) {
        print('Heartbeat failed: $err');
      }
    });
  }

  /// Stop heartbeat
  void stopHeartbeat() {
    _heartbeatInterval?.cancel();
    _heartbeatInterval = null;
  }

  /// Send message to root node via HTTP
  Future<RegistryMessage> _sendMessage(RegistryMessage msg) async {
    final client = HttpClient();
    try {
      // Use URI to ensure proper formatting
      final uri = Uri.http('$rootHost:$rootPort', '/registry');
      
      // Use client.postUrl instead of client.post for better control
      final request = await client.postUrl(uri);
      request.headers.contentType = ContentType.json;
      
      final body = jsonEncode(msg.toJson());
      request.contentLength = utf8.encode(body).length;
      request.write(body);
      
      final response = await request.close().timeout(const Duration(seconds: 5));
      
      if (response.statusCode != 200) {
        throw Exception('Registry request failed: ${response.statusCode}');
      }
      
      final responseBody = await utf8.decoder.bind(response).join();
      if (responseBody.isEmpty) {
        throw const FormatException('Empty response from registry');
      }
      
      try {
        return RegistryMessage.fromJson(jsonDecode(responseBody) as Map<String, dynamic>);
      } catch (e) {
        // If JSON parse fails, throw explicit format exception for clearer logs
        throw FormatException('Invalid JSON from registry: $responseBody');
      }
    } finally {
      client.close();
    }
  }
}
