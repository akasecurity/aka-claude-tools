#!/usr/bin/env bun
// aka-claude-tools:managed-hook — installer-owned; auto-removed on upgrade if renamed/retired. Safe to delete.
/**
 * leak-guard.ts — PreToolUse hook for the WEB-egress tools (WebSearch / WebFetch /
 * SearXNG MCP). The WEB egress guard (bun is a hard dependency of this addition; see
 * install.sh). It scans WEB tool inputs ONLY — Bash egress is command-guard.ts's surface
 * (one PreToolUse process per tool surface). It blocks a web query/url/prompt whose
 * CONTENT carries a secret, via:
 *   - DENY Tier 1: a detected secret (trufflehog, run local / --no-verification so the
 *     candidate never leaves the box). Degrades to the regex tiers if trufflehog absent.
 *   - DENY Tier 2: a match against your opt-in org markers (CT_EGRESS_PATTERNS). The
 *     pattern is read from the install-COMPILED sidecar lib/org-egress.json — this hook
 *     NEVER sources the user's shell config (a bun process can't safely evaluate arbitrary
 *     shell). install.sh compiles + validates the pattern; here we only consume validated
 *     JSON. Both guards consume the same sidecar, so they can't drift.
 *   - DENY Tier 3: a shared credential key-SHAPE (from lib/secret-patterns.json — one
 *     source of truth, also read by command-guard for Bash egress).
 *
 * It reads DIFFERENT tool_input fields than command-guard: the WebSearch `query`, the
 * WebFetch `url`/`prompt`, and the SearXNG MCP fields (searxng_web_search → .query,
 * web_url_read → .url) — all extracted as the same {query,url,prompt} join below. The
 * SearXNG surface is scanned because secure-deep-research routes SENSITIVE topics through
 * self-hosted SearXNG precisely for privacy, so that egress must be scanned too; admitted
 * unconditionally (a no-op when no SearXNG server is configured).
 *
 * This file is a thin adapter: the tier logic lives in the vendored guard-core library
 * (lib/guard-core.js, evaluateWebQuery). The adapter owns I/O: it reads the hook JSON,
 * loads lib/secret-patterns.json and the org sidecar, asks guard-core whether ai-tc covers
 * this tool in this profile (if so the scan is skipped for that tool; WebSearch is not an
 * ai-tc tool and is always scanned), and maps the core's rule and notice codes to this
 * kit's messages.
 *
 * Protocol: deny → exit 2 (Claude Code blocks); allow → exit 0.
 *
 * FAIL STATES (mirroring the prior bash version's decisions exactly):
 *   - guard-core missing, unloadable, incompatible (missing exports), throwing or returning
 *     a malformed decision → FAIL CLOSED: every web query is blocked, loudly.
 *   - A block decision always exits 2, even for a rule this adapter has no message for.
 *   - ai-tc detection throws → scan (the safe direction).
 *   - Shared patterns file missing/corrupt → FAIL CLOSED (block the web query loudly),
 *     since we cannot run the credential scan we exist to run.
 *   - Org sidecar missing / unparseable / malformed / bad-regex → org tier INACTIVE
 *     (it is opt-in); a bad config is a loud WARNING, never a silent skip or a crash.
 *   - Config drifted from the compiled sidecar → advisory STALE warning, never blocks.
 *   - Reading stdin fails → FAIL CLOSED: the request was never seen, so it is blocked, loudly.
 *   - Unparseable stdin → fail open, but LOUDLY (stderr). (The old bash version's one fail-open
 *     was a missing jq; under bun the equivalent is an unparseable hook input.) Empty stdin →
 *     allow, silently.
 * Requires: bun.
 */
import { readFileSync } from 'fs';
import { createHash } from 'crypto';
import { dirname, isAbsolute, join } from 'path';
import { homedir } from 'os';
import { fileURLToPath } from 'url';
import type { OrgTier, RuleId } from './lib/guard-core.js';

interface HookInput { tool_name?: string; tool_input?: Record<string, unknown> | string; cwd?: unknown }
type Say = (line: string) => void;

const CORE_MISSING_MSG = 'egress blocked (leak-guard): the guard-core library is missing, unreadable or incompatible, so the egress scan can\'t run — blocking this query as a precaution. Reinstall to restore config/hooks/lib/guard-core.js.';

// Messages are the kit's public contract; tests/golden pins them. Keys are guard-core RuleIds.
// leak-guard only ever sees the web tiers; the structural rules are Bash-only and never
// returned by evaluateWebQuery, but the map stays total so an unexpected one still reads well.
const BLOCK_MSG: Record<RuleId, string> = {
  'patterns-unavailable': 'egress blocked (leak-guard): secret-patterns.json is missing or unreadable, so the egress scan can\'t run — blocking this query as a precaution. Restore config/hooks/lib/secret-patterns.json or reinstall.',
  'secret-detected': 'egress blocked (leak-guard): query contains a detected secret (trufflehog). Reference it via an environment variable instead of pasting the literal value.',
  'org-marker': 'egress blocked (leak-guard): query matches an internal identifier from aka-claude-tools.config (hostname, IP, path, or username). Describe it generically instead.',
  'credential-shape': 'egress blocked (leak-guard): query contains a token or key value.',
  'pipe-to-shell': 'egress blocked (leak-guard): query was rejected by a structural rule (pipe-to-shell).',
  'startup-write': 'egress blocked (leak-guard): query was rejected by a structural rule (startup-write).',
  'search-exec': 'egress blocked (leak-guard): query was rejected by a structural rule (search-exec).',
  // Not reachable via evaluateWebQuery either (MCP-only rules from guard-core 0.3.0's
  // evaluateMcpInput); kept here so the map stays total. mcp-guard owns
  // these surfaces.
  'mcp-server-denied': 'egress blocked (leak-guard): query was rejected by an MCP server policy (mcp-server-denied).',
  'mcp-server-not-allowed': 'egress blocked (leak-guard): query was rejected by an MCP server policy (mcp-server-not-allowed).',
  'mcp-input-unscannable': 'egress blocked (leak-guard): query was rejected as an unscannable MCP input (mcp-input-unscannable).',
};
const NOTICE_MSG: Record<string, string> = {
  'scanner-unavailable': 'warn (leak-guard): trufflehog is not installed or could not finish the scan — secret detection degraded to regex tiers (org markers + shared key shapes).',
  'org-stale': 'warn (leak-guard): aka-claude-tools.config changed since install but its org-egress patterns were not recompiled — the org-marker tier is using STALE patterns. Re-run ./install.sh to recompile. (Web egress is still scanned with the last-compiled patterns.)',
  'org-pattern-invalid': 'warn (leak-guard): the compiled org-marker pattern isn\'t a valid regex — org-marker tier skipped (not silently allowed). Re-run ./install.sh.',
};

// WEB-egress tools this guard acts on. Anything else passes through (exit 0). WebSearch /
// WebFetch are exact; the SearXNG MCP tools are matched by the mcp__searxng__ prefix —
// mirrors the bash version's `case` (WebSearch|WebFetch) ;; mcp__searxng__*) ;; gate.
function isWebEgressTool(tool: string): boolean {
  return tool === 'WebSearch' || tool === 'WebFetch' || tool.startsWith('mcp__searxng__');
}

function loadPatternsRaw(): unknown {
  try { return JSON.parse(readFileSync(new URL('./lib/secret-patterns.json', import.meta.url), 'utf-8')); }
  catch { return null; }
}

// Org-marker tier (opt-in). Reads the install-COMPILED sidecar — never sources the user's
// shell config. FAIL-SOFT on every error (missing / unparseable / malformed / bad-regex →
// org tier inactive), NEVER throws. `stale` is computed independently of whether a pattern
// is set, so a user who ADDS CT_EGRESS_PATTERNS after install (sidecar pattern still empty)
// still gets the "re-run install" nudge. `patternError` reproduces the bash version's
// distinct "compiled pattern isn't a valid regex" warning (its grep exit > 1 branch).
function loadOrgTier(): OrgTier {
  try {
    const sc = JSON.parse(readFileSync(new URL('./lib/org-egress.json', import.meta.url), 'utf-8')) as
      { pattern?: string; sourceHash?: string };
    let stale = false;
    if (sc.sourceHash) {
      try {
        // Hash the RAW config FILE BYTES — the same byte domain install.sh hashes (NOT the
        // shell-expanded value), so quoting-identical edits don't false-drift. sha256 hex is
        // implementation-independent, so this equals install.sh's portable sha256.
        const cfg = readFileSync(new URL('../aka-claude-tools.config', import.meta.url));
        stale = createHash('sha256').update(cfg).digest('hex') !== sc.sourceHash;
      } catch { /* config gone/unreadable → can't compare; treat as not-stale */ }
    }
    let pattern: RegExp | null = null;
    let patternError = false;
    if (sc.pattern) {
      try { pattern = new RegExp(sc.pattern); } catch { pattern = null; patternError = true; }
    }
    return { pattern, stale, patternError };
  } catch {
    return { pattern: null, stale: false, patternError: false };
  }
}

// The session's project directory, from the hook input's `cwd`. Only an absolute path is
// passed on: a project's .claude/settings(.local).json can switch ai-tc off for itself.
function projectOpt(input: { cwd?: unknown }): { projectDir?: string } {
  return typeof input.cwd === 'string' && isAbsolute(input.cwd) ? { projectDir: input.cwd } : {};
}

// The profile this hook belongs to: ai-tc only counts if its hooks run there too. Derived
// from this file's own location only, never from the environment, so a session's env
// cannot point ai-tc detection (or the audit log) at another directory:
//   <profile>/hooks/<file>                                              -> [<profile>]
//   <profile>/plugins/cache/<marketplace>/<name>/<version>/hooks/<file> -> [<profile>]
// Any other location yields no root, which detectAitc reads as "ai-tc absent", so every
// scan runs.
function profileRoots(): string[] {
  const hooksDir = dirname(fileURLToPath(import.meta.url));
  const cached = /^(\/.+)\/plugins\/cache\/[^/]+\/[^/]+\/[^/]+\/hooks$/.exec(hooksDir);
  if (cached) return [cached[1]];
  if (hooksDir.endsWith('/hooks') && !hooksDir.includes('/plugins/')) return [dirname(hooksDir)];
  return [];
}

// True when THIS FILE is running from a Claude Code plugin install path
// (…/plugins/cache/<marketplace>/<name>/<version>/hooks/…). profileRoots() maps such a
// copy to the profile holding that plugin cache, and that profile may ALSO have the full
// kit installed (a real .aka-claude-tools-meta) whose own hooks log every decision; a
// plugin copy logging too would double-log. Audit logging is disabled outright for a
// plugin install, never left to depend on whether its profile happens to carry a meta file.
function isPluginInstall(): boolean {
  return dirname(fileURLToPath(import.meta.url)).includes('/plugins/');
}

// guard-core missing, unreadable, incompatible, throwing or malformed: fail closed.
function coreUnavailable(say: Say): never {
  say(CORE_MISSING_MSG);
  exit(2);
}

async function main(read: () => string, say: Say): Promise<never> {
  let input: HookInput;
  let raw: string;
  try { raw = read(); } catch {
    say('egress blocked (leak-guard): the guard could not read its input, so this request was not checked. If this keeps happening, turn the guard off: disable the plugin in /plugin, or re-run the installer without leak-guard.');
    exit(2);
  }
  try {
    input = raw.trim() ? JSON.parse(raw) : (null as unknown as HookInput);
  } catch {
    // Fail open, but loudly. (The bash version's only fail-open was a missing jq; under
    // bun the equivalent is an unparseable hook input.)
    say('warn (leak-guard): could not parse hook input — egress scan SKIPPED this call. If this recurs, the hook may be misconfigured.');
    exit(0);
  }
  if (!raw.trim()) exit(0);

  // Deliberately no null-guard on the parsed value: a JSON `null` body throws here and
  // is surfaced by the top-level catch, as before.
  const tool = typeof input.tool_name === 'string' ? input.tool_name : '';
  // Web egress tools only — Bash (and everything else) is not this hook's surface.
  if (!isWebEgressTool(tool)) exit(0);

  // Scan the same fields the bash version joined: query, url, prompt (drop nulls, space-join).
  const ti = (typeof input.tool_input === 'object' && input.tool_input !== null)
    ? (input.tool_input as Record<string, unknown>) : {};
  const query = [ti.query, ti.url, ti.prompt]
    .filter((v): v is string => typeof v === 'string')
    .join(' ');
  if (!query) exit(0);

  type Core = typeof import('./lib/guard-core.js');
  let core: Core;
  try {
    core = await import('./lib/guard-core.js');
    for (const fn of ['evaluateWebQuery', 'detectAitc', 'coexistencePolicy', 'parsePatterns'] as const) {
      if (typeof core[fn] !== 'function') throw new Error(`guard-core export ${fn} missing`);
    }
  } catch {
    coreUnavailable(say);
  }

  // ai-tc detection only ever turns scanning off; if it throws, scan (the safe
  // direction) and default the audit log on too (more visibility, never less).
  let scanSecrets = true;
  let auditLog = true;
  try {
    const policy = core.coexistencePolicy(core.detectAitc('claude', { home: homedir(), roots: profileRoots(), ...projectOpt(input) }));
    scanSecrets = policy.scanSecrets(tool) !== false;
    auditLog = policy.auditLog !== false;
  } catch { scanSecrets = true; auditLog = true; }

  // parsePatterns() is called INSIDE this try (not hoisted above it): a throw here must
  // still route to coreUnavailable() below (fail CLOSED), same as a throw from
  // evaluateWebQuery itself.
  let patterns: ReturnType<Core['parsePatterns']>;
  let d: ReturnType<Core['evaluateWebQuery']>;
  try {
    patterns = core.parsePatterns(loadPatternsRaw());
    d = core.evaluateWebQuery(query, {
      patterns,
      org: loadOrgTier(),
      scanSecrets,
    });
    if (!d || typeof d !== 'object' || !Array.isArray(d.notices) || (d.kind !== 'allow' && d.kind !== 'block')) {
      throw new Error('malformed guard-core decision');
    }
  } catch {
    coreUnavailable(say);
  }
  for (const n of d.notices as unknown[]) {
    if (!n || typeof n !== 'object') continue;
    const code = (n as { code?: unknown }).code;
    const line = typeof code === 'string' ? NOTICE_MSG[code] : undefined;
    if (line) say(line);
  }

  // Local security-event audit log (opt-out via ai-tc's presence, see lib/audit.ts).
  // Best effort: loaded lazily so a broken audit.ts can never break the fail-closed
  // contract above, and wrapped so it never changes the decision or exit code.
  try {
    const { appendAudit } = await import('./lib/audit.ts');
    const alert = (d.notices as { level?: unknown; code?: unknown; message?: unknown }[])
      .find((n) => n && typeof n === 'object' && n.level === 'alert');
    const profileRoot = profileRoots()[0] ?? null;
    const enabled = auditLog && !isPluginInstall();
    if (d.kind === 'block') {
      appendAudit(
        { hook: 'leak-guard', tool, kind: 'block', rule: d.rule, snippet: query },
        { profileRoot, enabled, patterns },
      );
    } else if (alert) {
      appendAudit(
        {
          hook: 'leak-guard', tool, kind: 'alert',
          rule: typeof alert.code === 'string' ? alert.code : undefined,
          detail: typeof alert.message === 'string' ? alert.message : undefined,
          snippet: query,
        },
        { profileRoot, enabled, patterns },
      );
    }
  } catch { /* audit logging must never affect the decision */ }

  if (d.kind === 'block') {
    const msg = BLOCK_MSG[d.rule] as string | undefined;
    say(msg ?? `egress blocked (leak-guard): ${typeof d.reason === 'string' ? d.reason : 'unrecognised guard-core rule.'}`);
    exit(2);
  }
  exit(0);
}

// A decision ends main() by throwing Exit, so the guard can run in-process (run) as well
// as a hook script: every exit(0|2) above is a decision, never process.exit.
class Exit { constructor(readonly code: 0 | 2) {} }
function exit(code: 0 | 2): never { throw new Exit(code); }

/** Evaluates one PreToolUse hook input, read by `read` (a throw from it blocks).
 * Returns the exit code (0 allow, 2 block) and the stderr and stdout text the hook would print.
 * An UNEXPECTED throw degrades the documented way — loud on stderr, allow (exit 0). Never throws. */
export async function run(read: () => string): Promise<{ code: 0 | 2; stderr: string; stdout: string }> {
  const lines: string[] = [];
  const say: Say = (line) => { lines.push(line); };
  let code: 0 | 2 = 0;
  try { await main(read, say); } catch (e) {
    if (e instanceof Exit) code = e.code;
    else say('warn (leak-guard): unexpected error — egress scan SKIPPED this call (surfaced, not silent). ' + String(e));
  }
  return { code, stderr: lines.map((l) => l + '\n').join(''), stdout: '' };
}

// Only runs when executed directly, so importing for a test or the guard server never reads
// stdin or exits.
if (import.meta.main) {
  // Descriptor 0, never the /dev/stdin path: Claude Code's stdin is a socket, which Linux cannot open by path.
  const r = await run(() => readFileSync(0, 'utf-8'));
  // console.error rather than process.stderr.write: bun flushes it before process.exit.
  if (r.stderr) console.error(r.stderr.slice(0, -1));
  process.exit(r.code);
}
