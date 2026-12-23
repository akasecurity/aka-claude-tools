// Runs a hook the way Claude Code does: its stdin is a socketpair, not a shell pipe. On Linux a
// socket cannot be opened through /dev/stdin (ENXIO), so a hook that reads that path gets nothing.
// The input goes out in two writes with a gap, so a hook that takes only what is there also fails.
// usage: bun hook-stdin-socket.mjs <input-json> <command> [args…]   (output and exit code pass through)
import { spawn } from 'node:child_process';
const [input, cmd, ...args] = process.argv.slice(2);
const child = spawn(cmd, args, { stdio: ['pipe', 'inherit', 'inherit'] });
child.stdin.on('error', () => {}); // a hook may exit without reading
const half = Math.floor(input.length / 2);
child.stdin.write(input.slice(0, half));
setTimeout(() => child.stdin.end(input.slice(half)), 150);
child.on('close', (code) => process.exit(code ?? 1));
