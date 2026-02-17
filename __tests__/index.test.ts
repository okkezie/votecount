import Fastify from 'fastify';
import fastifyApp from './index';  // exported app (conditional start)
import { Blockchain } from './blockchain/Blockchain';
import * as types from './types';

// API tests using Fastify inject on exported app (ensures exact prod error handling/400 paths for validation/auto/dupe; no network)
// Covers: all endpoints, success, errors, auto-upvote, new Submission fields
describe('API Endpoints', () => {
  let server: Fastify.FastifyInstance;

  beforeAll(async () => {
    server = fastifyApp;
    await server.ready();  // ready for inject; uses singleton blockchain + real routes/catches
  });

  beforeEach(() => {
    // Reset blockchain singleton state (internal; for isolation)
    // (chain cleared by setup; reload via new instance hack if needed)
    (server as any).blockchain = new Blockchain();  // if exposed, else rely setup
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
    let subId: string;

    beforeEach(async () => {
      const res = await server.inject({ method: 'POST', url: '/submit', payload: sampleSub });
      const body = JSON.parse(res.payload);
      subId = body.submission.id;
    });

    it('adds vote (201)', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/vote',
        payload: { submissionId: subId, voterId: 'voter1', value: 1 as const },
      });
      expect(res.statusCode).toBe(201);
      const body = JSON.parse(res.payload);
      expect(body.message).toContain('added');
    });

    it('returns 400 on invalid sub', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/vote',
        payload: { submissionId: 'fake', voterId: 'v1', value: 1 as const },
      });
      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.payload);
      expect(body.error).toContain('does not exist');
    });

    it('returns 400 on dupe vote', async () => {
      await server.inject({ method: 'POST', url: '/vote', payload: { submissionId: subId, voterId: 'v1', value: 1 as const } });
      const res = await server.inject({ method: 'POST', url: '/vote', payload: { submissionId: subId, voterId: 'v1', value: 1 as const } });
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
      await server.inject({ method: 'POST', url: '/vote', payload: { submissionId: subId, voterId: 'v1', value: 1 as const } });
      await server.inject({ method: 'POST', url: '/vote', payload: { submissionId: subId, voterId: 'v2', value: 1 as const } });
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
      expect(res.statusCode).toBe(404);  // Fastify route mismatch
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

