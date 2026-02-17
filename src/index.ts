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
fastify.post<{ Body: Omit<Submission, 'id' | 'submittedAt'> }>('/submit', async (request, reply) => {
  try {
    // Zod validation
    const validated = SubmissionSchema.parse(request.body);
    const block = blockchain.createSubmission(validated);
    // transactions[0] always exists by design (one tx/block); ! for TS
    const submission = block.transactions[0]!.data;
    // Narrow to ensure it's submission type (simple runtime ok for minimal)
    return reply.code(201).send({ 
      message: 'Submission added to blockchain', 
      block,
      submission // the created submission
    });
  } catch (error) {
    // Zod errors and custom are Error instances; unknown handled by casting for simplicity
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

// Start server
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

start();
