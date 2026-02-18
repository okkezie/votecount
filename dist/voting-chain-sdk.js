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
    async submitResult(data, unitId = 'default') {
        const km = this.chain.getKeyManager();
        // Use incremental nonce from chain
        const nonce = Date.now(); // simple unique, or from counter
        const submission = km.createSignedSubmission(unitId, data, nonce);
        await this.chain.addSubmission(submission);
    }
    // voteOnSubmission
    async voteOnSubmission(submissionId, value) {
        const km = this.chain.getKeyManager();
        const nonce = Date.now();
        const vote = km.createSignedVote(submissionId, value, nonce);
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
    // For mobile/RN: async shutdown
    async shutdown() {
        await this.p2p.stop();
    }
}
exports.VotingChainSDK = VotingChainSDK;
// Export for use
exports.default = VotingChainSDK;
//# sourceMappingURL=voting-chain-sdk.js.map