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
type Hook = (api: unknown, row: Row, next: (row: Row) => unknown) => unknown;
type On = (event: 'session.append', filter: { door: string[] }, hook: Hook) => void;

const isBlock = (b: unknown): b is Block => typeof b === 'object' && b !== null;

export function register(on: On): void {
  // The calls that the module saw and in which the model wrote no secret itself, with the name of the tool.
  // Only their results get the note about rotating: otherwise the value may have been sent.
  const cleanCalls = new Map<unknown, unknown>();
  // The background tasks that such a call of Monitor started. An event names its task, not always its call.
  const cleanTasks = new Set<string>();

  on('session.append', { door: ['response', 'tool-result', 'delivery', 'prompt'] }, (_api, row, next) => {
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
    return next(changed ? { ...row, message: { ...row.message, content: cleaned } } : row);
  });
}
