#!/usr/bin/env bun
// aka-claude-tools:managed-hook — plugin guard server. Safe to delete.
/**
 * guard-server.ts — a resident process that runs the plugin's guard hooks (command-guard,
 * mcp-guard, post-guard) for guard-client.pl, so a hook call does not start bun and
 * load the guard and guard-core every time. It is only an accelerator: the client runs
 * `bun <guard>.ts` itself whenever it gets no complete answer from here.
 *
 * One server per hooks directory and HOME. It listens on a unix socket in
 * $HOME/.aka-claude-tools/run (owner-only directory, owner-only socket), never on a port, and
 * answers one request per connection:
 *
 *   request   CT-HOOK 1 <guard>\n D <hooks dir>\n H <home>\n P <length>\n <payload>
 *   response  OK <exit code> <stderr bytes> <stdout bytes>\n <stderr><stdout>
 *             FALLBACK\n          (not run here; the client runs the guard itself)
 *
 * Requests run one at a time, so nothing slow runs here: a call that gets as far as trufflehog
 * (an outbound command) gets FALLBACK, and the guard the client then runs looks up
 * and runs trufflehog with the caller's environment and prints guard-core's own lines. A request
 * for another hooks directory or HOME, a payload over the size limit, a full queue, a malformed
 * frame, or guard files changed on disk since this server loaded them get FALLBACK too; on the
 * last, the server also exits so the next call starts a fresh one. It exits after IDLE_MS without a request and, at the next idle moment, after MAX_AGE_MS.
 *
 * Usage (from guard-client.pl): bun guard-server.ts --daemonize <socket path>
 */
import { chmodSync, existsSync, mkdirSync, realpathSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'fs';
import { createConnection, createServer, type Socket } from 'net';
import { spawn } from 'child_process';
import { basename, dirname, join } from 'path';
import { fileURLToPath } from 'url';

export const MAX_PAYLOAD_BYTES = 1024 * 1024;
const IDLE_MS = 10 * 60_000;
const MAX_AGE_MS = 6 * 60 * 60_000;
const READ_TIMEOUT_MS = 2_000;
const MAX_QUEUED = 16;
const GUARDS = ['command-guard', 'mcp-guard', 'post-guard'] as const;
type Guard = (typeof GUARDS)[number];
type Result = { code: number; stderr: string; stdout?: string };

/** The directory holding the sockets: owner-only, under HOME. */
export function runDir(home: string): string {
  return join(home, '.aka-claude-tools', 'run');
}

/** FNV-1a (32-bit) over the bytes of `s`, as 8 hex digits; guard-client.pl computes the same. */
export function fnv1a32(s: string): string {
  let h = 0x811c9dc5;
  for (const b of Buffer.from(s, 'utf8')) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** The socket for the guards in `hooksDir`, as the client names it. */
export function socketPath(home: string, hooksDir: string): string {
  return join(runDir(home), `g-${fnv1a32(hooksDir)}.sock`);
}

export type Request = { guard: string; dir: string; home: string; payload: string };
export type Parsed = { kind: 'incomplete' } | { kind: 'invalid' } | { kind: 'request'; request: Request };

/** Parses what has arrived so far; `incomplete` means more bytes may complete it. */
export function parseRequest(data: Buffer): Parsed {
  let offset = 0;
  const line = (): string | null => {
    const end = data.indexOf(0x0a, offset);
    if (end === -1) return null;
    const s = data.toString('utf8', offset, end);
    offset = end + 1;
    return s;
  };
  const first = line();
  if (first === null) return data.length > 64 ? { kind: 'invalid' } : { kind: 'incomplete' };
  const m = /^CT-HOOK 1 ([a-z][a-z-]{0,40})$/.exec(first);
  if (!m) return { kind: 'invalid' };
  let dir: string | undefined;
  let home: string | undefined;
  for (;;) {
    const l = line();
    if (l === null) return data.length - offset > 64 * 1024 ? { kind: 'invalid' } : { kind: 'incomplete' };
    if (l.startsWith('D ')) dir = l.slice(2);
    else if (l.startsWith('H ')) home = l.slice(2);
    else if (l.startsWith('P ')) {
      const n = Number(l.slice(2));
      if (!/^\d+$/.test(l.slice(2)) || !Number.isSafeInteger(n) || n > MAX_PAYLOAD_BYTES) return { kind: 'invalid' };
      if (dir === undefined || home === undefined) return { kind: 'invalid' };
      if (data.length - offset < n) return { kind: 'incomplete' };
      if (data.length - offset > n) return { kind: 'invalid' };
      return { kind: 'request', request: { guard: m[1], dir, home, payload: data.toString('utf8', offset, offset + n) } };
    } else return { kind: 'invalid' };
  }
}

export function okResponse(r: Result): string {
  const stdout = r.stdout ?? '';
  return `OK ${r.code} ${Buffer.byteLength(r.stderr)} ${Buffer.byteLength(stdout)}\n${r.stderr}${stdout}`;
}
export const FALLBACK = 'FALLBACK\n';

const ownFile = fileURLToPath(import.meta.url);
const hooksDir = dirname(ownFile);

// What a guard call depends on that is loaded once: the guards, guard-core, the audit log
// writer, this server and its client. Any of them changing on disk retires the server.
const WATCHED = [...GUARDS.map((g) => `${g}.ts`), 'lib/guard-core.js', 'lib/audit.ts', 'guard-server.ts', 'guard-client.pl']
  .map((f) => join(hooksDir, f));
function signature(): string {
  return WATCHED.map((f) => {
    try { const s = statSync(f); return `${s.mtimeMs}:${s.size}:${s.ino}`; } catch { return '-'; }
  }).join('|');
}

// CT_TEXT_COMMANDS here is the one of the call that started this server, not of the call to answer. The
// client leaves a call with a here-document to the guard when its own environment has the setting.
const guardEnv = { ...process.env, CT_TEXT_COMMANDS: undefined };

/** Runs one guard in this process, as the script would for `payload` on stdin; null when the call
 * needs trufflehog, whatever the guard answered without it. */
async function runGuard(guard: Guard, payload: string): Promise<Result | null> {
  const mod = await import(join(hooksDir, `${guard}.ts`));
  let needsScan = false;
  const scanner = () => { needsScan = true; return 'clean' as const; };
  const r: Result = guard === 'command-guard' ? await mod.run(payload, guardEnv, scanner)
    : await mod.run(() => payload, scanner);
  return needsScan ? null : r;
}

function isLive(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createConnection(path);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => { s.destroy(); resolve(false); });
  });
}

async function serve(sock: string): Promise<void> {
  const home = process.env.HOME ?? '';
  const run = runDir(home);
  if (!home.startsWith('/') || dirname(sock) !== run || !/^g-[0-9a-f]{8}\.sock$/.test(basename(sock))) {
    throw new Error('unusable socket path');
  }
  const lock = sock.replace(/\.sock$/, '.starting');
  const pidFile = sock.replace(/\.sock$/, '.pid');
  const releaseLock = () => { try { rmdirSync(lock); } catch { /* not held */ } };
  process.umask(0o077);
  process.chdir('/');
  mkdirSync(run, { recursive: true, mode: 0o700 });
  const info = statSync(run);
  if (info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0) throw new Error('run directory is not owner-only');
  if (existsSync(sock)) {
    if (await isLive(sock)) { releaseLock(); return; }
    unlinkSync(sock);
  }

  // Load the guards and guard-core now, so the first call is already warm. The signature comes
  // first: a file replaced while they load retires this server at the first call.
  const loaded = signature();
  for (const g of GUARDS) { try { await import(join(hooksDir, `${g}.ts`)); } catch { /* the call falls back */ } }
  try { await import(join(hooksDir, 'lib/guard-core.js')); } catch { /* the guards report it per call */ }
  const ownDir = realpathSync(hooksDir);
  const dirOk = new Map<string, boolean>();
  const sameDir = (d: string): boolean => {
    let ok = dirOk.get(d);
    if (ok === undefined) {
      try { ok = realpathSync(d) === ownDir; } catch { ok = false; }
      if (dirOk.size < 64) dirOk.set(d, ok);
    }
    return ok;
  };

  const startedAt = Date.now();
  let queued = 0;
  let chain: Promise<void> = Promise.resolve();
  let stopping = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    try { unlinkSync(sock); } catch { /* gone */ }
    try { unlinkSync(pidFile); } catch { /* gone */ }
    server.close();
    setTimeout(() => process.exit(0), 200).unref();
  };
  const armIdle = () => {
    if (idle) clearTimeout(idle);
    idle = setTimeout(stop, IDLE_MS);
  };

  const onConnection = (socket: Socket) => {
    armIdle();
    const chunks: Buffer[] = [];
    let size = 0;
    let handled = false;
    const answer = (s: string) => { if (!socket.destroyed) socket.end(s); };
    socket.setTimeout(READ_TIMEOUT_MS, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.on('end', () => { if (!handled) { handled = true; answer(FALLBACK); } });
    socket.on('data', (chunk: Buffer) => {
      if (handled) return;
      chunks.push(chunk);
      size += chunk.length;
      if (size > MAX_PAYLOAD_BYTES + 70 * 1024) { handled = true; answer(FALLBACK); return; }
      const parsed = parseRequest(Buffer.concat(chunks));
      if (parsed.kind === 'incomplete') return;
      handled = true;
      socket.setTimeout(0);
      if (parsed.kind === 'invalid' || stopping) { answer(FALLBACK); return; }
      const req = parsed.request;
      if (signature() !== loaded) { answer(FALLBACK); stop(); return; }
      if (!(GUARDS as readonly string[]).includes(req.guard) || req.home !== home || !sameDir(req.dir) || queued >= MAX_QUEUED) {
        answer(FALLBACK);
        return;
      }
      queued += 1;
      chain = chain.then(async () => {
        try {
          const r = await runGuard(req.guard as Guard, req.payload);
          answer(r ? okResponse(r) : FALLBACK);
        } catch {
          answer(FALLBACK);
        } finally {
          queued -= 1;
          if (queued === 0 && Date.now() - startedAt > MAX_AGE_MS) stop();
        }
      });
    });
  };

  const server = createServer({ allowHalfOpen: true }, onConnection);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(sock, () => { server.removeListener('error', reject); resolve(); });
  });
  chmodSync(sock, 0o600);
  writeFileSync(pidFile, String(process.pid), { mode: 0o600 });
  releaseLock();
  server.on('error', stop);
  process.on('SIGTERM', stop);
  armIdle();
}

if (import.meta.main) {
  const sock = process.argv[process.argv.length - 1] ?? '';
  if (process.argv.includes('--daemonize')) {
    // Started from a hook: run in a session of its own, with no tie to the hook's output.
    spawn(process.execPath, [ownFile, sock], { detached: true, stdio: 'ignore' }).unref();
    process.exit(0);
  }
  const lock = sock.replace(/\.sock$/, '.starting');
  process.on('uncaughtException', () => { try { rmdirSync(lock); } catch { /* */ } process.exit(0); });
  try {
    await serve(sock);
  } catch {
    if (sock.endsWith('.sock')) { try { rmdirSync(lock); } catch { /* not held */ } }
    process.exit(0);
  }
}
