import * as http from 'http';

// Root node configuration - hardcoded address and port
export const ROOT_NODE_HOST = '127.0.0.1';
export const ROOT_NODE_PORT = 3001;

// Peer information stored in registry
export interface PeerInfo {
  id: string;
  multiaddr: string;
  lastSeen: number;
}

// Registry protocol messages
interface RegistryMessage {
  type: 'register' | 'getPeers' | 'peerList' | 'heartbeat';
  peerId?: string;
  multiaddr?: string;
  peers?: PeerInfo[];
}

/**
 * Root Node Registry Server
 * Acts as a central registry for all peers in the network
 * Nodes register themselves and can query for other peers
 */
export class RootNodeRegistry {
  private server: http.Server | null = null;
  private peers: Map<string, PeerInfo> = new Map();
  private port: number;

  constructor(port: number = ROOT_NODE_PORT) {
    this.port = port;
  }

  /**
   * Start the root registry server
   */
  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        if (req.method === 'POST' && req.url === '/registry') {
          let body = '';
          req.on('data', chunk => body += chunk);
          req.on('end', () => {
            try {
              const msg: RegistryMessage = JSON.parse(body);
              const response = this.handleMessage(msg);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(response));
            } catch (err) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Invalid message' }));
            }
          });
        } else if (req.method === 'GET' && req.url === '/registry') {
          // GET request to retrieve peer list
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ type: 'peerList', peers: this.getPeersList() }));
        } else {
          res.writeHead(404);
          res.end('Not found');
        }
      });

      this.server.listen(this.port, () => {
        console.log(`Root registry server listening on port ${this.port}`);
        resolve();
      });

      this.server.on('error', reject);
    });
  }

  /**
   * Handle incoming registry messages
   */
  private handleMessage(msg: RegistryMessage): RegistryMessage {
    switch (msg.type) {
      case 'register':
        if (msg.peerId && msg.multiaddr) {
          this.peers.set(msg.peerId, {
            id: msg.peerId,
            multiaddr: msg.multiaddr,
            lastSeen: Date.now()
          });
          console.log(`Peer registered: ${msg.peerId} at ${msg.multiaddr}`);
          return { type: 'peerList', peers: this.getPeersList() };
        }
        return { type: 'peerList', peers: [] };

      case 'getPeers':
        return { type: 'peerList', peers: this.getPeersList() };

      case 'heartbeat':
        if (msg.peerId) {
          const peer = this.peers.get(msg.peerId);
          if (peer) {
            peer.lastSeen = Date.now();
          }
        }
        return { type: 'peerList', peers: this.getPeersList() };

      default:
        return { type: 'peerList', peers: [] };
    }
  }

  /**
   * Get list of all registered peers
   */
  private getPeersList(): PeerInfo[] {
    return Array.from(this.peers.values());
  }

  /**
   * Clean up stale peers (not seen in last 60 seconds)
   */
  private startCleanupInterval(): void {
    setInterval(() => {
      const now = Date.now();
      for (const [id, peer] of this.peers) {
        if (now - peer.lastSeen > 60000) {
          console.log(`Removing stale peer: ${id}`);
          this.peers.delete(id);
        }
      }
    }, 30000);
  }

  /**
   * Stop the registry server
   */
  async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => resolve());
      } else {
        resolve();
      }
    });
  }

  /**
   * Get all registered peers (for testing)
   */
  getRegisteredPeers(): PeerInfo[] {
    return this.getPeersList();
  }
}

/**
 * Peer Client
 * Used by non-root nodes to register with and query the root registry
 */
export class PeerClient {
  private rootHost: string;
  private rootPort: number;
  private heartbeatInterval?: NodeJS.Timeout;

  constructor(rootHost: string = ROOT_NODE_HOST, rootPort: number = ROOT_NODE_PORT) {
    this.rootHost = rootHost;
    this.rootPort = rootPort;
  }

  /**
   * Register this peer with the root node
   * Returns the list of other registered peers
   */
  async register(peerId: string, multiaddr: string): Promise<PeerInfo[]> {
    const msg: RegistryMessage = {
      type: 'register',
      peerId,
      multiaddr
    };
    const response = await this.sendMessage(msg);
    return response.peers || [];
  }

  /**
   * Get list of all peers from root node
   */
  async getPeers(): Promise<PeerInfo[]> {
    const msg: RegistryMessage = { type: 'getPeers' };
    const response = await this.sendMessage(msg);
    return response.peers || [];
  }

  /**
   * Send heartbeat to root node to indicate this peer is still alive
   */
  async heartbeat(peerId: string): Promise<PeerInfo[]> {
    const msg: RegistryMessage = {
      type: 'heartbeat',
      peerId
    };
    const response = await this.sendMessage(msg);
    return response.peers || [];
  }

  /**
   * Start periodic heartbeat to maintain presence in registry
   */
  startHeartbeat(peerId: string, intervalMs: number = 30000): void {
    this.heartbeatInterval = setInterval(async () => {
      try {
        await this.heartbeat(peerId);
      } catch (err) {
        console.error('Heartbeat failed:', err);
      }
    }, intervalMs);
  }

  /**
   * Stop heartbeat
   */
  stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = undefined as any;
    }
  }

  /**
   * Send message to root node via HTTP
   */
  private sendMessage(msg: RegistryMessage): Promise<RegistryMessage> {
    return new Promise((resolve, reject) => {
      const postData = JSON.stringify(msg);
      
      const options = {
        hostname: this.rootHost,
        port: this.rootPort,
        path: '/registry',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        },
        timeout: 5000
      };

      const req = http.request(options, (res) => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          try {
            const response: RegistryMessage = JSON.parse(body);
            resolve(response);
          } catch (err) {
            reject(err);
          }
        });
      });

      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });

      req.write(postData);
      req.end();
    });
  }
}
