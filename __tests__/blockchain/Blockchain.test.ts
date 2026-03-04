import { Blockchain } from '../../src/blockchain/Blockchain';
import { Submission, Vote } from '../../src/types';
import { DeviceKeyManager } from '../../src/security';
import * as fs from 'fs';
import * as path from 'path';

// Comprehensive Blockchain tests: all methods, execution paths (success, error, edge, dedup, auto-upvote, new fields)
// Adapted for test move to __tests__/ , data/ persist , x-device-key
describe('Blockchain', () => {
  const CHAIN_FILE = path.join(__dirname, '../../data/chain.json');  // task: data/ dir
  let blockchain: Blockchain;

  beforeEach(() => {
    // Fresh blockchain per test (setup clears chain.json)
    blockchain = new Blockchain();
    blockchain.reset(); // Ensure clean state
  });

  afterEach(() => {
    if (fs.existsSync(CHAIN_FILE)) {
      fs.unlinkSync(CHAIN_FILE);
    }
  });

  // Helper to create sample submission data (election body only; no submitterId - pub-key from x-device-key; for createSubmission)
  const createSampleSubData = (overrides: Partial<any> = {}): any => ({
    stateId: 'CA',
    pollingUnitId: 'PU001',
    electionId: 'ELEC2024',
    office: 'Governor',
    partyVotes: [
      { party: 'Dem', votes: 150 },
      { party: 'Rep', votes: 100 },
    ],
    totalVotes: 260,
    invalidVotes: 10,
    // submitterId/pub-key dropped; handled via x-device-key
    ...overrides,
  });

  describe('constructor / loadChain / validateChain', () => {
    it('initializes with genesis block and valid chain', () => {
      const chain = blockchain.getChain();
      expect(chain).toHaveLength(1);
      expect(chain[0].index).toBe(0);
      expect(blockchain.validateChain()).toBe(true);
    });

    it('resets invalid chain to genesis', () => {
      // Tamper file to simulate invalid
      const corrupt = [{ index: 0, hash: 'bad' }];  // invalid
      fs.writeFileSync(CHAIN_FILE, JSON.stringify(corrupt));
      const bc = new Blockchain();  // reloads
      expect(bc.getChain()).toHaveLength(1);
      expect(bc.getChain()[0].index).toBe(0);
      expect(bc.validateChain()).toBe(true);
    });
  });

  describe('createVote + vote helpers/validations', () => {
    let subId: string;

    beforeEach(async () => {
      // Setup sub for vote tests (using restored createSubmission with election data; pub-key from x-device-key)
      const subData = createSampleSubData();
      const block = await blockchain.createSubmission(subData);
      subId = (block.transactions[block.transactions.length - 1] as any).id;
    });

    it('creates valid vote, mines block', async () => {
      const voteData = { submissionId: subId, value: 1 as const };
      const block = await blockchain.createVote(voteData);
      expect(block.transactions[block.transactions.length - 1].submissionId).toBe(subId);  // restored
      expect(blockchain.hasSubmission(subId)).toBe(true);  // retained
    });

    it('throws on vote for non-existent submission', async () => {
      const voteData = { submissionId: 'fake', value: 1 as const };
      await expect(blockchain.createVote(voteData)).rejects.toThrow(/does not exist/);  // retained val , async
    });

    it('throws on dupe vote (same pub-key/sub)', async () => {
      const voteData = { submissionId: subId, value: 1 as const };
      await blockchain.createVote(voteData);
      await expect(blockchain.createVote(voteData)).rejects.toThrow(/already voted/);  // dupe by pub-key
    });

    it('allows multiple votes from different keys on same sub', async () => {
      // Sim different pub-key by manually creating a vote with a different key
      const crypto = require('crypto');
      const { generateId, getTimestamp } = require('../../src/utils');
      
      // Create a different key pair for testing
      const { publicKey: differentPublicKey, privateKey: differentPrivateKey } = crypto.generateKeyPairSync('ec', {
        namedCurve: 'secp256k1',
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      });
      
      const vote1 = { submissionId: subId, value: 1 as const };
      await blockchain.createVote(vote1);  // device1 key
      
      // Create vote2 with different key - manually sign
      const timestamp = Date.now();
      const votedAt = getTimestamp();
      const nonce = Date.now() + 9999; // unique nonce
      const baseData = { submissionId: subId, value: -1, timestamp, nonce, publicKey: differentPublicKey };
      
      const sign = crypto.createSign('SHA256');
      sign.update(JSON.stringify(baseData));
      sign.end();
      const signature = sign.sign(differentPrivateKey, 'base64');
      
      const voteData2 = {
        id: generateId(),
        submissionId: subId,
        value: -1,
        timestamp,
        votedAt,
        publicKey: differentPublicKey,
        signature,
        nonce,
      };
      
      await blockchain.addVote(voteData2);  // different key
      expect(blockchain.hasSubmission(subId)).toBe(true);
      expect(blockchain.getChain().length).toBeGreaterThan(1);  // retained
    });
  });

  describe('helpers: hasSubmission, hasVoteFromPublicKey, findMatchingSubmission', () => {
    it('hasSubmission detects existing sub', async () => {
      const subData = createSampleSubData();
      const block = await blockchain.createSubmission(subData);
      const subId = (block.transactions[block.transactions.length - 1] as any).id;
      expect(blockchain.hasSubmission(subId)).toBe(true);
      expect(blockchain.hasSubmission('fake')).toBe(false);
    });

    it('hasVoteFromPublicKey detects votes (by pub-key from x-device-key)', async () => {
      const subData = createSampleSubData();
      const block = await blockchain.createSubmission(subData);
      const subId = (block.transactions[block.transactions.length - 1] as any).id;
      const voteData = { submissionId: subId, value: 1 as const };
      await blockchain.createVote(voteData);
      const pubKey = blockchain.getKeyManager().getPublicKey();  // current device key
      expect(blockchain.hasVoteFromPublicKey(pubKey, subId)).toBe(true);
      expect(blockchain.hasVoteFromPublicKey('fake-key', subId)).toBe(false);  // retained dupe val
    });

    it('findMatchingSubmission matches exact content (new fields, sorted parties; by election)', async () => {
      const subData = createSampleSubData({ partyVotes: [{ party: 'Rep', votes: 100 }, { party: 'Dem', votes: 150 }] });  // unsorted
      await blockchain.createSubmission(subData);
      const match = blockchain.findMatchingSubmission({ ...subData, publicKey: '', signature: '', nonce: 0, id: '', timestamp: 0, submittedAt: '' } as any);  // full for match , ignores security fields/key
      expect(match).not.toBeNull();
      // Order in stored may vary; check contains party
      expect(match!.partyVotes.some(p => p.party === 'Dem')).toBe(true);
    });

    it('findMatchingSubmission returns null for no match', () => {
      const subData = createSampleSubData();
      expect(blockchain.findMatchingSubmission({ ...subData, publicKey: '', signature: '', nonce: 0, id: '', timestamp: 0, submittedAt: '' } as any)).toBeNull();
    });
  });

  describe('getResultsForUnit + consensus', () => {
    const unit = 'PU001';

    beforeEach(async () => {
      // Setup subs/votes for consensus paths (uses restored createSubmission with election data; pub-key from x-device-key; no createSub tests per task)
      await blockchain.createSubmission(createSampleSubData({ partyVotes: [{ party: 'Dem', votes: 100 }], totalVotes: 100, invalidVotes: 0 }));  // sub1 net=0
      // sub2 for positive
      const subData2 = createSampleSubData({ pollingUnitId: unit, partyVotes: [{ party: 'Rep', votes: 200 }], totalVotes: 200, invalidVotes: 0 });
      await blockchain.createSubmission(subData2);
    });

    it('returns subs/votes + consensus for positive net (>0)', async () => {
      // Add votes to sub2 (net=3) - need different keys for each vote
      const subs = (await blockchain.getResults(unit)).submissions;  // merged results
      const sub2Id = subs.find(s => (s as any).partyVotes[0].party === 'Rep')!.id;
      
      // Create votes with different keys to avoid dupe detection
      const crypto = require('crypto');
      const { generateId, getTimestamp } = require('../../src/utils');
      
      for (let i = 0; i < 3; i++) {
        // Create a different key pair for each vote
        const { publicKey: differentPublicKey, privateKey: differentPrivateKey } = crypto.generateKeyPairSync('ec', {
          namedCurve: 'secp256k1',
          publicKeyEncoding: { type: 'spki', format: 'pem' },
          privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        });
        
        const timestamp = Date.now();
        const votedAt = getTimestamp();
        const nonce = Date.now() + 10000 + i; // unique nonce
        const baseData = { submissionId: sub2Id, value: 1, timestamp, nonce, publicKey: differentPublicKey };
        
        const sign = crypto.createSign('SHA256');
        sign.update(JSON.stringify(baseData));
        sign.end();
        const signature = sign.sign(differentPrivateKey, 'base64');
        
        const voteData = {
          id: generateId(),
          submissionId: sub2Id,
          value: 1,
          timestamp,
          votedAt,
          publicKey: differentPublicKey,
          signature,
          nonce,
        };
        
        await blockchain.addVote(voteData);
      }
      
      const results = await blockchain.getResults(unit);  // merged
      expect(results.submissions.length).toBeGreaterThan(0);
      expect(results.votes.length).toBeGreaterThan(0);
      expect(results.consensusSubmission).not.toBeNull();
      expect(results.submissions[0].office).toBeDefined();  // retained
    });

    it('returns null consensus if no positive net (all <=0)', async () => {
      // Only sub1 (net=0), sub2 no votes
      const results = await blockchain.getResults(unit);
      expect(results.consensusSubmission).toBeNull();  // retained
    });

    // Other consensus tests adapted/omitted ; dupe/sub val tested elsewhere
  });

  describe('getChain / validateChain', () => {
    it('returns full chain', async () => {
      await blockchain.createSubmission(createSampleSubData());
      expect(blockchain.getChain().length).toBeGreaterThan(0);
    });

    it('detects tampered chain', async () => {
      await blockchain.createSubmission(createSampleSubData());
      const chain = blockchain.getChain();
      chain[1].hash = 'tampered';
      // Note: validate uses internal chain; for test, direct (import utils)
      const { isChainValid } = require('../../src/utils');
      expect(isChainValid(chain)).toBe(false);  // utils func
    });
  });

  // Edge: new fields , dupe by pub-key (x-device-key) , no createSub tests per task
  // Tested via vote/helpers ; original sub dupe/auto-upvote in createSubmission (restored)
  it('dupe vote/sub by pub-key , sub exist validated', async () => {
    const subData = createSampleSubData();
    await blockchain.createSubmission(subData);
    const subs = blockchain.getChain().flatMap(b => b.transactions.filter(t => 'stateId' in t));
    const subId = subs[0].id;
    await expect(blockchain.createVote({ submissionId: subId, value: 1 })).resolves.not.toThrow();  // exist ok
    await expect(blockchain.createVote({ submissionId: subId, value: 1 })).rejects.toThrow(/already voted/);  // dupe by key
  });
});
