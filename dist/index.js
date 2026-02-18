"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.blockchain = exports.sdk = void 0;
const fastify_1 = __importDefault(require("fastify"));
const voting_chain_sdk_1 = require("./voting-chain-sdk");
const types_1 = require("./types");
const security_1 = require("./security"); // static normalize for x-device-key
// Fastify server refactored to v2 API endpoints/contract (/api/*), retain main's Zod validation, error handling, export for tests
// Headers: x-device-key (task: place of ids for validations/dupe detect), x-nonce (case-insensitive tolerant)
// SDK + blockchain handles offline, sync, rich Submission etc.
// Singleton SDK
const fastify = (0, fastify_1.default)({ logger: true });
const sdk = new voting_chain_sdk_1.VotingChainSDK();
exports.sdk = sdk;
// Helper: case-insensitive header get (Fastify lowercases keys; tolerates X-Header-Key etc from curl/clients)
const getHeader = (headers, name) => {
    const lowerName = name.toLowerCase();
    return (headers[lowerName] || headers[name] || '');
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
fastify.post('/api/submit', async (request, reply) => {
    try {
        // Use getHeader for case-insensitive support (e.g., X-Device-Key from curl); task: x-device-key for validations/duplicate submissions
        let deviceKey = getHeader(request.headers, 'x-device-key');
        const nonce = parseInt(getHeader(request.headers, 'x-nonce') || '0');
        if (!deviceKey || isNaN(nonce)) {
            return reply.code(401).send({ error: 'Missing x-device-key or x-nonce header (auth required)' });
        }
        // Normalize PEM quirks from header/curl (KM helper)
        deviceKey = security_1.DeviceKeyManager.normalizeKey(deviceKey);
        // Enforce Zod body validation (SubmissionBodySchema from main; ensures invalid/totals=400 , retain task/API tests)
        const payload = types_1.SubmissionBodySchema.parse(request.body); // throws on invalid (e.g. totals mismatch)
        const unitId = payload.pollingUnitId || 'default';
        // SDK handles key/nonce ; chain.createSubmission restored for original dupe/auto-upvote behavior (main)
        // (bubbles error for 400 ; queued/mined via addSubmission)
        await sdk.submitResult(payload, unitId, deviceKey, nonce); // legacy SDK compat
        const block = await sdk['chain'].createSubmission(payload); // original behavior + block
        // Adapt response for original main contract (sub or auto-vote case)
        const tx = block.transactions[block.transactions.length - 1]; // last tx ; ! safe per design (one tx/block)
        if ('stateId' in tx) { // Submission
            return reply.code(201).send({
                message: 'Submission added to blockchain',
                block,
                submission: tx // original
            });
        }
        else {
            // auto-upvote case
            return reply.code(200).send({
                message: 'Duplicate submission by another user detected; auto-upvoted existing',
                block,
                vote: tx,
                existingSubmissionId: tx.submissionId
            });
        }
    }
    catch (err) {
        return reply.code(400).send({ error: err.message });
    }
});
// POST /api/vote : similar, no voterId; header for key/dupe
// Uses getHeader for case-insensitive x-device-key/x-nonce support
fastify.post('/api/vote', async (request, reply) => {
    try {
        let deviceKey = getHeader(request.headers, 'x-device-key');
        const nonce = parseInt(getHeader(request.headers, 'x-nonce') || '0');
        if (!deviceKey || isNaN(nonce)) {
            return reply.code(401).send({ error: 'Missing x-device-key or x-nonce header (auth required)' });
        }
        deviceKey = security_1.DeviceKeyManager.normalizeKey(deviceKey);
        // Enforce Zod body validation (VoteBodySchema from main; ensures invalid=400 , retain task/API tests)
        const body = types_1.VoteBodySchema.parse(request.body); // throws on invalid
        const { submissionId, value } = body;
        // SDK handles key/nonce ; chain.createVote restored for original vote validation behavior (main: exist/dupe by key)
        // (bubbles error for 400 ; queued/mined via addVote)
        await sdk.voteOnSubmission(submissionId, value, deviceKey, nonce); // legacy SDK compat
        const block = await sdk['chain'].createVote({ submissionId, value });
        // Original response
        const vote = block.transactions[block.transactions.length - 1];
        return reply.code(201).send({
            message: 'Vote added to blockchain',
            block,
            vote
        });
    }
    catch (err) {
        return reply.code(400).send({ error: err.message });
    }
});
// GET /api/results/:unitId : merged ConsensusResult
fastify.get('/api/results/:unitId', async (request, reply) => {
    try {
        const unitId = types_1.PollingUnitIdSchema.parse(request.params.unitId);
        const results = sdk.getResults(unitId);
        return reply.send(results);
    }
    catch (error) {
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
        const { peers } = request.body;
        await sdk.syncWithPeers(peers);
        return reply.send({ status: 'sync complete' });
    }
    catch (err) {
        return reply.code(500).send({ error: err.message });
    }
});
// POST /api/set-online : offline toggle
fastify.post('/api/set-online', async (request, reply) => {
    const { online } = request.body;
    sdk.setOnline(online);
    return reply.send({ online });
});
// GET /api/device-key : get key for x-device-key header (no 'note' field per task)
fastify.get('/api/device-key', async (request, reply) => {
    const deviceKey = sdk.getDevicePublicKey();
    const normKey = sdk.getNormalizedDeviceKey();
    return reply.send({
        publicKey: deviceKey,
        normalized: normKey // use directly in x-device-key
    });
});
// Compat /api/validate
fastify.get('/api/validate', async (request, reply) => {
    const valid = sdk['chain'].validateChain();
    return reply.send({ valid });
});
// Start server
const start = async () => {
    try {
        await fastify.listen({ port: 3000, host: '0.0.0.0' });
        await sdk.init();
        console.log('Server listening on http://localhost:3000');
        console.log('Blockchain + offline/P2P/sync stored in ./chain.json, ./keys.json');
        console.log('Use x-device-key and x-nonce for API requests (replaces voter/submitter ids)');
    }
    catch (err) {
        fastify.log.error(err);
        process.exit(1);
    }
};
// Export app for tests (inject) + conditional run
// Export sdk (pattern v2), blockchain alias for test reset/compat
exports.default = fastify;
exports.blockchain = sdk['chain']; // for tests expecting blockchain.reset etc.
if (require.main === module) {
    start();
}
//# sourceMappingURL=index.js.map