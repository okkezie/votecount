"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Blockchain = void 0;
const utils_1 = require("../utils");
// Simple custom blockchain for local voting results aggregation
class Blockchain {
    constructor() {
        this.chain = (0, utils_1.loadChain)();
        // Ensure chain is valid on load; if not, reset to genesis (simple)
        if (!(0, utils_1.isChainValid)(this.chain)) {
            console.warn('Invalid chain detected, resetting to genesis block.');
            this.chain = [this.createGenesisBlock()];
            (0, utils_1.saveChain)(this.chain);
        }
    }
    // Create genesis block (internal)
    createGenesisBlock() {
        const genesis = {
            index: 0,
            timestamp: (0, utils_1.getTimestamp)(),
            transactions: [],
            previousHash: '0',
            nonce: 0,
        };
        return { ...genesis, hash: (0, utils_1.calculateHash)(genesis) };
    }
    // Get the latest block (always exists due to genesis)
    getLatestBlock() {
        // Non-null assertion safe: chain always has >=1 block (genesis)
        return this.chain[this.chain.length - 1];
    }
    // Add a transaction (submission or vote), then mine & append block
    // Note: blocks can have single tx for simplicity; in real, could batch
    addTransaction(transaction) {
        const previousBlock = this.getLatestBlock();
        const newBlockData = {
            index: previousBlock.index + 1,
            timestamp: (0, utils_1.getTimestamp)(),
            transactions: [transaction], // keep simple: one tx per block
            previousHash: previousBlock.hash,
            nonce: 0,
        };
        const minedBlock = (0, utils_1.mineBlock)(newBlockData);
        this.chain.push(minedBlock);
        (0, utils_1.saveChain)(this.chain); // persist on change
        return minedBlock;
    }
    // Create and add a submission transaction
    // Updated per requirements + Submission structure:
    // - Now supports stateId + office, partyVotes[] (party instead of candidate)
    // 1. Prevent same submitterId from submitting exact same content multiple times (dupe error).
    // 2. If another user already submitted exact same content, auto-upvote (value=1) that sub
    //    (using submitterId as voterId) instead of adding dupe sub. Else add new.
    // Exact match: stateId + pollingUnitId + electionId + office + partyVotes (sorted) + totals/invalid.
    // Throws on own dupe or validation fail; returns vote/sub block otherwise.
    // Integrates with existing vote preventions (e.g. no dupe vote).
    createSubmission(submissionData) {
        // Split: content for matching, keep submitterId
        // (TS Omit aligns with updated Submission interface incl. stateId/office/partyVotes)
        const { submitterId, ...contentData } = submissionData;
        // Basic content validation (totals match; uses partyVotes)
        const calculatedTotal = contentData.partyVotes.reduce((sum, pv) => sum + pv.votes, 0) + contentData.invalidVotes;
        if (calculatedTotal !== contentData.totalVotes) {
            throw new Error('Submission validation failed: totalVotes mismatch');
        }
        // Check for exact match by *any* user (updated canonical includes stateId/office/partyVotes)
        const existing = this.findMatchingSubmission(contentData);
        if (existing) {
            if (existing.submitterId === submitterId) {
                // #1: dupe by same submitter
                throw new Error(`Submission validation failed: submitter ${submitterId} already submitted identical data`);
            }
            else {
                // #2: other user match → auto-upvote as this submitter (voterId=submitterId, value=1)
                // This avoids dupe sub in chain, boosts consensus for shared result
                console.log(`Auto-upvoting existing submission ${existing.id} by submitter ${submitterId}`);
                return this.createVote({
                    submissionId: existing.id,
                    voterId: submitterId,
                    value: 1,
                });
            }
        }
        // No match: create new submission as before
        const submission = {
            ...submissionData,
            id: (0, utils_1.generateId)(),
            submittedAt: (0, utils_1.getTimestamp)(),
        };
        const transaction = { type: 'submission', data: submission };
        return this.addTransaction(transaction);
    }
    // Create and add a vote transaction
    // Includes validations:
    // - Submission must exist (prevent votes on invalid/non-existent IDs)
    // - Voter can only vote once per submission (prevent dupes by (voterId, submissionId))
    // Throws before mining to keep chain clean/valid
    createVote(voteData) {
        // Check submission exists
        if (!this.hasSubmission(voteData.submissionId)) {
            throw new Error(`Vote validation failed: submission ${voteData.submissionId} does not exist`);
        }
        // Check no prior vote from this voter on the sub
        if (this.hasVoteFromVoter(voteData.voterId, voteData.submissionId)) {
            throw new Error(`Vote validation failed: voter ${voteData.voterId} already voted on submission ${voteData.submissionId}`);
        }
        const vote = {
            ...voteData,
            id: (0, utils_1.generateId)(),
            votedAt: (0, utils_1.getTimestamp)(),
        };
        const transaction = { type: 'vote', data: vote };
        return this.addTransaction(transaction);
    }
    // Get full chain
    getChain() {
        return this.chain;
    }
    // Helper: check if submission exists in chain (by ID, for vote validation)
    // Traverses blocks/txs (simple & efficient for local-only chain)
    hasSubmission(submissionId) {
        for (const block of this.chain) {
            for (const tx of block.transactions) {
                // Type guard narrows to Submission
                if (tx.type === 'submission' && tx.data.id === submissionId) {
                    return true;
                }
            }
        }
        return false;
    }
    // Helper: check if voter already voted on a submission (prevents dupes)
    // Enforces: one vote per (voterId, submissionId) pair
    hasVoteFromVoter(voterId, submissionId) {
        for (const block of this.chain) {
            for (const tx of block.transactions) {
                // Type guard narrows to Vote
                if (tx.type === 'vote' &&
                    tx.data.voterId === voterId &&
                    tx.data.submissionId === submissionId) {
                    return true;
                }
            }
        }
        return false;
    }
    // Helper: find existing submission with *exact same content* (for dedup/auto-upvote)
    // Compares: stateId, pollingUnitId, electionId, office, partyVotes (sorted), totals/invalid
    // Ignores id/submittedAt/submitterId. Returns match or null.
    // Updated for new Submission fields (stateId/office + partyVotes/party).
    // Used in createSubmission to prevent dupes and trigger auto-upvote if other user matched.
    findMatchingSubmission(
    // Omit updated to match new Submission (exclude id/submittedAt/submitterId)
    submissionData) {
        // Canonical JSON with sorted partyVotes (robust to array order)
        const sortedParties = [...submissionData.partyVotes].sort((a, b) => a.party.localeCompare(b.party));
        const canonical = JSON.stringify({
            stateId: submissionData.stateId,
            pollingUnitId: submissionData.pollingUnitId,
            electionId: submissionData.electionId,
            office: submissionData.office,
            partyVotes: sortedParties,
            totalVotes: submissionData.totalVotes,
            invalidVotes: submissionData.invalidVotes,
        });
        for (const block of this.chain) {
            for (const tx of block.transactions) {
                // Type guard narrows to Submission
                if (tx.type === 'submission') {
                    const sub = tx.data;
                    const subSorted = [...sub.partyVotes].sort((a, b) => a.party.localeCompare(b.party));
                    const subCanonical = JSON.stringify({
                        stateId: sub.stateId,
                        pollingUnitId: sub.pollingUnitId,
                        electionId: sub.electionId,
                        office: sub.office,
                        partyVotes: subSorted,
                        totalVotes: sub.totalVotes,
                        invalidVotes: sub.invalidVotes,
                    });
                    if (subCanonical === canonical) {
                        return sub;
                    }
                }
            }
        }
        return null;
    }
    // Get submissions and votes for a pollingUnitId + simple consensus
    // Consensus: submission with highest net votes (1 - (-1)) for that unit
    // Note: collect all relevant transactions by traversing blocks (efficient for local small chain)
    getResultsForUnit(pollingUnitId) {
        const submissions = [];
        const votes = [];
        // First pass: collect all submissions for the unit (type guard narrows tx.data to Submission)
        for (const block of this.chain) {
            for (const tx of block.transactions) {
                if (tx.type === 'submission' && tx.data.pollingUnitId === pollingUnitId) {
                    submissions.push(tx.data);
                }
            }
        }
        // Second pass: collect votes that reference any known submission (type guard for Vote)
        // This ensures order independence
        const submissionIds = new Set(submissions.map(s => s.id));
        for (const block of this.chain) {
            for (const tx of block.transactions) {
                if (tx.type === 'vote' && submissionIds.has(tx.data.submissionId)) {
                    votes.push(tx.data);
                }
            }
        }
        // Compute net votes per submission (sum of +1/-1)
        const netVotes = new Map();
        for (const vote of votes) {
            const current = netVotes.get(vote.submissionId) || 0;
            netVotes.set(vote.submissionId, current + vote.value);
        }
        // Find submission with *most net positive votes* (highest net > 0)
        // - If max net <= 0 (no votes, ties at 0, or net-negative), return null (no consensus)
        // - On ties for same max net, prefer most recent submission (by submittedAt)
        // This ensures e.g. no-vote sub (net=0) ignored if another has net=3
        // Init maxNet=0 per suggestion to focus on positive consensus
        let consensusSubmission = null;
        let maxNet = 0;
        for (const sub of submissions) {
            const net = netVotes.get(sub.id) || 0;
            // Update if strictly higher net, or equal net but more recent sub
            if (net > maxNet ||
                (net === maxNet && net > 0 && sub.submittedAt > (consensusSubmission?.submittedAt ?? ''))) {
                maxNet = net;
                consensusSubmission = sub;
            }
        }
        // If no positive net found, consensus remains null
        return { submissions, votes, consensusSubmission };
    }
    // Validate chain integrity
    validateChain() {
        return (0, utils_1.isChainValid)(this.chain);
    }
    // For tests: reset chain to genesis (clears state between tests)
    // (singleton in API; ensures isolation without restart)
    reset() {
        this.chain = [this.createGenesisBlock()];
        (0, utils_1.saveChain)(this.chain);
    }
}
exports.Blockchain = Blockchain;
//# sourceMappingURL=Blockchain.js.map