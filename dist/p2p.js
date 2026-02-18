"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.P2PSync = void 0;
const libp2p_1 = require("libp2p");
const tcp_1 = require("@libp2p/tcp");
const noise_1 = require("@libp2p/noise");
const mplex_1 = require("@libp2p/mplex");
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
    async start() {
        try {
            // Minimal config for Node; for RN adapt (use webrtc transport)
            // Note: connectionEncrypters (plural) per libp2p v3+
            this.node = await (0, libp2p_1.createLibp2p)({
                addresses: {
                    listen: ['/ip4/0.0.0.0/tcp/0'], // random port
                },
                transports: [(0, tcp_1.tcp)()],
                connectionEncrypters: [(0, noise_1.noise)()], // fixed prop name
                streamMuxers: [(0, mplex_1.mplex)()],
                // peerDiscovery: [mdns()], // enable for auto local peers
            });
            await this.node.start();
            console.log('P2P node started, ID:', this.node.peerId.toString());
            // Handle incoming sync requests - libp2p stream API
            await this.node.handle(this.protocol, async ({ stream }) => {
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
        // Simple: add peer txns if not duplicate (by id)
        peerChains.forEach(pchain => {
            pchain.forEach(block => {
                block.transactions.forEach(tx => {
                    // Add to queue if new (conservative)
                    if ('unitId' in tx) {
                        // check not exist simplistic by id
                        if (!this.hasTransaction(tx.id)) {
                            this.chain.addSubmission(tx); // will validate/sign? but for sync assume verified
                        }
                    }
                    else if ('submissionId' in tx) {
                        if (!this.hasTransaction(tx.id)) {
                            this.chain.addVote(tx);
                        }
                    }
                });
            });
        });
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