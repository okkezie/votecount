import { Blockchain } from './blockchain/Blockchain';
import { P2PSync } from './p2p';
import type { 
  ConsensusResult, 
  VotingEvent, 
  VotingChainEvents 
} from './types';
import { DeviceKeyManager } from './security';
import { SimpleEventEmitter } from './utils';

// VotingChainSDK retained from v2: clean class for offline, P2P, events, mobile compat
// Adapted for combined Blockchain (with main's election Submission, validations)
// SDK methods use x-device-key for deviceKey param in API (replaces id; validations/dupes in blockchain)
// Retain submitResult(data=election, unitId=pollingUnitId), voteOnSubmission etc.
// Maintain design pattern.

export class VotingChainSDK implements VotingChainEvents {
  private chain: Blockchain;
  private p2p: P2PSync;
  private eventEmitter: SimpleEventEmitter = new SimpleEventEmitter();

  constructor() {
    this.chain = new Blockchain();
    // Lazy P2P init for test/build compat (as v2)
    this.p2p = new P2PSync(this.chain);
    // Forward events
    this.chain.on('newBlock', (block) => this.eventEmitter.emit('newBlock', block));
    this.chain.on('syncComplete', (data) => this.eventEmitter.emit('syncComplete', data));
    this.chain.on('error', (err) => this.eventEmitter.emit('error', err));
    this.chain.on('queueProcessed', () => this.eventEmitter.emit('queueProcessed'));
  }

  // init: load (already in ctor)
  async init(): Promise<void> {
    return Promise.resolve();
  }

  // submitResult: API extended for x-device-key + x-nonce (dupe/auth)
  // data: election body (SubmissionBodySchema from main: stateId etc)
  // unitId: pollingUnitId
  // deviceKey/nonce from x-device-key / x-nonce header
  // Uses KM.createSignedSubmission for rich Submission
  async submitResult(data: any, unitId: string = 'default', deviceKey?: string, nonce?: number): Promise<void> {
    const km = this.chain.getKeyManager();
    // Validate x-device-key vs device (normalize PEM)
    const normHeaderKey = km.normalizeKey(deviceKey || '');
    const normDeviceKey = km.normalizeKey(km.getPublicKey());
    if (normHeaderKey && normHeaderKey !== normDeviceKey) {
      throw new Error('Invalid x-device-key (mismatch with device key)');
    }
    // nonce
    const useNonce = nonce || km.generateNonce();
    if (!km.isValidNonce(useNonce)) {
      throw new Error('Duplicate or invalid nonce (prevents replay/dupe)');
    }
    // Infer pollingUnitId if not, use for election data
    const electionData = { ...data, pollingUnitId: data.pollingUnitId || unitId };
    // KM creates signed rich Submission (main fields)
    const submission = km.createSignedSubmission(electionData, useNonce);
    await this.chain.addSubmission(submission);
  }

  // voteOnSubmission: similar, x-device-key + nonce
  async voteOnSubmission(submissionId: string, value: number, deviceKey?: string, nonce?: number): Promise<void> {
    const km = this.chain.getKeyManager();
    // Normalize for x-device-key PEM quirks
    const normHeaderKey = km.normalizeKey(deviceKey || '');
    const normDeviceKey = km.normalizeKey(km.getPublicKey());
    if (normHeaderKey && normHeaderKey !== normDeviceKey) {
      throw new Error('Invalid x-device-key (mismatch with device key)');
    }
    const useNonce = nonce || km.generateNonce();
    if (!km.isValidNonce(useNonce)) {
      throw new Error('Duplicate or invalid nonce (prevents replay/dupe)');
    }
    const vote = km.createSignedVote(submissionId, value, useNonce);
    await this.chain.addVote(vote);
  }

  // getResults: merged ConsensusResult
  getResults(unitId: string): ConsensusResult {
    return this.chain.getResults(unitId);
  }

  // syncWithPeers retained (P2P merge)
  async syncWithPeers(peerMultiaddrs?: string[]): Promise<void> {
    await this.p2p.syncWithPeers(peerMultiaddrs || []);
  }

  // setOnline toggle offline mode retained
  setOnline(online: boolean): void {
    this.chain.setOnline(online);
  }

  // Events impl
  on(event: VotingEvent, listener: (...args: any[]) => void): void {
    this.eventEmitter.on(event, listener);
  }

  emit(event: VotingEvent, ...args: any[]): void {
    this.eventEmitter.emit(event, ...args);
  }

  // Expose for API/tests
  getP2PMultiaddr(): string | undefined {
    return this.p2p.getMultiaddr();
  }

  // Device public key for /api/device-key endpoint (clients use in x-device-key)
  getDevicePublicKey(): string {
    return this.chain.getKeyManager().getPublicKey();
  }

  // Normalized for header compat
  getNormalizedDeviceKey(): string {
    return this.chain.getKeyManager().normalizeKey(this.getDevicePublicKey());
  }

  // Shutdown
  async shutdown(): Promise<void> {
    await this.p2p.stop();
  }
}

export default VotingChainSDK;
