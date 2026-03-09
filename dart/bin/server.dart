import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:shelf/shelf.dart';
import 'package:shelf/shelf_io.dart' as shelf_io;
import 'package:shelf_router/shelf_router.dart';
import 'package:voting_chain_sdk/src/voting_chain_sdk.dart';
import 'package:voting_chain_sdk/src/types.dart';
import 'package:voting_chain_sdk/src/security.dart';
import 'package:voting_chain_sdk/src/peer_registry.dart';
import 'package:voting_chain_sdk/src/utils.dart' as utils;

// Fastify server refactored to v2 API endpoints/contract (/api/*), retain main's Zod validation, error handling, export for tests
// Headers: x-device-key (task: place of ids for validations/dupe detect), x-nonce (case-insensitive tolerant)
// SDK + blockchain handles offline, sync, rich Submission etc.
// Singleton SDK

// Parse command line arguments
final isRootNode = Platform.environment['ROOT_NODE'] == 'true' ||
    (Platform.executableArguments.contains('--root') || (Platform.script.path.endsWith('server.dart') && (Platform.environment['ARGV'] ?? '').contains('--root')));

// Port configuration:
// - Root node: port 3000
// - Regular nodes: try 3001, 3002, 3003... until finding a free port
// ignore: constant_identifier_names
const int ROOT_PORT = 3000;
// ignore: constant_identifier_names
const int START_PORT = 3001;
// ignore: constant_identifier_names
const int MAX_PORT_ATTEMPTS = 100;

// Root node registry server (only for root nodes)
RootNodeRegistry? rootRegistry;
// Port will be set in main
int actualPort = 0;
// Runtime root flag
late bool isRootRuntime;

// Singleton SDK
late final VotingChainSDK sdk;

// Helper: case-insensitive header get
String? getHeader(Map<String, String> headers, String name) {
  final lowerName = name.toLowerCase();
  return headers[lowerName] ?? headers[name];
}

// Error response helper
Response errorResponse(String message, {int statusCode = 400}) {
  return Response(statusCode,
      body: jsonEncode({'error': message}),
      headers: {'content-type': 'application/json'});
}

// Success response helper
Response successResponse(dynamic data, {int statusCode = 200}) {
  return Response(statusCode,
      body: jsonEncode(data),
      headers: {'content-type': 'application/json'});
}

// Router
final router = Router();

void setupRoutes() {
  // POST /api/init
  router.post('/api/init', (Request request) async {
    await sdk.init();
    return successResponse({'status': 'initialized'});
  });

  // POST /api/submit
  router.post('/api/submit', (Request request) async {
    try {
      final headers = request.headers;
      var deviceKey = getHeader(headers, 'x-device-key') ?? '';
      final nonceStr = getHeader(headers, 'x-nonce') ?? '0';
      final nonce = int.tryParse(nonceStr) ?? 0;

      if (deviceKey.isEmpty || nonce == 0) {
        return errorResponse('Missing x-device-key or x-nonce header (auth required)', statusCode: 401);
      }

      // Normalize PEM quirks from header/curl
      deviceKey = DeviceKeyManager.normalizeKey(deviceKey);

      final body = await request.readAsString();
      final payload = jsonDecode(body) as Map<String, dynamic>;

      final stateId = payload['stateId'];
      final pollingUnitId = payload['pollingUnitId'];
      final electionId = payload['electionId'];
      final office = payload['office'];
      final totalVotes = payload['totalVotes'];
      final invalidVotes = payload['invalidVotes'];
      final partyVotesData = payload['partyVotes'];

      if (stateId is! String ||
          pollingUnitId is! String ||
          electionId is! String ||
          office is! String ||
          totalVotes is! int ||
          invalidVotes is! int ||
          partyVotesData is! List) {
        return errorResponse('Invalid submission payload');
      }

      final partyVotes = partyVotesData
          .whereType<Map<String, dynamic>>()
          .map((p) {
            final party = p['party'];
            final votes = p['votes'];
            if (party is! String || votes is! int) {
              throw Exception('Invalid partyVotes entry');
            }
            return PartyVote(party: party, votes: votes);
          })
          .toList();

      if (partyVotes.isEmpty) {
        return errorResponse('Invalid submission payload');
      }

      final submissionBody = SubmissionBody(
        stateId: stateId,
        pollingUnitId: pollingUnitId,
        electionId: electionId,
        office: office,
        partyVotes: partyVotes,
        totalVotes: totalVotes,
        invalidVotes: invalidVotes,
      );

      await sdk.submitResult(submissionBody, unitId: submissionBody.pollingUnitId, deviceKey: deviceKey, nonce: nonce);

      // Return success response
      final chain = sdk.chain.getChain();
      final block = chain.isNotEmpty ? chain.last : null;

      if (block == null || block.transactions.isEmpty) {
        return successResponse({
          'status': 'queued/submitted',
          'message': 'Submission processed',
        });
      }

      final tx = block.transactions.last;
      if (tx is Submission) {
        return successResponse({
          'status': 'queued/submitted',
          'message': 'Submission added to blockchain',
          'block': block.toJson(),
          'submission': tx.toJson(),
        });
      } else if (tx is Vote) {
        return successResponse({
          'status': 'queued/submitted',
          'message': 'Duplicate submission by another user detected; auto-upvoted existing',
          'block': block.toJson(),
          'vote': tx.toJson(),
          'existingSubmissionId': tx.submissionId,
        });
      }

      return successResponse({
        'status': 'queued/submitted',
        'message': 'Submission processed',
      });
    } catch (err) {
      return errorResponse(err.toString());
    }
  });

  // POST /api/vote
  router.post('/api/vote', (Request request) async {
    try {
      final headers = request.headers;
      var deviceKey = getHeader(headers, 'x-device-key') ?? '';
      final nonceStr = getHeader(headers, 'x-nonce') ?? '0';
      final nonce = int.tryParse(nonceStr) ?? 0;

      if (deviceKey.isEmpty || nonce == 0) {
        return errorResponse('Missing x-device-key or x-nonce header (auth required)', statusCode: 401);
      }

      deviceKey = DeviceKeyManager.normalizeKey(deviceKey);

      final body = await request.readAsString();
      final voteData = jsonDecode(body) as Map<String, dynamic>;
      final submissionId = voteData['submissionId'];
      final value = voteData['value'];

      if (submissionId is! String || value is! int) {
        return errorResponse('Invalid vote payload');
      }

      await sdk.voteOnSubmission(submissionId, value, deviceKey: deviceKey, nonce: nonce);

      final chain = sdk.chain.getChain();
      final block = chain.isNotEmpty ? chain.last : null;

      if (block == null || block.transactions.isEmpty) {
        return successResponse({
          'status': 'queued',
          'message': 'Vote processed',
        });
      }

      final vote = block.transactions.last;
      return successResponse({
        'status': 'queued',
        'message': 'Vote added to blockchain',
        'block': block.toJson(),
        'vote': vote is Vote ? vote.toJson() : vote,
      });
    } catch (err) {
      return errorResponse(err.toString());
    }
  });

  // GET /api/results/:unitId
  router.get('/api/results/<unitId>', (Request request, String unitId) async {
    try {
      if (unitId.isEmpty || unitId == 'default') {
        return errorResponse('Invalid unitId');
      }
      final results = sdk.getResults(unitId);
      return successResponse(results.toJson());
    } catch (error) {
      return errorResponse(error.toString());
    }
  });

  // GET /api/chain
  router.get('/api/chain', (Request request) async {
    return successResponse(sdk.chain.getChain().map((b) => b.toJson()).toList());
  });

  // POST /api/sync
  router.post('/api/sync', (Request request) async {
    try {
      final body = await request.readAsString();
      final data = jsonDecode(body) as Map<String, dynamic>;
      final peersRaw = data['peers'];
      if (peersRaw is! List) {
        return errorResponse('Invalid peers list', statusCode: 500);
      }
      final peers = peersRaw.whereType<String>().toList();
      await sdk.syncWithPeers(peers);
      return successResponse({'status': 'sync complete'});
    } catch (err) {
      return errorResponse(err.toString(), statusCode: 500);
    }
  });

  // POST /api/set-online
  router.post('/api/set-online', (Request request) async {
    final body = await request.readAsString();
    final data = jsonDecode(body) as Map<String, dynamic>;
    final online = data['online'];
    if (online is! bool) {
      return errorResponse('Invalid online flag');
    }
    sdk.setOnline(online);
    return successResponse({'online': online});
  });

  // GET /api/device-key
  router.get('/api/device-key', (Request request) async {
    final deviceKey = sdk.getDevicePublicKey();
    final normKey = sdk.getNormalizedDeviceKey();
    return successResponse({
      'publicKey': deviceKey,
      'normalized': normKey,
    });
  });

  // GET /api/validate
  router.get('/api/validate', (Request request) async {
    final valid = sdk.chain.validateChain();
    return successResponse({'valid': valid});
  });

  // GET /api/peers
  router.get('/api/peers', (Request request) async {
    try {
      final peers = sdk.getDiscoveredPeers();
      final multiaddrs = sdk.getP2PMultiaddrs();
      return successResponse({
        'discoveredPeers': peers,
        'multiaddrs': multiaddrs,
        'peerCount': peers.length,
      });
    } catch (err) {
      return errorResponse(err.toString(), statusCode: 500);
    }
  });

  // POST /api/p2p/start
  router.post('/api/p2p/start', (Request request) async {
    try {
      await sdk.startP2P();
      final multiaddrs = sdk.getP2PMultiaddrs();
      return successResponse({
        'status': 'P2P node started',
        'multiaddrs': multiaddrs,
        'isRootNode': isRootRuntime,
      });
    } catch (err) {
      return errorResponse(err.toString(), statusCode: 500);
    }
  });

  // GET /api/registry/peers
  router.get('/api/registry/peers', (Request request) async {
    try {
      final peers = await sdk.fetchPeersFromRegistry();
      return successResponse({
        'peers': peers,
        'count': peers.length,
      });
    } catch (err) {
      return errorResponse(err.toString(), statusCode: 500);
    }
  });

  // GET /api/status
  router.get('/api/status', (Request request) async {
    return successResponse({
      'isRootNode': isRootRuntime,
      'port': actualPort,
      'registryPort': isRootRuntime ? ROOT_NODE_PORT : null,
      'p2pStarted': sdk.getP2PMultiaddrs().isNotEmpty,
    });
  });
}

Future<void> syncWithAllPeers() async {
  try {
    // Fetch latest peers from registry
    final peers = await sdk.fetchPeersFromRegistry();

    if (peers.isNotEmpty) {
      print('Found ${peers.length} peers from registry, syncing...');
      await sdk.syncWithPeers(peers);
    } else {
      print('No peers found in registry');
    }

    // Also sync with any mDNS discovered peers
    final discoveredPeers = sdk.getDiscoveredPeers();
    if (discoveredPeers.isNotEmpty) {
      print('Syncing with ${discoveredPeers.length} mDNS discovered peers...');
      await sdk.syncWithPeers(discoveredPeers);
    }
  } catch (err) {
    print('Error during peer sync: $err');
  }
}

Future<void> main(List<String> args) async {
  // Check root flag
  final isRoot = isRootNode || args.contains('--root');
  isRootRuntime = isRoot;
  
  // Set unique session ID for this node (for unique chain.json and keys.json files)
  final sessionId = '${DateTime.now().millisecondsSinceEpoch}-${DateTime.now().hashCode}';
  
  if (isRoot) {
    actualPort = ROOT_PORT;
  } else {
    actualPort = START_PORT;
  }

  // Set session ID FIRST before creating SDK (so file paths are correct)
  utils.setSessionId(sessionId);
  print('Session ID: $sessionId');

  // Initialize SDK
  sdk = VotingChainSDK(SDKOptions(isRootNode: isRoot));
  await sdk.init();

  // Setup routes
  setupRoutes();

  // Start root registry server if this is a root node
  if (isRoot) {
    rootRegistry = RootNodeRegistry(port: ROOT_NODE_PORT);
    await rootRegistry!.start();
    print('Root node registry started on port $ROOT_NODE_PORT');
  }

  // Start HTTP server
  final handler = const Pipeline()
      .addMiddleware(logRequests())
      .addHandler(router.call);

  // ignore: unused_local_variable
  HttpServer server;
  if (isRoot) {
    server = await shelf_io.serve(handler, '0.0.0.0', ROOT_PORT);
    actualPort = ROOT_PORT;
  } else {
    // Try ports starting from START_PORT until finding a free one
    HttpServer? tempServer;
    for (var port = START_PORT; port < START_PORT + MAX_PORT_ATTEMPTS; port++) {
      try {
        tempServer = await shelf_io.serve(handler, '0.0.0.0', port);
        actualPort = port;
        print('Found available port: $port');
        break;
      } catch (err) {
        print('Port $port is in use, trying next port...');
      }
    }
    if (tempServer == null) {
      throw Exception('Could not find an available port after $MAX_PORT_ATTEMPTS attempts');
    }
    server = tempServer;
  }

  print('Server listening on http://localhost:$actualPort');
  print('Node mode: ${isRoot ? 'ROOT (registry server)' : 'REGULAR (registers with root)'}');
  print('HTTP Port: $actualPort');
  print('Session ID: $sessionId');
  print('Blockchain data stored in ./data/chain-\$sessionId.json');
  print('Keys stored in ./data/keys-\$sessionId.json');
  print('Use x-device-key and x-nonce for API requests (replaces voter/submitter ids)');
  if (isRoot) {
    print('Root registry endpoint: http://localhost:$ROOT_NODE_PORT/registry');
  } else {
    print('To start as root node, use: dart run bin/server.dart --root');
  }

  // Auto-start P2P and register with root node
  print('Starting P2P node...');
  await sdk.startP2P();

  // Give P2P time to start and register
  Future.delayed(const Duration(seconds: 2), () async {
    print('Fetching peers from registry and syncing...');
    await syncWithAllPeers();
  });

  // Set up periodic peer fetching and syncing (every 30 seconds)
  Timer.periodic(const Duration(seconds: 30), (_) async {
    print('Periodic peer fetch and sync...');
    await syncWithAllPeers();
  });
}

