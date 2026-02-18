"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BlockSchema = exports.VoteSchema = exports.SubmissionSchema = exports.PollingUnitIdSchema = exports.VoteBodySchema = exports.SubmissionBodySchema = void 0;
const zod_1 = require("zod");
// Zod schemas for validation
// API body schemas (from main, no id/key fields - headers provide publicKey/nonce for dups/validations)
exports.SubmissionBodySchema = zod_1.z.object({
    // Retain main's detailed election validation (stateId, office, partyVotes, totals check in logic)
    stateId: zod_1.z.string().min(1),
    pollingUnitId: zod_1.z.string().min(1),
    electionId: zod_1.z.string().min(1),
    office: zod_1.z.string().min(1),
    partyVotes: zod_1.z.array(zod_1.z.object({
        party: zod_1.z.string().min(1),
        votes: zod_1.z.number().int().nonnegative(),
    })),
    totalVotes: zod_1.z.number().int().nonnegative(),
    invalidVotes: zod_1.z.number().int().nonnegative(),
    // submitterId dropped; use header x-header-key
});
exports.VoteBodySchema = zod_1.z.object({
    submissionId: zod_1.z.string().min(1), // uuid
    value: zod_1.z.number().min(-1).max(1), // v2 range + main
    // voterId dropped; header provides
});
exports.PollingUnitIdSchema = zod_1.z.string().min(1); // main/v2 unitId compat
// v2 schemas for internal (full with sig etc, used in blockchain validate)
exports.SubmissionSchema = zod_1.z.object({
    id: zod_1.z.string().min(1), // uuid
    stateId: zod_1.z.string().min(1),
    pollingUnitId: zod_1.z.string().min(1),
    electionId: zod_1.z.string().min(1),
    office: zod_1.z.string().min(1),
    partyVotes: zod_1.z.array(zod_1.z.object({ party: zod_1.z.string().min(1), votes: zod_1.z.number().int().nonnegative() })),
    totalVotes: zod_1.z.number().int().nonnegative(),
    invalidVotes: zod_1.z.number().int().nonnegative(),
    timestamp: zod_1.z.number().positive(),
    submittedAt: zod_1.z.string(),
    publicKey: zod_1.z.string(),
    signature: zod_1.z.string(),
    nonce: zod_1.z.number().nonnegative(),
});
exports.VoteSchema = zod_1.z.object({
    id: zod_1.z.string().min(1),
    submissionId: zod_1.z.string().min(1),
    value: zod_1.z.number().min(-1).max(1),
    timestamp: zod_1.z.number().positive(),
    votedAt: zod_1.z.string(),
    publicKey: zod_1.z.string(),
    signature: zod_1.z.string(),
    nonce: zod_1.z.number().nonnegative(),
});
exports.BlockSchema = zod_1.z.object({
    index: zod_1.z.number().nonnegative(),
    timestamp: zod_1.z.number().positive(),
    transactions: zod_1.z.array(zod_1.z.union([exports.SubmissionSchema, exports.VoteSchema])),
    previousHash: zod_1.z.string(),
    hash: zod_1.z.string(),
    nonce: zod_1.z.number().nonnegative(),
});
//# sourceMappingURL=index.js.map