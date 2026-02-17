import { z } from 'zod';

// Core entities
export interface Submission {
  id: string;
  pollingUnitId: string;
  electionId: string;
  candidateVotes: { candidate: string; votes: number }[];
  totalVotes: number;
  invalidVotes: number;
  submitterId: string;
  submittedAt: string;
}

export interface Vote {
  id: string;
  submissionId: string;
  voterId: string;
  value: 1 | -1;
  votedAt: string;
}

// Transaction types for blockchain (union)
export type Transaction = 
  | { type: 'submission'; data: Submission }
  | { type: 'vote'; data: Vote };

// Blockchain block as specified
export interface Block {
  index: number;
  timestamp: string;
  transactions: Transaction[];
  previousHash: string;
  nonce: number;
  hash: string;
}

// For API responses etc.
export interface ConsensusResult {
  submissions: Submission[];
  votes: Vote[];
  // submission with most net positive votes (null if no submission has net > 0)
  consensusSubmission: Submission | null;
}

// Zod schemas for validation
export const SubmissionSchema = z.object({
  pollingUnitId: z.string().min(1),
  electionId: z.string().min(1),
  candidateVotes: z.array(z.object({
    candidate: z.string().min(1),
    votes: z.number().int().nonnegative(),
  })),
  totalVotes: z.number().int().nonnegative(),
  invalidVotes: z.number().int().nonnegative(),
  submitterId: z.string().min(1),
});

export const VoteSchema = z.object({
  submissionId: z.string().min(1),
  voterId: z.string().min(1),
  value: z.union([z.literal(1), z.literal(-1)]),
});

export const PollingUnitIdSchema = z.string().min(1);
