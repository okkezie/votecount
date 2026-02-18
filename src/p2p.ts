import { Blockchain } from './blockchain/Blockchain';
import type { Block, Submission, Vote } from './types';
import { isValidChain } from './utils';

// P2P sync: retained from v2 for chain syncing and merge resolution (longest, ts tie, conservative no-loss union txns)
// Adapted for combined Blockchain class (uses replaceChain, getChain, emit)
// Dynamic imports for libp2p stability; x-device-key not used in P2P (device keys internal)
// For offline multi-device sync.

// Note: mdns disabled for stability; tcp for Node, webrtc for RN

export class P2PSync {
  private node?: any;  // Libp2p type loose for dynamic
  private chain: Blockchain;
  private protocol = '/voting-chain/1.0.0';

  constructor(chain: Blockchain) {
    this.chain = chain;
  }

  // Start libp2p node (dynamic import to avoid ESM/CJS issues in tests/build)
  async start(): Promise<void> {
    try {
      const { createLibp2p: dynCreateLibp2p } = await import('libp2p');
      const { tcp: dynTcp } = await import('@libp2p/tcp');
      const { noise: dynNoise } = await import('@libp2p/noise');
      const { mplex: dynMplex } = await import('@libp2p/mplex');
      // Minimal config
      this.node = await dynCreateLibp2p({
        addresses: {
          listen: ['/ip4/0.0.0.0/tcp/0'],
        },
        transports: [dynTcp()],
        connectionEncrypters: [dynNoise()],
        streamMuxers: [dynMplex()],
        // peerDiscovery disabled for minimal
      });
      await this.node.start();
      console.log('P2P node started, ID:', this.node.peerId.toString());

      // Handle incoming sync
      await this.node.handle(this.protocol, async (handlerCtx: any) => {
        const stream = handlerCtx.stream;
        try {
          const chainData = this.chain.getChain();
          const data = Buffer.from(JSON.stringify({ chain: chainData }));
          await stream.sink([data]);
        } finally {
          await stream.close();
        }
      });
    } catch (err) {
      this.chain.emit('error', err);
      console.error('P2P start error:', err);
    }
  }

  // Sync with peers: merge using Blockchain's replaceChain/merge
  async syncWithPeers(peerMultiaddrs: string[] = []): Promise<void> {
    if (!this.node) {
      await this.start();
    }
    const chains: Block[][] = [];
    for (const addr of peerMultiaddrs) {
      try {
        // @ts-ignore libp2p dynamic compat
        const conn = await this.node!.dial(addr);
        // @ts-ignore
        const stream = await conn.newStream(this.protocol);
        const chunks: Uint8Array[] = [];
        // @ts-ignore
        for await (const chunk of (stream as any).source) {
          chunks.push(chunk);
        }
        const data = JSON.parse(Buffer.concat(chunks).toString());
        if (data.chain && Array.isArray(data.chain)) {
          chains.push(data.chain);
        }
        // @ts-ignore
        await (stream as any).close();
      } catch (err) {
        console.error('Sync peer error:', err);
      }
    }
    // Merge via blockchain (longest etc)
    this.mergeChains(chains);
    this.chain.emit('syncComplete', { peersSynced: peerMultiaddrs.length });
  }

  // Merge: delegate to blockchain.replaceChain + conservative
  // Retained from v2
  private mergeChains(peerChains: Block[][]): void {
    let bestChain = this.chain.getChain();
    for (const peerChain of peerChains) {
      if (peerChain.length > bestChain.length && isValidChain(peerChain)) {
        bestChain = peerChain;
      } else if (peerChain.length === bestChain.length && isValidChain(peerChain)) {
        const peerTs = peerChain[peerChain.length - 1]?.timestamp || 0;
        const bestTs = bestChain[bestChain.length - 1]?.timestamp || 0;
        if (peerTs < bestTs) {
          bestChain = peerChain;
        }
      }
    }
    if (bestChain !== this.chain.getChain()) {
      this.chain.replaceChain(bestChain);
    } else {
      // Conservative merge unique txns
      this.mergeTransactionsConservatively(peerChains);
    }
  }

  private mergeTransactionsConservatively(peerChains: Block[][]): void {
    const seenIds = new Set(this.chain.getChain().flatMap(b => b.transactions.map(t => t.id)));
    let discarded = 0;
    peerChains.forEach(pchain => {
      pchain.forEach(block => {
        if (isValidChain([block])) {
          block.transactions.forEach(tx => {
            if (!seenIds.has(tx.id)) {
              seenIds.add(tx.id);
              if ('stateId' in tx) {
                this.chain.addSubmission(tx as Submission);
              } else if ('submissionId' in tx) {
                this.chain.addVote(tx as Vote);
              }
            }
          });
        } else {
          console.warn(`Discarded invalid block/tx in P2P merge:`, block.hash);
          discarded++;
        }
      });
    });
    if (discarded > 0) {
      console.log(`P2P merge: ${discarded} invalid discarded, valid tx preserved.`);
    }
  }

  async stop(): Promise<void> {
    if (this.node) {
      await this.node.stop();
    }
  }

  getMultiaddr(): string | undefined {
    return this.node?.getMultiaddrs()[0]?.toString();
  }
}
