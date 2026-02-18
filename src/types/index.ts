import { z } from 'zod';

// Core entities
// Updated Submission:
// - Added stateId (for state-level tracking, e.g. "CA", "NY")
// - Added office (contested office, e.g. "President", "Governor", "Senate")
// - Renamed candidateVotes → partyVotes; "candidate" → "party" (for party-based voting aggregation)
export interface Submission {
  id: string;
  stateId: string;  // e.g. "CA" for California
  pollingUnitId: string;
  electionId: string;
  office: string;  // contested office/position
  partyVotes: { party: string; votes: number }[];  // renamed from candidateVotes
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
// Updated to require stateId + office, use partyVotes {party: ...} instead of candidateVotes
export const SubmissionSchema = z.object({
  stateId: z.string().min(1),  // required for state tracking
  pollingUnitId: z.string().min(1),
  electionId: z.string().min(1),
  office: z.string().min(1),  // e.g. "President", "Governor"
  partyVotes: z.array(z.object({  // renamed; party instead of candidate
    party: z.string().min(1),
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
