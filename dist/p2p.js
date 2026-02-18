"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.P2PSync = void 0;
const utils_1 = require("./utils");
// Note: mdns included but disabled by default for stability; enable in libp2p config if needed
// For React Native: replace tcp with @libp2p/webrtc, add polyfills (e.g., react-native-get-random-values), use webrtc for device P2P. See setup below.
// P2P sync: peer discovery, chain exchange, merge longest valid (tie by ts), conservative conflict resolve (union txns no loss)
class P2PSync {
    constructor(chain) {
        this.protocol = '/voting-chain/1.0.0';
        this.chain = chain;
    }
    // Start libp2p node with discovery
    // Dynamic import for libp2p to resolve CJS/ESM "exports" issue (common for lib; unblocks runtime/test while keeping clean build; RN unaffected)
    async start() {
        try {
            const { createLibp2p: dynCreateLibp2p } = await Promise.resolve().then(() => __importStar(require('libp2p')));
            const { tcp: dynTcp } = await Promise.resolve().then(() => __importStar(require('@libp2p/tcp')));
            const { noise: dynNoise } = await Promise.resolve().then(() => __importStar(require('@libp2p/noise')));
            const { mplex: dynMplex } = await Promise.resolve().then(() => __importStar(require('@libp2p/mplex')));
            // Minimal config for Node; for RN adapt (use webrtc transport)
            // Note: connectionEncrypters (plural) per libp2p v3+
            this.node = await dynCreateLibp2p({
                addresses: {
                    listen: ['/ip4/0.0.0.0/tcp/0'], // random port
                },
                transports: [dynTcp()],
                connectionEncrypters: [dynNoise()], // fixed prop name
                streamMuxers: [dynMplex()],
                // peerDiscovery: [mdns()], // enable for auto local peers
            });
            await this.node.start();
            console.log('P2P node started, ID:', this.node.peerId.toString());
            // Handle incoming sync requests - libp2p stream API
            // Cast full handler for TS (Stream type from lib; approved edit for clean build; no runtime impact)
            await this.node.handle(this.protocol, async (handlerCtx) => {
                const stream = handlerCtx.stream; // destructure compat
                try {
                    const chain = this.chain.getChain();
                    const data = Buffer.from(JSON.stringify({ chain }));
                    // sink accepts source
                    await stream.sink([data]); // send chain
                }
                finally {
                    await stream.close();
                }
            });
        }
        catch (err) {
            this.chain.emit('error', err); // fixed to public emit
            console.error('P2P start error:', err);
        }
    }
    // Sync with peers: optional multiaddrs, else discovered (discovery via mdns if enabled)
    async syncWithPeers(peerMultiaddrs = []) {
        if (!this.node) {
            await this.start();
        }
        const chains = [];
        // Collect from specified peers (for manual; extend with node.getPeers() for discovered)
        // Note: dial accepts string in practice; cast for TS, stream API from libp2p duplex
        for (const addr of peerMultiaddrs) {
            try {
                // @ts-ignore - libp2p API compat for dial/string stream
                const conn = await this.node.dial(addr);
                // @ts-ignore
                const stream = await conn.newStream(this.protocol);
                const chunks = [];
                // @ts-ignore for source/sink iterable
                for await (const chunk of stream.source) {
                    chunks.push(chunk);
                }
                const data = JSON.parse(Buffer.concat(chunks).toString());
                if (data.chain && Array.isArray(data.chain)) {
                    chains.push(data.chain);
                }
                // @ts-ignore
                await stream.close();
            }
            catch (err) {
                console.error('Sync peer error:', err);
            }
        }
        // If no peers specified, could auto-discover but keep simple/manual for stability
        // Merge: use longest valid rule, tie ts, conservative (no data loss: merge txns)
        this.mergeChains(chains);
        // Emit via public method
        this.chain.emit('syncComplete', { peersSynced: peerMultiaddrs.length });
    }
    // Safe merge: longest valid, tie by timestamp, resolve conflicts conservatively (union submissions/votes)
    // Robust update (minimal): preserve all valid unique tx (dedup by id), discard only invalid post-val, log discards; prioritize completeness/no data loss
    mergeChains(peerChains) {
        let bestChain = this.chain.getChain();
        for (const peerChain of peerChains) {
            if (peerChain.length > bestChain.length && this.isValidChain(peerChain)) {
                bestChain = peerChain;
            }
            else if (peerChain.length === bestChain.length && this.isValidChain(peerChain)) {
                // Tie break by earliest timestamp
                const peerTs = peerChain[peerChain.length - 1]?.timestamp || 0;
                const bestTs = bestChain[bestChain.length - 1]?.timestamp || 0;
                if (peerTs < bestTs) {
                    bestChain = peerChain;
                }
            }
        }
        // If better, replace
        if (bestChain !== this.chain.getChain()) {
            this.chain.replaceChain(bestChain); // uses internal valid check
        }
        else {
            // Conservative conflict resolve: even if not longer, merge unique txns without loss
            // e.g., collect all unique subs/votes
            this.mergeTransactionsConservatively(peerChains);
        }
    }
    isValidChain(chain) {
        // Delegate to utils for full validation
        return (0, utils_1.isValidChain)(chain);
    }
    mergeTransactionsConservatively(peerChains) {
        // Union all txns from peers/chains to avoid data loss on conflicts
        // Robust (minimal): validate each, dedup by id, add valid unique; log discards; prioritize completeness
        const seenIds = new Set(this.chain.getChain().flatMap(b => b.transactions.map(t => t.id)));
        let discarded = 0;
        peerChains.forEach(pchain => {
            pchain.forEach(block => {
                if (this.isValidChain([block])) { // validate block/tx
                    block.transactions.forEach(tx => {
                        if (!seenIds.has(tx.id)) { // dedup by id
                            seenIds.add(tx.id);
                            // Add to queue (valid; assume peer-verified sig/nonce)
                            if ('unitId' in tx) {
                                this.chain.addSubmission(tx);
                            }
                            else if ('submissionId' in tx) {
                                this.chain.addVote(tx);
                            }
                        }
                    });
                }
                else {
                    // Discard only invalid; log for audit (no loss of valid data)
                    console.warn(`Discarded invalid block/tx during P2P merge (preserving completeness):`, block.hash || 'unknown');
                    discarded++;
                }
            });
        });
        if (discarded > 0) {
            console.log(`P2P merge complete: ${discarded} invalid items discarded, all valid unique tx preserved.`);
        }
    }
    hasTransaction(txId) {
        // Check in chain
        for (const block of this.chain.getChain()) {
            if (block.transactions.some(t => t.id === txId)) {
                return true;
            }
        }
        return false;
    }
    async stop() {
        if (this.node) {
            await this.node.stop();
        }
    }
    getMultiaddr() {
        return this.node?.getMultiaddrs()[0]?.toString();
    }
}
exports.P2PSync = P2PSync;
// Note: mdns not in deps, to avoid error, comment or install separately. For minimal, no auto discovery here.
//# sourceMappingURL=p2p.js.map