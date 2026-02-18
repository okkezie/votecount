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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fastify_1 = __importDefault(require("fastify"));
const Blockchain_1 = require("./blockchain/Blockchain");
const types = __importStar(require("./types"));
// API tests using Fastify inject (internal, no network/port; covers all endpoints/paths: success, 400 errors, auto-upvote, new Submission fields)
describe('API Endpoints', () => {
    let server;
    let blockchain;
    beforeAll(async () => {
        // Fresh test app (minimal routes re-implemented to cover full paths; avoids circular/index export)
        const testApp = (0, fastify_1.default)({ logger: false });
        blockchain = new Blockchain_1.Blockchain(); // shared test state
        testApp.setErrorHandler((error, req, reply) => {
            const msg = error instanceof Error ? error.message : 'Unknown';
            reply.code(500).send({ error: msg });
        });
        testApp.post('/submit', async (req, reply) => {
            const validated = types.SubmissionSchema.parse(req.body);
            const block = blockchain.createSubmission(validated);
            const tx = block.transactions[0];
            if (tx.type === 'submission') {
                return reply.code(201).send({ message: 'Submission added to blockchain', block, submission: tx.data });
            }
            else {
                return reply.code(200).send({ message: 'Duplicate... auto-upvoted', block, vote: tx.data });
            }
        });
        testApp.post('/vote', async (req, reply) => {
            const validated = types.VoteSchema.parse(req.body);
            const block = blockchain.createVote(validated);
            return reply.code(201).send({ message: 'Vote added to blockchain', block, vote: block.transactions[0].data });
        });
        testApp.get('/results/:unit', async (req, reply) => {
            const unit = types.PollingUnitIdSchema.parse(req.params.unit);
            const results = blockchain.getResultsForUnit(unit);
            return reply.send(results);
        });
        testApp.get('/chain', async (req, reply) => {
            return reply.send(blockchain.getChain());
        });
        testApp.get('/validate', async (req, reply) => {
            return reply.send({ valid: blockchain.validateChain() });
        });
        server = testApp;
        await server.ready(); // ensure ready for inject
    });
    beforeEach(() => {
        // Fresh chain per test
        blockchain = new Blockchain_1.Blockchain();
    });
    // Helper sample sub (new fields)
    const sampleSub = {
        stateId: 'CA',
        pollingUnitId: 'PU001',
        electionId: 'ELEC2024',
        office: 'Governor',
        partyVotes: [{ party: 'Dem', votes: 150 }, { party: 'Rep', votes: 100 }],
        totalVotes: 260,
        invalidVotes: 10,
        submitterId: 'sub1',
    };
    describe('POST /submit', () => {
        it('adds new submission (201)', async () => {
            const res = await server.inject({
                method: 'POST',
                url: '/submit',
                payload: sampleSub,
            });
            expect(res.statusCode).toBe(201);
            const body = JSON.parse(res.payload);
            expect(body.message).toContain('added to blockchain');
            expect(body.submission).toBeDefined();
            expect(body.submission.stateId).toBe('CA');
            expect(body.submission.partyVotes).toBeDefined();
        });
        it('returns 400 on invalid (Zod/totals)', async () => {
            const invalid = { ...sampleSub, totalVotes: 999 };
            const res = await server.inject({
                method: 'POST',
                url: '/submit',
                payload: invalid,
            });
            expect(res.statusCode).toBe(400);
            const body = JSON.parse(res.payload);
            expect(body.error).toContain('mismatch');
        });
        it('returns 400 on own dupe sub', async () => {
            await server.inject({ method: 'POST', url: '/submit', payload: sampleSub });
            const res = await server.inject({ method: 'POST', url: '/submit', payload: sampleSub });
            expect(res.statusCode).toBe(400);
            const body = JSON.parse(res.payload);
            expect(body.error).toContain('already submitted identical');
        });
        it('auto-upvotes on other-user match (200)', async () => {
            await server.inject({ method: 'POST', url: '/submit', payload: { ...sampleSub, submitterId: 'userA' } });
            const res = await server.inject({ method: 'POST', url: '/submit', payload: { ...sampleSub, submitterId: 'userB' } });
            expect(res.statusCode).toBe(200);
            const body = JSON.parse(res.payload);
            expect(body.message).toContain('auto-upvoted');
            expect(body.vote).toBeDefined();
        });
    });
    describe('POST /vote', () => {
        let subId;
        beforeEach(async () => {
            const res = await server.inject({ method: 'POST', url: '/submit', payload: sampleSub });
            const body = JSON.parse(res.payload);
            subId = body.submission.id;
        });
        it('adds vote (201)', async () => {
            const res = await server.inject({
                method: 'POST',
                url: '/vote',
                payload: { submissionId: subId, voterId: 'voter1', value: 1 },
            });
            expect(res.statusCode).toBe(201);
            const body = JSON.parse(res.payload);
            expect(body.message).toContain('added');
        });
        it('returns 400 on invalid sub', async () => {
            const res = await server.inject({
                method: 'POST',
                url: '/vote',
                payload: { submissionId: 'fake', voterId: 'v1', value: 1 },
            });
            expect(res.statusCode).toBe(400);
            const body = JSON.parse(res.payload);
            expect(body.error).toContain('does not exist');
        });
        it('returns 400 on dupe vote', async () => {
            await server.inject({ method: 'POST', url: '/vote', payload: { submissionId: subId, voterId: 'v1', value: 1 } });
            const res = await server.inject({ method: 'POST', url: '/vote', payload: { submissionId: subId, voterId: 'v1', value: 1 } });
            expect(res.statusCode).toBe(400);
            const body = JSON.parse(res.payload);
            expect(body.error).toContain('already voted');
        });
    });
    describe('GET /results/:unit', () => {
        it('returns results/consensus', async () => {
            // Setup sub + vote for positive consensus
            const resSub = await server.inject({ method: 'POST', url: '/submit', payload: sampleSub });
            const bodySub = JSON.parse(resSub.payload);
            const subId = bodySub.submission.id;
            await server.inject({ method: 'POST', url: '/vote', payload: { submissionId: subId, voterId: 'v1', value: 1 } });
            await server.inject({ method: 'POST', url: '/vote', payload: { submissionId: subId, voterId: 'v2', value: 1 } });
            const res = await server.inject({ method: 'GET', url: '/results/PU001' });
            expect(res.statusCode).toBe(200);
            const body = JSON.parse(res.payload);
            expect(body.submissions).toHaveLength(1);
            expect(body.votes).toHaveLength(2);
            expect(body.consensusSubmission).not.toBeNull();
            expect(body.submissions[0].office).toBe('Governor');
        });
        it('returns 404 on invalid unit param', async () => {
            const res = await server.inject({ method: 'GET', url: '/results/' });
            expect(res.statusCode).toBe(404); // Fastify route mismatch
        });
    });
    describe('GET /chain + /validate', () => {
        it('returns full chain', async () => {
            await server.inject({ method: 'POST', url: '/submit', payload: sampleSub });
            const res = await server.inject({ method: 'GET', url: '/chain' });
            expect(res.statusCode).toBe(200);
            const body = JSON.parse(res.payload);
            expect(body.length).toBeGreaterThan(0);
        });
        it('validates chain', async () => {
            const res = await server.inject({ method: 'GET', url: '/validate' });
            expect(res.statusCode).toBe(200);
            const body = JSON.parse(res.payload);
            expect(body.valid).toBe(true);
        });
    });
    // Edge: errors, auto-upvote in API resp
    it('API handles auto-upvote response', async () => {
        await server.inject({ method: 'POST', url: '/submit', payload: { ...sampleSub, submitterId: 'uA' } });
        const res = await server.inject({ method: 'POST', url: '/submit', payload: { ...sampleSub, submitterId: 'uB' } });
        expect(res.statusCode).toBe(200);
        const body = JSON.parse(res.payload);
        expect(body.message).toContain('auto-upvoted');
    });
});
//# sourceMappingURL=index.test.js.map