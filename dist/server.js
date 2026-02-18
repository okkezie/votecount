"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sdk = void 0;
const express_1 = __importDefault(require("express"));
const voting_chain_sdk_1 = require("./voting-chain-sdk");
// REST endpoints for testing (maintained as per original minimal backend assumption)
// e.g., POST /api/submit, /api/vote, GET /api/results/:unitId, GET /api/chain
// SDK handles blockchain logic
const app = (0, express_1.default)();
const PORT = process.env.PORT || 3000;
app.use(express_1.default.json());
const sdk = new voting_chain_sdk_1.VotingChainSDK();
exports.sdk = sdk;
app.post('/api/init', async (req, res) => {
    await sdk.init();
    res.json({ status: 'initialized' });
});
// REST endpoints restored to original payloads for backward compat + header auth
// Headers required: x-device-key (publicKey from device), x-nonce (unique int, anti-dupe)
// - Simulates auth token (drop submitterId/voterId; validate in SDK/keyManager)
// - /submit: full election result payload (infer unitId=pollingUnitId)
// - /vote: keep submissionId/value
// Payloads unchanged except dropped ids; nonce/key enforced for security
app.post('/api/submit', async (req, res) => {
    try {
        let deviceKey = req.headers['x-device-key'];
        const nonce = parseInt(req.headers['x-nonce']);
        if (!deviceKey || isNaN(nonce)) {
            return res.status(401).json({ error: 'Missing x-device-key or x-nonce header (auth required)' });
        }
        // Normalize PEM key header using KM helper ( \n\r only from file/curl/endpoint; ensures exact match w/ /device-key)
        deviceKey = sdk['chain'].getKeyManager().normalizeKey(deviceKey);
        const payload = req.body; // original: {stateId, pollingUnitId, electionId, office, partyVotes, totalVotes, invalidVotes, submitterId}
        // Drop submitterId (use header key), infer unitId
        const { submitterId, ...data } = payload;
        const unitId = payload.pollingUnitId || 'default';
        // Pass to SDK for validation
        await sdk.submitResult(data, unitId, deviceKey, nonce);
        res.json({ status: 'queued/submitted', unitId, note: 'validated via x-device-key/nonce headers' });
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
app.post('/api/vote', async (req, res) => {
    try {
        let deviceKey = req.headers['x-device-key'];
        const nonce = parseInt(req.headers['x-nonce']);
        if (!deviceKey || isNaN(nonce)) {
            return res.status(401).json({ error: 'Missing x-device-key or x-nonce header (auth required)' });
        }
        // Normalize PEM key header using KM helper ( \n\r only from file/curl/endpoint; ensures exact match w/ /device-key)
        deviceKey = sdk['chain'].getKeyManager().normalizeKey(deviceKey);
        const { submissionId, voterId, value } = req.body; // original payload
        // Drop voterId, pass headers for validation
        await sdk.voteOnSubmission(submissionId, value, deviceKey, nonce);
        res.json({ status: 'vote queued', note: 'validated via x-device-key/nonce from auth' });
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
app.get('/api/results/:unitId', (req, res) => {
    const { unitId } = req.params;
    const results = sdk.getResults(unitId);
    res.json(results);
});
app.get('/api/chain', (req, res) => {
    // Expose via chain internal for test
    // Note: sdk doesn't expose directly, hack for test or add method
    res.json({ note: 'Use sync or local JSON for full chain' });
});
app.post('/api/sync', async (req, res) => {
    try {
        const { peers } = req.body; // array of multiaddrs
        await sdk.syncWithPeers(peers);
        res.json({ status: 'sync complete' });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.post('/api/set-online', (req, res) => {
    const { online } = req.body;
    sdk.setOnline(online);
    res.json({ online });
});
// New endpoint: return device public key (for client header use; ensures validation works with correct key)
app.get('/api/device-key', (req, res) => {
    // Use public SDK methods (raw + normalized for clients/headers; no internal hack)
    const deviceKey = sdk.getDevicePublicKey();
    const normKey = sdk.getNormalizedDeviceKey();
    res.json({
        publicKey: deviceKey,
        normalized: normKey, // for header use/debug; ensures match
        note: 'Use in x-device-key header for /submit|/vote; validation enforced by SDK (PEM normalized)'
    });
});
app.listen(PORT, async () => {
    await sdk.init();
    console.log(`REST server running on http://localhost:${PORT}`);
    // Start P2P too
    // sdk.syncWithPeers(); // manual
});
//# sourceMappingURL=server.js.map