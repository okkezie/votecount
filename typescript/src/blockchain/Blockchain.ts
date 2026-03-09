import { Block, ChainData, Submission, Vote, Transaction, ConsensusResult, SubmissionSchema, VoteSchema } from '../types';
import { 
  calculateHash, 
  mineBlock, 
  loadChainData, 
  saveChainData, 
  isValidBlock, 
  isValidChain,
  SimpleEventEmitter
} from '../utils';
import { DeviceKeyManager } from '../security';

// Combined optimal Blockchain:
// - Retains from main: API request validations (Zod), duplicate detections/submission validations for votes (exist, dupe by key), own dupe sub=error, other dupe=auto-upvote (by publicKey from x-device-key), totals check, findMatching, consensus max net positive.
// - Retains from v2: offline mode/queues/toggle (setOnline), mining queue, sig/nonce/dupe checks, ChainData, replaceChain sync/merge (longest/ts/conservative no loss), events, getResults merged verified/net/agg.
// - Use publicKey for identity/validations/dupes (task req).
// - SDK pattern uses this class.
// - Tests structure retained via getChain, validateChain, reset, helpers, getResults.
// - pollingUnitId for unit grouping.

export class Blockchain {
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

  // Expose for SDK (header key validation, create signed)
  getKeyManager(): DeviceKeyManager {
    return this.keyManager;
  }

  // Mine block with PoW for batch txns (v2 style)
  private mineBlock(transactions: Transaction[]): Block {
    // previous always exists post-genesis
    const previousBlock = this.getLatestBlock();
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
      hash = calculateHash(blockData);
    } while (!hash.startsWith('000')); // lightweight PoW

    return { ...blockData, hash } as Block;
  }

  // Get latest (non-null post-genesis; genesis ensured)
  private getLatestBlock(): Block {
    return this.chainData.chain[this.chainData.chain.length - 1]!;
  }

  // Add block after mining (v2, queued for offline)
  private async addBlock(transactions: Transaction[]): Promise<Block> {
    return new Promise((resolve) => {
      this.miningQueue = this.miningQueue.then(async () => {
        const newBlock = this.mineBlock(transactions);
        if (isValidBlock(newBlock, this.getLatestBlock())) {
          this.chainData.chain.push(newBlock);
          saveChainData(this.chainData);
          this.events.emit('newBlock', newBlock);
          this.events.emit('chainUpdated', newBlock);
          resolve(newBlock);
        } else {
          this.events.emit('error', new Error('Invalid block mined'));
          resolve(this.getLatestBlock());
        }
      });
    });
  }

  // addSubmission: v2 (sig verify, nonce dupe prevent, queue for offline, process) + main's (totals check, dupe detection/auto-upvote adapted to publicKey from x-device-key)
  // Retains task req: submission validations, dupe detections (own=error 400, other=auto-upvote)
  // Throws on validation errors (for API/Zod/tests 400 compat); emit for events/SDK/P2P/offline; auto-upvote uses device's keyManager for vote
  async addSubmission(submission: Submission): Promise<void> {
    const parsed = SubmissionSchema.safeParse(submission);
    if (!parsed.success) {
      const err = new Error('Invalid submission');
      this.events.emit('error', err);
      throw err;  // bubble for server/API/tests
    }
    // Verify sig (from v2 for security/P2P)
    // baseData includes election fields for full tamper proof (retain main contract)
    const baseData = {
      stateId: submission.stateId,
      pollingUnitId: submission.pollingUnitId,
      electionId: submission.electionId,
      office: submission.office,
      partyVotes: submission.partyVotes,
      totalVotes: submission.totalVotes,
      invalidVotes: submission.invalidVotes,
      timestamp: submission.timestamp,
      nonce: submission.nonce,
      publicKey: submission.publicKey
    };
    if (!this.keyManager.verifySignature(baseData, submission.signature, submission.publicKey)) {
      const err = new Error('Invalid signature');
      this.events.emit('error', err);
      throw err;
    }
    // nonce dupe (v2)
    if (this.isDuplicateNonce(submission.nonce, submission.publicKey)) {
      const err = new Error('Duplicate nonce');
      this.events.emit('error', err);
      throw err;
    }
    // main's totals validation retained
    const calculatedTotal = submission.partyVotes.reduce((sum, pv) => sum + pv.votes, 0) + submission.invalidVotes;
    if (calculatedTotal !== submission.totalVotes) {
      const err = new Error('Submission validation failed: totalVotes mismatch');
      this.events.emit('error', err);
      throw err;
    }
    // main's dupe/auto-upvote retained/adapted to publicKey (for x-device-key)
    // own exact match by same key = error; other = auto-upvote
    const existing = this.findMatchingSubmission(submission);
    if (existing) {
      if (existing.publicKey === submission.publicKey) {
        // #1 own dupe
        const err = new Error(`Submission validation failed: submitter (via x-device-key ${submission.publicKey.slice(0, 50)}...) already submitted identical data`);
        this.events.emit('error', err);
        throw err;
      } else {
        // #2 other match -> auto-upvote (device's key for vote; retains dedup/boost consensus)
        console.log(`Auto-upvoting existing submission ${existing.id} by key from header`);
        // Create vote using device KM (nonce/sig handled; dupe check in addVote)
        const autoVote = this.keyManager.createSignedVote(existing.id, 1, this.keyManager.generateNonce());
        // recurse to addVote for validation/queue
        await this.addVote(autoVote);
        return;
      }
    }
    // No match: queue for offline
    this.chainData.pendingSubmissions.push(submission);
    this.chainData.nonceCounter++;
    saveChainData(this.chainData);
    if (this.online) {
      await this.processQueues();
    }
    // else queue retained
  }

  // addVote: v2 (sig/nonce/queue) + main's vote validations (sub exist, dupe by publicKey)
  // Retains task: submission validations for votes, dupe detection
  // Throws on validation errors (for API/Zod/tests 400 compat); emit for events/SDK/P2P/offline
  async addVote(vote: Vote): Promise<void> {
    const parsed = VoteSchema.safeParse(vote);
    if (!parsed.success) {
      const err = new Error('Invalid vote');
      this.events.emit('error', err);
      throw err;  // bubble for server/API/tests
    }
    // sig verify
    const baseData = { submissionId: vote.submissionId, value: vote.value, timestamp: vote.timestamp, nonce: vote.nonce, publicKey: vote.publicKey };
    if (!this.keyManager.verifySignature(baseData, vote.signature, vote.publicKey)) {
      const err = new Error('Invalid signature');
      this.events.emit('error', err);
      throw err;
    }
    // nonce dupe
    if (this.isDuplicateNonce(vote.nonce, vote.publicKey)) {
      const err = new Error('Duplicate nonce');
      this.events.emit('error', err);
      throw err;
    }
    // main validations adapted
    if (!this.hasSubmission(vote.submissionId)) {
      const err = new Error(`Vote validation failed: submission ${vote.submissionId} does not exist`);
      this.events.emit('error', err);
      throw err;
    }
    if (this.hasVoteFromPublicKey(vote.publicKey, vote.submissionId)) {
      const err = new Error(`Vote validation failed: voter (via x-device-key ${vote.publicKey.slice(0,50)}...) already voted on submission ${vote.submissionId}`);
      this.events.emit('error', err);
      throw err;
    }
    // queue
    this.chainData.pendingVotes.push(vote);
    this.chainData.nonceCounter++;
    saveChainData(this.chainData);
    if (this.online) {
      await this.processQueues();
    }
  }

  // Process pending queues: batch txns, mine (v2 for offline toggle)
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

  // Get full chain (compat tests/SDK)
  public getChain(): Block[] {
    return [...this.chainData.chain];
  }

  // replaceChain: chain syncing and merge resolution from v2
  // longest valid, tie earliest ts, conservative (union unique txns no data loss for offline multi-device)
  replaceChain(newChain: Block[]): boolean {
    if (isValidChain(newChain) && newChain.length > this.chainData.chain.length) {
      this.chainData.chain = newChain;
      saveChainData(this.chainData);
      this.events.emit('chainUpdated', this.getLatestBlock());
      return true;
    }
    // tie break by earliest timestamp
    if (newChain.length === this.chainData.chain.length) {
      const newTs = newChain[newChain.length - 1]?.timestamp || 0;
      const currTs = this.getLatestBlock().timestamp;
      if (newTs < currTs && isValidChain(newChain)) {
        this.chainData.chain = newChain;
        saveChainData(this.chainData);
        this.events.emit('chainUpdated', this.getLatestBlock());
        return true;
      }
    }
    return false;
  }

  // Merge unique transactions conservatively (P2P sync support)
  mergeTransactionsConservatively(peerChains: Block[][]): void {
    const seenIds = new Set(this.chainData.chain.flatMap(b => b.transactions.map(t => t.id)));
    let discarded = 0;
    let merged = 0;

    peerChains.forEach(pchain => {
      pchain.forEach(block => {
        if (isValidChain([block])) {
          block.transactions.forEach(tx => {
            if (!seenIds.has(tx.id)) {
              seenIds.add(tx.id);
              merged++;
              if ('stateId' in tx) {
                this.chainData.pendingSubmissions.push(tx as Submission);
              } else if ('submissionId' in tx) {
                this.chainData.pendingVotes.push(tx as Vote);
              }
            }
          });
        } else {
          console.warn(`Discarded invalid block/tx in P2P merge:`, block.hash);
          discarded++;
        }
      });
    });

    if (merged > 0) {
      this.processQueues();
      this.events.emit('chainUpdated', this.getLatestBlock());
      console.log(`P2P merge: ${merged} new transactions merged`);
    }
    if (discarded > 0) {
      console.log(`P2P merge: ${discarded} invalid discarded`);
    }
  }

  // Offline mode toggle + catch up queues (retained from v2)
  setOnline(online: boolean): void {
    this.online = online;
    if (online) {
      this.processQueues(); // catch up
    }
  }

  // Events for SDK
  on(event: string, listener: (...args: any[]) => void): void {
    this.events.on(event, listener);
  }

  emit(event: string, ...args: any[]): void {
    this.events.emit(event, ...args);
  }

  // isDuplicateNonce private: dupe detection by (nonce, publicKey) across chain/pending (v2 + header key)
  private isDuplicateNonce(nonce: number, pubKey: string): boolean {
    // scan chain
    for (const block of this.chainData.chain) {
      for (const tx of block.transactions) {
        if (tx.nonce === nonce && tx.publicKey === pubKey) {
          return true;
        }
      }
    }
    // pending
    const allPending = [...this.chainData.pendingSubmissions, ...this.chainData.pendingVotes] as any[];
    return allPending.some(tx => tx.nonce === nonce && tx.publicKey === pubKey);
  }

  // hasSubmission adapted: chain + pendingSub (for vote val/offline mode; retain main)
  // Type guard 'stateId' in tx for Submission
  public hasSubmission(submissionId: string): boolean {
    // chain
    for (const block of this.chainData.chain) {
      for (const tx of block.transactions) {
        if ('stateId' in tx && tx.id === submissionId) {
          return true;
        }
      }
    }
    // pending for offline
    return this.chainData.pendingSubmissions.some(s => s.id === submissionId);
  }

  // hasVoteFromPublicKey: adapted dupe detection (replaces voterId; uses x-device-key for validations/dupes; retain main)
  // Enforces one vote per (publicKey, submissionId)
  public hasVoteFromPublicKey(publicKey: string, submissionId: string): boolean {
    // chain
    for (const block of this.chainData.chain) {
      for (const tx of block.transactions) {
        if ('submissionId' in tx && tx.publicKey === publicKey && tx.submissionId === submissionId) {
          return true;
        }
      }
    }
    // pending
    return this.chainData.pendingVotes.some(v => v.publicKey === publicKey && v.submissionId === submissionId);
  }

  // findMatchingSubmission adapted: exact election content (retain main dedup/auto logic), ignores security fields/keys, sorted parties
  // Scans chain + pending for offline; used in addSubmission for own/other dupe detection with publicKey
  public findMatchingSubmission(submission: Submission): Submission | null {
    // Canonical election content only (main fields)
    const sortedParties = [...submission.partyVotes].sort((a, b) =>
      a.party.localeCompare(b.party)
    );
    const canonical = JSON.stringify({
      stateId: submission.stateId,
      pollingUnitId: submission.pollingUnitId,
      electionId: submission.electionId,
      office: submission.office,
      partyVotes: sortedParties,
      totalVotes: submission.totalVotes,
      invalidVotes: submission.invalidVotes,
    });

    // all subs: chain + pending (offline compat)
    const allSubs: Submission[] = [
      ...this.chainData.chain.flatMap(b => b.transactions.filter((tx): tx is Submission => 'stateId' in tx)),
      ...this.chainData.pendingSubmissions
    ];

    for (const sub of allSubs) {
      const subSorted = [...sub.partyVotes].sort((a, b) =>
        a.party.localeCompare(b.party)
      );
      const subCanonical = JSON.stringify({
        stateId: sub.stateId,
        pollingUnitId: sub.pollingUnitId,
        electionId: sub.electionId,
        office: sub.office,
        partyVotes: subSorted,
        totalVotes: sub.totalVotes,
        invalidVotes: sub.invalidVotes,
      });
      if (subCanonical === canonical) {
        return sub;
      }
    }
    return null;
  }

  // getAllDataForUnit: from v2 adapted to pollingUnitId, conservative collect votes, include pending (offline)
  private getAllDataForUnit(pollingUnitId: string): { submissions: Submission[]; votes: Vote[] } {
    const subs: Submission[] = [];
    const votes: Vote[] = [];
    // chain
    this.chainData.chain.forEach(block => {
      block.transactions.forEach(tx => {
        if ('stateId' in tx && tx.pollingUnitId === pollingUnitId) {
          subs.push(tx);
        } else if ('submissionId' in tx) {
          votes.push(tx);  // conservative no loss
        }
      });
    });
    // pending
    this.chainData.pendingSubmissions
      .filter(s => s.pollingUnitId === pollingUnitId)
      .forEach(s => subs.push(s));
    this.chainData.pendingVotes.forEach(v => votes.push(v));
    return { submissions: subs, votes };
  }

  // getResults: merged best (main: consensusSubmission max net>0/recent; v2: verified/net>=3, aggResult, netScore)
  // Retains for API /results and tests; unit=pollingUnitId; works with offline queued
  getResults(pollingUnitId: string): ConsensusResult {
    const { submissions, votes } = this.getAllDataForUnit(pollingUnitId);
    // v2 vote map
    const voteMap = new Map<string, number>();
    votes.forEach(v => {
      voteMap.set(v.submissionId, (voteMap.get(v.submissionId) || 0) + v.value);
    });
    // v2 verified subs
    let netScoreTotal = 0;
    const verifiedSubs = submissions.map(sub => {
      const net = voteMap.get(sub.id) || 0;
      netScoreTotal += net;
      return { ...sub, netScore: net, verified: net >= 3 };
    });
    const verified = netScoreTotal >= 3;
    // agg e.g. verified partyVotes (retain main election)
    const aggregatedResult = verifiedSubs
      .filter(s => s.verified)
      .map(s => s.partyVotes);
    // main consensusSub: max net >0 , tie recent submittedAt
    let consensusSubmission: Submission | null = null;
    let maxNet = 0;
    for (const sub of submissions) {
      const net = voteMap.get(sub.id) || 0;
      if (net > maxNet || 
          (net === maxNet && net > 0 && sub.submittedAt > (consensusSubmission?.submittedAt ?? ''))) {
        maxNet = net;
        consensusSubmission = sub;
      }
    }
    return {
      submissions: verifiedSubs,
      votes,
      consensusSubmission,
      verified,
      netScore: netScoreTotal,
      aggregatedResult,
    };
  }

  // Validate chain integrity (retained)
  public validateChain(): boolean {
    return isValidChain(this.chainData.chain);
  }

  // createSubmission: restored original from main for tests/API compat
  // - Zod/totals (main) , dupe detection by pub-key (x-device-key)
  // - Same pub-key exact election content = reject (400)
  // - Different pub-key match = auto-upvote (add vote value=1 ; dedup)
  // Wraps addSubmission for v2 offline/queue/sig ; throws for error compat ; returns block
  public async createSubmission(submissionData: any): Promise<Block> {
    // KM signs (pub-key from device ; nonce ; retains election data)
    const km = this.keyManager;
    const nonce = km.generateNonce();
    const submission = km.createSignedSubmission(submissionData, nonce);  // full Submission
    // totals/dupe in addSubmission (throws)
    await this.addSubmission(submission);
    // Return latest block for test/compat (mined via queue)
    return this.getLatestBlock();
  }

  // createVote: restored original from main for tests/API compat
  // - Sub exist , dupe by pub-key (x-device-key)
  // Wraps addVote for v2 ; throws for error ; returns block
  public async createVote(voteData: any): Promise<Block> {
    // KM signs (pub-key , nonce)
    const km = this.keyManager;
    const nonce = km.generateNonce();
    const vote = km.createSignedVote(voteData.submissionId, voteData.value, nonce);
    // validations in addVote (throws)
    await this.addVote(vote);
    // Return latest
    return this.getLatestBlock();
  }

  // For tests: reset to genesis + clear queues/pending (retains test structure, isolation; compat beforeEach)
  public reset(): void {
    // Keep genesis, clear rest
    this.chainData.chain = this.chainData.chain.slice(0, 1);  // genesis always [0]
    this.chainData.pendingSubmissions = [];
    this.chainData.pendingVotes = [];
    this.chainData.nonceCounter = 0;
    saveChainData(this.chainData);
  }
}
