"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VotingChain = void 0;
const types_1 = require("./types"); // value imports for Zod
// Value imports for utils funcs/classes (to fix TS1361 type-only use as value; approved 4th edit for clean build)
const utils_1 = require("./utils");
const security_1 = require("./security");
class VotingChain {
    constructor() {
        this.events = new utils_1.SimpleEventEmitter();
        this.online = true;
        this.miningQueue = Promise.resolve();
        this.keyManager = new security_1.DeviceKeyManager();
        this.chainData = (0, utils_1.loadChainData)();
        // Ensure genesis
        if (this.chainData.chain.length === 0) {
            this.chainData = (0, utils_1.loadChainData)();
        }
    }
    // Security methods exposed
    getKeyManager() {
        return this.keyManager;
    }
    // Mine block with PoW: hash starts with "000"
    mineBlock(transactions) {
        // previousBlock always defined post-genesis (non-null for clean build; approved 4th edit)
        const previousBlock = this.getLatestBlock();
        let nonce = 0;
        const timestamp = Date.now();
        let hash;
        let blockData;
        do {
            nonce++;
            blockData = {
                index: previousBlock.index + 1,
                timestamp,
                transactions,
                previousHash: previousBlock.hash,
                nonce,
            };
            hash = (0, utils_1.calculateHash)(blockData); // now handles
        } while (!hash.startsWith('000')); // simple PoW
        return { ...blockData, hash };
    }
    // Non-null return post-genesis for TS clean (getLatestBlock always defined)
    getLatestBlock() {
        return this.chainData.chain[this.chainData.chain.length - 1];
    }
    // Add transaction to chain after mining (async for offline)
    async addBlock(transactions) {
        return new Promise((resolve) => {
            this.miningQueue = this.miningQueue.then(async () => {
                const newBlock = this.mineBlock(transactions);
                if ((0, utils_1.isValidBlock)(newBlock, this.getLatestBlock())) {
                    this.chainData.chain.push(newBlock);
                    (0, utils_1.saveChainData)(this.chainData);
                    this.events.emit('newBlock', newBlock);
                    resolve(newBlock);
                }
                else {
                    this.events.emit('error', new Error('Invalid block mined'));
                    resolve(this.getLatestBlock()); // fallback
                }
            });
        });
    }
    // For security and offline: queue then process. Verify sig, nonce
    async addSubmission(submission) {
        const parsed = types_1.SubmissionSchema.safeParse(submission);
        if (!parsed.success) {
            this.events.emit('error', new Error('Invalid submission'));
            return;
        }
        // Verify signature for security (from self or peers)
        const baseData = { unitId: submission.unitId, data: submission.data, timestamp: submission.timestamp, nonce: submission.nonce, publicKey: submission.publicKey };
        if (!this.keyManager.verifySignature(baseData, submission.signature, submission.publicKey)) {
            this.events.emit('error', new Error('Invalid signature'));
            return;
        }
        // Check nonce uniqueness to prevent duplicates
        if (this.isDuplicateNonce(submission.nonce, submission.publicKey)) {
            this.events.emit('error', new Error('Duplicate nonce'));
            return;
        }
        this.chainData.pendingSubmissions.push(submission);
        this.chainData.nonceCounter++;
        (0, utils_1.saveChainData)(this.chainData);
        if (this.online) {
            await this.processQueues();
        }
        // else queue for later
    }
    async addVote(vote) {
        const parsed = types_1.VoteSchema.safeParse(vote);
        if (!parsed.success) {
            this.events.emit('error', new Error('Invalid vote'));
            return;
        }
        // Verify sig
        const baseData = { submissionId: vote.submissionId, value: vote.value, timestamp: vote.timestamp, nonce: vote.nonce, publicKey: vote.publicKey };
        if (!this.keyManager.verifySignature(baseData, vote.signature, vote.publicKey)) {
            this.events.emit('error', new Error('Invalid signature'));
            return;
        }
        if (this.isDuplicateNonce(vote.nonce, vote.publicKey)) {
            this.events.emit('error', new Error('Duplicate nonce'));
            return;
        }
        this.chainData.pendingVotes.push(vote);
        this.chainData.nonceCounter++;
        (0, utils_1.saveChainData)(this.chainData);
        if (this.online) {
            await this.processQueues();
        }
    }
    // Process queues: group txns, mine block (async even offline)
    async processQueues() {
        const txns = [
            ...this.chainData.pendingSubmissions.splice(0),
            ...this.chainData.pendingVotes.splice(0),
        ];
        if (txns.length > 0) {
            await this.addBlock(txns);
            this.events.emit('queueProcessed');
        }
    }
    getChain() {
        return [...this.chainData.chain];
    }
    // For P2P: replace chain if valid and longer
    replaceChain(newChain) {
        if ((0, utils_1.isValidChain)(newChain) && newChain.length > this.chainData.chain.length) {
            this.chainData.chain = newChain;
            (0, utils_1.saveChainData)(this.chainData);
            return true;
        }
        // For ties, break by earliest timestamp? but conservative
        // getLatestBlock non-null post-genesis; newChain validated non-empty
        if (newChain.length === this.chainData.chain.length) {
            const newTs = newChain[newChain.length - 1].timestamp;
            const currTs = this.getLatestBlock().timestamp;
            if (newTs < currTs && (0, utils_1.isValidChain)(newChain)) { // prefer earlier
                this.chainData.chain = newChain;
                (0, utils_1.saveChainData)(this.chainData);
                return true;
            }
        }
        return false;
    }
    setOnline(online) {
        this.online = online;
        if (online) {
            this.processQueues(); // catch up
        }
    }
    // Events - support listeners and emit for P2P etc.
    on(event, listener) {
        this.events.on(event, listener);
    }
    emit(event, ...args) {
        this.events.emit(event, ...args);
    }
    // Improved nonce check for duplicates across chain/pending (conservative to prevent replays)
    isDuplicateNonce(nonce, pubKey) {
        // Scan chain blocks
        for (const block of this.chainData.chain) {
            for (const tx of block.transactions) {
                if (tx.nonce === nonce && tx.publicKey === pubKey) {
                    return true;
                }
            }
        }
        // Pending
        const allPending = [...this.chainData.pendingSubmissions, ...this.chainData.pendingVotes];
        return allPending.some(tx => tx.nonce === nonce && tx.publicKey === pubKey);
    }
    // Get all data for unit - improved vote association (simplified: all votes, extend for unit via sub lookup if needed)
    getAllDataForUnit(unitId) {
        const subs = [];
        const votes = [];
        // From chain
        this.chainData.chain.forEach(block => {
            block.transactions.forEach(tx => {
                if ('unitId' in tx && tx.unitId === unitId) {
                    subs.push(tx);
                }
                else if ('submissionId' in tx) {
                    // Conservative: include all votes (no data loss), filter further in getResults
                    votes.push(tx);
                }
            });
        });
        // From pending (offline queued)
        this.chainData.pendingSubmissions
            .filter(s => s.unitId === unitId)
            .forEach(s => subs.push(s));
        this.chainData.pendingVotes.forEach(v => votes.push(v)); // all for simplicity, conservative no loss
        return { submissions: subs, votes };
    }
    // Improved consensus: net vote score per submission; verified if net >= 3; aggregate from verified
    getResults(unitId) {
        const { submissions, votes } = this.getAllDataForUnit(unitId);
        // Group votes by submissionId
        const voteMap = new Map();
        votes.forEach(v => {
            voteMap.set(v.submissionId, (voteMap.get(v.submissionId) || 0) + v.value);
        });
        // For each sub, compute net
        let netScoreTotal = 0;
        const verifiedSubs = submissions.map(sub => {
            const net = voteMap.get(sub.id) || 0;
            netScoreTotal += net;
            return { ...sub, netScore: net, verified: net >= 3 };
        });
        const verified = netScoreTotal >= 3; // overall or per? spec: per sub >=3, agg from verified
        // Aggregate: e.g., collect data from verified subs (conservative, no loss)
        const aggregatedResult = verifiedSubs
            .filter(s => s.verified)
            .map(s => s.data);
        return {
            submissions: verifiedSubs,
            votes,
            verified,
            netScore: netScoreTotal,
            aggregatedResult,
        };
    }
}
exports.VotingChain = VotingChain;
//# sourceMappingURL=blockchain.js.map