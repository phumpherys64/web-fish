const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const PIECE_GLYPHS = {
  p: '♟',
  r: '♜',
  n: '♞',
  b: '♝',
  q: '♛',
  k: '♚',
  P: '♙',
  R: '♖',
  N: '♘',
  B: '♗',
  Q: '♕',
  K: '♔',
};

const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const boardEl = document.getElementById('board');
const fenInput = document.getElementById('fen');
const movesInput = document.getElementById('moves');
const depthInput = document.getElementById('depth');
const movetimeInput = document.getElementById('movetime');
const skillInput = document.getElementById('skill');
const multipvInput = document.getElementById('multipv');
const form = document.getElementById('analysis-form');
const loadStartBtn = document.getElementById('load-start');
const pgnInput = document.getElementById('pgn');
const loadPgnBtn = document.getElementById('load-pgn');
const statusEl = document.getElementById('status');
const resultsEl = document.getElementById('analysis-results');

const squares = [];

function buildBoard() {
  for (let rank = 8; rank >= 1; rank -= 1) {
    for (let fileIdx = 0; fileIdx < files.length; fileIdx += 1) {
      const square = document.createElement('div');
      square.className = `square ${((rank + fileIdx) % 2 === 0) ? 'light' : 'dark'}`;
      square.dataset.square = `${files[fileIdx]}${rank}`;
      boardEl.appendChild(square);
      squares.push(square);
    }
  }
}

function parseFenBoard(fen) {
  if (!fen || typeof fen !== 'string') {
    throw new Error('FEN must be a non-empty string');
  }
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 1) {
    throw new Error('Invalid FEN');
  }
  const placement = parts[0];
  const rows = placement.split('/');
  if (rows.length !== 8) {
    throw new Error('FEN must specify 8 ranks');
  }

  const board = [];
  rows.forEach((row) => {
    const squaresInRow = [];
    for (const char of row) {
      if (/[1-8]/.test(char)) {
        const count = Number(char);
        for (let i = 0; i < count; i += 1) {
          squaresInRow.push(null);
        }
      } else if (/[prnbqkPRNBQK]/.test(char)) {
        squaresInRow.push(char);
      } else {
        throw new Error(`Invalid FEN character: ${char}`);
      }
    }
    if (squaresInRow.length !== 8) {
      throw new Error('Each FEN rank must have 8 squares');
    }
    board.push(squaresInRow);
  });
  return board;
}

function clearHighlights() {
  squares.forEach((sq) => sq.classList.remove('highlight'));
}

function renderBoardFromFen(fen) {
  const board = parseFenBoard(fen);
  let idx = 0;
  for (let rank = 0; rank < 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const square = squares[idx];
      const piece = board[rank][file];
      square.textContent = piece ? (PIECE_GLYPHS[piece] || piece) : '';
      idx += 1;
    }
  }
  clearHighlights();
}

function setStatus(message, type = 'info') {
  statusEl.className = '';
  statusEl.classList.add(`status-${type}`);
  statusEl.textContent = message;
}

function formatScore(score) {
  if (!score) {
    return 'Score: n/a';
  }
  if (score.type === 'mate') {
    return `Mate in ${score.value}`;
  }
  const value = (score.value / 100).toFixed(2);
  return `${value} (cp)`;
}

function formatInfoLine(line, index) {
  const container = document.createElement('div');
  container.className = 'analysis-line';

  const title = document.createElement('strong');
  const label = line.multipv ? `Line ${line.multipv}` : `Line ${index + 1}`;
  title.textContent = `${label} – ${formatScore(line.score)}`;
  container.appendChild(title);

  const metaParts = [];
  if (line.depth) metaParts.push(`Depth ${line.depth}`);
  if (line.time) metaParts.push(`${(line.time / 1000).toFixed(2)}s`);
  if (line.nodes) metaParts.push(`${Number(line.nodes).toLocaleString()} nodes`);
  if (metaParts.length > 0) {
    const meta = document.createElement('div');
    meta.textContent = metaParts.join(' · ');
    container.appendChild(meta);
  }

  if (line.pv) {
    const pv = document.createElement('div');
    pv.textContent = `PV: ${line.pv}`;
    container.appendChild(pv);
  }

  return container;
}

function highlightBestMove(move) {
  clearHighlights();
  if (!move || move.length < 4) {
    return;
  }
  const from = move.slice(0, 2);
  const to = move.slice(2, 4);
  squares.forEach((square) => {
    if (square.dataset.square === from || square.dataset.square === to) {
      square.classList.add('highlight');
    }
  });
}

async function loadPgn() {
  const pgn = pgnInput.value.trim();
  if (!pgn) {
    setStatus('Paste a PGN to load.', 'error');
    return;
  }

  setStatus('Parsing PGN...', 'info');

  try {
    const response = await fetch('/api/pgn/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pgn }),
    });

    if (!response.ok) {
      const errorPayload = await response.json().catch(() => ({}));
      throw new Error(errorPayload.error || 'Failed to parse PGN.');
    }

    const payload = await response.json();
    const { fen, moves, headers } = payload;

    if (fen) {
      fenInput.value = fen;
      renderBoardFromFen(fen);
    }

    if (Array.isArray(moves) && moves.length > 0) {
      movesInput.value = moves.join(' ');
    } else {
      movesInput.value = '';
    }

    resultsEl.innerHTML = '';

    const players = [];
    if (headers?.White) players.push(headers.White);
    if (headers?.Black) players.push(headers.Black);
    if (players.length === 2) {
      setStatus(`Loaded PGN: ${players[0]} vs ${players[1]}.`, 'success');
    } else {
      setStatus('PGN parsed. Final position ready for analysis.', 'success');
    }
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

async function analysePosition(event) {
  event.preventDefault();
  const fenValue = fenInput.value.trim();
  const payload = {};

  if (fenValue) {
    try {
      renderBoardFromFen(fenValue);
      payload.fen = fenValue;
    } catch (error) {
      setStatus(error.message, 'error');
      return;
    }
  } else {
    renderBoardFromFen(START_FEN);
  }

  const movesValue = movesInput.value.trim();
  if (movesValue.length > 0) {
    payload.moves = movesValue.split(/\s+/);
  }

  if (!payload.fen && !payload.moves) {
    payload.fen = START_FEN;
  }

  const depth = Number(depthInput.value);
  if (Number.isFinite(depth) && depth > 0) {
    payload.depth = depth;
  }

  const movetime = Number(movetimeInput.value);
  if (Number.isFinite(movetime) && movetime > 0) {
    payload.movetime = movetime;
  }

  const skill = Number(skillInput.value);
  if (Number.isFinite(skill)) {
    payload.skillLevel = Math.max(0, Math.min(skill, 20));
  }

  const multipv = Number(multipvInput.value);
  if (Number.isFinite(multipv) && multipv > 0) {
    payload.multipv = Math.max(1, Math.min(multipv, 5));
  }

  setStatus('Analysing...', 'info');
  resultsEl.innerHTML = '';

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorPayload = await response.json().catch(() => ({}));
      throw new Error(errorPayload.error || `Request failed with status ${response.status}`);
    }

    const result = await response.json();
    if (!result.bestmove) {
      setStatus('Engine did not return a move.', 'error');
      return;
    }

    setStatus(`Best move: ${result.bestmove}${result.ponder ? ` · Ponder: ${result.ponder}` : ''}`, 'success');
    highlightBestMove(result.bestmove);

    if (Array.isArray(result.info) && result.info.length > 0) {
      result.info.forEach((line, index) => {
        resultsEl.appendChild(formatInfoLine(line, index));
      });
    } else if (result.raw) {
      const raw = document.createElement('pre');
      raw.textContent = result.raw;
      resultsEl.appendChild(raw);
    }
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

function handleFenInput() {
  const fen = fenInput.value.trim();
  if (!fen) {
    setStatus('FEN cleared. Provide moves or load a position.', 'info');
    renderBoardFromFen(START_FEN);
    return;
  }

  try {
    renderBoardFromFen(fen);
    setStatus('FEN preview updated.', 'info');
  } catch (error) {
    setStatus(error.message, 'error');
  }
}

function init() {
  buildBoard();
  fenInput.value = START_FEN;
  renderBoardFromFen(START_FEN);
  setStatus('Ready to analyse – adjust the FEN or add moves.', 'info');

  fenInput.addEventListener('input', handleFenInput);

  loadPgnBtn.addEventListener('click', loadPgn);

  loadStartBtn.addEventListener('click', () => {
    fenInput.value = START_FEN;
    renderBoardFromFen(START_FEN);
    setStatus('Loaded starting position.', 'success');
  });

  form.addEventListener('submit', analysePosition);
}

init();
