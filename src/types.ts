import { z } from 'zod';

// Core types for the voting blockchain

export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

export interface Submission {
  id: string;
  unitId: string; // grouping key for results
  data: any; // the voting result/submission data
  timestamp: number;
  signature: string;
  nonce: number;
  publicKey: string;
}

export interface Vote {
  id: string;
  submissionId: string;
  value: number; // e.g., +1 approve, -1 reject
  timestamp: number;
  signature: string;
  nonce: number;
  publicKey: string;
}

export type Transaction = Submission | Vote;

export interface Block {
  index: number;
  timestamp: number;
  transactions: Transaction[];
  previousHash: string;
  hash: string;
  nonce: number;
}

export interface ChainData {
  chain: Block[];
  pendingSubmissions: Submission[];
  pendingVotes: Vote[];
  nonceCounter: number; // for duplicate prevention
}

export interface ResultSummary {
  submissions: (Submission & { netScore?: number; verified?: boolean })[];
  votes: Vote[];
  verified: boolean;
  netScore: number;
  aggregatedResult: any; // e.g., majority or summed data from verified entries
}

// Zod schemas for validation
export const SubmissionSchema = z.object({
  id: z.string().uuid(),
  unitId: z.string().min(1),
  data: z.any(),
  timestamp: z.number().positive(),
  signature: z.string(),
  nonce: z.number().nonnegative(),
  publicKey: z.string(),
});

export const VoteSchema = z.object({
  id: z.string().uuid(),
  submissionId: z.string().uuid(),
  value: z.number().min(-1).max(1), // -1,0,1 for conservative
  timestamp: z.number().positive(),
  signature: z.string(),
  nonce: z.number().nonnegative(),
  publicKey: z.string(),
});

export const BlockSchema = z.object({
  index: z.number().nonnegative(),
  timestamp: z.number().positive(),
  transactions: z.array(z.union([SubmissionSchema, VoteSchema])),
  previousHash: z.string(),
  hash: z.string(),
  nonce: z.number().nonnegative(),
});

// Event types
export type VotingEvent = 'newBlock' | 'syncComplete' | 'error' | 'queueProcessed';

export interface VotingChainEvents {
  on(event: VotingEvent, listener: (...args: any[]) => void): void;
  emit(event: VotingEvent, ...args: any[]): void;
}
