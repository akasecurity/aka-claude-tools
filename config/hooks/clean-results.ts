// aka-claude-tools:managed-hook — plugin hooks module. Safe to delete.
/**
 * clean-results.ts — the plugin's hooks module: replaces credential-shaped values in what a tool
 * returned, just before Claude Code stores the row and sends it to the model. It covers what no
 * PostToolUse hook can rewrite: the output of a command that failed, an MCP error, and the events
 * of a background command (Monitor). What post-guard has cleaned already stays as it is.
 *
 * An event that comes while Claude is idle starts a turn, by the door of a prompt; its origin tells it
 * from what the user typed. What the user types or attaches, instruction files and skills are left alone.
 *
 * ai-tc has a module that replaces secrets in the same rows. Where it is set to, the row is left to it (see leftToAitc).
 *
 * Claude Code runs it in its own process, without Node or Bun, so tools/build-plugin.sh bundles it
 * with the part of guard-core that it needs into plugins/claude-tools/hooks/clean-results.js.
 * settings.json cannot load such a module, so a profile made by the installer does not have it.
 *
 * FAIL STATE: Claude Code skips a module hook that throws or takes too long; the row then goes on
 * unchanged. Claude Code before 2.1.287 does not load modules.
 */
import { redactText, redactValue } from './lib/guard-core.js';

interface Block { type: string; [field: string]: unknown }
interface Row { door: string; origin?: { kind: string }; message: { content: Block[] } }
interface Api {
  env: { get(name: string): Promise<string | undefined> };
  session: { id(): Promise<string> };
  clock: { now(): Promise<number> };
  fs: { stat(path: string): Promise<{ kind: string; size: number }>; read(path: string): Promise<string> };
}
type Hook = ($: Api, row: Row, next: (row: Row) => unknown) => unknown;
type On = (event: 'session.append', filter: { door: string[] }, hook: Hook) => void;

// ai-tc's rules for the kinds of secrets that guard-core knows.
const AITC_RULES = [
  'secrets/anthropic-api-key', 'secrets/aws-access-key', 'secrets/github-pat', 'secrets/openai-api-key',
  'secrets/slack-token', 'secrets/stripe-live-key', 'secrets-infra/ssh-private-key',
];
const AITC_MAX_BYTES = 4 * 1024 * 1024; // ai-tc's own limit for its policy file
const AITC_RUNNING_MS = 15 * 60 * 1000; // and for how long its note counts

/**
 * True when ai-tc's module is there to replace the secrets in this row. What it does not
 * recognize or replace then stays. That is on purpose: one of the two plugins does this job, not both. It has to run in this session (it renews a note
 * about that with each prompt and call), and its policy has to be `redact` for each of these kinds. With `warn` or
 * `log` ai-tc only watches, and a text with a finding set to `block` its module leaves as it is. Whatever cannot be
 * read or is not understood counts as no, so the row is cleaned here.
 */
async function leftToAitc($: Api, row: Row): Promise<boolean> {
  if (row.door === 'prompt') return false; // its module skips this door
  try {
    const home = await $.env.get('HOME');
    const session = await $.session.id();
    if (!home || !session) return false;
    const read = async (name: string) => {
      const path = `${home}/.aka/data/${name}`;
      const { kind, size } = await $.fs.stat(path);
      if (kind !== 'file' || size > AITC_MAX_BYTES) throw new Error('not a file that ai-tc would read');
      return JSON.parse(await $.fs.read(path));
    };
    const note = await read(`mod-sessions/${encodeURIComponent(session)}.json`);
    const age = await $.clock.now() - note.at;
    if (note.v !== 1 || note.sessionId !== session || !(age >= 0 && age < AITC_RUNNING_MS)) return false;
    const { version, rules, ruleActions, categoryActions, exceptionRuleIds } = await read('mod-policy.json');
    if (version !== 1 || [ruleActions, categoryActions].some((actions) => Object.values(actions).includes('block'))) return false;
    return AITC_RULES.every((id) => (ruleActions[id] ?? categoryActions.secret) === 'redact'
      && !exceptionRuleIds.includes(id) && (rules === undefined || rules.some((rule: { id: string }) => rule.id === id)));
  } catch {
    return false;
  }
}

const isBlock = (b: unknown): b is Block => typeof b === 'object' && b !== null;

export function register(on: On): void {
  // The calls that the module saw and in which the model wrote no secret itself, with the name of the tool.
  // Only their results get the note about rotating: otherwise the value may have been sent.
  const cleanCalls = new Map<unknown, unknown>();
  // The background tasks that such a call of Monitor started. An event names its task, not always its call.
  const cleanTasks = new Set<string>();

  on('session.append', { door: ['response', 'tool-result', 'delivery', 'prompt'] }, async ($, row, next) => {
    const { content } = row.message;
    if (!Array.isArray(content)) return next(row);
    if (row.door === 'response') {
      for (const b of content) {
        if (!isBlock(b) || b.type !== 'tool_use') continue;
        const { count, truncatedScan } = redactValue(b.input);
        if (count === 0 && !truncatedScan) cleanCalls.set(b.id, b.name);
      }
      return next(row);
    }
    let changed = false;
    let note = false;
    const clean = (text: string): string => {
      const r = redactText(text, undefined, { note });
      if (r.count === 0) return text;
      changed = true;
      note = false; // once per result
      return r.text;
    };
    const cleanText = (b: Block): Block => isBlock(b) && b.type === 'text' && typeof b.text === 'string' ? { ...b, text: clean(b.text) } : b;
    const cleaned = content.map((b) => {
      if (!isBlock(b)) return b;
      if (b.type === 'tool_result') {
        const parts = Array.isArray(b.content) ? b.content : [{ type: 'text', text: b.content }];
        // Nobody looked into an image or another part without text, so it may show the value.
        note = cleanCalls.has(b.tool_use_id) && parts.every((p) => isBlock(p) && p.type === 'text');
        if (cleanCalls.get(b.tool_use_id) === 'Monitor') {
          const task = /\(task (\w+)/.exec(String(parts[0]?.text))?.[1];
          if (task) cleanTasks.add(task);
        }
        if (typeof b.content === 'string') return { ...b, content: clean(b.content) };
        return Array.isArray(b.content) ? { ...b, content: b.content.map(cleanText) } : b;
      }
      if (row.origin?.kind !== 'task-notification') return b;
      note = cleanTasks.has(/<task-id>(\w+)/.exec(String(b.text))?.[1] ?? '');
      return cleanText(b);
    });
    return next(changed && !await leftToAitc($, row) ? { ...row, message: { ...row.message, content: cleaned } } : row);
  });
}
