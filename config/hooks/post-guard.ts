#!/usr/bin/env bun
// aka-claude-tools:managed-hook — installer-owned; auto-removed on upgrade if renamed/retired. Safe to delete.
/**
 * post-guard.ts — PostToolUse hook for tool OUTPUT (matcher
 * Bash|WebFetch|WebSearch|Read|Grep|ReadMcpResourceTool|mcp__.*).
 * bun is a hard dependency of this addition (see install.sh). Two independent passes over a
 * finished tool call's result, before the model reads it:
 *
 *   - Redaction: replaces credential-shaped values (guard-core's redactValue, the same shared
 *     pattern set every other guard in this kit reads) in the tool's response, and rewrites
 *     the response in its ORIGINAL shape via the Claude Code PostToolUse hook fields
 *     (`updatedMCPToolOutput` for `mcp__*`, `updatedToolOutput` for every other tool). The first
 *     marker tells the model that the marker is no reason to rotate anything, unless the model
 *     wrote it itself for this call, or a part of the result was not scanned.
 *     Skipped for a tool ai-tc's own PostToolUse hook already covers in this profile — under
 *     Claude Code that's Bash, Read and WebFetch (see guard-core's coexistencePolicy/redactOutput);
 *     the other tools are never covered there, so this hook keeps redacting them regardless of
 *     ai-tc.
 *   - Injection-marker warning: a heads-up, never a block, when fetched, searched, or
 *     MCP-returned content contains a phrase like "ignore previous instructions" — content the
 *     agent did not author and should treat as untrusted data, not new instructions. Runs on
 *     WebFetch, WebSearch and MCP output regardless of ai-tc's presence (this is a warning, not
 *     an output rewrite ai-tc already does). Read output is not scanned for injection markers:
 *     a local file the agent chose to read is not untrusted external content the same way.
 *     Neither is Bash output.
 *
 * A Bash command that fails (non-zero exit) and an MCP call that ends in an error fire
 * PostToolUseFailure instead, whose text no settings hook can replace. In the plugin,
 * clean-results.ts cleans them; in a profile made by the installer they are not redacted.
 *
 * Both passes look into an MCP content block that carries text. The injection scan reads the text of a
 * `{ type: "text", text }` block or of an embedded `{ type: "resource", resource: { text } }`. The redaction
 * pass covers everything in such a block and in a `resource_link`, also addresses, names and descriptions.
 * An `image` block's data, a resource's `blob` (base64 binary) and any other block type are never
 * scanned or rewritten and pass through as they are.
 *
 * A PostToolUse hook can't block a call that already ran, so this hook never exits non-zero
 * on a decision: it either rewrites the response (redaction), surfaces a user-facing notice
 * (redaction summary, truncated-scan, or an injection marker), or emits nothing at all on a
 * clean, unremarkable result. A hook's plain stderr on exit 0 is dropped by Claude Code and
 * never shown to the user, so every notice goes out as top-level JSON `systemMessage` on
 * stdout (same channel prompt-guard.ts uses, for the same reason) — an injection-marker
 * notice additionally lands in `hookSpecificOutput.additionalContext` so the model itself is
 * warned, not just the human. A redaction rewrite and any notices for the same event share
 * ONE stdout JSON object. The stderr lines are also still printed, unchanged, for anyone
 * reading a raw hook transcript. On an internal failure that disables the whole hook —
 * unparseable stdin (or a body that isn't a usable JSON object), guard-core missing or
 * incompatible, or an unexpected error escaping the top level — it prints exactly ONE
 * stderr line saying so and passes the original tool output through unchanged; stdout stays
 * empty and it still exits 0. When reading stdin itself fails, that notice goes out as a
 * `systemMessage` on stdout instead, so the user sees it. A failure in one sub-feature (ai-tc detection, the redaction
 * pass, the injection scan, or the audit log) degrades that feature alone rather than
 * disabling the other passes too. A failed redaction pass or injection scan prints one fixed
 * stderr line, which shows in a raw hook transcript and not in the session; a failed ai-tc
 * detection or audit log stays silent.
 * Requires: bun.
 */
import { readFileSync } from 'fs';
import { dirname, isAbsolute, join } from 'path';
import { homedir } from 'os';
import { fileURLToPath } from 'url';

interface HookInput { tool_name?: string; tool_input?: unknown; tool_response?: unknown; cwd?: unknown }
type Core = typeof import('./lib/guard-core.js');
type RedactValueResult = ReturnType<Core['redactValue']>;
// `skipped`: a part was left out on purpose, such as an image.
type Redacted = RedactValueResult & { skipped?: boolean };
type Redact = (value: unknown) => RedactValueResult;
type Say = (line: string) => void;

const P = 'post-guard: ';
// Printed exactly once, on three of the failures that disable the WHOLE hook (see the file
// doc's fail-state contract).
const STDIN_FAIL_MSG = P + 'disabled — could not parse the hook input; original tool output passed through unchanged.';
const CORE_FAIL_MSG = P + 'disabled — the guard-core library is missing or incompatible; original tool output passed through unchanged.';
const UNEXPECTED_FAIL_MSG = P + 'disabled — unexpected internal error; original tool output passed through unchanged.';
// Printed when one scan fails and the rest of the hook carries on. Fixed text: the caught
// error is never printed, because its message can carry part of the scanned output.
const REDACT_FAIL_MSG = P + 'redaction failed — this output was not fully checked for secrets.';
const INJECTION_FAIL_MSG = P + 'injection scan failed — this output was not fully checked for injection markers.';

// Tools this hook redacts output for. mcp__* is matched by prefix, not listed here.
const REDACT_TOOLS = new Set(['Bash', 'Read', 'Grep', 'WebFetch', 'WebSearch', 'ReadMcpResourceTool']);
function isRedactTool(tool: string): boolean {
  return REDACT_TOOLS.has(tool) || tool.startsWith('mcp__');
}
// Tools this hook scans for prompt-injection markers. Read is deliberately excluded — see
// the file doc above.
const INJECTION_TOOLS = new Set(['WebFetch', 'WebSearch']);
function isInjectionTool(tool: string): boolean {
  return INJECTION_TOOLS.has(tool) || tool.startsWith('mcp__');
}

// The scannable text out of one MCP content block: a `{ type: "text", text }` block's own
// text, or a `{ type: "resource", resource: { text } }` embedded resource's text payload.
// Anything else — `image`, a resource that only carries `blob` (base64 binary), or an
// unrecognised block type — has nothing scannable and returns ''. For the injection scan
// (injectionScanText below); the redaction pass goes wider, see redactMcpResponse.
function mcpBlockText(block: unknown): string {
  if (!block || typeof block !== 'object' || Array.isArray(block)) return '';
  const b = block as Record<string, unknown>;
  if (b.type === 'text' && typeof b.text === 'string') return b.text;
  if (b.type === 'resource' && b.resource && typeof b.resource === 'object' && !Array.isArray(b.resource)) {
    const text = (b.resource as Record<string, unknown>).text;
    if (typeof text === 'string') return text;
  }
  return '';
}

// The content-block array to scan for an mcp__* tool_response: the documented bare-array
// shape, or the `{ content: [...] }`-wrapped shape some servers/harness versions return
// instead — both need to be recognised, or the wrapped shape's text would leak unredacted.
// Anything else (e.g. a bare string result) has no block array to walk and returns [].
function mcpContentBlocks(resp: unknown): unknown[] {
  if (Array.isArray(resp)) return resp;
  if (resp && typeof resp === 'object' && Array.isArray((resp as { content?: unknown }).content)) {
    return (resp as { content: unknown[] }).content;
  }
  return [];
}

// The text an injection-marker scan should look at for this tool's response, per the field
// map captured in tests/fixtures/posttooluse/README.md. Only ever called for WebFetch,
// WebSearch and mcp__* (see isInjectionTool); returns '' for anything else or a response
// that doesn't match the tool's documented shape (nothing to scan, not an error).
function injectionScanText(tool: string, resp: unknown): string {
  if (tool === 'WebFetch') {
    const r = resp as { result?: unknown } | null;
    return typeof r?.result === 'string' ? r.result : '';
  }
  if (tool === 'WebSearch') {
    const r = resp as { results?: unknown[] } | null;
    const results = Array.isArray(r?.results) ? (r as { results: unknown[] }).results : [];
    // Every entry, not just results[0]/results[1]: a hit-list entry's every title AND
    // url, plus every plain-string entry (the synopsis, or any further synopsis-like
    // entry a future response shape adds).
    const parts: string[] = [];
    for (const entry of results) {
      if (typeof entry === 'string') { parts.push(entry); continue; }
      const hits = (entry as { content?: unknown[] } | null)?.content;
      if (!Array.isArray(hits)) continue;
      for (const hit of hits) {
        if (!hit || typeof hit !== 'object') continue;
        const title = (hit as { title?: unknown }).title;
        const url = (hit as { url?: unknown }).url;
        if (typeof title === 'string') parts.push(title);
        if (typeof url === 'string') parts.push(url);
      }
    }
    return parts.join(' ');
  }
  if (tool.startsWith('mcp__')) {
    if (typeof resp === 'string') return resp; // a bare-string mcp result — scan it directly
    return mcpContentBlocks(resp).map(mcpBlockText).filter(Boolean).join(' ');
  }
  return '';
}

// Redacts an mcp__* tool_response block by block: everything in a `text`, `resource` or
// `resource_link` block, so also its uri, name and description, but never a resource's `blob`
// (base64 binary), an `image` block or a block of another type. This block-aware walk
// applies to BOTH shapes mcpContentBlocks recognises: the documented bare array, and a
// `{ content: [...] }`-wrapped response (rewritten back into the same wrapper; what stands
// beside `content` is redacted as a whole). Anything else — a bare string, or any shape with no content
// array at all — has no blocks to walk block-aware, so it falls back to guard-core's
// generic redactValue over the WHOLE response instead: still shape-preserving, but
// (unlike the block walk above) unable to know to skip an image/blob field nested inside
// it; that tradeoff only applies to a response shape this addition doesn't recognise.
//
// One block that is nested too deeply does NOT disable redaction for the rest of the response: each block
// is scanned independently. Of a block whose scan aborts (truncatedScan) only the text is tried
// again; if that aborts too, the block stays as it was, while every OTHER block in the same array is
// still redacted and counted. The caller emits both the "redacted N" notice (if count > 0)
// and the "nested too deeply to scan" notice (if truncatedScan) — they are not mutually exclusive.
const MCP_TEXT_BLOCKS = new Set<unknown>(['text', 'resource', 'resource_link']);
function redactMcpResponse(resp: unknown, redact: Redact): Redacted {
  const blocks = mcpContentBlocks(resp);
  // Neither the bare array shape nor the { content: [...] } wrapped shape — including a
  // bare-string result. Nothing to walk block-by-block; scan the whole value generically.
  if (!Array.isArray(resp) && blocks.length === 0) return redact(resp);
  let count = 0;
  const labels = new Set<string>();
  let truncatedScan = false;
  let skipped = false;
  const take = (r: Redacted): unknown => {
    if (r.truncatedScan) truncatedScan = true;
    if (r.skipped) skipped = true;
    count += r.count;
    for (const l of r.labels) labels.add(l);
    return r.value;
  };
  // A block that is too deep as a whole: at least its text is cleaned.
  const textOnly = (block: Record<string, unknown>): unknown => {
    if (typeof block.text === 'string') return { ...block, text: take(redact(block.text)) };
    const res = block.resource as Record<string, unknown> | null | undefined;
    return typeof res?.text === 'string' ? { ...block, resource: { ...res, text: take(redact(res.text)) } } : block;
  };
  const out = blocks.map((block) => {
    if (block && typeof block === 'object' && MCP_TEXT_BLOCKS.has((block as { type?: unknown }).type)) {
      const r = redactAround('blob', block, redact);
      const value = take(r);
      return r.truncatedScan ? textOnly(block as Record<string, unknown>) : value;
    }
    skipped = true;
    return block; // image, or any other block type — never scanned
  });
  // Preserve the original top-level shape: the bare-array response rewrites to a new
  // array; the { content: [...] } wrapper stays a wrapper, its keys in their order.
  const value = Array.isArray(resp) ? out : { ...(take(redact({ ...(resp as object), content: null })) as object), content: out };
  return { value: count > 0 ? value : resp, count, labels: [...labels], truncatedScan, skipped };
}

// Redacts everything in `resp` but the binary data under `key`, which comes back as it was.
function redactAround(key: string, resp: unknown, redact: Redact): Redacted {
  const kept: unknown[] = [];
  const r = redact(JSON.parse(JSON.stringify(resp, (k, v) => k === key ? { at: kept.push(v) - 1 } : v)));
  return { ...r, skipped: kept.length > 0, value: JSON.parse(JSON.stringify(r.value), (k, v) => k === key ? kept[v.at] : v) };
}

// Picks how to redact one tool's response. Read gets a narrower rule than the generic
// object walk: a Read result's `type` is "text" for a text file and "notebook" for a notebook,
// but something else (e.g. "image", carrying base64 image data at `file.base64`) for a binary
// read, and running the generic string-leaf walk over that base64 data would corrupt it by
// splicing `[REDACTED:...]` markers into the middle of an image. Such a result passes through
// completely untouched, and so does the `image` of a notebook cell's output and the `blob` of an
// MCP resource. The same goes for a Bash result that Claude Code marks as an image (`isImage`,
// with the data in `stdout`).
function redactToolResponse(tool: string, resp: unknown, redact: Redact): Redacted {
  if (tool.startsWith('mcp__')) return redactMcpResponse(resp, redact);
  if (tool === 'ReadMcpResourceTool') return redactAround('blob', resp, redact);
  if (tool === 'Read' && resp && typeof resp === 'object' && !Array.isArray(resp)) {
    const { type } = resp as { type?: unknown };
    if (type === 'notebook') return redactAround('image', resp, redact);
    if (type !== 'text') return { value: resp, count: 0, labels: [], truncatedScan: false };
  }
  if (tool === 'Bash' && (resp as { isImage?: unknown } | null)?.isImage === true) {
    return { value: resp, count: 0, labels: [], truncatedScan: false };
  }
  return redact(resp);
}

// One pass over a tool's response. With `note`, the first marker says that it is no reason
// to rotate anything; guard-core leaves that out when the model wrote the value for this call.
function redactPass(tool: string, input: HookInput, core: Core, note: boolean): Redacted {
  let first = true;
  return redactToolResponse(tool, input.tool_response, (value) => {
    const r = core.redactValue(value, core.DEFAULT_PATTERNS, { note: note && first, input: input.tool_input, maxChars: Infinity });
    if (r.count > 0) first = false; // one note for all blocks of an MCP result
    return r;
  });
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

async function main(read: () => string, say: Say, print: Say): Promise<void> {
  let raw: string;
  try { raw = read(); } catch {
    print(JSON.stringify({ systemMessage: 'post-guard: the guard could not read its input, so this tool result was not checked. If this keeps happening, turn the guard off: disable the plugin in /plugin, or re-run the installer without post-guard.' }));
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    say(STDIN_FAIL_MSG);
    return;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    say(STDIN_FAIL_MSG);
    return;
  }
  const input = parsed as HookInput;
  const tool = typeof input.tool_name === 'string' ? input.tool_name : '';
  // Not this hook's surface (a matcher misconfiguration, or a tool with no interesting
  // output field) — silent, exactly like every other silent path here. This is a
  // configuration mismatch, not one of the failures the file doc's contract covers.
  if (!isRedactTool(tool) && !isInjectionTool(tool)) return;

  let core: Core;
  try {
    core = await import('./lib/guard-core.js');
    for (const fn of ['coexistencePolicy', 'detectAitc', 'redactValue', 'injectionMarkers'] as const) {
      if (typeof core[fn] !== 'function') throw new Error(`guard-core export ${fn} missing`);
    }
  } catch {
    say(CORE_FAIL_MSG);
    return;
  }

  // ai-tc detection throwing means "treat as absent" here: unlike the blocking guards, this
  // hook can only rewrite output or warn, never deny, so the safe fallback is to keep doing
  // its own full pass rather than assume ai-tc has it covered.
  let doRedact = true;
  let auditLog = true;
  try {
    const policy = core.coexistencePolicy(
      core.detectAitc('claude', { home: homedir(), roots: profileRoots(), ...projectOpt(input) }),
    );
    doRedact = policy.redactOutput(tool);
    auditLog = policy.auditLog !== false;
  } catch { doRedact = true; auditLog = true; }

  const profileRoot = profileRoots()[0] ?? null;
  const auditEnabled = auditLog && !isPluginInstall();
  // Loaded lazily and best-effort: a broken audit.ts must never affect this hook's own
  // never-blocks contract.
  let appendAudit: ((event: Parameters<typeof import('./lib/audit.ts').appendAudit>[0], opts: Parameters<typeof import('./lib/audit.ts').appendAudit>[1]) => void) | null = null;
  try {
    ({ appendAudit } = await import('./lib/audit.ts'));
  } catch { appendAudit = null; }

  // A PostToolUse hook's plain stderr on exit 0 is dropped by Claude Code and never shown
  // to the user (confirmed against the CLI's own embedded hooks reference, and the same
  // conclusion integrity-check.ts's file doc already draws for its own exit-0 case: "exit
  // 0's stderr is dropped"). The one field the docs guarantee is displayed to the user on
  // ANY hook, any exit code, is top-level JSON `systemMessage` on stdout — the same field
  // prompt-guard.ts already relies on for this exact reason. So every user-facing notice
  // below (the redaction count, the too-large-to-scan notice, and injection-marker
  // notices) is collected here and also emitted that way; the stderr lines are kept
  // unchanged alongside it, for anyone reading a raw hook transcript. An injection-marker
  // notice additionally goes into `hookSpecificOutput.additionalContext` so the model
  // itself — not just the human watching — is warned the content it just received is
  // untrusted. Both the redaction rewrite and any notices for the SAME event share one
  // stdout JSON object; Claude Code only reads one JSON value per hook invocation, so a
  // second console.log would silently lose whichever payload didn't win the race.
  const systemMessageLines: string[] = [];
  const injectionContextLines: string[] = [];
  let updatedOutputField: { key: 'updatedToolOutput' | 'updatedMCPToolOutput'; value: unknown } | null = null;

  if (doRedact && isRedactTool(tool)) {
    try {
      const isMcp = tool.startsWith('mcp__');
      let r = redactPass(tool, input, core, true);
      // What was not scanned, too deep or an image, may hold the secret, so nobody may say that nothing
      // got out. guard-core knows this for one block only.
      if ((r.truncatedScan || r.skipped) && r.count > 0) r = redactPass(tool, input, core, false);
      // Not mutually exclusive: an mcp response can have SOME blocks redacted (count > 0)
      // and ALSO one block too deep to scan that aborted (truncatedScan) — both notices fire, and
      // the rewrite still ships whatever WAS successfully redacted. For every other tool,
      // redactValue's own truncatedScan is a full-abort (count is always 0 there), so this
      // is unchanged behavior for them: only the truncated notice fires, never a rewrite.
      if (r.count > 0) {
        updatedOutputField = { key: isMcp ? 'updatedMCPToolOutput' : 'updatedToolOutput', value: r.value };
        const msg = `redacted ${r.count} secret value(s) from ${tool} output.`;
        say(P + msg);
        systemMessageLines.push(P + msg);
        if (appendAudit) {
          try {
            appendAudit(
              { hook: 'post-guard', tool, kind: 'redact', detail: `labels: ${r.labels.join(', ')}` },
              { profileRoot, enabled: auditEnabled, patterns: core.DEFAULT_PATTERNS },
            );
          } catch { /* audit logging must never affect the decision */ }
        }
      }
      if (r.truncatedScan) {
        const msg = 'output nested too deeply to scan; passed through unredacted.';
        say(P + msg);
        systemMessageLines.push(P + msg);
      }
    } catch { say(REDACT_FAIL_MSG); }
  }

  if (isInjectionTool(tool)) {
    try {
      const text = injectionScanText(tool, input.tool_response);
      if (text) {
        const notices = core.injectionMarkers(text);
        for (const n of notices) {
          if (!n || typeof n.message !== 'string') continue;
          say(P + n.message);
          systemMessageLines.push(P + n.message);
          injectionContextLines.push(n.message);
          if (appendAudit) {
            try {
              appendAudit(
                { hook: 'post-guard', tool, kind: 'alert', rule: n.code, detail: n.message },
                { profileRoot, enabled: auditEnabled, patterns: core.DEFAULT_PATTERNS },
              );
            } catch { /* audit logging must never affect the decision */ }
          }
        }
      }
    } catch { say(INJECTION_FAIL_MSG); }
  }

  // One JSON object, emitted once, carrying whatever combination of the three notice
  // types applies to this event. `systemMessage` fires whenever there is anything to
  // tell the user; `hookSpecificOutput` only appears when there is a rewrite and/or an
  // injection warning to attach to it (a bare too-large-to-scan notice has neither, so
  // it ships as `systemMessage` alone, with no `hookSpecificOutput` at all).
  if (systemMessageLines.length > 0 || updatedOutputField) {
    try {
      const out: Record<string, unknown> = {};
      if (systemMessageLines.length > 0) out.systemMessage = systemMessageLines.join('\n');
      if (updatedOutputField || injectionContextLines.length > 0) {
        const hookSpecificOutput: Record<string, unknown> = { hookEventName: 'PostToolUse' };
        if (updatedOutputField) hookSpecificOutput[updatedOutputField.key] = updatedOutputField.value;
        if (injectionContextLines.length > 0) hookSpecificOutput.additionalContext = injectionContextLines.join('\n');
        out.hookSpecificOutput = hookSpecificOutput;
      }
      print(JSON.stringify(out));
    } catch { /* stdout failure: the stderr lines above already fired; stay silent here */ }
  }
}

// Never blocks: every path — success, any recognised failure, or a throw that escaped
// main() entirely — ends the same way, exit 0, stdout empty. A throw reaching here means
// something outside every guard inside main() broke (every real decision point there is
// already wrapped in its own try/catch), so this is defense-in-depth, not an expected path
// — still exactly one stderr line, per the file doc's fail-state contract. Only runs when
// executed directly, so importing for a test never reads stdin or exits.
export async function run(read: () => string): Promise<{ code: 0; stderr: string; stdout: string }> {
  const err: string[] = [];
  const out: string[] = [];
  try {
    await main(read, (line) => { err.push(line); }, (line) => { out.push(line); });
  } catch {
    err.push(UNEXPECTED_FAIL_MSG);
  }
  return { code: 0, stderr: err.map((l) => l + '\n').join(''), stdout: out.map((l) => l + '\n').join('') };
}

if (import.meta.main) {
  // Descriptor 0, never the /dev/stdin path: Claude Code's stdin is a socket, which Linux cannot open by path.
  const r = await run(() => readFileSync(0, 'utf-8'));
  // console.* rather than process.*.write: bun flushes them before process.exit, even to a pipe.
  if (r.stdout) console.log(r.stdout.slice(0, -1));
  if (r.stderr) console.error(r.stderr.slice(0, -1));
  process.exit(r.code);
}
