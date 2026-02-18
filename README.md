# VotingChainSDK - Device-Local Blockchain Voting Aggregation with Offline & P2P Sync

Enhanced minimal custom blockchain backend to a device-local version supporting offline queuing and P2P sync via libp2p. Keeps lightweight PoW (SHA-256 hash starts with "000"), persists in local JSON files (`data/chain.json`, `data/keys.json`).

## Required npm Packages

**Core (Node.js/TypeScript):**
```
npm install libp2p @libp2p/tcp @libp2p/mplex @libp2p/noise @libp2p/mdns zod express
```
- `libp2p` & modules: P2P networking, discovery, streams.
- `zod`: Validation.
- `express`: REST for testing.

**Dev Dependencies:**
```
npm install --save-dev typescript @types/node @types/express ts-node
```

**For React Native/Mobile Optimization (add to RN project):**
```
npm i libp2p @libp2p/webrtc @libp2p/mplex @libp2p/noise zod react-native-get-random-values react-native-fs
npm i -D @babel/plugin-transform-private-methods
```
- Use `@libp2p/webrtc` for RN P2P (device only, NAT-friendly; no TCP in recent RN).
- Polyfills: `react-native-get-random-values` for crypto, `react-native-fs` for JSON persist (override in SDK).
- Babel for private fields/ES2022.

See RN setup below.

## Setup Instructions

1. Clone/setup:
   ```
   npm install  # installs core deps
   mkdir -p data  # for chain.json, keys.json
   npm run build  # now compiles TS cleanly to dist/
   ```

2. Run REST server (for testing endpoints):
   ```
   npm start  # or npm run dev for ts-node (transpile-only)
   ```
   - Server: http://localhost:3000
   - Test e.g. (REST API restored to original payloads; only submitterId/voterId dropped - inferred from device key/auth token):
     - **New: Required headers for auth/security**: `x-device-key` (publicKey), `x-nonce` (unique; prevents dupes/replay). Validated by SDK/KeyManager.
     ```
     curl -X POST http://localhost:3000/api/init
     # Original submit payload + headers (election results; unitId inferred from pollingUnitId, submitterId auto-dropped)
     curl -X POST http://localhost:3000/api/submit \
       -H "Content-Type: application/json" \
       -H "x-device-key: $(cat data/keys.json | jq -r '.keyPair.publicKey' | head -c 100)" \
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
         "invalidVotes": 10,
         "submitterId": "submitter1"  # dropped; uses device key
       }'
     # Original vote payload + headers (voterId dropped)
     curl -X POST http://localhost:3000/api/vote \
       -H "Content-Type: application/json" \
       -H "x-device-key: $(cat data/keys.json | jq -r '.keyPair.publicKey' | head -c 100)" \
       -H "x-nonce: $(date +%s%N)" \
       -d '{
         "submissionId": "1b901e9c-6a43-4318-8b78-d11fbf6585e7",
         "voterId": "voter4",  # dropped; uses device key from auth
         "value": 1
       }'
     curl http://localhost:3000/api/results/PU001
     ```
   - P2P: get multiaddr from logs/SDK, sync e.g. via /api/sync with peer addrs.
   - getResults(unitId): use pollingUnitId (e.g., PU001) for consensus view.
   - Device keys/nonce: auto-generated/persisted; headers enforce for API calls (see security.ts).

3. Build/Run: Data persists locally, supports offline (queues mined async when online).

4. Clean: `rm -rf data dist` to reset.

## VotingChainSDK Usage

Modular, clean class for mobile:

```ts
import VotingChainSDK from './dist/voting-chain-sdk';  // or src in dev

const sdk = new VotingChainSDK();
await sdk.init();

// Event listeners
sdk.on('newBlock', (block) => console.log('New block:', block));
sdk.on('syncComplete', (data) => console.log('Synced:', data));
sdk.on('error', (err) => console.error('Error:', err));

// Core methods
await sdk.submitResult({ score: 42 }, 'unit-123');  // queues offline if set
await sdk.voteOnSubmission('sub-id-uuid', 1);  // value -1/0/1
const results = sdk.getResults('unit-123');  // {submissions, votes, verified (net>=3), netScore, aggResult}
await sdk.syncWithPeers(['/ip4/peer-ip/tcp/xxxx']);  // P2P merge longest/ conservative
sdk.setOnline(true);  // process queues
```

## React Native Usage Example

Optimized for RN (offline-first, P2P on device):

1. In RN project (Expo/bare): follow deps above, add to `package.json`.

2. Polyfills & Babel (critical for libp2p/crypto):
   - `babel.config.js`:
     ```js
     module.exports = {
       presets: ['module:metro-react-native-babel-preset'],
       plugins: [
         ['@babel/plugin-transform-private-methods', { loose: true }],
         // resolver for node modules if needed
       ],
     };
     ```
   - In `index.js` (entry):
     ```js
     import 'react-native-get-random-values';  // before libp2p/crypto
     // Optional: global polyfills
     import { TextEncoder, TextDecoder } from 'text-encoding'; // if needed
     global.TextEncoder = TextEncoder;
     // ...
     import { AppRegistry } from 'react-native';
     import App from './App';
     AppRegistry.registerComponent('YourApp', () => App);
     ```

3. For persistence in RN: extend SDK or override (e.g., use react-native-fs in utils.ts):
   ```ts
   // Example in RN component
   import VotingChainSDK from 'voting-chain-sdk';  // after npm link or publish
   import RNFS from 'react-native-fs';

   // Custom persist if needed: monkey patch utils load/save for RNFS.DocumentDirectoryPath + '/chain.json'

   const sdk = new VotingChainSDK();
   await sdk.init();
   sdk.setOnline(false);  // offline mode: queue locally
   await sdk.submitResult({ candidate: 'Alice' }, 'election');
   await sdk.voteOnSubmission(subId, 1);
   sdk.setOnline(true);  // async mine
   // P2P on device (WebRTC)
   await sdk.syncWithPeers(['webrtc multiaddr']);  // e.g., from peer discovery
   const results = sdk.getResults('election');  // consensus: net >=3 verified
   sdk.on('newBlock', block => console.log('Block mined:', block));
   ```

4. Run on device (WebRTC needs physical; sim may fail). Test sync between devices.

## Features Summary
- **Offline**: Queues subs/votes, async PoW mine.
- **P2P**: libp2p sync, longest chain (tie ts), conflict resolve (union txns, no loss).
- **Security**: Device ECDSA keys, sigs, nonce anti-dup.
- **Consensus**: Net vote score/sub >=3 verified; agg verified results.
- **Persist**: Local JSON; Zod validate.
- **REST**: For test/export.
- **Events**: newBlock, syncComplete, error.

Extend as needed (e.g., full mdns auto-discover, RNFS persist override). Built with TypeScript for mobile frameworks like React Native.

MIT License.