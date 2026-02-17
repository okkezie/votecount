import Fastify from 'fastify';
import { Blockchain } from './blockchain/Blockchain';
import { 
  SubmissionSchema, 
  VoteSchema, 
  PollingUnitIdSchema,
  Submission,
  Vote,
  ConsensusResult 
} from './types';

// Initialize Fastify with logging
const fastify = Fastify({ logger: true });

// Singleton blockchain instance (local, in-memory with file persist)
const blockchain = new Blockchain();

// Basic error handler
// Note: in Fastify v4+, error param is unknown; use type guard for strict TS
fastify.setErrorHandler((error, request, reply) => {
  fastify.log.error(error);
  const errorMessage = error instanceof Error ? error.message : 'Unknown error';
  reply.status(500).send({ error: errorMessage });
});

// POST /submit - create submission (validated, add to blockchain)
// Enhanced:
// - Zod + totals check (updated schema: requires stateId/office, partyVotes/party)
// - Dedup: own dupe exact sub → 400 error
// - If other user has exact same → auto-upvote it (as voterId=submitterId, value=1) instead of dupe sub
// Response adapts: 'submission' for new, or 'vote' + msg for auto-upvote case
// Errors (incl. vote dupe from auto-upvote) return 400
// Aligns with updated Submission (stateId, office, partyVotes)
fastify.post<{ Body: Omit<Submission, 'id' | 'submittedAt'> }>('/submit', async (request, reply) => {
  try {
    // Zod validation (basic schema)
    const validated = SubmissionSchema.parse(request.body);
    const block = blockchain.createSubmission(validated);

    // transactions[0] always exists (one tx/block); runtime check for sub vs auto-upvote vote
    const tx = block.transactions[0]!;
    if (tx.type === 'submission') {
      // New sub added
      return reply.code(201).send({ 
        message: 'Submission added to blockchain', 
        block,
        submission: tx.data // the created submission
      });
    } else {
      // Auto-upvote case (transaction is a vote)
      return reply.code(200).send({ 
        message: 'Duplicate submission by another user detected; auto-upvoted existing', 
        block,
        vote: tx.data, // the auto-upvote
        existingSubmissionId: (tx.data as any).submissionId
      });
    }
  } catch (error) {
    // Zod, dupe-own-sub, or auto-upvote-vote errors → 400
    // (e.g. if submitter already voted on the matched sub)
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return reply.code(400).send({ error: errorMessage });
  }
});

// POST /vote - add vote on submission (validated, add to blockchain)
// Now includes blockchain-level checks (via createVote):
// - Submission must exist
// - One vote max per (voterId, submissionId) pair
// Errors (Zod or validation) return 400
fastify.post<{ Body: Omit<Vote, 'id' | 'votedAt'> }>('/vote', async (request, reply) => {
  try {
    // Zod validation (basic schema)
    const validated = VoteSchema.parse(request.body);
    const block = blockchain.createVote(validated);
    // transactions[0] always exists by design (one tx/block); ! for TS
    const vote = block.transactions[0]!.data;
    // Narrow to ensure it's vote type (simple runtime ok for minimal)
    return reply.code(201).send({ 
      message: 'Vote added to blockchain', 
      block,
      vote
    });
  } catch (error) {
    // Zod errors and custom are Error instances; unknown handled by casting for simplicity
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return reply.code(400).send({ error: errorMessage });
  }
});

// GET /results/:unit - get submissions, votes, consensus for pollingUnitId
fastify.get<{ Params: { unit: string } }>('/results/:unit', async (request, reply) => {
  try {
    // Validate param
    const unit = PollingUnitIdSchema.parse(request.params.unit);
    const results: ConsensusResult = blockchain.getResultsForUnit(unit);
    return reply.send(results);
  } catch (error) {
    // Zod parse errors are Error; handle unknown for strict TS
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return reply.code(400).send({ error: errorMessage });
  }
});

// GET /chain - full blockchain
fastify.get('/chain', async (request, reply) => {
  return reply.send(blockchain.getChain());
});

// GET /validate - chain integrity check
fastify.get('/validate', async (request, reply) => {
  const valid = blockchain.validateChain();
  return reply.send({ valid });
});

// Start server (only if run directly, e.g. not imported in tests)
const start = async () => {
  try {
    await fastify.listen({ port: 3000, host: '0.0.0.0' });
    console.log('Server listening on http://localhost:3000');
    console.log('Blockchain stored in ./chain.json');
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

// Export app for tests (inject) + conditional run
// Export blockchain singleton for test reset
export default fastify;
export { blockchain };

if (require.main === module) {
  start();
}
