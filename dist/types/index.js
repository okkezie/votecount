"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PollingUnitIdSchema = exports.VoteSchema = exports.SubmissionSchema = void 0;
const zod_1 = require("zod");
// Zod schemas for validation
// Updated to require stateId + office, use partyVotes {party: ...} instead of candidateVotes
exports.SubmissionSchema = zod_1.z.object({
    stateId: zod_1.z.string().min(1), // required for state tracking
    pollingUnitId: zod_1.z.string().min(1),
    electionId: zod_1.z.string().min(1),
    office: zod_1.z.string().min(1), // e.g. "President", "Governor"
    partyVotes: zod_1.z.array(zod_1.z.object({
        party: zod_1.z.string().min(1),
        votes: zod_1.z.number().int().nonnegative(),
    })),
    totalVotes: zod_1.z.number().int().nonnegative(),
    invalidVotes: zod_1.z.number().int().nonnegative(),
    submitterId: zod_1.z.string().min(1),
});
exports.VoteSchema = zod_1.z.object({
    submissionId: zod_1.z.string().min(1),
    voterId: zod_1.z.string().min(1),
    value: zod_1.z.union([zod_1.z.literal(1), zod_1.z.literal(-1)]),
});
exports.PollingUnitIdSchema = zod_1.z.string().min(1);
//# sourceMappingURL=index.js.map