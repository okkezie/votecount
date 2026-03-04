import Fastify from 'fastify';
import { VotingChainSDK, SDKOptions } from './voting-chain-sdk';
import { 
  SubmissionBodySchema, 
  VoteBodySchema, 
  PollingUnitIdSchema,
  ConsensusResult 
} from './types';
import { DeviceKeyManager } from './security';  // static normalize for x-device-key
import { RootNodeRegistry, ROOT_NODE_PORT } from './peer-registry';
import { setSessionId } from './utils';

// Fastify server refactored to v2 API endpoints/contract (/api/*), retain main's Zod validation, error handling, export for tests
// Headers: x-device-key (task: place of ids for validations/dupe detect), x-nonce (case-insensitive tolerant)
// SDK + blockchain handles offline, sync, rich Submission etc.
// Singleton SDK

// Parse command line arguments
const args = process.argv.slice(2);
const isRootNode = args.includes('--root');

// Set unique session ID for this node (for unique chain.json and keys.json files)
const sessionId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
setSessionId(sessionId);

// Port configuration:
// - Root node: port 3000
// - Regular nodes: try 3001, 3002, 3003... until finding a free port
const ROOT_PORT = 3000;
const START_PORT = 3001; // Regular nodes start from here
const MAX_PORT_ATTEMPTS = 100; // Try up to 100 ports

const fastify = Fastify({ logger: true });

const sdkOptions: SDKOptions = { isRootNode };
const sdk = new VotingChainSDK(sdkOptions);

// Root node registry server (only for root nodes)
let rootRegistry: RootNodeRegistry | null = null;
let actualPort: number = isRootNode ? ROOT_PORT : START_PORT;

// Helper: case-insensitive header get (Fastify lowercases keys; tolerates X-Header-Key etc from curl/clients)
const getHeader = (headers: any, name: string): string => {
  const lowerName = name.toLowerCase();
  return (headers[lowerName] || headers[name] || '') as string;
};

// Basic error handler retained from main
fastify.setErrorHandler((error, request, reply) => {
  fastify.log.error(error);
  const errorMessage = error instanceof Error ? error.message : 'Unknown error';
  reply.status(500).send({ error: errorMessage });
});

// REST endpoints from v2, adapted to Fastify + x-device-key
// Retain main validations/dupe etc via underlying blockchain

fastify.post('/api/init', async (request, reply) => {
  await sdk.init();
  return reply.send({ status: 'initialized' });
});

// POST /api/submit : body election (SubmissionBodySchema from main), no submitterId; x-device-key + x-nonce for id/dupe
fastify.post<{ Body: any }>('/api/submit', async (request, reply) => {
  try {
    // Use getHeader for case-insensitive support (e.g., X-Device-Key from curl); task: x-device-key for validations/duplicate submissions
    let deviceKey = getHeader(request.headers, 'x-device-key');
    const nonce = parseInt(getHeader(request.headers, 'x-nonce') || '0');
    if (!deviceKey || isNaN(nonce)) {
      return reply.code(401).send({ error: 'Missing x-device-key or x-nonce header (auth required)' });
    }
    // Normalize PEM quirks from header/curl (KM helper)
    deviceKey = DeviceKeyManager.normalizeKey(deviceKey);
    // Enforce Zod body validation (SubmissionBodySchema from main; ensures invalid/totals=400 , retain task/API tests)
    const payload = SubmissionBodySchema.parse(request.body);  // throws on invalid (e.g. totals mismatch)
    const unitId = payload.pollingUnitId || 'default';
    // Use SDK submitResult which handles key/nonce, dupe detection, auto-upvote, and mining
    await sdk.submitResult(payload, unitId, deviceKey, nonce);
    // Return success response - get the latest block to return details
    const chain = sdk['chain'].getChain();
    const block = chain[chain.length - 1];
    if (!block || !block.transactions || block.transactions.length === 0) {
      return reply.code(200).send({ 
        status: 'queued/submitted',
        message: 'Submission processed'
      });
    }
    const tx = block.transactions[block.transactions.length - 1];
    if (tx && 'stateId' in tx) {  // Submission
      return reply.code(200).send({ 
        status: 'queued/submitted',
        message: 'Submission added to blockchain', 
        block,
        submission: tx
      });
    } else if (tx && 'submissionId' in tx) {
      // auto-upvote case
      return reply.code(200).send({ 
        status: 'queued/submitted',
        message: 'Duplicate submission by another user detected; auto-upvoted existing', 
        block,
        vote: tx,
        existingSubmissionId: (tx as any).submissionId
      });
    } else {
      return reply.code(200).send({ 
        status: 'queued/submitted',
        message: 'Submission processed'
      });
    }
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

// POST /api/vote : similar, no voterId; header for key/dupe
// Uses getHeader for case-insensitive x-device-key/x-nonce support
fastify.post<{ Body: any }>('/api/vote', async (request, reply) => {
  try {
    let deviceKey = getHeader(request.headers, 'x-device-key');
    const nonce = parseInt(getHeader(request.headers, 'x-nonce') || '0');
    if (!deviceKey || isNaN(nonce)) {
      return reply.code(401).send({ error: 'Missing x-device-key or x-nonce header (auth required)' });
    }
    deviceKey = DeviceKeyManager.normalizeKey(deviceKey);
    // Enforce Zod body validation (VoteBodySchema from main; ensures invalid=400 , retain task/API tests)
    const body = VoteBodySchema.parse(request.body);  // throws on invalid
    const { submissionId, value } = body;
    // Use SDK voteOnSubmission which handles key/nonce, validation, and mining
    await sdk.voteOnSubmission(submissionId, value, deviceKey, nonce);
    // Return success response - get the latest block to return details
    const chain = sdk['chain'].getChain();
    const block = chain[chain.length - 1];
    if (!block || !block.transactions || block.transactions.length === 0) {
      return reply.code(200).send({ 
        status: 'queued',
        message: 'Vote processed'
      });
    }
    const vote = block.transactions[block.transactions.length - 1];
    return reply.code(200).send({ 
      status: 'queued',
      message: 'Vote added to blockchain', 
      block,
      vote
    });
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

// GET /api/results/:unitId : merged ConsensusResult
fastify.get<{ Params: { unitId: string } }>('/api/results/:unitId', async (request, reply) => {
  try {
    const unitId = PollingUnitIdSchema.parse(request.params.unitId);
    const results: ConsensusResult = sdk.getResults(unitId);
    return reply.send(results);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return reply.code(400).send({ error: errorMessage });
  }
});

// GET /api/chain
fastify.get('/api/chain', async (request, reply) => {
  // Expose for tests (internal chain)
  return reply.send(sdk['chain'].getChain());
});

// POST /api/sync : P2P sync retained
fastify.post('/api/sync', async (request, reply) => {
  try {
    const { peers } = request.body as { peers: string[] };
    await sdk.syncWithPeers(peers);
    return reply.send({ status: 'sync complete' });
  } catch (err) {
    return reply.code(500).send({ error: (err as Error).message });
  }
});

// POST /api/set-online : offline toggle
fastify.post('/api/set-online', async (request, reply) => {
  const { online } = request.body as { online: boolean };
  sdk.setOnline(online);
  return reply.send({ online });
});

// GET /api/device-key : get key for x-device-key header (no 'note' field per task)
fastify.get('/api/device-key', async (request, reply) => {
  const deviceKey = sdk.getDevicePublicKey();
  const normKey = sdk.getNormalizedDeviceKey();
  return reply.send({ 
    publicKey: deviceKey, 
    normalized: normKey  // use directly in x-device-key
  });
});

// Compat /api/validate
fastify.get('/api/validate', async (request, reply) => {
  const valid = sdk['chain'].validateChain();
  return reply.send({ valid });
});

// GET /api/peers : Get discovered peers and P2P info
fastify.get('/api/peers', async (request, reply) => {
  try {
    const peers = sdk.getDiscoveredPeers();
    const multiaddrs = sdk.getP2PMultiaddrs();
    return reply.send({
      discoveredPeers: peers,
      multiaddrs,
      peerCount: peers.length
    });
  } catch (err) {
    return reply.code(500).send({ error: (err as Error).message });
  }
});

// POST /api/p2p/start : Start P2P node with auto-discovery
fastify.post('/api/p2p/start', async (request, reply) => {
  try {
    await sdk.startP2P();
    const multiaddrs = sdk.getP2PMultiaddrs();
    return reply.send({
      status: 'P2P node started',
      multiaddrs,
      isRootNode
    });
  } catch (err) {
    return reply.code(500).send({ error: (err as Error).message });
  }
});

// GET /api/registry/peers : Fetch peers from root node registry
fastify.get('/api/registry/peers', async (request, reply) => {
  try {
    const peers = await sdk.fetchPeersFromRegistry();
    return reply.send({
      peers,
      count: peers.length
    });
  } catch (err) {
    return reply.code(500).send({ error: (err as Error).message });
  }
});

// GET /api/status : Get node status
fastify.get('/api/status', async (request, reply) => {
  return reply.send({
    isRootNode,
    port: actualPort,
    registryPort: isRootNode ? ROOT_NODE_PORT : null,
    p2pStarted: sdk.getP2PMultiaddrs().length > 0
  });
});

// Start server
const start = async () => {
  try {
    // Start root registry server if this is a root node
    if (isRootNode) {
      rootRegistry = new RootNodeRegistry(ROOT_NODE_PORT);
      await rootRegistry.start();
      console.log(`Root node registry started on port ${ROOT_NODE_PORT}`);
    }
    
    // Start HTTP server
    // - Root node: use port 3000
    // - Regular nodes: try ports starting from 3001 until finding a free one
    let address: string;
    
    if (isRootNode) {
      address = await fastify.listen({ port: ROOT_PORT, host: '0.0.0.0' });
      actualPort = ROOT_PORT;
    } else {
      // Try ports starting from START_PORT until finding a free one
      let portFound = false;
      for (let port = START_PORT; port < START_PORT + MAX_PORT_ATTEMPTS; port++) {
        try {
          address = await fastify.listen({ port, host: '0.0.0.0' });
          actualPort = port;
          portFound = true;
          console.log(`Found available port: ${port}`);
          break;
        } catch (err: any) {
          if (err.code === 'EADDRINUSE') {
            console.log(`Port ${port} is in use, trying next port...`);
            continue;
          }
          throw err;
        }
      }
      
      if (!portFound) {
        throw new Error(`Could not find an available port after ${MAX_PORT_ATTEMPTS} attempts`);
      }
    }
    
    await sdk.init();
    console.log(`Server listening on http://localhost:${actualPort}`);
    console.log(`Node mode: ${isRootNode ? 'ROOT (registry server)' : 'REGULAR (registers with root)'}`);
    console.log(`HTTP Port: ${actualPort}`);
    console.log(`Session ID: ${sessionId}`);
    console.log('Blockchain data stored in ./data/chain-${sessionId}.json');
    console.log('Keys stored in ./data/keys-${sessionId}.json');
    console.log('Use x-device-key and x-nonce for API requests (replaces voter/submitter ids)');
    if (isRootNode) {
      console.log(`Root registry endpoint: http://localhost:${ROOT_NODE_PORT}/registry`);
    } else {
      console.log(`To start as root node, use: npm run dev -- --root`);
    }
    
    // Auto-start P2P and register with root node
    console.log('Starting P2P node...');
    await sdk.startP2P();
    
    // Give P2P time to start and register
    setTimeout(async () => {
      console.log('Fetching peers from registry and syncing...');
      await syncWithAllPeers();
    }, 2000);
    
    // Set up periodic peer fetching and syncing (every 30 seconds)
    setInterval(async () => {
      console.log('Periodic peer fetch and sync...');
      await syncWithAllPeers();
    }, 30000);
    
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

// Helper function to sync with all peers from registry
async function syncWithAllPeers(): Promise<void> {
  try {
    // Fetch latest peers from registry
    const peers = await sdk.fetchPeersFromRegistry();
    
    if (peers.length > 0) {
      console.log(`Found ${peers.length} peers from registry, syncing...`);
      await sdk.syncWithPeers(peers);
    } else {
      console.log('No peers found in registry');
    }
    
    // Also sync with any mDNS discovered peers
    const discoveredPeers = sdk.getDiscoveredPeers();
    if (discoveredPeers.length > 0) {
      console.log(`Syncing with ${discoveredPeers.length} mDNS discovered peers...`);
      await sdk.syncWithPeers(discoveredPeers);
    }
  } catch (err) {
    console.error('Error during peer sync:', err);
  }
}

// Export app for tests (inject) + conditional run
// Export sdk (pattern v2), blockchain alias for test reset/compat
export default fastify;
export { sdk };
export const blockchain = (sdk as any)['chain'];  // for tests expecting blockchain.reset etc.

if (require.main === module) {
  start();
}
