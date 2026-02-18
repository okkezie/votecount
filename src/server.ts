import express from 'express';
import { VotingChainSDK } from './voting-chain-sdk';
import { ResultSummary } from './types';

// REST endpoints for testing (maintained as per original minimal backend assumption)
// e.g., POST /api/submit, /api/vote, GET /api/results/:unitId, GET /api/chain
// SDK handles blockchain logic

const app = express();
const PORT = process.env.PORT || 3000;
app.use(express.json());

const sdk = new VotingChainSDK();

app.post('/api/init', async (req, res) => {
  await sdk.init();
  res.json({ status: 'initialized' });
});

app.post('/api/submit', async (req, res) => {
  try {
    const { data, unitId } = req.body;
    await sdk.submitResult(data, unitId);
    res.json({ status: 'queued/submitted' });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/vote', async (req, res) => {
  try {
    const { submissionId, value } = req.body;
    await sdk.voteOnSubmission(submissionId, value);
    res.json({ status: 'vote queued' });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.get('/api/results/:unitId', (req, res) => {
  const { unitId } = req.params;
  const results: ResultSummary = sdk.getResults(unitId);
  res.json(results);
});

app.get('/api/chain', (req, res) => {
  // Expose via chain internal for test
  // Note: sdk doesn't expose directly, hack for test or add method
  res.json({ note: 'Use sync or local JSON for full chain' });
});

app.post('/api/sync', async (req, res) => {
  try {
    const { peers } = req.body; // array of multiaddrs
    await sdk.syncWithPeers(peers);
    res.json({ status: 'sync complete' });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/set-online', (req, res) => {
  const { online } = req.body;
  sdk.setOnline(online);
  res.json({ online });
});

app.listen(PORT, async () => {
  await sdk.init();
  console.log(`REST server running on http://localhost:${PORT}`);
  // Start P2P too
  // sdk.syncWithPeers(); // manual
});

// For testing: also export sdk
export { sdk };
