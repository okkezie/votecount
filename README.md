# VotingChain - Device-Local Blockchain Voting Aggregation with Offline, P2P Sync & SDK

Refactored optimal single implementation: combines best from main app (API validations, Zod, dupe/auto-upvote for submissions/votes, election Submission fields party/state/office, test structure) + v2 (SDK pattern, offline toggle/queues, chain syncing/merge resolution, P2P via libp2p, security keys).

- Use x-header-key (replaces voterId/submitterId) + x-nonce for auth/validations/dupe detection.
- Retains main validations/dupe/submission rules, v2 API endpoints/contract (/api/*), offline, sync, SDK.
- Fastify server, rich types, persist ./chain.json ./keys.json .

## Features
- Custom lightweight blockchain (SHA-256 PoW "000", merged logic).
- Offline mode/toggle, queuing, async mine.
- P2P sync + conservative merge (longest/TS, no data loss).
- Device ECDSA keys/sig/nonce via x-header-key , security.
- Submission/Vote with election details + security.
- Consensus: max net positive + verified (>=3).
- SDK + Fastify API , Zod val , tests.

Suitable for local, mobile (RN), embed.

## Setup & Run
```bash
# Install deps (if not done)
npm install

# Run in dev (with ts-node)
npm run dev

# Or build & run
npm run build
npm start
```

Server starts at http://localhost:3000. Blockchain auto-saves to `./chain.json`.

## Project Structure
```
src/
├── blockchain/
│   └── Blockchain.ts    # Core blockchain logic, mining, consensus
├── types/
│   └── index.ts         # Types, interfaces, Zod schemas
├── utils/
│   └── index.ts         # Crypto, hashing, persistence, genesis
└── index.ts             # Fastify server setup, endpoints
```

## API Endpoints
- `POST /submit` : Submit aggregated result → validated → tx → mine. **New**: own exact dupe → 400; other user's exact match → auto-upvote existing (no dupe sub).
- `POST /vote` : Vote (1 or -1) on a submission → tx → mine. **Validations**: submission must exist; one vote max per (voterId, submissionId).
- `GET /results/:unit` : Get subs, votes, consensus for pollingUnitId.
- `GET /chain` : Full blockchain.
- `GET /validate` : Chain validity check.

## Example Usage with curl

### 1. Submit a result (for polling unit "PU001")
**Note**: Submission structure updated: added `stateId`/`office`; `candidateVotes` → `partyVotes` (party instead of candidate) for party-based aggregation.

```bash
curl -X POST http://localhost:3000/submit \
  -H "Content-Type: application/json" \
  -d '{
    "stateId": "CA",
    "pollingUnitId": "PU001",
    "electionId": "ELEC2024",
    "office": "Governor",
    "partyVotes": [
      {"party": "Dem", "votes": 150},
      {"party": "Rep", "votes": 100}
    ],
    "totalVotes": 260,
    "invalidVotes": 10,
    "submitterId": "submitter1"
  }'
```
- **Normal (new unique)**: 201, `message: "Submission added..."`, `submission` + block.
- **Own dupe exact content**: 400 error (e.g. "submitter X already submitted identical data").
- **Other user's exact match**: 200, `message: "Duplicate... auto-upvoted..."`, `vote` + block (dedups chain).

### 2. Vote on a submission (use submission ID from above, e.g. "xxx")
```bash
curl -X POST http://localhost:3000/vote \
  -H "Content-Type: application/json" \
  -d '{
    "submissionId": "REPLACE_WITH_SUBMISSION_ID",
    "voterId": "voter1",
    "value": 1
  }'
```
**Notes**: 
- Dupe vote (same voterId + submissionId) or vote on non-existent submission → 400 error.
- Different voters OK (enables consensus).
- Example: use real ID from /submit.

### 3. Get results + consensus for unit
```bash
curl http://localhost:3000/results/PU001
```
Returns: submissions, votes, consensusSubmission (the one with max net >0 votes; null if none positive).

### 4. Get full chain
```bash
curl http://localhost:3000/chain | jq
```
(Shows blocks with index, hash starting "000", transactions.)

### 5. Validate chain
```bash
curl http://localhost:3000/validate
```
Returns: {"valid": true}

## Testing Notes
- Each submit/vote triggers mining (lightweight PoW ~quick for "000").
- New sub rules: own exact dupe → 400; other user's exact → auto-upvote (dedups, 200 vote resp).
- Vote rules: dupe voter/sub → 400; non-existent sub → 400.
- Exact match uses sorted content JSON (robust).
- Consensus simple majority by net votes (positive only); extendable.
- Run multiple curls to build chain; check ./chain.json.
- Zod + blockchain validations; errors return 400.
- For TS: `npm run dev`; errors handled gracefully.
- Custom blockchain ensures tamper-evident local aggregation.

## Development
- TypeScript with strict config.
- Modular for embeddability.
- Focus: correctness, simplicity, local-only.

## Testing
Comprehensive unit tests with Jest (covers all paths: utils, blockchain ops/dedup/auto-upvote/new fields, API endpoints/errors, edges).
```bash
npm test          # run + coverage
npm run test:watch  # watch mode
```
See src/*.test.ts for details (100% coverage target).

Run `npm run dev` and test endpoints. For production embed, use the built dist/.