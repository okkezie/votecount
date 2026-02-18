# VotingChain - Device-Local Blockchain Voting Aggregation with Offline, P2P Sync & SDK

Refactored optimal single implementation: combines best from main app (API validations, Zod, dupe/auto-upvote for submissions/votes, election Submission fields party/state/office, test structure) + v2 (SDK pattern, offline toggle/queues, chain syncing/merge resolution, P2P via libp2p, security keys).

- Use x-device-key (replaces voterId/submitterId) + x-nonce for auth/validations/dupe detection.
- Retains main validations/dupe/submission rules, v2 API endpoints/contract (/api/*), offline, sync, SDK.
- Fastify server, rich types, persist ./chain.json ./keys.json .

## Features
- Custom lightweight blockchain (SHA-256 PoW "000", merged logic).
- Offline mode/toggle, queuing, async mine.
- P2P sync + conservative merge (longest/TS, no data loss).
- Device ECDSA keys/sig/nonce via x-device-key , security.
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
├── security.ts          # Device keys, sigs, nonce (x-device-key)
├── p2p.ts               # P2P sync/merge
├── voting-chain-sdk.ts  # SDK pattern (offline, events)
└── index.ts             # Fastify server setup, endpoints
__tests__/               # All tests moved here (index, blockchain, utils)
data/                    # chain.json, keys.json (persist)
```

## API Endpoints (v2 contract retained)
- `POST /api/submit` : Submit aggregated result (body: stateId/pollingUnitId/.../partyVotes; **no** submitterId) → validated (Zod/main rules) → tx/queue → mine. **New**: own exact dupe → 400; other match → auto-upvote. Use headers for id/dupe.
- `POST /api/vote` : Vote on submission (body: submissionId/value; **no** voterId) → validations (exist/dupe) → tx/queue.
- `GET /api/results/:unitId` : Subs/votes/consensus for pollingUnitId (merged Result).
- `GET /api/chain` : Full blockchain.
- `GET /api/validate` : Chain validity.
- Additional: /api/init , /api/sync , /api/set-online (offline/P2P) , /api/device-key .

Headers required for /submit|/vote: `x-device-key` (publicKey from /device-key ; replaces ids for validations/dupe detect), `x-nonce` (unique anti-replay).

## Example Usage with curl

First, init and get key:
```bash
curl -X POST http://localhost:3000/api/init
# Get normalized key for x-device-key
KEY=$(curl -s http://localhost:3000/api/device-key | jq -r .normalized)
echo "Use key: $KEY"
```

### 1. Submit a result (for polling unit "PU001")
**Note**: Body uses main election structure (stateId/office/partyVotes); ids dropped (use x-device-key); totals validated; own dupe=400 , other=auto-upvote (dedup).

```bash
curl -X POST http://localhost:3000/api/submit \
  -H "Content-Type: application/json" \
  -H "x-device-key: $KEY" \
  -H "x-nonce: $(date +%s%N)" \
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
    "invalidVotes": 10
  }'
```
- **Normal**: 200 , `{"status": "queued/submitted"}` (mined block internal).
- **Own dupe exact**: 400 (e.g. "...already submitted identical data" - retained).
- **Other match**: 200 (auto-upvote via key).

### 2. Vote on a submission (use ID from submit resp/chain)
```bash
curl -X POST http://localhost:3000/api/vote \
  -H "Content-Type: application/json" \
  -H "x-device-key: $KEY" \
  -H "x-nonce: $(date +%s%N)" \
  -d '{
    "submissionId": "REPLACE_WITH_SUBMISSION_ID",
    "value": 1
  }'
```
**Notes**: 
- Dupe vote (same key + submissionId) or non-existent sub → 400 (retained main vals).
- Different keys OK for consensus.
- Use real ID e.g. from chain or results.

### 3. Get results/consensus
```bash
curl http://localhost:3000/api/results/PU001
```
Returns: submissions (with net/verified), votes, consensusSubmission (max net>0), netScore, aggregatedResult.

### 4. Get full chain
```bash
curl http://localhost:3000/api/chain | jq
```

### 5. Sync/offline/validate examples
```bash
curl -X POST http://localhost:3000/api/set-online -H "Content-Type: application/json" -d '{"online": false}'  # toggle offline
curl -X POST http://localhost:3000/api/sync -H "Content-Type: application/json" -d '{"peers": ["/ip4/..."]}'  # P2P
curl http://localhost:3000/api/validate
```

Headers case-tolerant (X-Header-Key OK); use normalized key to avoid PEM mismatch. 

## Testing Notes
- Triggers mining/PoW ; offline queues when set false , catch-up on online.
- Dupes/validations by x-device-key ; full coverage in tests.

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