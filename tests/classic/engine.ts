import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { UciEngine, type Port } from '../../client/src/classic/engine/uci';

/** The same engine build as in the browser, as a child process. */
export function openNodeEngine(): Promise<UciEngine> {
  const file = createRequire(import.meta.url).resolve('stockfish/bin/stockfish-19-lite-single.js');
  const child = spawn(process.execPath, [file], { stdio: ['pipe', 'pipe', 'ignore'] });
  const port: Port = { send: (l) => void child.stdin.write(`${l}\n`), onLine: null, onDeath: null, close: () => void child.kill() };
  let rest = '';
  child.stdout.on('data', (d: Buffer) => {
    const lines = (rest + String(d)).split('\n');
    rest = lines.pop()!;
    for (const l of lines) port.onLine?.(l.trim());
  });
  child.on('exit', () => port.onDeath?.('exit'));
  return UciEngine.open(port, { Hash: 32 }, 60_000);
}
