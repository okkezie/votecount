import * as net from 'net';
import { Blockchain } from './blockchain/Blockchain';
import type { Block } from './types';
import { isValidChain } from './utils';
import { PeerClient, ROOT_NODE_HOST, ROOT_NODE_PORT } from './peer-registry';

// P2P sync using simple TCP sockets for reliability
// No libp2p dependency - uses Node.js built-in net module
// Root node registry for centralized peer discovery

export class P2PSync {
  private chain: Blockchain;
  private protocol = '/voting-chain/1.0.0';
  private discoveredPeers: Set<string> = new Set();
  private syncInterval?: NodeJS.Timeout;
  private readonly SYNC_INTERVAL_MS = 30000; // Sync every 30 seconds
  private syncInProgress: boolean = false;
  private syncQueued: boolean = false;
  private queuedPeers: string[] | null = null;
  
  // TCP server for incoming connections
  private server?: net.Server;
  private port: number = 0;
  
  // Root node registry integration
  private peerClient: PeerClient;
  private isRootNode: boolean = false;
  private peerId?: string;

  constructor(chain: Blockchain, isRootNode: boolean = false, p2pPort: number = 0) {
    this.chain = chain;
    this.isRootNode = isRootNode;
    this.port = p2pPort;
    this.peerClient = new PeerClient(ROOT_NODE_HOST, ROOT_NODE_PORT);
  }

  // Start TCP server for P2P communication
  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.server = net.createServer((socket) => {
          this.handleConnection(socket);
        });

        // Listen on specified port or a random available port
        this.server.listen(this.port, '0.0.0.0', () => {
          const address = this.server!.address() as net.AddressInfo;
          this.port = address.port;
          this.peerId = `peer-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
          
          console.log(`P2P node started, ID: ${this.peerId}`);
          console.log(`P2P listening on port: ${this.port}`);

          // Register with root node if not root
          if (!this.isRootNode) {
            this.registerWithRootNode().then(() => {
              // Start periodic sync
              this.startPeriodicSync();
              resolve();
            }).catch((err) => {
              console.warn('Failed to register with root node:', err.message);
              // Still resolve - node can work without registry
              this.startPeriodicSync();
              resolve();
            });
          } else {
            this.startPeriodicSync();
            resolve();
          }
        });

        this.server.on('error', (err) => {
          console.error('P2P server error:', err);
          reject(err);
        });
      } catch (err) {
        console.error('P2P start error:', err);
        reject(err);
      }
    });
  }

  // Handle incoming P2P connections
  private handleConnection(socket: net.Socket) {
    let data: Buffer = Buffer.alloc(0);
    let handled = false;

    socket.setTimeout(5000);

    const tryHandleMessage = () => {
      if (handled || data.length === 0) {
        return;
      }
      try {
        const message = JSON.parse(data.toString());
        handled = true;
        this.handleMessage(message, socket);
      } catch {
        // Wait for more data if JSON is incomplete
      }
    };
    
    socket.on('data', (chunk: Buffer | string) => {
      const chunkBuffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      data = Buffer.concat([data, chunkBuffer]);
      tryHandleMessage();
    });

    socket.on('end', () => {
      if (handled) {
        return;
      }
      try {
        const message = JSON.parse(data.toString());
        this.handleMessage(message, socket);
      } catch (err) {
        console.error('Error parsing P2P message:', err);
      }
    });

    socket.on('error', (err) => {
      console.error('P2P connection error:', err.message);
    });

    socket.on('timeout', () => {
      socket.destroy();
    });
  }

  // Handle incoming P2P messages
  private handleMessage(message: any, socket: net.Socket) {
    switch (message.type) {
      case 'getChain':
        // Send our chain
        const chainData = this.chain.getChain();
        socket.write(JSON.stringify({ type: 'chainResponse', chain: chainData }));
        socket.end();
        break;
      
      case 'chainResponse':
        // Handle chain response from peer
        if (message.chain && Array.isArray(message.chain)) {
          this.mergeChains([message.chain]);
        }
        break;
      
      default:
        socket.write(JSON.stringify({ type: 'error', message: 'Unknown message type' }));
        socket.end();
    }
  }

  // Register this node with the root node registry
  private async registerWithRootNode(): Promise<void> {
    const multiaddr = `/ip4/127.0.0.1/tcp/${this.port}`;
    console.log(`Registering with root node at ${ROOT_NODE_HOST}:${ROOT_NODE_PORT}...`);
    
    const peers = await this.peerClient.register(this.peerId!, multiaddr);
    console.log(`Registered with root node. Discovered ${peers.length} peers from registry.`);
    
    // Add registry peers to discovered peers
    for (const peer of peers) {
      if (peer.id !== this.peerId && peer.multiaddr) {
        this.discoveredPeers.add(peer.multiaddr);
        console.log(`Registry peer: ${peer.id} at ${peer.multiaddr}`);
      }
    }
    
    // Root node doesn't need to register but other nodes should know about it
    // Add the root node itself to discovered peers if we're not the root
    if (!this.isRootNode) {
      const rootMultiaddr = `/ip4/${ROOT_NODE_HOST}/tcp/3002`; // P2P port of root node
      this.discoveredPeers.add(rootMultiaddr);
    }
    
    // Start heartbeat to maintain presence
    this.peerClient.startHeartbeat(this.peerId!, 30000);
  }

  // Fetch peers from root node registry
  async fetchPeersFromRegistry(): Promise<string[]> {
    try {
      const peers = await this.peerClient.getPeers();
      const peerAddrs: string[] = [];
      for (const peer of peers) {
        if (peer.id !== this.peerId && peer.multiaddr) {
          this.discoveredPeers.add(peer.multiaddr);
          peerAddrs.push(peer.multiaddr);
        }
      }
      return peerAddrs;
    } catch (err) {
      console.warn('Failed to fetch peers from registry:', err);
      return [];
    }
  }

  // Start periodic sync with discovered peers
  private startPeriodicSync(): void {
    // Initial sync after 2 seconds
    setTimeout(async () => {
      console.log('Initial peer fetch and sync...');
      await this.fetchPeersAndSync();
    }, 2000);

    // Periodic sync
    this.syncInterval = setInterval(async () => {
      await this.fetchPeersAndSync();
    }, this.SYNC_INTERVAL_MS);
  }

  // Fetch peers from registry and sync
  private async fetchPeersAndSync(): Promise<void> {
    // First, fetch latest peers from registry
    if (!this.isRootNode) {
      try {
        const registryPeers = await this.fetchPeersFromRegistry();
        if (registryPeers.length > 0) {
          console.log(`Periodic sync: Fetched ${registryPeers.length} peers from registry`);
        }
      } catch (err) {
        // Ignore registry fetch errors during periodic sync
      }
    }
    
    // Then sync with all discovered peers
    if (this.discoveredPeers.size > 0) {
      console.log(`Auto-syncing with ${this.discoveredPeers.size} discovered peers...`);
      await this.syncWithPeers(Array.from(this.discoveredPeers));
    }
  }

  // Stop periodic sync
  private stopPeriodicSync(): void {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = undefined as any;
    }
  }

  // Get list of discovered peers
  getDiscoveredPeers(): string[] {
    return Array.from(this.discoveredPeers);
  }

  // Parse multiaddr to get host and port
  private parseMultiaddr(multiaddr: string): { host: string; port: number } | null {
    // Parse multiaddr format: /ip4/127.0.0.1/tcp/3001
    const match = multiaddr.match(/\/ip4\/([^\/]+)\/tcp\/(\d+)/);
    if (match && match[1] && match[2]) {
      return { host: match[1], port: parseInt(match[2], 10) };
    }
    return null;
  }

  // Sync with peers: merge using Blockchain's replaceChain/merge
  async syncWithPeers(peerMultiaddrs: string[] = []): Promise<void> {
    if (this.syncInProgress) {
      this.syncQueued = true;
      if (peerMultiaddrs.length > 0) {
        this.queuedPeers = peerMultiaddrs;
      }
      return;
    }

    this.syncInProgress = true;
    const peersToSync = peerMultiaddrs.length > 0 ? peerMultiaddrs : Array.from(this.discoveredPeers);
    
    if (peersToSync.length === 0) {
      this.syncInProgress = false;
      console.log('No peers to sync with');
      return;
    }

    const chains: Block[][] = [];
    let successfulSyncs = 0;
    
    for (const addr of peersToSync) {
      try {
        const peerAddr = this.parseMultiaddr(addr);
        if (!peerAddr) {
          console.warn(`Invalid multiaddr format: ${addr}`);
          continue;
        }

        // Don't sync with ourselves
        const myAddr = this.getMultiaddr();
        if (myAddr === addr) {
          continue;
        }

        const chain = await this.fetchChainFromPeer(peerAddr.host, peerAddr.port);
        if (chain) {
          chains.push(chain);
          successfulSyncs++;
        }
      } catch (err) {
        console.error(`Sync peer error for ${addr}:`, err);
      }
    }
    
    // Merge via blockchain (longest etc)
    if (chains.length > 0) {
      this.mergeChains(chains);
    }
    
    this.chain.emit('syncComplete', { 
      peersSynced: successfulSyncs, 
      totalPeers: peersToSync.length,
      chainsMerged: chains.length 
    });

    this.syncInProgress = false;
    if (this.syncQueued) {
      this.syncQueued = false;
      const queuedPeers = this.queuedPeers;
      this.queuedPeers = null;
      await this.syncWithPeers(queuedPeers || []);
    }
  }

  // Fetch chain from a peer via TCP
  private fetchChainFromPeer(host: string, port: number): Promise<Block[] | null> {
    return new Promise((resolve, reject) => {
      const socket = new net.Socket();
      socket.setTimeout(5000); // 5 second timeout
      
      let data: Buffer = Buffer.alloc(0);
      let handled = false;

      const finalizeResponse = () => {
        if (handled) {
          return;
        }
        handled = true;
        try {
          if (data.length === 0) {
            resolve(null);
            return;
          }
          const response = JSON.parse(data.toString());
          if (response.type === 'chainResponse' && Array.isArray(response.chain)) {
            resolve(response.chain);
          } else {
            resolve(null);
          }
        } catch (err) {
          console.error(`Error parsing chain response from ${host}:${port}:`, err);
          resolve(null);
        }
      };
      
      socket.on('connect', () => {
        // Request chain
        socket.write(JSON.stringify({ type: 'getChain' }));
      });
      
      socket.on('data', (chunk: Buffer | string) => {
        const chunkBuffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        data = Buffer.concat([data, chunkBuffer]);
      });

      socket.on('close', () => {
        finalizeResponse();
      });
      
      socket.on('end', () => {
        finalizeResponse();
      });
      
      socket.on('error', (err) => {
        if (!handled) {
          handled = true;
          reject(err);
        }
      });
      
      socket.on('timeout', () => {
        socket.destroy();
        if (!handled) {
          handled = true;
          reject(new Error('Connection timeout'));
        }
      });
      
      socket.connect(port, host);
    });
  }

  // Merge: delegate to blockchain.replaceChain + conservative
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
      this.chain.mergeTransactionsConservatively(peerChains);
    }
  }

  async stop(): Promise<void> {
    this.stopPeriodicSync();
    this.peerClient.stopHeartbeat();
    if (this.server) {
      return new Promise((resolve) => {
        this.server!.close(() => resolve());
      });
    }
  }

  getMultiaddr(): string | undefined {
    if (this.port) {
      return `/ip4/127.0.0.1/tcp/${this.port}`;
    }
    return undefined;
  }
  
  // Get all multiaddrs
  getMultiaddrs(): string[] {
    const addr = this.getMultiaddr();
    return addr ? [addr] : [];
  }
}
