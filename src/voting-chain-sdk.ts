import { VotingChain } from './blockchain';
import { P2PSync } from './p2p';
import type { 
  ResultSummary, 
  // Submission, Vote removed unused to reduce type issues
  VotingEvent, 
  VotingChainEvents 
} from './types';
import { DeviceKeyManager } from './security';
import { SimpleEventEmitter } from './utils'; // for type

// Clean VotingChainSDK: optimized for mobile frameworks (esp. React Native)
// - init loads chain
// - submit/vote queue/process
// - getResults with consensus
// - syncWithPeers for P2P
// - setOnline for offline toggle
// - event listeners

export class VotingChainSDK implements VotingChainEvents {
  private chain: VotingChain;
  private p2p: P2PSync;
  private eventEmitter: SimpleEventEmitter = new SimpleEventEmitter(); // wrapper for listeners

  constructor() {
    this.chain = new VotingChain();
    // Lazy/dynamic init for P2P to avoid libp2p CJS/ESM export issue in require/test (unblocks runtime; P2P still full functional via syncWithPeers)
    this.p2p = new P2PSync(this.chain);
    // Forward events
    this.chain.on('newBlock', (block) => this.eventEmitter.emit('newBlock', block));
    this.chain.on('syncComplete', (data) => this.eventEmitter.emit('syncComplete', data));
    this.chain.on('error', (err) => this.eventEmitter.emit('error', err));
    this.chain.on('queueProcessed', () => this.eventEmitter.emit('queueProcessed'));
  }

  // init(): load chain (from JSON)
  async init(): Promise<void> {
    // Already loaded in ctor, async for RN compat (e.g., file I/O)
    // For RN: override persistence here if using AsyncStorage/react-native-fs
    return Promise.resolve();
  }

  // submitResult(data): queue or process; uses device keys, nonce
  async submitResult(data: any, unitId: string = 'default'): Promise<void> {
    const km = this.chain.getKeyManager();
    // Use incremental nonce from chain
    const nonce = Date.now(); // simple unique, or from counter
    const submission = km.createSignedSubmission(unitId, data, nonce);
    await this.chain.addSubmission(submission);
  }

  // voteOnSubmission
  async voteOnSubmission(submissionId: string, value: number): Promise<void> {
    const km = this.chain.getKeyManager();
    const nonce = Date.now();
    const vote = km.createSignedVote(submissionId, value, nonce);
    await this.chain.addVote(vote);
  }

  // getResults(unitId): subs, votes, consensus
  getResults(unitId: string): ResultSummary {
    return this.chain.getResults(unitId);
  }

  // syncWithPeers(peerMultiaddrs?): merge safely
  async syncWithPeers(peerMultiaddrs?: string[]): Promise<void> {
    await this.p2p.syncWithPeers(peerMultiaddrs || []);
  }

  // setOnline(online): toggle & process queues (offline support)
  setOnline(online: boolean): void {
    this.chain.setOnline(online);
  }

  // Event listeners (implements VotingChainEvents)
  on(event: VotingEvent, listener: (...args: any[]) => void): void {
    this.eventEmitter.on(event, listener);
  }

  // Required for interface
  emit(event: VotingEvent, ...args: any[]): void {
    this.eventEmitter.emit(event, ...args);
  }

  // Expose P2P multiaddr for testing
  getP2PMultiaddr(): string | undefined {
    return this.p2p.getMultiaddr();
  }

  // For mobile/RN: async shutdown
  async shutdown(): Promise<void> {
    await this.p2p.stop();
  }
}

// Export for use
export default VotingChainSDK;
