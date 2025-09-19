import express from 'express';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { Chess } from 'chess.js';
import StockfishEngine from './src/stockfishEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT ?? 3000;
const staticDir = path.join(__dirname, 'public');

const engine = new StockfishEngine({
  binaryPath: process.env.STOCKFISH_PATH || 'stockfish',
  debug: process.env.STOCKFISH_DEBUG === '1',
});

engine.on('error', (error) => {
  console.error('Stockfish engine error:', error.message);
});

engine.on('exit', ({ code, signal }) => {
  console.warn(`Stockfish exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`);
});

engine.ready
  .then(() => {
    console.log('Stockfish engine initialised');
  })
  .catch((error) => {
    console.error('Failed to initialise Stockfish:', error.message);
  });

app.use(express.json({ limit: '1mb' }));
app.use(express.static(staticDir));

app.post('/api/pgn/parse', (req, res) => {
  const { pgn } = req.body ?? {};
  if (typeof pgn !== 'string' || pgn.trim().length === 0) {
    res.status(400).json({ error: 'Provide a PGN string to parse.' });
    return;
  }

  try {
    const chess = new Chess();
    const loaded = chess.loadPgn(pgn, { sloppy: true });
    if (!loaded) {
      throw new Error('Unable to parse PGN string.');
    }

    const history = chess.history({ verbose: true });
    const uciMoves = history.map(({ from, to, promotion }) => `${from}${to}${promotion ?? ''}`);
    const sanMoves = history.map(({ san }) => san);
    const headers = chess.header();
    const response = {
      fen: chess.fen(),
      moves: uciMoves,
      san: sanMoves,
      headers,
    };
    if (headers.FEN && headers.SetUp === '1') {
      response.initialFen = headers.FEN;
    }

    res.json(response);
  } catch (error) {
    res.status(422).json({ error: error.message });
  }
});

app.get('/api/health', async (_req, res) => {
  try {
    await engine.ready;
    res.json({ status: 'ok' });
  } catch (error) {
    res.status(500).json({ status: 'error', message: error.message });
  }
});

app.post('/api/analyze', async (req, res) => {
  const { fen, moves, depth, movetime, skillLevel, multipv } = req.body ?? {};

  if (!fen && (!Array.isArray(moves) || moves.length === 0)) {
    res.status(400).json({ error: 'Provide a FEN string or a moves array.' });
    return;
  }

  try {
    const result = await engine.analyze({ fen, moves, depth, movetime, skillLevel, multipv });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const server = app.listen(port, () => {
  console.log(`webfish listening on http://localhost:${port}`);
});

const shutdown = async (signal) => {
  console.log(`Received ${signal}. Shutting down...`);
  server.close(() => {
    process.exit(0);
  });
  try {
    await engine.quit();
  } catch (error) {
    console.error('Error while shutting down Stockfish:', error.message);
  }
};

['SIGINT', 'SIGTERM'].forEach((signal) => {
  process.on(signal, () => void shutdown(signal));
});
