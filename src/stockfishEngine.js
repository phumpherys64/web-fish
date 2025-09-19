import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

/**
 * Thin wrapper around a Stockfish engine process that exposes a promise based API.
 */
export default class StockfishEngine extends EventEmitter {
  constructor({ binaryPath = 'stockfish', debug = false } = {}) {
    super();
    this.binaryPath = binaryPath;
    this.debug = debug;
    this.listeners = new Set();
    this.queue = Promise.resolve();
    try {
      this.process = spawn(this.binaryPath);
    } catch (error) {
      throw new Error(`Failed to start Stockfish binary at ${this.binaryPath}: ${error.message}`);
    }

    if (!this.process.stdin) {
      throw new Error('Stockfish process does not have a writable stdin stream');
    }

    this.process.stdin.setDefaultEncoding('utf-8');

    this.process.on('error', (error) => {
      for (const listener of this.listeners) {
        listener.reject?.(error);
      }
      this.listeners.clear();
      this.emit('error', error);
    });

    this.process.stdout.on('data', (chunk) => this.#handleStdout(chunk));
    this.process.stderr.on('data', (chunk) => this.#handleStderr(chunk));
    this.process.on('exit', (code, signal) => {
      for (const listener of this.listeners) {
        listener.reject?.(new Error('Stockfish process exited before completing command'));
      }
      this.listeners.clear();
      this.emit('exit', { code, signal });
    });

    this.ready = this.#initialize();
  }

  analyze(options = {}) {
    const exec = () => this.#analyzeInternal(options);
    const task = this.queue.then(exec, exec);
    this.queue = task.catch(() => {});
    return task;
  }

  async #analyzeInternal({
    fen,
    moves,
    depth = 15,
    movetime,
    skillLevel,
    multipv,
  } = {}) {
    if (!fen && (!Array.isArray(moves) || moves.length === 0)) {
      throw new Error('analyze requires either a FEN string or a moves array');
    }

    await this.ready;

    if (typeof skillLevel === 'number') {
      await this.#setOption('Skill Level', Math.max(0, Math.min(skillLevel, 20)));
    }

    if (typeof multipv === 'number' && multipv > 1) {
      await this.#setOption('MultiPV', Math.min(multipv, 5));
    }

    const commands = [];

    if (fen) {
      commands.push(`position fen ${fen}`);
    } else {
      commands.push(`position startpos moves ${moves.join(' ')}`);
    }

    const goParts = ['go'];
    if (typeof depth === 'number') {
      goParts.push(`depth ${depth}`);
    }
    if (typeof movetime === 'number') {
      goParts.push(`movetime ${movetime}`);
    }
    commands.push(goParts.join(' '));

    const output = await this.#sendAndWait(commands, /bestmove\s+(\S+)/, this.#computeTimeout({ depth, movetime }));
    const infoLines = output
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const lastLine = infoLines.reverse().find((line) => line.startsWith('bestmove'));

    const [, bestmove, ponder] = lastLine?.match(/bestmove\s+(\S+)(?:\s+ponder\s+(\S+))?/) || [];

    const pvLines = output
      .split('\n')
      .filter((line) => line.trim().startsWith('info'))
      .map((line) => this.#parseInfo(line));

    return {
      bestmove: bestmove || null,
      ponder: ponder || null,
      info: pvLines.filter(Boolean),
      raw: output,
    };
  }

  async quit() {
    if (this.process.exitCode === null) {
      this.process.stdin.write('quit\n');
      await this.#waitForExit();
    }
  }

  async #initialize() {
    await this.#sendAndWait(['uci'], /uciok/);
    await this.#waitReady();
    return true;
  }

  #handleStdout(chunk) {
    const data = chunk.toString();
    if (this.debug) {
      process.stdout.write(`[stockfish stdout] ${data}`);
    }

    for (const listener of [...this.listeners]) {
      listener.buffer += data;
      if (listener.matcher.test(listener.buffer)) {
        this.listeners.delete(listener);
        listener.resolve(listener.buffer);
      }
    }
  }

  #handleStderr(chunk) {
    const data = chunk.toString();
    if (this.debug) {
      process.stderr.write(`[stockfish stderr] ${data}`);
    }
  }

  async #setOption(name, value) {
    await this.ready;
    this.#send(`setoption name ${name} value ${value}`);
    await this.#waitReady();
  }

  async #waitReady() {
    return this.#sendAndWait(['isready'], /readyok/, 10000);
  }

  #computeTimeout({ depth, movetime }) {
    if (typeof movetime === 'number' && movetime > 0) {
      return Math.max(10000, movetime + 5000);
    }
    if (typeof depth === 'number' && depth > 20) {
      const extra = (depth - 20) * 2500;
      return Math.min(180000, 30000 + extra);
    }
    return 30000;
  }

  #send(commands) {
    const list = Array.isArray(commands) ? commands : [commands];
    for (const command of list) {
      this.process.stdin.write(`${command}\n`);
    }
  }

  #sendAndWait(commands, matcher, timeout = 30000) {
    return new Promise((resolve, reject) => {
      const listener = {
        matcher,
        buffer: '',
        resolve: (data) => {
          clearTimeout(timer);
          resolve(data);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };

      const timer = setTimeout(() => {
        this.listeners.delete(listener);
        listener.reject(new Error(`Timed out waiting for pattern ${matcher}`));
      }, timeout);

      this.listeners.add(listener);
      try {
        this.#send(commands);
      } catch (error) {
        this.listeners.delete(listener);
        listener.reject(error);
      }
    });
  }

  #waitForExit() {
    return new Promise((resolve) => {
      if (this.process.exitCode !== null) {
        resolve();
        return;
      }
      this.process.once('exit', () => resolve());
    });
  }

  #parseInfo(line) {
    const parts = line.split(' ');
    const result = { raw: line.trim() };
    for (let i = 1; i < parts.length; i += 1) {
      const key = parts[i];
      const value = parts[i + 1];
      switch (key) {
        case 'depth':
        case 'seldepth':
        case 'multipv':
        case 'time':
        case 'nodes':
        case 'nps':
          result[key] = Number(value);
          i += 1;
          break;
        case 'score':
          result.score = { type: parts[i + 1], value: Number(parts[i + 2]) };
          i += 2;
          break;
        case 'pv':
          result.pv = parts.slice(i + 1).join(' ');
          i = parts.length; // exit loop
          break;
        default:
          break;
      }
    }
    return result;
  }
}
