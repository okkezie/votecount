import * as crypto from 'crypto';
import { EventEmitter } from 'events'; // use Node events, for RN polyfill if needed
import type { 
  Block, 
  ChainData, 
  Submission, 
  Transaction, 
  Vote 
} from './types';
import { 
  SubmissionSchema, 
  VoteSchema 
} from './types'; // value imports for Zod
// Value imports for utils funcs/classes (to fix TS1361 type-only use as value; approved 4th edit for clean build)
import { 
  calculateHash, 
  isValidBlock, 
  isValidChain,
  SimpleEventEmitter,
  loadChainData, 
  saveChainData, 
  generateId
} from './utils';
import { DeviceKeyManager } from './security';

export class VotingChain {
  private chainData: ChainData;
  private events: SimpleEventEmitter = new SimpleEventEmitter();
  private online: boolean = true;
  private miningQueue: Promise<void> = Promise.resolve();
  private keyManager: DeviceKeyManager = new DeviceKeyManager();

  constructor() {
    this.chainData = loadChainData();
    // Ensure genesis
    if (this.chainData.chain.length === 0) {
      this.chainData = loadChainData();
    }
  }

  // Security methods exposed
  getKeyManager(): DeviceKeyManager {
    return this.keyManager;
  }

  // Mine block with PoW: hash starts with "000"
  private mineBlock(transactions: Transaction[]): Block {
    // previousBlock always defined post-genesis (non-null for clean build; approved 4th edit)
    const previousBlock = this.getLatestBlock()!;
    let nonce = 0;
    const timestamp = Date.now();
    let hash: string;
    let blockData: any;
    do {
      nonce++;
      blockData = {
        index: previousBlock.index + 1,
        timestamp,
        transactions,
        previousHash: previousBlock.hash,
        nonce,
      };
      hash = calculateHash(blockData);  // now handles
    } while (!hash.startsWith('000')); // simple PoW

    return { ...blockData, hash } as Block;
  }

  // Non-null return post-genesis for TS clean (getLatestBlock always defined)
  private getLatestBlock(): Block {
    return this.chainData.chain[this.chainData.chain.length - 1];
  }

  // Add transaction to chain after mining (async for offline)
  private async addBlock(transactions: Transaction[]): Promise<Block> {
    return new Promise((resolve) => {
      this.miningQueue = this.miningQueue.then(async () => {
        const newBlock = this.mineBlock(transactions);
        if (isValidBlock(newBlock, this.getLatestBlock())) {
          this.chainData.chain.push(newBlock);
          saveChainData(this.chainData);
          this.events.emit('newBlock', newBlock);
          resolve(newBlock);
        } else {
          this.events.emit('error', new Error('Invalid block mined'));
          resolve(this.getLatestBlock()); // fallback
        }
      });
    });
  }

  // For security and offline: queue then process. Verify sig, nonce
  async addSubmission(submission: Submission): Promise<void> {
    const parsed = SubmissionSchema.safeParse(submission);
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
    saveChainData(this.chainData);
    if (this.online) {
      await this.processQueues();
    }
    // else queue for later
  }

  async addVote(vote: Vote): Promise<void> {
    const parsed = VoteSchema.safeParse(vote);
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
    saveChainData(this.chainData);
    if (this.online) {
      await this.processQueues();
    }
  }

  // Process queues: group txns, mine block (async even offline)
  private async processQueues(): Promise<void> {
    const txns: Transaction[] = [
      ...this.chainData.pendingSubmissions.splice(0),
      ...this.chainData.pendingVotes.splice(0),
    ];
    if (txns.length > 0) {
      await this.addBlock(txns);
      this.events.emit('queueProcessed');
    }
  }

  getChain(): Block[] {
    return [...this.chainData.chain];
  }

  // For P2P: replace chain if valid and longer
  replaceChain(newChain: Block[]): boolean {
    if (isValidChain(newChain) && newChain.length > this.chainData.chain.length) {
      this.chainData.chain = newChain;
      saveChainData(this.chainData);
      return true;
    }
    // For ties, break by earliest timestamp? but conservative
    // getLatestBlock non-null post-genesis; newChain validated non-empty
    if (newChain.length === this.chainData.chain.length) {
      const newTs = newChain[newChain.length - 1].timestamp;
      const currTs = this.getLatestBlock().timestamp;
      if (newTs < currTs && isValidChain(newChain)) { // prefer earlier
        this.chainData.chain = newChain;
        saveChainData(this.chainData);
        return true;
      }
    }
    return false;
  }

  setOnline(online: boolean): void {
    this.online = online;
    if (online) {
      this.processQueues(); // catch up
    }
  }

  // Events - support listeners and emit for P2P etc.
  on(event: string, listener: (...args: any[]) => void): void {
    this.events.on(event, listener);
  }

  emit(event: string, ...args: any[]): void {
    this.events.emit(event, ...args);
  }

  // Improved nonce check for duplicates across chain/pending (conservative to prevent replays)
  private isDuplicateNonce(nonce: number, pubKey: string): boolean {
    // Scan chain blocks
    for (const block of this.chainData.chain) {
      for (const tx of block.transactions) {
        if (tx.nonce === nonce && tx.publicKey === pubKey) {
          return true;
        }
      }
    }
    // Pending
    const allPending = [...this.chainData.pendingSubmissions, ...this.chainData.pendingVotes] as any[];
    return allPending.some(tx => tx.nonce === nonce && tx.publicKey === pubKey);
  }

  // Get all data for unit - improved vote association (simplified: all votes, extend for unit via sub lookup if needed)
  getAllDataForUnit(unitId: string): { submissions: Submission[]; votes: Vote[] } {
    const subs: Submission[] = [];
    const votes: Vote[] = [];
    // From chain
    this.chainData.chain.forEach(block => {
      block.transactions.forEach(tx => {
        if ('unitId' in tx && tx.unitId === unitId) {
          subs.push(tx as Submission);
        } else if ('submissionId' in tx) {
          // Conservative: include all votes (no data loss), filter further in getResults
          votes.push(tx as Vote);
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
  getResults(unitId: string): import('./types').ResultSummary {
    const { submissions, votes } = this.getAllDataForUnit(unitId);
    // Group votes by submissionId
    const voteMap = new Map<string, number>();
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
