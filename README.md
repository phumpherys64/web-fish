# Webfish

Webfish is a small Node.js/Express application that wraps a local Stockfish binary and exposes a browser interface for analysing chess positions.

## Prerequisites

- Node.js 18 or newer.
- A Stockfish engine available on your system path (e.g. `stockfish`) or its location provided via `STOCKFISH_PATH`.

## Getting started

```bash
npm install
npm start
```

By default the server listens on <http://localhost:3000>. The UI lets you:

- Load or paste a FEN string and preview the board immediately.
- Paste a PGN to convert it into UCI moves and automatically jump to the final position.
- Provide optional UCI move sequences (starting from the initial position when no FEN is supplied).
- Configure depth, move time, skill level, and number of lines (MultiPV) before requesting an analysis.
- Inspect the returned best move, ponder move, and principal variation details.

## Configuration

Environment variables recognised by the server:

- `STOCKFISH_PATH` – absolute path to the Stockfish binary if it is not on your `PATH`.
- `STOCKFISH_DEBUG=1` – enable streaming the engine's stdout/stderr to the server console for troubleshooting.
- `PORT` – change the HTTP port (defaults to `3000`).

## Development notes

- The Stockfish process is long-lived. It is terminated gracefully when the Node.js process receives `SIGINT` or `SIGTERM`.
- Requests are serialised so multiple analyses do not corrupt the engine's command stream.
- The frontend uses Unicode chess glyphs; if your system does not render them, replacing `PIECE_GLYPHS` in `public/app.js` with ASCII characters is an easy fallback.

## Troubleshooting

- If you see `Failed to initialise Stockfish`, double-check that the binary path is correct and executable.
- When analysing custom move lists, ensure you provide legal UCI moves. Illegal moves will cause the engine to return an error.
