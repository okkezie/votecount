import { z } from 'zod';

// Merged types: retain best from main (detailed election Submission with stateId/office/partyVotes, validations) + v2 (security, offline, P2P)
// - Use publicKey (from x-device-key) in place of submitterId/voterId for identity, dups, validations
// - Submission: flattened election fields (main) + v2 security fields (sig, nonce, timestamp)
// - Vote similar; value allows -1/0/1 from v2
// - Block/ChainData for v2 offline/queues/sync; txns direct (not wrapped)
// - Consensus merge: main's consensusSubmission + v2's verified/net/agg
// - Schemas for API body: election fields only (no ids/keys; headers provide), Zod validation retained+enhanced
// - unitId alias: pollingUnitId for compatibility

// Security & Device
export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

// Core entities - combined
export interface Submission {
  id: string;
  // Main's election fields retained for rich validations/submission contract
  stateId: string;  // e.g. "CA"
  pollingUnitId: string;  // maps to v2 unitId for grouping/results
  electionId: string;
  office: string;  // e.g. "Governor"
  partyVotes: { party: string; votes: number }[];  // party-based from main
  totalVotes: number;
  invalidVotes: number;
  // v2 timestamp + security (replaces submitterId)
  timestamp: number;
  submittedAt: string;  // ISO from main for compat
  publicKey: string;  // from x-device-key
  signature: string;
  nonce: number;
}

export interface Vote {
  id: string;
  submissionId: string;
  // v2 value range + security (replaces voterId)
  value: number;  // -1/0/1 from v2, compat main 1/-1
  timestamp: number;
  votedAt: string;  // ISO from main
  publicKey: string;  // from x-device-key
  signature: string;
  nonce: number;
}

export type Transaction = Submission | Vote;  // direct from v2 (simpler)

export interface Block {
  index: number;
  timestamp: number;  // number from v2 for compat PoW/validate
  transactions: Transaction[];  // direct txns (v2 style; no wrapper)
  previousHash: string;
  hash: string;
  nonce: number;
}

// For offline mode, queues from v2
export interface ChainData {
  chain: Block[];
  pendingSubmissions: Submission[];
  pendingVotes: Vote[];
  nonceCounter: number;  // anti-dupe
}

// Merged response: main consensus + v2 verified/agg
export interface ConsensusResult {
  submissions: (Submission & { netScore?: number; verified?: boolean })[];
  votes: Vote[];
  // From main: max net positive consensus sub (null if <=0)
  consensusSubmission: Submission | null;
  // From v2
  verified: boolean;  // overall or per-sub net>=3
  netScore: number;
  aggregatedResult: any;  // e.g. summed verified partyVotes
}

// Zod schemas for validation
// API body schemas (from main, no id/key fields - headers provide publicKey/nonce for dups/validations)
export const SubmissionBodySchema = z.object({
  // Retain main's detailed election validation (stateId, office, partyVotes, totals check in logic)
  stateId: z.string().min(1),
  pollingUnitId: z.string().min(1),
  electionId: z.string().min(1),
  office: z.string().min(1),
  partyVotes: z.array(z.object({
    party: z.string().min(1),
    votes: z.number().int().nonnegative(),
  })),
  totalVotes: z.number().int().nonnegative(),
  invalidVotes: z.number().int().nonnegative(),
  // submitterId dropped; use header x-device-key
});

export const VoteBodySchema = z.object({
  submissionId: z.string().min(1),  // uuid
  value: z.number().min(-1).max(1),  // v2 range + main
  // voterId dropped; header provides
});

export const PollingUnitIdSchema = z.string().min(1);  // main/v2 unitId compat

// v2 schemas for internal (full with sig etc, used in blockchain validate)
export const SubmissionSchema = z.object({
  id: z.string().min(1),  // uuid
  stateId: z.string().min(1),
  pollingUnitId: z.string().min(1),
  electionId: z.string().min(1),
  office: z.string().min(1),
  partyVotes: z.array(z.object({ party: z.string().min(1), votes: z.number().int().nonnegative() })),
  totalVotes: z.number().int().nonnegative(),
  invalidVotes: z.number().int().nonnegative(),
  timestamp: z.number().positive(),
  submittedAt: z.string(),
  publicKey: z.string(),
  signature: z.string(),
  nonce: z.number().nonnegative(),
});

export const VoteSchema = z.object({
  id: z.string().min(1),
  submissionId: z.string().min(1),
  value: z.number().min(-1).max(1),
  timestamp: z.number().positive(),
  votedAt: z.string(),
  publicKey: z.string(),
  signature: z.string(),
  nonce: z.number().nonnegative(),
});

export const BlockSchema = z.object({
  index: z.number().nonnegative(),
  timestamp: z.number().positive(),
  transactions: z.array(z.union([SubmissionSchema, VoteSchema])),
  previousHash: z.string(),
  hash: z.string(),
  nonce: z.number().nonnegative(),
});

// Events for SDK
export type VotingEvent = 'newBlock' | 'chainUpdated' | 'syncComplete' | 'error' | 'queueProcessed';

export interface VotingChainEvents {
  on(event: VotingEvent, listener: (...args: any[]) => void): void;
  emit(event: VotingEvent, ...args: any[]): void;
}
