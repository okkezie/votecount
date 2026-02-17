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
const Blockchain_1 = require("./Blockchain");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// Comprehensive Blockchain tests: all methods, execution paths (success, error, edge, dedup, auto-upvote, new fields)
describe('Blockchain', () => {
    const CHAIN_FILE = path.join(__dirname, '../../chain.json');
    let blockchain;
    beforeEach(() => {
        // Fresh blockchain per test (setup clears chain.json)
        blockchain = new Blockchain_1.Blockchain();
    });
    afterEach(() => {
        if (fs.existsSync(CHAIN_FILE)) {
            fs.unlinkSync(CHAIN_FILE);
        }
    });
    // Helper to create sample submission (updated for new fields)
    const createSampleSub = (overrides = {}) => ({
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
        submitterId: 'sub1',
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
            const corrupt = [{ index: 0, hash: 'bad' }]; // invalid
            fs.writeFileSync(CHAIN_FILE, JSON.stringify(corrupt));
            const bc = new Blockchain_1.Blockchain(); // reloads
            expect(bc.getChain()).toHaveLength(1);
            expect(bc.getChain()[0].index).toBe(0);
            expect(bc.validateChain()).toBe(true);
        });
    });
    describe('createSubmission', () => {
        it('creates valid submission, mines block, persists', () => {
            const subData = createSampleSub();
            const block = blockchain.createSubmission(subData);
            expect(block.index).toBe(1);
            expect(block.hash.startsWith('000')).toBe(true);
            expect(block.transactions[0].type).toBe('submission');
            const sub = block.transactions[0].data;
            expect(sub.stateId).toBe('CA');
            expect(sub.office).toBe('Governor');
            expect(sub.partyVotes).toHaveLength(2);
            expect(sub.id).toBeDefined();
            expect(blockchain.getChain()).toHaveLength(2);
            expect(blockchain.validateChain()).toBe(true);
        });
        it('throws on totalVotes mismatch', () => {
            const subData = createSampleSub({ totalVotes: 999 });
            expect(() => blockchain.createSubmission(subData)).toThrow('totalVotes mismatch');
        });
        it('prevents own dupe exact submission (same submitter)', () => {
            const subData = createSampleSub();
            blockchain.createSubmission(subData);
            expect(() => blockchain.createSubmission(subData)).toThrow(/already submitted identical data/);
            expect(blockchain.getChain()).toHaveLength(2); // no extra block
        });
        it('auto-upvotes if other user submitted exact same (dedup)', () => {
            const subDataA = createSampleSub({ submitterId: 'userA' });
            const block1 = blockchain.createSubmission(subDataA); // new sub
            const subId = block1.transactions[0].data.id;
            const subDataB = createSampleSub({ submitterId: 'userB' }); // exact match
            const block2 = blockchain.createSubmission(subDataB); // should auto-upvote
            expect(block2.transactions[0].type).toBe('vote');
            const vote = block2.transactions[0].data;
            expect(vote.submissionId).toBe(subId);
            expect(vote.voterId).toBe('userB');
            expect(vote.value).toBe(1);
            expect(blockchain.getChain()).toHaveLength(3); // genesis + sub + vote (no dupe sub)
        });
        it('handles auto-upvote that triggers vote dupe error (e.g. already voted)', () => {
            // userA subs, userB subs (auto-upvote), then userB resubs (dupe vote as voter)
            const subData = createSampleSub({ submitterId: 'userA' });
            blockchain.createSubmission(subData);
            const subDataB = createSampleSub({ submitterId: 'userB' });
            blockchain.createSubmission(subDataB); // auto-upvote
            expect(() => blockchain.createSubmission(subDataB)).toThrow(/already voted on submission/); // dupe vote
        });
    });
    describe('createVote + vote helpers/validations', () => {
        let subId;
        beforeEach(() => {
            // Setup sub for vote tests
            const subData = createSampleSub();
            const block = blockchain.createSubmission(subData);
            subId = block.transactions[0].data.id;
        });
        it('creates valid vote, mines block', () => {
            const voteData = { submissionId: subId, voterId: 'voter1', value: 1 };
            const block = blockchain.createVote(voteData);
            expect(block.transactions[0].type).toBe('vote');
            const vote = block.transactions[0].data;
            expect(vote.submissionId).toBe(subId);
            expect(blockchain.hasVoteFromVoter('voter1', subId)).toBe(true);
        });
        it('throws on vote for non-existent submission', () => {
            const voteData = { submissionId: 'fake', voterId: 'voter1', value: 1 };
            expect(() => blockchain.createVote(voteData)).toThrow(/does not exist/);
        });
        it('throws on dupe vote (same voter/sub)', () => {
            const voteData = { submissionId: subId, voterId: 'voter1', value: 1 };
            blockchain.createVote(voteData);
            expect(() => blockchain.createVote(voteData)).toThrow(/already voted/);
        });
        it('allows multiple votes from different voters on same sub', () => {
            blockchain.createVote({ submissionId: subId, voterId: 'voter1', value: 1 });
            blockchain.createVote({ submissionId: subId, voterId: 'voter2', value: -1 });
            expect(blockchain.hasVoteFromVoter('voter1', subId)).toBe(true);
            expect(blockchain.hasVoteFromVoter('voter2', subId)).toBe(true);
            expect(blockchain.getChain()).toHaveLength(4); // genesis + sub + 2 votes
        });
    });
    describe('helpers: hasSubmission, hasVoteFromVoter, findMatchingSubmission', () => {
        it('hasSubmission detects existing sub', () => {
            const subData = createSampleSub();
            const block = blockchain.createSubmission(subData);
            const subId = block.transactions[0].data.id;
            expect(blockchain.hasSubmission(subId)).toBe(true);
            expect(blockchain.hasSubmission('fake')).toBe(false);
        });
        it('hasVoteFromVoter detects votes', () => {
            const subData = createSampleSub();
            const block = blockchain.createSubmission(subData);
            const subId = block.transactions[0].data.id;
            blockchain.createVote({ submissionId: subId, voterId: 'voter1', value: 1 });
            expect(blockchain.hasVoteFromVoter('voter1', subId)).toBe(true);
            expect(blockchain.hasVoteFromVoter('voterX', subId)).toBe(false);
        });
        it('findMatchingSubmission matches exact content (new fields, sorted parties)', () => {
            const subData = createSampleSub({ partyVotes: [{ party: 'Rep', votes: 100 }, { party: 'Dem', votes: 150 }] }); // unsorted
            blockchain.createSubmission(subData);
            const match = blockchain.findMatchingSubmission(subData); // should match despite order
            expect(match).not.toBeNull();
            // Order in stored may vary; check contains party
            expect(match.partyVotes.some(p => p.party === 'Dem')).toBe(true);
        });
        it('findMatchingSubmission returns null for no match', () => {
            const subData = createSampleSub();
            expect(blockchain.findMatchingSubmission(subData)).toBeNull();
        });
    });
    describe('getResultsForUnit + consensus', () => {
        const unit = 'PU001';
        beforeEach(() => {
            // Setup subs/votes for consensus paths (uses new fields)
            blockchain.createSubmission(createSampleSub({ submitterId: 'subA', partyVotes: [{ party: 'Dem', votes: 100 }], totalVotes: 100, invalidVotes: 0 })); // sub1 net=0
            // sub2 for positive
            const subData2 = createSampleSub({ submitterId: 'subB', pollingUnitId: unit, partyVotes: [{ party: 'Rep', votes: 200 }], totalVotes: 200, invalidVotes: 0 });
            blockchain.createSubmission(subData2);
        });
        it('returns subs/votes + consensus for positive net (>0)', () => {
            // Add votes to sub2 (net=3)
            const subs = blockchain.getResultsForUnit(unit).submissions;
            const sub2Id = subs.find(s => s.partyVotes[0].party === 'Rep').id;
            blockchain.createVote({ submissionId: sub2Id, voterId: 'v1', value: 1 });
            blockchain.createVote({ submissionId: sub2Id, voterId: 'v2', value: 1 });
            blockchain.createVote({ submissionId: sub2Id, voterId: 'v3', value: 1 });
            const results = blockchain.getResultsForUnit(unit);
            expect(results.submissions).toHaveLength(2);
            expect(results.votes).toHaveLength(3);
            expect(results.consensusSubmission).not.toBeNull();
            expect(results.consensusSubmission.id).toBe(sub2Id); // max positive
        });
        it('returns null consensus if no positive net (all <=0)', () => {
            // Only sub1 (net=0), sub2 no votes
            const results = blockchain.getResultsForUnit(unit);
            expect(results.consensusSubmission).toBeNull();
        });
        it('handles tie for positive net: prefers most recent sub', () => {
            // Make both subs net=2 (positive tie)
            const subs = blockchain.getResultsForUnit(unit).submissions;
            const sub1Id = subs[0].id;
            const sub2Id = subs[1].id;
            blockchain.createVote({ submissionId: sub1Id, voterId: 'v1', value: 1 });
            blockchain.createVote({ submissionId: sub1Id, voterId: 'v2', value: 1 });
            blockchain.createVote({ submissionId: sub2Id, voterId: 'v3', value: 1 });
            blockchain.createVote({ submissionId: sub2Id, voterId: 'v4', value: 1 });
            const results = blockchain.getResultsForUnit(unit);
            expect(results.consensusSubmission.id).toBe(sub2Id); // later sub
        });
        it('ignores votes on non-unit subs', () => {
            // Sub in other unit
            blockchain.createSubmission(createSampleSub({ pollingUnitId: 'PU002', submitterId: 'other' }));
            const results = blockchain.getResultsForUnit(unit);
            expect(results.submissions.every(s => s.pollingUnitId === unit)).toBe(true);
        });
        it('handles empty results (no subs for unit)', () => {
            const results = blockchain.getResultsForUnit('NO_UNIT');
            expect(results.submissions).toHaveLength(0);
            expect(results.votes).toHaveLength(0);
            expect(results.consensusSubmission).toBeNull();
        });
    });
    describe('getChain / validateChain', () => {
        it('returns full chain', () => {
            blockchain.createSubmission(createSampleSub());
            expect(blockchain.getChain().length).toBeGreaterThan(0);
        });
        it('detects tampered chain', () => {
            blockchain.createSubmission(createSampleSub());
            const chain = blockchain.getChain();
            chain[1].hash = 'tampered';
            // Note: validate uses internal chain; for test, direct (import utils)
            const { isChainValid } = require('../utils');
            expect(isChainValid(chain)).toBe(false); // utils func
        });
    });
    // Edge: new fields in dedup (stateId/office/partyVotes)
    it('dedup/auto-upvote considers new fields (stateId/office/party)', () => {
        const subData1 = createSampleSub({ stateId: 'CA', office: 'Governor', partyVotes: [{ party: 'Dem', votes: 100 }], totalVotes: 100, invalidVotes: 0 });
        blockchain.createSubmission(subData1);
        // Diff office: new sub
        const subData2 = { ...subData1, office: 'President', submitterId: 'userB' };
        const block = blockchain.createSubmission(subData2);
        expect(block.transactions[0].type).toBe('submission'); // not auto
        // Same all: auto-upvote
        const subData3 = { ...subData1, submitterId: 'userC' };
        const block3 = blockchain.createSubmission(subData3);
        expect(block3.transactions[0].type).toBe('vote');
    });
});
//# sourceMappingURL=Blockchain.test.js.map