"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BlockSchema = exports.VoteSchema = exports.SubmissionSchema = void 0;
const zod_1 = require("zod");
// Zod schemas for validation
exports.SubmissionSchema = zod_1.z.object({
    id: zod_1.z.string().uuid(),
    unitId: zod_1.z.string().min(1),
    data: zod_1.z.any(),
    timestamp: zod_1.z.number().positive(),
    signature: zod_1.z.string(),
    nonce: zod_1.z.number().nonnegative(),
    publicKey: zod_1.z.string(),
});
exports.VoteSchema = zod_1.z.object({
    id: zod_1.z.string().uuid(),
    submissionId: zod_1.z.string().uuid(),
    value: zod_1.z.number().min(-1).max(1), // -1,0,1 for conservative
    timestamp: zod_1.z.number().positive(),
    signature: zod_1.z.string(),
    nonce: zod_1.z.number().nonnegative(),
    publicKey: zod_1.z.string(),
});
exports.BlockSchema = zod_1.z.object({
    index: zod_1.z.number().nonnegative(),
    timestamp: zod_1.z.number().positive(),
    transactions: zod_1.z.array(zod_1.z.union([exports.SubmissionSchema, exports.VoteSchema])),
    previousHash: zod_1.z.string(),
    hash: zod_1.z.string(),
    nonce: zod_1.z.number().nonnegative(),
});
//# sourceMappingURL=types.js.map