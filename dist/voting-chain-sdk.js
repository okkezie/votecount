"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VotingChainSDK = void 0;
const blockchain_1 = require("./blockchain");
const p2p_1 = require("./p2p");
const utils_1 = require("./utils"); // for type
// Clean VotingChainSDK: optimized for mobile frameworks (esp. React Native)
// - init loads chain
// - submit/vote queue/process
// - getResults with consensus
// - syncWithPeers for P2P
// - setOnline for offline toggle
// - event listeners
class VotingChainSDK {
    constructor() {
        this.eventEmitter = new utils_1.SimpleEventEmitter(); // wrapper for listeners
        this.chain = new blockchain_1.VotingChain();
        // Lazy/dynamic init for P2P to avoid libp2p CJS/ESM export issue in require/test (unblocks runtime; P2P still full functional via syncWithPeers)
        this.p2p = new p2p_1.P2PSync(this.chain);
        // Forward events
        this.chain.on('newBlock', (block) => this.eventEmitter.emit('newBlock', block));
        this.chain.on('syncComplete', (data) => this.eventEmitter.emit('syncComplete', data));
        this.chain.on('error', (err) => this.eventEmitter.emit('error', err));
        this.chain.on('queueProcessed', () => this.eventEmitter.emit('queueProcessed'));
    }
    // init(): load chain (from JSON)
    async init() {
        // Already loaded in ctor, async for RN compat (e.g., file I/O)
        // For RN: override persistence here if using AsyncStorage/react-native-fs
        return Promise.resolve();
    }
    // submitResult(data): queue or process; uses device keys, nonce
    // Extended for API: validate x-device-key header + x-nonce (dupe prevention)
    async submitResult(data, unitId = 'default', deviceKey, nonce) {
        const km = this.chain.getKeyManager();
        // Validate header key matches device (auth token sim)
        // Use KM normalize helper for PEM quirks ( \n\r only from curl/file/endpoint - ensures exact match)
        const normHeaderKey = km.normalizeKey(deviceKey || '');
        const normDeviceKey = km.normalizeKey(km.getPublicKey());
        if (normHeaderKey && normHeaderKey !== normDeviceKey) {
            throw new Error('Invalid x-device-key header (mismatch with device key)');
        }
        // Validate/use provided nonce (or generate); dupe check
        const useNonce = nonce || km.generateNonce();
        if (!km.isValidNonce(useNonce)) {
            throw new Error('Duplicate or invalid x-nonce (prevents replay)');
        }
        const submission = km.createSignedSubmission(unitId, data, useNonce);
        await this.chain.addSubmission(submission);
    }
    // voteOnSubmission
    // Extended for API: validate x-device-key + x-nonce headers
    async voteOnSubmission(submissionId, value, deviceKey, nonce) {
        const km = this.chain.getKeyManager();
        // Validate key header (norm for PEM)
        // Normalize for PEM header quirks (newlines from curl/file)
        const normHeaderKey = deviceKey ? deviceKey.replace(/\\n|\n|\r|\s/g, '').trim() : '';
        const normDeviceKey = km.getPublicKey().replace(/\\n|\n|\r|\s/g, '').trim();
        if (normHeaderKey && normHeaderKey !== normDeviceKey) {
            throw new Error('Invalid x-device-key header (mismatch with device key)');
        }
        // Validate/use nonce
        const useNonce = nonce || km.generateNonce();
        if (!km.isValidNonce(useNonce)) {
            throw new Error('Duplicate or invalid x-nonce (prevents replay)');
        }
        const vote = km.createSignedVote(submissionId, value, useNonce);
        await this.chain.addVote(vote);
    }
    // getResults(unitId): subs, votes, consensus
    getResults(unitId) {
        return this.chain.getResults(unitId);
    }
    // syncWithPeers(peerMultiaddrs?): merge safely
    async syncWithPeers(peerMultiaddrs) {
        await this.p2p.syncWithPeers(peerMultiaddrs || []);
    }
    // setOnline(online): toggle & process queues (offline support)
    setOnline(online) {
        this.chain.setOnline(online);
    }
    // Event listeners (implements VotingChainEvents)
    on(event, listener) {
        this.eventEmitter.on(event, listener);
    }
    // Required for interface
    emit(event, ...args) {
        this.eventEmitter.emit(event, ...args);
    }
    // Expose P2P multiaddr for testing
    getP2PMultiaddr() {
        return this.p2p.getMultiaddr();
    }
    // Expose device public key for API clients/headers (ensures validation works with correct key from /device-key)
    getDevicePublicKey() {
        return this.chain.getKeyManager().getPublicKey();
    }
    // Normalized for header compat (PEM quirks)
    getNormalizedDeviceKey() {
        return this.chain.getKeyManager().normalizeKey(this.getDevicePublicKey());
    }
    // For mobile/RN: async shutdown
    async shutdown() {
        await this.p2p.stop();
    }
}
exports.VotingChainSDK = VotingChainSDK;
// Export for use
exports.default = VotingChainSDK;
//# sourceMappingURL=voting-chain-sdk.js.map