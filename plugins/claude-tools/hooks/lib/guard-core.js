// @bun
/*
 * guard-core — vendored from guard-core, MIT, Copyright (c) 2026 William Lin
 *
 * MIT License
 *
 * Copyright (c) 2026 William Lin
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
// package.json
var version = "0.4.0";
// src/shell/tokenize.ts
var TOKENIZE_MAX_DEPTH = 40;
function extractParen(s, from) {
  let depth = 1, i = from, inner = "";
  while (i < s.length && depth > 0) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length) {
      inner += c + s[i + 1];
      i += 2;
      continue;
    }
    if (c === "'") {
      inner += c;
      i++;
      while (i < s.length && s[i] !== "'") {
        inner += s[i];
        i++;
      }
      if (i < s.length) {
        inner += s[i];
        i++;
      }
      continue;
    }
    if (c === '"') {
      inner += c;
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === "\\" && i + 1 < s.length) {
          inner += s[i] + s[i + 1];
          i += 2;
          continue;
        }
        inner += s[i];
        i++;
      }
      if (i < s.length) {
        inner += s[i];
        i++;
      }
      continue;
    }
    if (c === "(")
      depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
    inner += c;
    i++;
  }
  return { inner, end: i };
}
function extractBacktick(s, from) {
  let i = from, inner = "";
  while (i < s.length && s[i] !== "`") {
    if (s[i] === "\\" && i + 1 < s.length) {
      inner += s[i] + s[i + 1];
      i += 2;
      continue;
    }
    inner += s[i];
    i++;
  }
  return { inner, end: i + 1 };
}
function tokenize(cmd, depth = 0) {
  if (depth > TOKENIZE_MAX_DEPTH)
    throw new Error("command-guard: substitution nesting too deep");
  const toks = [];
  let word = "", has = false;
  const flush = () => {
    if (has)
      toks.push({ v: word, op: false });
    word = "";
    has = false;
  };
  const spliceInner = (inner) => {
    flush();
    toks.push({ v: ";", op: true });
    for (const t of tokenize(inner, depth + 1))
      toks.push(t);
    toks.push({ v: ";", op: true });
  };
  let i = 0;
  const n = cmd.length;
  while (i < n) {
    const c = cmd[i];
    if (c === " " || c === "\t") {
      flush();
      i++;
      continue;
    }
    if (c === `
`) {
      flush();
      const last = toks[toks.length - 1];
      if (last && !last.op)
        toks.push({ v: `
`, op: true });
      i++;
      continue;
    }
    if (c === "#" && !has) {
      while (i < n && cmd[i] !== `
`)
        i++;
      continue;
    }
    if (c === "\\" && cmd[i + 1] === `
`) {
      i += 2;
      continue;
    }
    if (c === "\\" && i + 1 < n) {
      word += cmd[i + 1];
      has = true;
      i += 2;
      continue;
    }
    if (c === "'") {
      i++;
      while (i < n && cmd[i] !== "'") {
        word += cmd[i];
        has = true;
        i++;
      }
      i++;
      continue;
    }
    if (c === '"') {
      i++;
      while (i < n && cmd[i] !== '"') {
        if (cmd[i] === "\\" && cmd[i + 1] === `
`) {
          i += 2;
          continue;
        }
        if (cmd[i] === "\\" && i + 1 < n) {
          word += cmd[i + 1];
          has = true;
          i += 2;
          continue;
        }
        if (cmd[i] === "$" && cmd[i + 1] === "(") {
          const b = extractParen(cmd, i + 2);
          spliceInner(b.inner);
          i = b.end;
          continue;
        }
        if (cmd[i] === "`") {
          const b = extractBacktick(cmd, i + 1);
          spliceInner(b.inner);
          i = b.end;
          continue;
        }
        word += cmd[i];
        has = true;
        i++;
      }
      i++;
      continue;
    }
    if (c === "$" && cmd[i + 1] === "(") {
      const b = extractParen(cmd, i + 2);
      spliceInner(b.inner);
      i = b.end;
      continue;
    }
    if (c === "`") {
      const b = extractBacktick(cmd, i + 1);
      spliceInner(b.inner);
      i = b.end;
      continue;
    }
    if ((c === "<" || c === ">") && cmd[i + 1] === "(") {
      flush();
      toks.push({ v: c, op: true });
      const b = extractParen(cmd, i + 2);
      spliceInner(b.inner);
      i = b.end;
      continue;
    }
    if (c === "(" || c === ")") {
      flush();
      toks.push({ v: c, op: true });
      i++;
      continue;
    }
    const m = /^(\d*>>&|\d*>>|\d*>&|\d*>\||\d*>|&>>|&>|<<<|<<|<|\|\||\|&|\||&&|&|;)/.exec(cmd.slice(i));
    if (m) {
      flush();
      toks.push({ v: m[1], op: true });
      i += m[1].length;
      continue;
    }
    word += c;
    has = true;
    i++;
  }
  flush();
  return toks;
}

// src/shell/bootstrap.ts
var RAW_OK = /^[A-Za-z0-9 \t._~/:=|'"-]+$/;
var SHORT_OK = new Set(["f", "s", "S"]);
var LONG_OK = new Set(["--fail", "--silent", "--show-error", "--tlsv1.2"]);
var HOST_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
var SEGMENT = "[A-Za-z0-9._~-]+";
var PREFIX_RE = new RegExp(`^/(?:${SEGMENT}/)*$`);
var URL_RE = new RegExp(`^https://([A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+)((?:/${SEGMENT})+)$`);
var dotSegment = (p) => p.split("/").some((seg) => seg === "." || seg === "..");
function validRule(r) {
  if (!r || typeof r !== "object")
    return false;
  const { host, pathPrefix } = r;
  return typeof host === "string" && HOST_RE.test(host) && typeof pathPrefix === "string" && PREFIX_RE.test(pathPrefix) && !dotSegment(pathPrefix);
}
function urlAllowed(raw, rules) {
  const m = URL_RE.exec(raw);
  if (!m)
    return false;
  const host = m[1].toLowerCase();
  const path = m[2];
  if (dotSegment(path))
    return false;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.search || u.hash)
    return false;
  if (u.hostname !== host || u.pathname !== path)
    return false;
  return rules.some((r) => host === r.host.toLowerCase() && path.startsWith(r.pathPrefix));
}
function bootstrapExempt(command, toks, rules) {
  if (!Array.isArray(rules))
    return false;
  const valid = rules.filter(validRule);
  if (valid.length === 0)
    return false;
  if (!RAW_OK.test(command))
    return false;
  const ops = toks.filter((t) => t.op);
  if (ops.length !== 1 || ops[0].v !== "|")
    return false;
  const pipeAt = toks.indexOf(ops[0]);
  const left = toks.slice(0, pipeAt).map((t) => t.v);
  const right = toks.slice(pipeAt + 1).map((t) => t.v);
  if (right.length !== 1 || right[0] !== "bash" && right[0] !== "sh")
    return false;
  if (left[0] !== "curl")
    return false;
  let url = null;
  for (let i = 1;i < left.length; i++) {
    const a = left[i];
    if (a === "--proto") {
      if (left[i + 1] !== "=https")
        return false;
      i++;
      continue;
    }
    if (LONG_OK.has(a))
      continue;
    if (/^-[A-Za-z]+$/.test(a)) {
      if ([...a.slice(1)].every((c) => SHORT_OK.has(c)))
        continue;
      return false;
    }
    if (a.startsWith("-"))
      return false;
    if (url !== null)
      return false;
    url = a;
  }
  return url !== null && urlAllowed(url, valid);
}

// src/shell/heredoc.ts
var LANGUAGE = /^python[\d.]*$/;
var REDEFINED = /\b(?:cat|tee|git|gh|python[\d.]*)[ \t]*\([ \t]*\)|\bfunction[ \t]+(?:cat|tee|git|gh|python)/;
var COMPOUND = new Set(["{", "}", "(", ")", "if", "then", "elif", "else", "fi", "for", "while", "until", "do", "case", "esac", "select", "function", "exec", "!", "time", "coproc"]);
var STARTS_COMMAND = new Set(["{", "then", "do", "else", "if", "elif", "while", "until", "!", "time"]);
var newCommand = () => ({ words: [], known: true, docs: [], toFile: 0, otherOutput: false, piped: false });
function runWords(c) {
  let i = 0;
  while (i < c.words.length && (STARTS_COMMAND.has(c.words[i]) || /^[A-Za-z_]\w*=/.test(c.words[i]) || c.words[i] === "sudo"))
    i++;
  return c.words.slice(i);
}
var isAssignment = (w) => w.includes("=") && /^\w+\+?$/.test(w.slice(0, w.indexOf("=")));
var RUNS_TEXT = /^(?:-.*|(?:ba|z|da|k|mk|rba|ya|a|c|tc|fi|pw|tcl|wi)?sh[-\d.]*|nu|busybox|ssh|mosh|eval|source|\.|exec|env|sudo|su|doas|chroot|xargs|nohup|setsid|stdbuf|caffeinate|script|tmux|screen|watch|nice|time|timeout|command|builtin|rtk|docker|podman|kubectl|(?:python|pypy|perl|ruby|php|lua|node|nodejs)[-\d.]*|irb|bunx?|deno|npm|npx|pnpm|yarn|tsx|ts-node|uvx?|rscript|r|julia|osascript|expect|[gmn]?awk|g?sed|g?make|parallel|at|batch|crontab|psql|mysql|sqlite3)$/i;
var lastPart = (path) => path.slice(path.lastIndexOf("/") + 1);
var textCommands = (named) => (Array.isArray(named) ? named : []).filter((entry) => typeof entry === "string" && entry.trim() !== "").map((entry) => entry.trim().split(/\s+/)).filter((words) => !words.some((w) => RUNS_TEXT.test(lastPart(w))));
var REDEFINES = /\bBASH_ENV\b|\bENV\+?=|(?:^|[\s;&|'"\\])(?:alias|hash)[\s'"]|\b(?:functions|aliases|commands)\[/;
var redefines = (own, named) => REDEFINES.test(own) || named.some(([first]) => {
  const name = lastPart(first).replace(/[^\w-]/g, "\\$&");
  return new RegExp(`(?<![\\w.-])${name}[ \\t]*\\([ \\t]*\\)|\\bfunction[ \\t]+${name}(?![\\w.-])`).test(own);
});
var PLAIN_COMMAND = /^~?[\w./+@%:-]+$/;
var isTextCommand = (c, named) => !c.otherOutput && PLAIN_COMMAND.test(c.words[0] ?? "") && named.some((words) => lastPart(words[0]) === lastPart(c.words[0]) && words.every((word, i) => i === 0 || c.words[i] === word));
function keepsText(c) {
  const words = runWords(c);
  if (c.words.some((w) => isAssignment(w) && /EDITOR|CONFIG|HOOK|PATH|PAGER|COMMAND/.test(w.slice(0, w.indexOf("=")))))
    return false;
  if (words[0] === "git") {
    let i = 1;
    while (words[i] === "-C" || words[i] === "-c")
      i += 2;
    return ["commit", "tag", "notes"].includes(words[i] ?? "") && !words.slice(1, i).some((w) => /alias\.|editor|hook|gpg|command/i.test(w));
  }
  return words[0] === "gh" && ["pr", "issue", "release"].includes(words[1] ?? "") && ["create", "edit", "comment", "review"].includes(words[2] ?? "");
}
function readsText(c, compound, programs, named) {
  if (!c.known || c.otherOutput)
    return false;
  const words = runWords(c);
  const name = (words[0] ?? "").replace(/^\/(?:usr\/)?bin\//, "");
  if (c.piped)
    return false;
  if (keepsText(c) || !compound && isTextCommand(c, named))
    return true;
  if (LANGUAGE.test(name)) {
    const dash = words.indexOf("-");
    return !programs && !compound && words.slice(1, dash < 0 ? undefined : dash).every((w) => /^-[IBuEsS]+$/.test(w));
  }
  if (name === "cat")
    return c.toFile === 1 || c.toFile === 0 && !compound;
  return name === "tee" && (c.toFile === 1 || c.toFile === 0 && !compound);
}
function balanced(inner) {
  if (/\bcase\b|<<|\$\{(?!\w+\})/.test(inner))
    return false;
  let depth = 0;
  for (const ch of inner.replace(/"(?:[^"\\`$]|\$\w)*"|'[^']*'/g, "")) {
    if (`'"\\#`.includes(ch) || ch === ")" && --depth < 0)
      return false;
    if (ch === "(")
      depth++;
  }
  return depth === 0;
}
function substitutions(text) {
  const out = [];
  for (let i = 0;i < text.length; ) {
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    const paren = text[i] === "$" && text[i + 1] === "(";
    if (!paren && text[i] !== "`") {
      i++;
      continue;
    }
    const { inner, end } = paren ? extractParen(text, i + 2) : extractBacktick(text, i + 1);
    if (end > text.length || text[end - 1] !== (paren ? ")" : "`") || !balanced(inner))
      return null;
    out.push(paren ? `$(${inner})` : `\`${inner}\``);
    i = end;
  }
  return out;
}
function textEnd(s, from, doc) {
  for (let at = from;at < s.length; ) {
    const eol = s.indexOf(`
`, at);
    const stop = eol < 0 ? s.length : eol;
    const line = s.slice(at, stop);
    if ((doc.tabs ? line.replace(/^\t+/, "") : line) === doc.tag)
      return { end: at, next: Math.min(stop + 1, s.length) };
    at = stop + 1;
  }
  return null;
}
function soundInOldBash(text) {
  const comment = /(?:^|[\s`]|\$\()#/.test(text);
  const pair = comment ? /(?<![\\$])\((?:[^()'"`\\$#\n]|(?<!\s)#|`[^()'"`\\$#\n]*`)*\)/g : /(?<![\\$])\((?:[^()'"`\\$]|`[^()'"`\\$]*`)*\)/g;
  for (let round = 0;round < 8 && text.includes(")"); round++) {
    const less = text.replace(pair, "_");
    if (less === text)
      return false;
    text = less;
  }
  return !text.includes(")");
}
var BLOCK_START = /^\{[ \t\n]+(?:echo "(?:[^"`\\$\n]|\$(?=\w)|\$\(date[ \w+%:./-]*\))*"[ \t]*[;\n][ \t]*)?cat[ \t]*<<[ \t]*'([\w.-]+)'[ \t]*\n/;
var BLOCK_END = /^[ \t]*\}[ \t]*\|[ \t]*([\w./+@%:~-][\w./+@%:,=~-]*(?:[ \t]+[\w./+@%:,=~-]+)*)(?:[ \t]+2>&1)?[ \t]*(?:\|[ \t]*(?:tail|head)[ \t]+-\d+[ \t]*)?(?:$|[;\n]|&&|\|\|)/;
function blockText(s, at, named) {
  const start = BLOCK_START.exec(s.slice(at, at + 400));
  if (!start)
    return null;
  const from = at + start[0].length;
  const close = textEnd(s, from, { tag: start[1], tabs: false, quoted: true });
  const end = close && BLOCK_END.exec(s.slice(close.next, close.next + 400));
  if (!close || !end || end[0].length === 400 && close.next + 400 < s.length)
    return null;
  return isTextCommand({ ...newCommand(), words: end[1].split(/[ \t]+/) }, named) ? { text: [from, close.end], next: close.next } : null;
}
function textArgument(s, at) {
  const m = /^\$\(\s*cat\s+<<(-?)[ \t]*(?:'([\w.-]+)'|"([\w.-]+)"|([\w.-]+))[ \t]*\n/.exec(s.slice(at, at + 200));
  if (!m)
    return null;
  const from = at + m[0].length;
  const close = textEnd(s, from, { tag: m[2] ?? m[3] ?? m[4], tabs: m[1] === "-", quoted: true });
  if (!close || s.slice(from, close.next).includes("\\\n"))
    return null;
  const rest = /^\s*\)/.exec(s.slice(close.next, close.next + 200));
  if (rest && (extractParen(s, at + 2).end !== close.next + rest[0].length || !soundInOldBash(s.slice(from, close.end))))
    return null;
  return rest && { text: [from, close.end], end: close.next + rest[0].length, quoted: m[4] === undefined };
}
function withoutHeredocText(s, opts = {}) {
  const named = s.includes("<<") ? textCommands(opts.textCommands) : [];
  const own = strip(s, opts.programs === true, named);
  return named.length && redefines(own, named) ? strip(s, opts.programs === true, []) : own;
}
function strip(s, programs, named) {
  if (!s.includes("<<") || REDEFINED.test(s))
    return s;
  let out = "";
  let copied = 0;
  let compound = false;
  let word = "";
  let has = false;
  let c = newCommand();
  let line = [c];
  let args = [];
  let redirect = "";
  let budget = 64;
  const endWord = () => {
    if (!has)
      return;
    if (redirect) {
      const output = /^(?:1|&)?>[>|]?$/.test(redirect);
      if (redirect.includes(">&") || output && (/^\/dev\/(?!null$)/.test(word) || compound && /^[$\0]\w*$/.test(word)))
        c.otherOutput ||= !/^2/.test(redirect);
      else if (output)
        c.toFile++;
      redirect = "";
    } else {
      if (COMPOUND.has(word) || word.startsWith("{"))
        compound = true;
      c.words.push(word);
    }
    word = "";
    has = false;
  };
  const endCommand = () => {
    endWord();
    redirect = "";
    c = newCommand();
    line.push(c);
  };
  const leaveOut = (from, to, instead) => {
    out += s.slice(copied, from) + instead;
    copied = to;
  };
  const removable = (text, quoted) => {
    const kept = quoted ? [] : substitutions(text);
    return kept && kept.map((k) => `${k}
`).join("");
  };
  const stay = () => out + s.slice(copied);
  const runsExpansion = () => {
    if (c.known && !c.words.length && !redirect && !/^[A-Za-z_]\w*=/.test(word.slice(0, 200)))
      c.known = false;
  };
  let i = 0;
  let inQuotes = false;
  while (i < s.length) {
    const ch = s[i];
    const two = s.slice(i, i + 2);
    if (two === "$(" || ch === "`") {
      const arg = ch === "`" || budget < 0 ? null : textArgument(s, i);
      if (ch !== "`" && /^\$\(\s*cat\s+<</.test(s.slice(i, i + 40)) && --budget < 0)
        return stay();
      if (arg) {
        runsExpansion();
        args.push({ command: c, text: arg.text, quoted: arg.quoted });
        word += "\x00";
        has = true;
        i = arg.end;
        continue;
      }
      const { end } = ch === "`" ? extractBacktick(s, i + 1) : extractParen(s, i + 2);
      if (end > s.length || s[end - 1] !== (ch === "`" ? "`" : ")") || s.slice(i, end).includes("<<"))
        return stay();
      runsExpansion();
      word += "\x00";
      has = true;
      i = end;
      continue;
    }
    if (two === "${") {
      const end = s.indexOf("}", i);
      if (end < 0 || /<<|["'`]|\$\(/.test(s.slice(i + 2, end)))
        return stay();
      runsExpansion();
      word += "\x00";
      has = true;
      i = end + 1;
      continue;
    }
    if (inQuotes) {
      if (ch === '"') {
        inQuotes = false;
        i++;
        continue;
      }
      if (ch === "\\") {
        if (s[i + 1] !== `
`)
          word += s[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (ch === "$")
        runsExpansion();
      word += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      has = true;
      i++;
      continue;
    }
    if (ch === "'" || two === "$'") {
      const ansi = ch === "$";
      i += ansi ? 2 : 1;
      while (i < s.length && s[i] !== "'") {
        if (ansi && s[i] === "\\") {
          runsExpansion();
          i++;
        }
        word += s[i] ?? "";
        i++;
      }
      if (i >= s.length)
        return stay();
      has = true;
      i++;
      continue;
    }
    if (ch === "\\") {
      if (s[i + 1] !== `
`) {
        word += s[i + 1] ?? "";
        has = true;
      }
      i += 2;
      continue;
    }
    if (ch === "#" && !has) {
      while (i < s.length && s[i] !== `
`)
        i++;
      continue;
    }
    if (ch === " " || ch === "\t") {
      endWord();
      i++;
      continue;
    }
    if (two === "((" || two === "$[")
      return stay();
    if ((ch === "<" || ch === ">") && s[i + 1] === "(") {
      endWord();
      const { end } = extractParen(s, i + 2);
      if (end > s.length || s[end - 1] !== ")" || s.slice(i, end).includes("<<"))
        return stay();
      c.otherOutput = true;
      redirect = "";
      i = end;
      continue;
    }
    if (ch === `
`) {
      endWord();
      const docs = line.flatMap((command) => command.docs.map((doc) => ({ command, doc })));
      for (const { command, text, quoted } of args) {
        const instead = removable(s.slice(...text), quoted);
        if (instead !== null && command.known && !command.piped && (keepsText(command) || !compound && isTextCommand(command, named)))
          leaveOut(text[0], text[1], instead);
      }
      let at = i + 1;
      for (const { command, doc } of docs) {
        const close = textEnd(s, at, doc);
        if (!close || --budget < 0)
          return stay();
        if (!doc.quoted && s.slice(at, close.next).includes("\\\n"))
          return stay();
        const instead = readsText(command, compound, programs, named) ? removable(s.slice(at, close.end), doc.quoted) : null;
        if (instead !== null)
          leaveOut(at, close.next, instead);
        at = close.next;
      }
      i = at;
      c = newCommand();
      line = [c];
      args = [];
      redirect = "";
      continue;
    }
    if (two === "<<" && s[i + 2] !== "<") {
      endWord();
      const tabs = s[i + 2] === "-";
      const tag = /^[ \t]*((?:[^\s;&|<>()'"\\$`]|'[^'\n]*'|"[^"\n\\$`]*"|\\[^\n])+)/.exec(s.slice(i + (tabs ? 3 : 2), i + 300));
      if (!tag || !/^(?:[ \t\n;&|<>()]|$)/.test(s.slice(i + (tabs ? 3 : 2) + tag[0].length, i + 301)))
        return stay();
      c.docs.push({ tag: tag[1].replace(/'([^']*)'|"([^"]*)"|\\(.)/g, (_, a, b, d) => a ?? b ?? d), tabs, quoted: /['"\\]/.test(tag[1]) });
      i += (tabs ? 3 : 2) + tag[0].length;
      continue;
    }
    if (ch === "{" && named.length && !compound && !has && !redirect && !c.words.length && !c.toFile && !c.otherOutput && !args.length && !line.some((command) => command.docs.length)) {
      const block = blockText(s, i, named);
      if (block && --budget < 0)
        return stay();
      if (block) {
        leaveOut(block.text[0], block.next, "");
        compound = true;
        c = newCommand();
        line = [c];
        i = block.next;
        continue;
      }
    }
    const op = /^(?:<<<|&>>?|>>&|>>|>&|>\||<&|<>|>|<|\|\||\|&|\||&&|;;&?|;&|&|;|\(|\))/.exec(s.slice(i, i + 3));
    if (op) {
      const o = op[0];
      if (o.includes(">") && /^(?:\\\n)*(?:[!|]|$)/.test(s.slice(i + o.length, i + o.length + 40)))
        return stay();
      if (/[<>]/.test(o)) {
        const fd = /^\d+$/.test(word) && has ? word : "";
        if (/^\{\w+\}$/.test(word))
          c.otherOutput = true;
        if (fd) {
          word = "";
          has = false;
        } else
          endWord();
        redirect = fd + o;
      } else {
        const from = c;
        if (o === "|" || o === "|&") {
          endWord();
          from.piped = true;
        }
        if (o === "(" || o === ")")
          compound = true;
        endCommand();
      }
      i += o.length;
      continue;
    }
    if (ch === "$")
      runsExpansion();
    word += ch;
    has = true;
    i++;
  }
  if (inQuotes || line.some((command) => command.docs.length))
    return stay();
  endWord();
  for (const { command, text, quoted } of args) {
    const instead = removable(s.slice(...text), quoted);
    if (instead !== null && command.known && !command.piped && (keepsText(command) || !compound && isTextCommand(command, named)))
      leaveOut(text[0], text[1], instead);
  }
  return stay();
}

// src/shell/detectors.ts
var PIPE_TO_SHELL_RAW = /\|&?\s*(?:(?:\S*\/)?env\s+(?:\S+\s+)*)?(?:\S*\/)?(?:sh|bash|zsh)\b/i;
var STARTUP_WRITE_RAW = /(?:>|\btee\b|\bsed\b|\bcp\b|\bmv\b|\binstall\b|\bln\b|\bdd\b)[^\n]*\.(?:zshrc|zshenv|zprofile|bashrc|bash_profile|profile)\b/;
var SEARCH_EXEC_RAW = /(?:^|[\s'"])--(?:pre|hostname-bin)(?![\w-])|RIPGREP_CONFIG_PATH=/;
var STARTUP_BASENAME = /^\.(zshrc|zshenv|zprofile|bashrc|bash_profile|profile)$/;
var SHELL_INTERPRETERS = new Set(["sh", "bash", "zsh"]);
function isStartupFile(w) {
  const base = w.split("/").pop() ?? w;
  return STARTUP_BASENAME.test(base);
}
function cmdBasename(w) {
  return (w.split("/").pop() ?? w).toLowerCase();
}
function isInterpreterWord(w) {
  return SHELL_INTERPRETERS.has(cmdBasename(w));
}
var SUBSHELL_OPENERS = new Set(["(", "{"]);
var SEARCH_WRAPPERS = new Set(["env", "command", "nice", "ionice", "nohup", "setsid", "stdbuf", "time"]);
var ENV_SETTING_VERBS = new Set(["export", "declare", "typeset", "readonly"]);
var RG_CONFIG_ENV = /^RIPGREP_CONFIG_PATH=/;
function shellInterpreterReadsStdin(toks, j) {
  while (j < toks.length && !toks[j].op) {
    const a = toks[j].v;
    if (a === "--") {
      j++;
      return !(j < toks.length && !toks[j].op);
    }
    if (!a.startsWith("-"))
      return false;
    if (/^-[a-zA-Z]*s/.test(a))
      return true;
    if (/^-[a-zA-Z]*c/.test(a))
      return true;
    if (/^-[a-zA-Z]*[oO]$/.test(a) || a === "--init-file" || a === "--rcfile") {
      if (j + 1 < toks.length && !toks[j + 1].op) {
        j += 2;
        continue;
      }
      return true;
    }
    j++;
  }
  return true;
}
function pipeFeedsShellInterpreter(toks, j) {
  while (j < toks.length && SUBSHELL_OPENERS.has(toks[j].v))
    j++;
  while (j < toks.length && !toks[j].op && /^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[j].v))
    j++;
  while (j < toks.length && !toks[j].op) {
    if (isInterpreterWord(toks[j].v))
      return shellInterpreterReadsStdin(toks, j + 1);
    if (cmdBasename(toks[j].v) !== "env")
      return false;
    j++;
    while (j < toks.length && !toks[j].op) {
      const a = toks[j].v;
      if (a === "-") {
        j++;
        continue;
      }
      if (a.startsWith("-")) {
        if (/^-[uCPa]$/.test(a))
          j++;
        j++;
        continue;
      }
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) {
        j++;
        continue;
      }
      break;
    }
  }
  return false;
}
var CMD_INTRODUCERS = new Set(["do", "then", "else", "elif", "if", "while", "until", "{", "!", "time"]);
function caseAlternationPipes(toks) {
  const marks = new Set;
  const stack = [];
  let atCmdPos = true;
  let prevSemi = false;
  for (let i = 0;i < toks.length; i++) {
    const t = toks[i];
    const top = stack.length ? stack[stack.length - 1] : null;
    if (t.op) {
      if (t.v === "(") {
        atCmdPos = true;
        prevSemi = false;
      } else if (t.v === ")") {
        if (top && top.state === "pattern")
          top.state = "body";
        atCmdPos = false;
        prevSemi = false;
      } else if (t.v === "|") {
        if (top && top.state === "pattern")
          marks.add(i);
        atCmdPos = true;
        prevSemi = false;
      } else if (t.v === ";") {
        if (top && top.state === "body" && prevSemi)
          top.state = "pattern";
        atCmdPos = true;
        prevSemi = true;
      } else if (t.v === "&") {
        if (top && top.state === "body" && prevSemi)
          top.state = "pattern";
        atCmdPos = true;
        prevSemi = false;
      } else if (t.v === "||" || t.v === "&&" || t.v === "|&" || t.v === `
`) {
        atCmdPos = true;
        prevSemi = false;
      } else {
        atCmdPos = false;
        prevSemi = false;
      }
    } else {
      const w = t.v;
      const wasCmdPos = atCmdPos;
      if (w === "case" && wasCmdPos)
        stack.push({ state: "awaitIn" });
      else if (w === "in" && top && top.state === "awaitIn")
        top.state = "pattern";
      else if (w === "esac" && top)
        stack.pop();
      atCmdPos = wasCmdPos && CMD_INTRODUCERS.has(w);
      prevSemi = false;
    }
  }
  return marks;
}
function detectPipeToShell(toks) {
  const alt = caseAlternationPipes(toks);
  for (let i = 0;i < toks.length - 1; i++) {
    if (toks[i].op && (toks[i].v === "|" || toks[i].v === "|&") && !alt.has(i) && pipeFeedsShellInterpreter(toks, i + 1))
      return true;
  }
  return false;
}
function detectSearchExec(toks) {
  let cur = [];
  const cmds = [];
  for (const t of toks) {
    if (t.op && (t.v === "|" || t.v === "||" || t.v === "&&" || t.v === ";" || t.v === "&" || t.v === `
`)) {
      if (cur.length)
        cmds.push(cur);
      cur = [];
    } else
      cur.push(t);
  }
  if (cur.length)
    cmds.push(cur);
  for (const sc of cmds) {
    let words = sc.filter((t) => !t.op).map((t) => t.v);
    while (words.length && SUBSHELL_OPENERS.has(words[0]))
      words = words.slice(1);
    if (!words.length)
      continue;
    let i = 0;
    for (;; ) {
      const w = words[i];
      if (w === undefined)
        break;
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
        if (RG_CONFIG_ENV.test(w))
          return true;
        i++;
        continue;
      }
      const base = cmdBasename(w);
      if (ENV_SETTING_VERBS.has(base)) {
        if (words.slice(i + 1).some((a) => RG_CONFIG_ENV.test(a)))
          return true;
        break;
      }
      if (SEARCH_WRAPPERS.has(base)) {
        i++;
        while (i < words.length) {
          const a = words[i];
          if (a === "-") {
            i++;
            continue;
          }
          if (a.startsWith("-")) {
            if (/^-[uCPa]$/.test(a))
              i++;
            i++;
            continue;
          }
          if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) {
            if (RG_CONFIG_ENV.test(a))
              return true;
            i++;
            continue;
          }
          break;
        }
        continue;
      }
      break;
    }
    if (i >= words.length)
      continue;
    let ai = i + 1;
    const verb = cmdBasename(words[i]);
    if (verb === "rtk") {
      let k = i + 1;
      while (k < words.length && words[k] !== "--" && words[k].startsWith("-"))
        k++;
      const sub = cmdBasename(words[k] ?? "");
      if (sub !== "rg" && sub !== "grep")
        continue;
      ai = k + 1;
    } else if (verb !== "rg")
      continue;
    for (let j = ai;j < words.length; j++) {
      const w = words[j];
      if (w === "--")
        break;
      if (/^--(?:pre|hostname-bin)(?:=|$)/.test(w))
        return true;
    }
  }
  return false;
}
function detectStartupWrite(toks) {
  for (let i = 0;i < toks.length - 1; i++) {
    if (!toks[i].op || !toks[i].v.includes(">"))
      continue;
    const mark = toks[i + 1].op ? toks[i + 1].v === "|" : toks[i + 1].v === "!";
    const target = toks[mark ? i + 2 : i + 1];
    if (target && !target.op && isStartupFile(target.v.replace(/^!/, "")))
      return true;
  }
  let cur = [];
  const cmds = [];
  for (const t of toks) {
    if (t.op && (t.v === "|" || t.v === "||" || t.v === "&&" || t.v === ";" || t.v === "&" || t.v === `
`)) {
      if (cur.length)
        cmds.push(cur);
      cur = [];
    } else
      cur.push(t);
  }
  if (cur.length)
    cmds.push(cur);
  for (const sc of cmds) {
    const words = sc.filter((t) => !t.op).map((t) => t.v);
    if (!words.length)
      continue;
    let ci = 0;
    while (ci < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[ci]))
      ci++;
    if (ci >= words.length)
      continue;
    const cmd = cmdBasename(words[ci]);
    const args = words.slice(ci + 1);
    const nonFlag = args.filter((a) => !a.startsWith("-"));
    if (cmd === "tee") {
      if (nonFlag.some(isStartupFile))
        return true;
    } else if (cmd === "sed") {
      if (args.some((a) => /^-i/.test(a) || a.startsWith("--in-place")) && nonFlag.some(isStartupFile))
        return true;
    } else if (cmd === "cp" || cmd === "mv" || cmd === "install" || cmd === "ln") {
      if (nonFlag.length && isStartupFile(nonFlag[nonFlag.length - 1]))
        return true;
    } else if (cmd === "dd") {
      if (args.some((a) => a.startsWith("of=") && isStartupFile(a.slice(3))))
        return true;
    }
  }
  return false;
}
function structuralChecks(whole, opts = {}) {
  const command = withoutHeredocText(whole, { textCommands: opts.textCommands });
  try {
    const toks = tokenize(command);
    const pipe = detectPipeToShell(toks);
    return {
      pipeToShell: pipe && !bootstrapExempt(command, toks, opts?.trustedBootstrap ?? []),
      startupWrite: detectStartupWrite(toks),
      searchExec: detectSearchExec(toks),
      degraded: false
    };
  } catch {
    return {
      pipeToShell: PIPE_TO_SHELL_RAW.test(command),
      startupWrite: STARTUP_WRITE_RAW.test(command),
      searchExec: SEARCH_EXEC_RAW.test(command),
      degraded: true
    };
  }
}
// data/secret-patterns.json
var secret_patterns_default = {
  _doc: "SINGLE SOURCE OF TRUTH for the egress guards. Both leak-guard.ts (web egress) and command-guard.ts (Bash egress) read it via JSON.parse. CONSTRAINT: every pattern is a POSIX-ERE string that is byte-for-byte valid in BOTH `grep -E` (BSD + GNU) AND JavaScript RegExp \u2014 so use [0-9]/[A-Za-z] character classes, NOT \\d or \\s or [[:space:]] (those diverge across the two engines). \\b word boundary is supported by both. Patterns require a real key-SHAPED VALUE, not a bare prefix or the mere words, so analysis text that merely mentions a credential type does not trip them. Keep in lockstep with the shared corpus in tests/corpus.json \u2014 CI runs every case against BOTH guards.",
  outboundInvocation: "\\b(curl|wget|nc|ncat|socat|fetch)\\b",
  credentialPatterns: [
    { pattern: "sk_live_[0-9A-Za-z]{16,}", label: "Stripe live key" },
    { pattern: "sk_test_[0-9A-Za-z]{16,}", label: "Stripe test key" },
    { pattern: "sk-ant-(api|oat|admin)[0-9]+-[0-9A-Za-z_-]{20,}", label: "Anthropic key" },
    { pattern: "sk-proj-[0-9A-Za-z_-]{20,}", label: "OpenAI project key" },
    { pattern: "whsec_[0-9A-Za-z]{20,}", label: "Webhook secret" },
    { pattern: "AKIA[0-9A-Z]{16}", label: "AWS access key id" },
    { pattern: "gh[pousr]_[0-9A-Za-z]{30,}", label: "GitHub token" },
    { pattern: "xox[baprs]-[0-9A-Za-z-]{10,}", label: "Slack token" },
    { pattern: "github_pat_[0-9A-Za-z]{22}_[0-9A-Za-z]{30,}", label: "GitHub fine-grained token" },
    { pattern: "glpat-[0-9A-Za-z_-]{20,}", label: "GitLab token" },
    { pattern: "npm_[0-9A-Za-z]{36}", label: "npm token" },
    { pattern: "(\\b|%[0-9A-Fa-f]{2}|\\\\[nrt])AIza[0-9A-Za-z_-]{35}", label: "Google API key" },
    { pattern: "ssh-(rsa|ed25519|dss) AAAA[0-9A-Za-z+/]{20,}", label: "SSH key body" },
    { pattern: "-----BEGIN [A-Z ]*PRIVATE KEY-----", label: "Private key block" }
  ]
};

// src/egress/patterns.ts
var LABEL_UNSAFE = /[^A-Za-z0-9 ._-]/g;
function sanitizeLabel(label) {
  const stripped = String(label ?? "credential").replace(LABEL_UNSAFE, "");
  return stripped || "credential";
}
function parsePatterns(raw) {
  try {
    const p = raw;
    if (typeof p.outboundInvocation !== "string" || !p.outboundInvocation)
      return null;
    if (!Array.isArray(p.credentialPatterns) || p.credentialPatterns.length === 0)
      return null;
    const list = p.credentialPatterns;
    if (list.some((c) => typeof c.pattern !== "string" || !c.pattern))
      return null;
    const creds = list.map((c) => [new RegExp(c.pattern), sanitizeLabel(c.label)]);
    return {
      outbound: new RegExp(p.outboundInvocation, "i"),
      creds,
      credAny: new RegExp(list.map((c) => c.pattern).join("|"))
    };
  } catch {
    return null;
  }
}
var DEFAULT_PATTERNS = parsePatterns(secret_patterns_default);
// src/egress/scanner.ts
import { spawnSync as spawnSync2 } from "child_process";

// src/egress/installed-version.ts
import { randomBytes } from "crypto";
import { spawnSync } from "child_process";
import { accessSync, closeSync as closeSync2, constants as constants2, existsSync, openSync as openSync2, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "fs";
import { homedir } from "os";
import { delimiter, dirname, isAbsolute, join, resolve, sep } from "path";

// src/egress/own-file.ts
import { closeSync, constants, fstatSync, openSync, readSync } from "fs";
function readUpTo(fd, maxBytes) {
  const chunks = [];
  for (let total = 0;; ) {
    const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes + 1 - total));
    const n = readSync(fd, chunk, 0, chunk.length, null);
    if (n === 0)
      return Buffer.concat(chunks).toString("utf8");
    total += n;
    if (total > maxBytes)
      throw new Error("longer than the limit");
    chunks.push(chunk.subarray(0, n));
  }
}
function withOwnFile(file, maxBytes, use) {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd);
    const uid = process.getuid?.();
    if (!st.isFile() || st.size > maxBytes || uid !== undefined && st.uid !== uid || (st.mode & 18) !== 0)
      throw new Error("not a small file of this user");
    return use(fd, st);
  } finally {
    try {
      closeSync(fd);
    } catch {}
  }
}
function readRegularFile(file, maxBytes) {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > maxBytes)
      throw new Error("not a regular file of that size");
    return readUpTo(fd, maxBytes);
  } finally {
    try {
      closeSync(fd);
    } catch {}
  }
}
var readOwnFile = (file, maxBytes) => withOwnFile(file, maxBytes, (fd) => readUpTo(fd, maxBytes));

// src/egress/installed-version.ts
function findBinary(name, pathVar) {
  for (const dir of (pathVar ?? "").split(delimiter)) {
    if (!dir)
      continue;
    const candidate = resolve(dir, name);
    try {
      if (statSync(candidate).isFile()) {
        accessSync(candidate, constants2.X_OK);
        return candidate;
      }
    } catch {}
  }
  return null;
}
var real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};
function accountHome() {
  const ask = (program, args) => spawnSync(program, args, { encoding: "utf-8", timeout: 1000 }).stdout?.trim() ?? "";
  const name = ask("/usr/bin/id", ["-un"]);
  const home = /^\w[\w.-]*$/.test(name) ? ask("/bin/sh", ["-c", `echo ~${name}`]) : "";
  return real(isAbsolute(home) ? home : homedir());
}
function inProject(dir, from) {
  for (let at = real(from);dirname(at) !== at; at = dirname(at)) {
    if (dir !== at && !dir.startsWith(at + sep))
      continue;
    if ((existsSync(join(at, ".git")) || existsSync(join(at, ".claude"))) && at !== accountHome())
      return true;
  }
  return false;
}
function findTrufflehog(pathVar = process.env.PATH) {
  const from = [process.cwd(), process.env.CLAUDE_PROJECT_DIR].filter((f) => !!f);
  for (const dir of (pathVar ?? "").split(delimiter)) {
    if (!isAbsolute(dir))
      continue;
    const found = findBinary("trufflehog", dir);
    if (found && !from.some((f) => inProject(real(dir), f)))
      return found;
  }
  return null;
}
var VERSION_TIMEOUT_MS = 5000;
var memo;
function installedTrufflehogVersion(pathVar = process.env.PATH, timeoutMs = VERSION_TIMEOUT_MS, path = findTrufflehog(pathVar)) {
  if (!path)
    return null;
  let st;
  try {
    st = statSync(path);
  } catch {
    return null;
  }
  const key = `${path}:${st.mtimeMs}:${st.size}`;
  if (memo?.key === key)
    return memo.version;
  const file = join(process.env.TMPDIR || "/tmp", `aka-trufflehog-version-${process.getuid?.() ?? 0}.json`);
  try {
    const c = JSON.parse(readOwnFile(file, 64 * 1024));
    if (c.path === path && c.mtimeMs === st.mtimeMs && c.size === st.size && /^\d+\.\d+\.\d+$/.test(c.version)) {
      memo = { key, version: c.version };
      return c.version;
    }
  } catch {}
  const r = spawnSync(path, ["--version", "--no-update"], { encoding: "utf-8", timeout: timeoutMs, killSignal: "SIGKILL" });
  const out = r.status === 0 ? `${r.stdout ?? ""}${r.stderr ?? ""}` : "";
  const version = /(\d+\.\d+\.\d+)/.exec(out)?.[1] ?? null;
  memo = { key, version };
  if (version) {
    const tmp = `${file}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
    let fd;
    let created = false;
    try {
      fd = openSync2(tmp, "wx", 384);
      created = true;
      writeFileSync(fd, JSON.stringify({ path, mtimeMs: st.mtimeMs, size: st.size, version }));
      closeSync2(fd);
      fd = undefined;
      renameSync(tmp, file);
    } catch {
      if (fd !== undefined)
        try {
          closeSync2(fd);
        } catch {}
      if (created)
        try {
          unlinkSync(tmp);
        } catch {}
    }
  }
  return version;
}

// src/egress/keyword-lists.ts
import { randomBytes as randomBytes2 } from "crypto";
import { closeSync as closeSync3, mkdirSync, openSync as openSync3, renameSync as renameSync2, unlinkSync as unlinkSync2, writeFileSync as writeFileSync2 } from "fs";
import { homedir as homedir2 } from "os";
import { isAbsolute as isAbsolute2, join as join2 } from "path";

// src/egress/prefilter-refinements.ts
var REFINED_KEYWORDS = {
  "https://": /https?:\/\/\S{0,60}:\S{3,60}@/i,
  "http://": /https?:\/\/\S{0,60}:\S{3,60}@/i,
  github: /github(?:_?(?:token|secret|key|api|pat))?[\s\S]{0,40}?(?:[0-9a-f]{40}|-----BEGIN RSA PRIVATE KEY-----)/iu,
  gh: /gh_?(?:token|secret|key|api|pat)[\s\S]{0,40}?[0-9a-f]{40}/iu,
  npm: /[0-9Aa-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/,
  dm: /vf\.(?:(?:dm|ws)\.)?[a-f0-9]{24}\.[a-z0-9]{16}/i,
  vf: /vf\.(?:(?:dm|ws)\.)?[a-f0-9]{24}\.[a-z0-9]{16}/i,
  sid: /AC[0-9a-f]{32}/,
  "-us": /[0-9a-f]{32}-us[0-9]{1,2}/,
  "st.": /st\.[0-9a-f]{8}-[0-9a-f]{4}-/,
  rev: /[0-9a-zA-Z/+]{27}=/,
  close: /api_[a-z0-9A-Z.]{45}/,
  checkout: /sk_(?:test_)?[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-/,
  box: /[0-9a-zA-Z]{32}/,
  wit: /[A-Z0-9]{32}/,
  live_: /(?:live|test)_[a-f0-9]{35}/,
  test_: /(?:live|test)_[a-f0-9]{35}/,
  tly: /[0-9A-Za-z]{60}/,
  re_: /re_[1-9A-HJ-NP-Za-km-z]{8}_[1-9A-HJ-NP-Za-km-z]{24}/,
  vault: /hvs\.[A-Za-z0-9_-]{90,120}|s\.[A-Za-z0-9_-]{18,40}/,
  harness: /pat\.[A-Za-z0-9_]{22}\.[0-9a-f]{24}\.[A-Za-z0-9]{20}/
};

// src/egress/trufflehog-keywords.generated.ts
var TRUFFLEHOG_KEYWORDS_VERSION = "3.101.0";
var TRUFFLEHOG_KEYWORDS = [
  '"auths"',
  "-nrma",
  "-us",
  ".apps.googleusercontent.com",
  ".atlasv1.",
  ".azconfig.io",
  ".azure-api.net",
  ".azurecr.io",
  ".batch.azure.com",
  ".blob.core.windows.net",
  ".documents.azure.com",
  ".fibery.io",
  ".management.azure-api.net",
  ".okta",
  ".onmicrosoft.com",
  ".openai.azure.com",
  ".scm.azure-api.net",
  ".table.cosmos.azure.com",
  "0.a",
  "1.a",
  "1000.",
  "3mvg9",
  "5aep861",
  "8x8",
  "@apiconnector.com",
  "\\\"auths\\",
  "_mmk",
  "_secret_",
  "abia",
  "abuseipdb",
  "abyssale",
  "acca",
  "accessid",
  "accesskey",
  "account-",
  "account-key",
  "account-name",
  "account.key",
  "account.name",
  "account_key",
  "account_name",
  "accountkey",
  "accountname",
  "accuweather",
  "adzuna",
  "aeroworkflow",
  "agora",
  "aha.io",
  "aio_",
  "airbrake",
  "airship",
  "airtable",
  "airvisual",
  "aiven",
  "aizasy",
  "ak_",
  "ak_live_",
  "akcp",
  "akia",
  "alchemy",
  "alcht_",
  "alegra",
  "aletheiaapi",
  "algolia",
  "alienvault",
  "allsports",
  "amadeus",
  "ambee",
  "amplitude",
  "amqp",
  "anypoint",
  "apacta",
  "api-",
  "api2cart",
  "api_org_",
  "apideck",
  "apiflash",
  "apifonica",
  "apify",
  "apilayer",
  "apimatic",
  "apimetrics",
  "apitemplate",
  "appcues",
  "appfollow",
  "appointedd",
  "appsynergy",
  "apptivo",
  "artifactory",
  "artsy",
  "asana",
  "asia",
  "assemblyai",
  "atbb",
  "atctt3xffg",
  "atera",
  "atlassian",
  "audd",
  "auth0",
  "autodesk",
  "autoklose",
  "autopilot",
  "avaza",
  "aviationstack",
  "axonaut",
  "aylien",
  "ayrshare",
  "az",
  "azure",
  "b10_",
  "bannerbear",
  "baremetrics",
  "baseten",
  "bb_ma_",
  "bb_pr_",
  "bbdc-",
  "bbff-",
  "beamer",
  "beebole",
  "begin ec",
  "besttime",
  "betterstack",
  "billomat",
  "bitbar",
  "bitbucket",
  "bitcoinaverage",
  "bitfinex",
  "bitly",
  "bitmex",
  "bkua_",
  "blazemeter",
  "blitapp",
  "blogger",
  "bombbomb",
  "boostnote",
  "borgbase",
  "box",
  "braintree",
  "braintrust",
  "brandfetch",
  "browserstack",
  "browshot",
  "bscscan",
  "buddyns",
  "budibase",
  "bugherd",
  "bugsnag",
  "buildkite",
  "bulbul",
  "bulksms",
  "buttercms",
  "caflou",
  "calendarific",
  "calendly",
  "calorieninja",
  "campayn",
  "canny",
  "capsulecrm",
  "captaindata",
  "carboninterface",
  "cashboard",
  "caspio",
  "ccipat_",
  "censys",
  "centralstationcrm",
  "cex.io",
  "cexio",
  "cfat_",
  "cfk_",
  "cfpat-",
  "cfut_",
  "chartmogul",
  "chatbot",
  "chatfuel",
  "checio",
  "checklyhq",
  "checkout",
  "checkvist",
  "cicero",
  "circle",
  "clarifai",
  "clearbit",
  "cli_",
  "clickhelp.co",
  "clicksendsms",
  "clickup",
  "cliengo",
  "clientary",
  "clinchpad",
  "clockify",
  "clockworksms",
  "close",
  "cloudconvert",
  "cloudelements",
  "cloudflare",
  "cloudimage",
  "cloudinary",
  "cloudmersive",
  "cloudplan",
  "cloudsmith",
  "cloverly",
  "cloze",
  "clustdoc",
  "cmvmdgtu",
  "coda",
  "codacy",
  "codeclimate",
  "codemagic",
  "codequiry",
  "coinapi",
  "coinlayer",
  "coinlib",
  "collect2",
  "column",
  "commercejs",
  "commodities",
  "companyhub",
  "confluence",
  "confluent",
  "conversiontools",
  "convertapi",
  "convertkit",
  "convier",
  "copper",
  "core.windows.net",
  "couchbase://",
  "couchbases://",
  "countrylayer",
  "courier",
  "coveralls",
  "craftmypdf",
  "crowdin",
  "cryptocompare",
  "currencycloud",
  "currencyfreaks",
  "currencylayer",
  "currencyscoop",
  "currentsapi",
  "customerguru",
  "customerio",
  "d7network",
  "da2-",
  "dandelion",
  "dapi",
  "dareboost",
  "data source",
  "data.gov",
  "database",
  "databox",
  "databricks",
  "datadog",
  "dckr_oat_",
  "dckr_pat_",
  "ddog-gov",
  "ddp_",
  "ddw_",
  "deepai",
  "deepgram",
  "deepseek",
  "defaultendpointsprotocol=http",
  "delighted",
  "demio",
  "deputy",
  "detectify",
  "detectlanguage",
  "dfuse",
  "diffbot",
  "diggernaut",
  "digitalocean",
  "discord",
  "disqus",
  "ditto",
  "dm",
  "dnscheck",
  "docker",
  "docparser",
  "docsearch",
  "documo",
  "docusign",
  "doo_v1_",
  "dop_v1_",
  "dor_v1_",
  "dovico",
  "dp.audit.",
  "dp.ct.",
  "dp.pt.",
  "dp.sa.",
  "dp.scim.",
  "dp.st",
  "dronahq",
  "droneci",
  "dropbox",
  "duffel_live_",
  "duffel_test_",
  "duosecurity",
  "duply",
  "dwolla",
  "dynalist",
  "dyspatch",
  "eaaa",
  "eagleeyenetworks",
  "easy-insight",
  "easyinsight",
  "ecostruxureit",
  "edamam",
  "edenai",
  "elasticemail",
  "elevenlabs",
  "enablex",
  "endpointsuffix",
  "endr+",
  "enigma",
  "entra",
  "environment.api.powerplatform.com",
  "envoy",
  "eraser",
  "etherscan",
  "ethplorer",
  "eu_live_",
  "eu_test_",
  "eventbrite",
  "everhour",
  "ewogic",
  "ewoid",
  "exchange-rate",
  "exchangerate",
  "exchangerates",
  "exportsdk",
  "extractorapi",
  "eyj",
  "eyj0exaioijkv1qilcjhbgcioijsuzi1nij9",
  "facebook",
  "faceplusplus",
  "fastforex",
  "fastly",
  "feedier",
  "fetchrss",
  "ffffnral",
  "figma",
  "figp_",
  "fileio",
  "finage",
  "financialmodelingprep",
  "findl",
  "finnhub",
  "fio-u-",
  "fixer",
  "flat",
  "fleetbase",
  "flickr",
  "flightapi",
  "flightstats",
  "float",
  "flowflu",
  "flwseck-",
  "flyv1",
  "fmfw",
  "formbucket",
  "formcraft",
  "formio",
  "formsite",
  "foursquare",
  "freshbooks",
  "freshdesk",
  "freshworks",
  "front",
  "ftp://",
  "fulcrum",
  "fullstory",
  "fw_",
  "fxmarket",
  "gb_api_",
  "geckoboard",
  "gengo",
  "geoapify",
  "geocod",
  "geocode",
  "geocodify",
  "geoip",
  "getgeoapi",
  "getgist",
  "getresponse",
  "getsandbox",
  "gh",
  "gho_",
  "ghp_",
  "ghr_",
  "ghs_",
  "ghu_",
  "github",
  "github_pat_",
  "gitlab",
  "gitter",
  "glassnode",
  "glc_eyj",
  "gloas-",
  "glpat-",
  "glsa_",
  "gocanvas",
  "gocardless",
  "godaddy",
  "goodday",
  "graphcms",
  "graphhopper",
  "groovehq",
  "gsk_",
  "gtmetrix",
  "guardianapi",
  "gumroad",
  "gyazo",
  "hapi_key",
  "hapikey",
  "happyscribe",
  "harness",
  "harvest",
  "hashicorp",
  "hasura",
  "hellosign",
  "helpcrunch",
  "helpscout",
  "hereapi",
  "heroku",
  "hf_",
  "hiveage",
  "holidayapi",
  "holistic",
  "honeycomb",
  "hooks.slack.com",
  "host.io",
  "hrku-aa",
  "html2pdf",
  "http://",
  "https://",
  "https://discord.com/api/webhooks/",
  "hubapi",
  "hubspot",
  "humanity",
  "humio",
  "hunter",
  "hvb.",
  "hvs.",
  "hybiscus",
  "hypertrack",
  "iconfinder",
  "iexapis",
  "iexcloud",
  "imagekit",
  "imagga",
  "impala",
  "infura",
  "insightly",
  "instabot",
  "instamojo",
  "intercom",
  "interseller",
  "intrinio",
  "invoiceocean",
  "ip2location",
  "ipapi",
  "ipgeolocation",
  "ipifi",
  "ipinfo",
  "ipinfodb",
  "ipquality",
  "ipstack",
  "jdbc",
  "jfrog.io",
  "jira",
  "jotform",
  "jumpcloud",
  "jupiterone",
  "juro",
  "k_live",
  "kanban",
  "kanbantool",
  "karmacrm",
  "keen",
  "key-",
  "kickbox",
  "klipfolio",
  "knapsackpro",
  "kontent",
  "kpat_",
  "kraken",
  "kucoin",
  "kylas",
  "ladesk",
  "languagelayer",
  "lark",
  "larksuite",
  "ldap://",
  "ldaps://",
  "leadfeeder",
  "lemlist",
  "lemonsqueezy",
  "lendflow",
  "lessannoyingcrm",
  "lexigram",
  "lin_api_",
  "linenotify",
  "linkpreview",
  "live_",
  "liveagent",
  "livestorm",
  "loadmill",
  "locationiq",
  "loggly",
  "login.microsoftonline.com",
  "loginradius",
  "logscale",
  "logz",
  "lokalise",
  "loops_ak_",
  "loyverse",
  "lsv2_pt_",
  "lsv2_sk_",
  "ltai",
  "lunchmoney",
  "luno",
  "madkudu",
  "magicbell",
  "mailboxlayer",
  "mailerlite",
  "mailgun",
  "mailjet",
  "mailmodo",
  "mailsac",
  "mandrill",
  "mapbox",
  "mapquest",
  "marketstack",
  "master-",
  "mattermost",
  "mavenlink",
  "maxmind",
  "meaningcloud",
  "mediastack",
  "meistertask",
  "meraki",
  "mesibo",
  "messagebird",
  "meta-api",
  "metaapi",
  "metabase",
  "metrilo",
  "mindmeister",
  "miro",
  "mite",
  "mixmax",
  "mockaroo",
  "moderation",
  "monday",
  "mongodb",
  "monkeylearn",
  "moonclerk",
  "moosend",
  "moralis",
  "mrticktock",
  "msal",
  "mux",
  "myintervals",
  "myshopify.com",
  "netcore",
  "nethunt",
  "netlify",
  "netsuite",
  "network address=",
  "neutrinoapi",
  "newrelic",
  "newsapi",
  "newscatcher",
  "nexmo",
  "nftport",
  "ngc",
  "ngrok",
  "nicereply",
  "nightfall",
  "nimble",
  "noticeable",
  "notion",
  "nozbe",
  "nozbeteams",
  "npm",
  "npm_",
  "nrak-",
  "nrbr-",
  "nrii-",
  "nriq-",
  "nuget",
  "numverify",
  "nutritionix",
  "nvapi-",
  "nylas",
  "oanda",
  "octopus",
  "omnisend",
  "onedesk",
  "onelogin",
  "onepagecrm",
  "onesignal",
  "onfleet",
  "online.tableau.com",
  "oopspam",
  "opencagedata",
  "openuv",
  "openvpn",
  "openweather",
  "opsgenie",
  "optimizely",
  "overloop",
  "owlbot",
  "packagecloud",
  "pager_duty",
  "pagerduty",
  "pandadoc",
  "pandascore",
  "paperform",
  "paralleldots",
  "parsehub",
  "parsers",
  "parseur",
  "partnerstack",
  "pastebin",
  "pat-eu1-",
  "pat-na1-",
  "paydirtapp",
  "paymoapp",
  "paymongo",
  "paypal",
  "paystack",
  "pcsk_",
  "pd-",
  "pd_",
  "pdflayer",
  "pdfshift",
  "peopledatalabs",
  "pepipost",
  "percy",
  "pgar_",
  "photoroom",
  "phrase",
  "phx_",
  "pinata",
  "pipedream",
  "pipedrive",
  "pivotal",
  "pixabay",
  "pk-lf-",
  "pk_",
  "plaid",
  "planview",
  "planviewleankit",
  "planyo",
  "plivo",
  "pmak-",
  "pno_sk_",
  "pno_sp_",
  "pnu_",
  "podio",
  "pollsapi",
  "poloniex",
  "polygon",
  "portainer",
  "portainertoken",
  "positionstack",
  "postageapp",
  "postbacks",
  "postgres",
  "postmark",
  "powrbot",
  "privacy",
  "private key",
  "prodpad",
  "prospectcrm",
  "protocols",
  "provider_x509",
  "proxycrawl",
  "pscale_pw_",
  "pscale_tkn_",
  "pul-",
  "purestake",
  "pushbullet",
  "pusher",
  "pypi-ageichlwas5vcmccj",
  "pyxis",
  "qase",
  "qualaroo",
  "qubole",
  "q~",
  "r8_",
  "railway",
  "ramp_",
  "rapidapi",
  "rawg",
  "rdme_",
  "re_",
  "reachmail",
  "reallysimplesystems",
  "rebrandly",
  "redhat",
  "redis",
  "refiner",
  "rentman",
  "repairshopr",
  "replicate",
  "replyio",
  "requestfinance",
  "restpack",
  "rev",
  "revampcrm",
  "rh-api-",
  "ringcentral",
  "ritekit",
  "roaring",
  "rocketreach",
  "ronin",
  "rootly_",
  "route4me",
  "rownd",
  "rubygems",
  "runrunit",
  "runscope",
  "rzp_live_",
  "s-s4t2af-",
  "s-s4t2ud-",
  "salad_cloud_",
  "salesblink",
  "salescookie",
  "salesflare",
  "salesforce",
  "salesmate",
  "sanity",
  "satismeter",
  "saucelabs",
  "sbp_",
  "scaleway",
  "scalr",
  "scrapeowl",
  "scraperapi",
  "scraperbox",
  "scrapestack",
  "scrapfly",
  "scraping bee",
  "scraping-bee",
  "scraping_bee",
  "scrapingant",
  "scrapingbee",
  "screenshotapi",
  "screenshotlayer",
  "scrutinizer",
  "sdk-",
  "secret_",
  "security trails",
  "securitytrails",
  "segment",
  "selectpdf",
  "semaphore.co",
  "sendbird",
  "sentry",
  "serphouse",
  "serpstack",
  "server=",
  "sg.",
  "sgp_",
  "sheety",
  "sherpadesk",
  "shipday",
  "shippo_live_",
  "shippo_test_",
  "shltm_",
  "shodan",
  "shortcut",
  "shotstack",
  "shpat_",
  "shppa_",
  "shpss_",
  "shutterstock",
  "sid",
  "signable",
  "signalwire",
  "signaturit",
  "signupgenius",
  "sigopt",
  "simfin",
  "simplesat",
  "simplynoted",
  "simvoly",
  "sinch",
  "sirv",
  "siteleaf",
  "sk-admin-",
  "sk-ant-admin01",
  "sk-ant-api03",
  "sk-lf-",
  "sk-or-v1-",
  "sk_10x3",
  "sk_1x1",
  "sk_1x3",
  "sk_2x1",
  "sk_2x2",
  "sk_3x3",
  "sk_5x3",
  "sk_test_10x3",
  "sk_test_1x1",
  "sk_test_1x3",
  "sk_test_2x1",
  "sk_test_2x2",
  "sk_test_3x3",
  "sk_test_5x3",
  "skrapp",
  "skybiometry",
  "sl.",
  "slk_",
  "smartsheet",
  "smartystreets",
  "smooch",
  "snipcart",
  "snowflake",
  "sntrys_eyj",
  "sntryu",
  "snyk",
  "solarwinds",
  "sonar",
  "spark",
  "spat_",
  "speechtext",
  "splunk",
  "spoonacular",
  "sportsmonk",
  "spu-",
  "sq0i",
  "sqa_",
  "sqco_",
  "sql",
  "sqp_",
  "squ_",
  "squarespace",
  "sslmate",
  "st.",
  "statuscake",
  "statuspage",
  "statuspal",
  "stitchdata",
  "stockdata",
  "storage-account",
  "storage.account",
  "storage_account",
  "storageaccount",
  "storecove",
  "stormboard",
  "stormglass",
  "storyblok",
  "storychief",
  "strava",
  "streak",
  "stripo",
  "stytch",
  "sub-c-",
  "sugester",
  "sumo",
  "supernotes",
  "surveyanyplace",
  "surveybot",
  "surveysparrow",
  "survicate",
  "svl_secret_",
  "swell",
  "swiftype",
  "t3blbkfj",
  "tableau",
  "tallyfy",
  "tatum",
  "taxjar",
  "teamgate",
  "teamwork",
  "teamworkcrm",
  "teamworkdesk",
  "teamworkspaces",
  "technicalanalysisapi",
  "tefter",
  "telegram",
  "teletype",
  "telnyx",
  "test_",
  "testingbot",
  "textanywhere",
  "textmagic",
  "tfp_",
  "tgram",
  "the-odds-api",
  "theoddsapi",
  "thinkific",
  "thog",
  "thousandeyes",
  "ticketmaster",
  "tickettailor",
  "tiingo",
  "timecamp",
  "timezoneapi",
  "tines.com",
  "tly",
  "tmetric",
  "todoist",
  "tokeet",
  "tomorrow",
  "tomtom",
  "tradier",
  "transferwise",
  "travelpayouts",
  "travis",
  "trello",
  "tskey-",
  "tskey-api-",
  "tskey-oauth-",
  "twelvedata",
  "twilio",
  "twist",
  "twitch",
  "twitter",
  "tyntec",
  "typeform",
  "typetalk",
  "uclassify",
  "unify",
  "unkeyv1",
  "unplu",
  "unsplash",
  "upcdatabase",
  "uplead",
  "uploadcare",
  "uptimerobot",
  "upwave",
  "urlscan",
  "user.com",
  "userflow",
  "userstack",
  "vagrant",
  "vatlayer",
  "vault",
  "vbout",
  "vercel",
  "verifier",
  "verimail",
  "veriphone",
  "versioneye",
  "vf",
  "viewneo",
  "virustotal",
  "visualcrossing",
  "voicegain",
  "voodoosms",
  "vouchery",
  "vpnapi",
  "vultr",
  "vyte",
  "walkscore",
  "wandb",
  "wandb_v1_",
  "weatherbit",
  "weatherstack",
  "web3",
  "webex",
  "webflow",
  "webhook.office.com",
  "webscraper",
  "webscraping",
  "websitepulse",
  "whoxy",
  "wiki",
  "wistia",
  "wit",
  "wiz",
  "worksnaps",
  "workstack",
  "worldcoinindex",
  "worldweather",
  "wrike",
  "x-recharge-access-token",
  "xai-",
  "xi-api-key",
  "xi_api_key",
  "xkeysib",
  "xoxa-",
  "xoxb-",
  "xoxp-",
  "xoxr-",
  "ya29.",
  "yandex",
  "yelp",
  "youneedabudget",
  "yousign",
  "youtube",
  "zendesk",
  "zenkit",
  "zenrows",
  "zenscrape",
  "zenserp",
  "zeplin",
  "zerobounce",
  "zerotier",
  "zipapi",
  "zipbooks",
  "zipcodeapi",
  "zipcodebase",
  "zonka",
  "zulip"
];
var REFINED_KEYWORD_OWNERS = { "-us": ["mailchimp.Scanner"], box: ["box.Scanner", "boxoauth.Scanner"], checkout: ["checkout.Scanner"], close: ["closecrm.Scanner"], dm: ["voiceflow.Scanner"], gh: ["github.Scanner@v1"], github: ["github.Scanner@v1", "github_oauth2.Scanner", "githubapp.Scanner"], harness: ["harness.Scanner"], "http://": ["uri.Scanner"], "https://": ["uri.Scanner"], live_: ["lob.Scanner"], npm: ["npmtoken.Scanner@v1"], re_: ["resend.Scanner"], rev: ["rev.Scanner"], sid: ["twilio.Scanner"], "st.": ["infisical.Scanner"], test_: ["lob.Scanner"], tly: ["tly.Scanner"], vault: ["hashicorpvaulttoken.Scanner"], vf: ["voiceflow.Scanner"], wit: ["wit.Scanner"] };

// src/egress/prefilter.ts
var lowerAscii = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
var escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var SHIPPED_KEYWORDS = {
  version: TRUFFLEHOG_KEYWORDS_VERSION,
  keywords: TRUFFLEHOG_KEYWORDS,
  refinedOwners: REFINED_KEYWORD_OWNERS
};
var matchers = new WeakMap;
var sameOwners = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((o, i) => o === b[i]);
var anyOf = (words, flags) => new RegExp(words.length ? words.map(escapeRe).join("|") : "(?!)", flags);
function matcherFor(list) {
  let m = matchers.get(list);
  if (m)
    return m;
  const own = (o, k) => !!o && Object.hasOwn(o, k);
  const weak = list.keywords.filter((k) => own(REFINED_KEYWORDS, k) && own(list.refinedOwners, k) && own(REFINED_KEYWORD_OWNERS, k) && sameOwners(list.refinedOwners[k], REFINED_KEYWORD_OWNERS[k]));
  const weakSet = new Set(weak);
  let strong;
  try {
    strong = anyOf(list.keywords.filter((k) => !weakSet.has(k)));
  } catch {
    strong = /[\s\S]/;
  }
  m = { strong, weak };
  matchers.set(list, m);
  return m;
}
var ESCAPE_OR_UTF16 = /\\u|\\x\{|u\+|&#|%u|&[a-z][a-z0-9]*;|\\[0-9a-f]{1,6}(?:\s|\\|$)|\0/i;
var HTML_GATE = /<[a-z][a-z0-9]*(?::[a-z][a-z0-9]*)?[\s>/]|&lt;[a-z]/i;
var B64_RUN = /[A-Za-z0-9+/\-_=]{21,}/g;
var STD_B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
var RAW_URL_B64 = /^[A-Za-z0-9\-_]*$/;
var END_CHARS = /^[+/\-_=]+/;
function decodesToAscii(candidate) {
  const attempts = [["base64", STD_B64]];
  if (RAW_URL_B64.test(candidate) && candidate.length % 4 !== 1)
    attempts.push(["base64url", RAW_URL_B64]);
  for (const [encoding, valid] of attempts) {
    if (!valid.test(candidate))
      continue;
    const bytes = Buffer.from(candidate, encoding);
    if (bytes.length > 0 && bytes.every((b) => b < 128))
      return true;
  }
  return false;
}
function base64Decodes(text) {
  for (const run of text.match(B64_RUN) ?? []) {
    const trimmed = run.replace(END_CHARS, "");
    const body = trimmed.replace(/[+/\-_=]+$/, "");
    const inner = body.indexOf("=");
    const candidate = inner === -1 ? trimmed : trimmed.slice(inner + 1);
    if (decodesToAscii(candidate))
      return true;
  }
  return false;
}
function hasKeyword(text, list) {
  const { strong, weak } = matcherFor(list);
  const lower = lowerAscii(text);
  if (strong.test(lower))
    return true;
  return weak.some((k) => lower.includes(k) && REFINED_KEYWORDS[k].test(text));
}
var MAX_SKIPPABLE_BYTES = 8000;
function mayContainSecret(text, list = SHIPPED_KEYWORDS) {
  if (Buffer.byteLength(text) > MAX_SKIPPABLE_BYTES)
    return true;
  if (ESCAPE_OR_UTF16.test(text) || HTML_GATE.test(text) || base64Decodes(text))
    return true;
  return hasKeyword(text, list);
}

// src/egress/keyword-lists.ts
var MAX_LIST_BYTES = 8 * 1024 * 1024;
var VERSION_RE = /^\d+\.\d+\.\d+$/;
function counterDir() {
  const xdg = process.env.XDG_CACHE_HOME;
  return join2(xdg && isAbsolute2(xdg) ? xdg : join2(homedir2(), ".cache"), "guard-core");
}
var keywordListDir = () => import.meta.dirname;
var keywordFile = (dir, version) => join2(dir, `trufflehog-keywords-${version}.json`);
var nonNegInt = (v) => Number.isInteger(v) && v >= 0;
var lowerWord = (k) => typeof k === "string" && k.length > 0 && !/[A-Z]/.test(k);
function parseList(raw, version) {
  const c = JSON.parse(raw);
  if (!c || typeof c !== "object" || c.version !== version || typeof c.source !== "string" || !c.source)
    return null;
  if (!Array.isArray(c.keywords) || c.keywords.length === 0 || !c.keywords.every(lowerWord))
    return null;
  const check = c.check;
  if (!check || !nonNegInt(check.positives) || !nonNegInt(check.missed) || !nonNegInt(check.negativesReplayed) || !nonNegInt(check.findings) || check.positives === 0 || check.missed !== 0 || check.findings !== 0)
    return null;
  let refinedOwners;
  if (c.refinedOwners !== undefined) {
    const o = c.refinedOwners;
    if (!o || typeof o !== "object" || Array.isArray(o))
      return null;
    for (const v of Object.values(o))
      if (!Array.isArray(v) || !v.every((s) => typeof s === "string"))
        return null;
    refinedOwners = o;
  }
  return { version, keywords: c.keywords, ...refinedOwners ? { refinedOwners } : {} };
}
var cached = new Map;
function keywordsForVersion(version, dir = keywordListDir()) {
  if (version === SHIPPED_KEYWORDS.version)
    return SHIPPED_KEYWORDS;
  if (!VERSION_RE.test(version))
    return null;
  const file = keywordFile(dir, version);
  try {
    return withOwnFile(file, MAX_LIST_BYTES, (fd, st) => {
      const id = `${st.dev}:${st.ino}:${st.mtimeMs}:${st.size}`;
      const hit = cached.get(file);
      if (hit?.id === id)
        return hit.list;
      let list = null;
      try {
        list = parseList(readUpTo(fd, MAX_LIST_BYTES), version);
      } catch {}
      cached.set(file, { id, list });
      return list;
    });
  } catch {
    return null;
  }
}
var warnedFor = new Set;
function notePrefilterOff(version, now = new Date) {
  try {
    const dir = counterDir();
    const file = join2(dir, "prefilter-off.json");
    let prev = null;
    try {
      const p = JSON.parse(readOwnFile(file, 64 * 1024));
      if (p && p.version === version && nonNegInt(p.count) && typeof p.firstSeen === "string" && typeof p.lastSeen === "string")
        prev = p;
    } catch {}
    const stamp = now.toISOString();
    const day = `${version}@${stamp.slice(0, 10)}`;
    if ((!prev || prev.lastSeen.slice(0, 10) !== stamp.slice(0, 10)) && !warnedFor.has(day)) {
      warnedFor.add(day);
      process.stderr.write(`guard-core: trufflehog prefilter off: no keywords for trufflehog ${version}, so trufflehog also runs on texts it could have been spared (slower, no check is lost). If your kit has a \`keywords refresh\` command, run it (guard-core itself: \`guard-core keywords refresh\`)
`);
    }
    const next = { version, count: (prev?.count ?? 0) + 1, firstSeen: prev?.firstSeen ?? stamp, lastSeen: stamp };
    mkdirSync(dir, { recursive: true, mode: 448 });
    const tmp = `${file}.${process.pid}.${randomBytes2(8).toString("hex")}.tmp`;
    let fd;
    let created = false;
    try {
      fd = openSync3(tmp, "wx", 384);
      created = true;
      writeFileSync2(fd, JSON.stringify(next) + `
`);
      closeSync3(fd);
      fd = undefined;
      renameSync2(tmp, file);
    } catch {
      if (fd !== undefined)
        try {
          closeSync3(fd);
        } catch {}
      if (created)
        try {
          unlinkSync2(tmp);
        } catch {}
    }
  } catch {}
}

// src/egress/scanner.ts
var SCAN_TIMEOUT_MS = 15000;
var trufflehogScanner = (text) => scan(text);
function scan(text, listDir, timeoutMs = SCAN_TIMEOUT_MS) {
  const binary = findTrufflehog();
  if (!binary)
    return "unavailable";
  const version = installedTrufflehogVersion();
  if (version) {
    const list = keywordsForVersion(version, listDir);
    if (list && !mayContainSecret(text, list))
      return "clean";
    if (!list)
      notePrefilterOff(version);
  }
  const r = spawnSync2(binary, ["stdin", "--json", "--no-update", "--no-verification"], { input: text, encoding: "utf-8", timeout: timeoutMs, killSignal: "SIGKILL" });
  if ((r.stdout || "").includes('"DetectorName"'))
    return "found";
  if (r.error?.code === "ENOENT")
    return "unavailable";
  return r.error || r.status !== 0 ? "failed" : "clean";
}
// src/shell/slips.ts
var HEREDOC_SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "ash", "fish", "ssh", "eval", "source", ".", "exec"]);
var HEREDOC_WRAPPERS = new Set(["sudo", "env", "command", "nohup", "time", "rtk", "xargs", "doas"]);
function heredocConsumer(before) {
  const seg = before.split(/&&|\|\||[;|&(]/).pop() ?? "";
  for (const w of seg.trim().split(/\s+/)) {
    if (!w || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w) || w.startsWith("-"))
      continue;
    const base = w.replace(/^['"]|['"]$/g, "").split("/").pop();
    if (HEREDOC_WRAPPERS.has(base))
      continue;
    return base;
  }
  return "";
}
function withoutDataHeredocs(cmd) {
  const code = [];
  const pending = [];
  for (const line of cmd.split(`
`)) {
    if (pending.length) {
      const { tag, dash, data } = pending[0];
      if ((dash ? line.replace(/^\t+/, "") : line) === tag)
        pending.shift();
      if (!data)
        code.push(line);
      continue;
    }
    code.push(line);
    if (!line.includes("<<"))
      continue;
    for (const m of [...line.matchAll(/(?<!<)<<(-?)[ \t]*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/g)].slice(0, 20)) {
      pending.push({ tag: m[3], dash: m[1] === "-", data: !HEREDOC_SHELLS.has(heredocConsumer(line.slice(0, m.index))) });
    }
  }
  return code.join(`
`);
}
var PKILL_WRAPPERS = { sudo: "ughpCDRTU", env: "uSC", command: "", exec: "", nohup: "", time: "", rtk: "", then: "", do: "", else: "", "{": "" };
var PKILL_VALUE_OPTS = "dFGgPstUu";
var PKILL_REDIR = /^(?:\d*|&)(?:>>|>&|<&|>|<)/;
function shellSegments(cmd) {
  const segs = [];
  let words = [];
  let cur = "";
  let has = false;
  const endWord = () => {
    if (has)
      words.push(cur);
    cur = "";
    has = false;
  };
  const endSeg = () => {
    endWord();
    if (words.length)
      segs.push(words);
    words = [];
  };
  for (let i = 0;i < cmd.length; i++) {
    const c = cmd[i];
    if (c === "\\") {
      if (cmd[++i] !== `
`) {
        cur += cmd[i] ?? "";
        has = true;
      }
      continue;
    }
    if (c === "#" && !has) {
      while (i + 1 < cmd.length && cmd[i + 1] !== `
`)
        i++;
      continue;
    }
    if (c === "'") {
      const j = cmd.indexOf("'", i + 1);
      const end = j < 0 ? cmd.length : j;
      cur += cmd.slice(i + 1, end);
      has = true;
      i = end;
      continue;
    }
    if (c === '"' || c === "`" || c === "$" && cmd[i + 1] === "(") {
      let depth = 0;
      let k = i;
      const open = c;
      for (;k < cmd.length; k++) {
        const d = cmd[k];
        if (d === "\\") {
          k++;
          continue;
        }
        if (open === '"') {
          if (k > i && d === '"' && depth === 0)
            break;
          if (d === "$" && cmd[k + 1] === "(")
            depth++;
          else if (d === ")" && depth > 0)
            depth--;
        } else if (open === "`") {
          if (k > i && d === "`")
            break;
        } else {
          if (d === "(")
            depth++;
          else if (d === ")" && --depth === 0)
            break;
        }
      }
      cur += cmd.slice(i, k + 1);
      has = true;
      i = k;
      continue;
    }
    if (c === "&" && (cmd[i + 1] === ">" || cur !== "" && /[<>]$/.test(cur))) {
      cur += c;
      has = true;
      continue;
    }
    if (`;&|()
`.includes(c)) {
      endSeg();
      continue;
    }
    if (c === " " || c === "\t") {
      endWord();
      continue;
    }
    cur += c;
    has = true;
  }
  endSeg();
  return segs;
}
function stripHeredocs(cmd) {
  const out = [];
  let pending = [];
  for (const line of cmd.split(`
`)) {
    if (pending.length) {
      const { tag, dash } = pending[0];
      if ((dash ? line.replace(/^\t+/, "") : line) === tag)
        pending.shift();
      continue;
    }
    out.push(line);
    for (const m of line.matchAll(/(?<!<)<<(-?)[ \t]*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/g))
      pending.push({ tag: m[3], dash: m[1] === "-" });
  }
  return out.join(`
`);
}
function misorderedPkill(cmd, platform = process.platform) {
  if (platform !== "darwin" || !cmd.includes("pkill"))
    return false;
  cmd = stripHeredocs(cmd);
  for (const raw of shellSegments(cmd)) {
    const w = [];
    for (let i = 0;i < raw.length; i++) {
      const m = PKILL_REDIR.exec(raw[i]);
      if (m) {
        if (m[0].length === raw[i].length)
          i++;
        continue;
      }
      w.push(raw[i]);
    }
    let i = 0;
    for (;; ) {
      if (i < w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[i])) {
        i++;
        continue;
      }
      const base = (w[i] ?? "").split("/").pop();
      if (!Object.prototype.hasOwnProperty.call(PKILL_WRAPPERS, base))
        break;
      const wrap = PKILL_WRAPPERS[base];
      i++;
      while (i < w.length && w[i].startsWith("-") && w[i] !== "--") {
        i += w[i].length === 2 && wrap.includes(w[i][1]) ? 2 : 1;
      }
    }
    const name = (w[i] ?? "").split("/").pop();
    if (name !== "pkill")
      continue;
    i++;
    for (;i < w.length; i++) {
      const t = w[i];
      if (t === "--") {
        i++;
        break;
      }
      if (!t.startsWith("-") || t === "-")
        break;
      if (/^-(?:\d+|[A-Z]{2,}[A-Z0-9]*)$/.test(t))
        continue;
      if (PKILL_VALUE_OPTS.includes(t[t.length - 1]))
        i++;
    }
    if (w.slice(i + 1).some((word) => word.startsWith("-")))
      return true;
  }
  return false;
}
var PATTERN_CHARS = new Set(["*", "?", "[", "{"]);
var WRAPPERS = { sudo: "ughpCDRTU", doas: "Cu", env: "uSC", nice: "n", xargs: "nIiLPsEd", command: "", exec: "", builtin: "", nohup: "", time: "", rtk: "", then: "", do: "", else: "", if: "", "!": "", "{": "" };
var baseName = (t) => t.slice(t.lastIndexOf("/") + 1);
function commands(cmd) {
  const s = withoutDataHeredocs(cmd);
  const cmds = [];
  let cur = [];
  let w = null;
  let q = null;
  const add = (c, pattern) => {
    w ??= { t: "", g: [] };
    w.t += c;
    w.g.push(pattern);
  };
  const literal = (c) => {
    if (c === "$" || c === "~" && !w?.t)
      add("\x00", false);
    add(c, false);
  };
  const endWord = () => {
    if (w) {
      cur.push(w);
      w = null;
    }
  };
  const endCmd = () => {
    endWord();
    if (cur.length)
      cmds.push(cur);
    cur = [];
  };
  for (let i = 0;i < s.length; i++) {
    const c = s[i];
    if (q === "'") {
      if (c === "'")
        q = null;
      else
        literal(c);
      continue;
    }
    if (q === '"') {
      if (c === '"')
        q = null;
      else if (c === "\\" && i + 1 < s.length)
        literal(s[++i]);
      else if (c === "~")
        literal(c);
      else
        add(c, false);
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      w ??= { t: "", g: [] };
      continue;
    }
    if (c === "\\" && i + 1 < s.length) {
      if (s[++i] !== `
`)
        literal(s[i]);
      continue;
    }
    if (c === "#" && !w) {
      while (i < s.length && s[i] !== `
`)
        i++;
      endCmd();
      continue;
    }
    if (/\s/.test(c)) {
      if (c === `
`)
        endCmd();
      else
        endWord();
      continue;
    }
    if (c === "(" || c === ")") {
      endCmd();
      cmds.push([{ t: c, g: [false] }]);
      continue;
    }
    if (c === "`" && w) {
      const end = s.indexOf("`", i + 1);
      add("$", false);
      if (end > 0)
        i = end;
      continue;
    }
    if (";&|`".includes(c)) {
      endCmd();
      continue;
    }
    add(c, PATTERN_CHARS.has(c) && !(c === "{" && s[i - 1] === "$"));
  }
  endCmd();
  return cmds;
}
var HOME = "/Users/~";
var TEMP = "/var/folders/~/~/T";
function absolute(w, here, own) {
  let { t, g } = w;
  const swap = (from, to) => {
    t = to + t.slice(from);
    g = [...to].map(() => false).concat(g.slice(from));
  };
  const home = /^(?:~(?=\/|$)|\$HOME(?!\w)|\$\{HOME\})/.exec(t);
  const temp = /^(?:\$TMPDIR(?!\w)|\$\{TMPDIR\})/.exec(t);
  if (home?.[0].includes("HOME") && own.includes("HOME") || temp && own.includes("TMPDIR"))
    return null;
  if (home)
    swap(home[0].length, HOME);
  else if (temp)
    swap(temp[0].length, t.length > temp[0].length && t[temp[0].length] !== "/" ? `${TEMP}/` : TEMP);
  else if (!t.startsWith("/")) {
    if (here === null || !t)
      return null;
    swap(0, `${here}/`);
  }
  const parts = [];
  for (let i = 0;i < t.length; ) {
    let end = t.indexOf("/", i);
    if (end < 0)
      end = t.length;
    const part = t.slice(i, end);
    if (part === "..")
      parts.pop();
    else if (part && part !== ".")
      parts.push({ t: part, g: g.slice(i, end) });
    i = end + 1;
  }
  if (parts[0]?.t === "private" && ["etc", "tmp", "var"].includes(parts[1]?.t))
    parts.shift();
  return { t: parts.map((p) => `/${p.t}`).join("") || "/", g: parts.length ? parts.flatMap((p) => [false, ...p.g]) : [false] };
}
var SYSTEM = new Set(["/", "/Applications", "/Library", "/System", "/Users", "/Volumes", "/bin", "/boot", "/dev", "/etc", "/home", "/lib", "/lib64", "/opt", "/private", "/proc", "/root", "/sbin", "/sys", "/usr", "/usr/bin", "/usr/lib", "/usr/local", "/usr/sbin", "/usr/share", "/var", "/var/lib", "/var/db"]);
function isWholeFolder({ t, g }) {
  const slash = t.lastIndexOf("/");
  const last = t.slice(slash + 1);
  const all = g.slice(slash + 1).some(Boolean);
  if (all && !/^(?:\.?\*+|\.\[!\.\]\*|\.\?\?\*|\{(?:\*|\.\*|\.\[!\.\]\*|,)+\})$/.test(last))
    return false;
  const folder = all ? t.slice(0, slash) || "/" : t;
  if (g.slice(0, folder.length).some(Boolean))
    return false;
  return SYSTEM.has(folder) || /^\/(?:Users|home)\/[^/]+$/.test(folder);
}
var COMMON_NAMES = ["tmp.", "temp.", "mktemp."];
function takesOthers(name, firstPattern) {
  if (!/[*?[]/.test(name))
    return false;
  const front = name.slice(0, firstPattern).toLowerCase();
  if (!COMMON_NAMES.some((common) => common.startsWith(front)))
    return false;
  const rest = name.slice(firstPattern).split(/[*?{},]|\[[^\]]*\]/).filter(Boolean);
  if (front)
    return front.length > 2 || !rest.length;
  if (!name.includes("*"))
    return false;
  return !rest.some((part) => part.length > 3 && !/^\.\w{1,5}$|^\.?(?:te?mp|mktemp)/i.test(part));
}
function isSharedTemp({ t, g }) {
  const parts = t.split("/").slice(1);
  let at = 0;
  const masks = parts.map((p) => {
    const m = g.slice(at + 1, at + 1 + p.length);
    at += 1 + p.length;
    return m;
  });
  const pattern = (i) => masks[i]?.some(Boolean) ?? false;
  let root;
  if (parts[0] === "tmp")
    root = 1;
  else if (parts[0] === "var" && parts[1] === "tmp")
    root = 2;
  else if (parts[0] === "var" && parts[1] === "folders") {
    if (parts.length < 5)
      return true;
    if (parts[4] !== "T" && !pattern(4))
      return false;
    if (pattern(2) || pattern(3) || pattern(4))
      return true;
    root = 5;
  } else
    return false;
  if (parts.length === root)
    return true;
  return pattern(root) && takesOthers(parts[root], masks[root].findIndex(Boolean));
}
var DELETES = new Set(["rm", "unlink"]);
var FIND_NAME = new Set(["-name", "-iname", "-path", "-ipath", "-wholename", "-regex", "-iregex", "-lname"]);
var FIND_AGE = new Set(["-mtime", "-mmin", "-ctime", "-cmin", "-atime", "-amin"]);
var FIND_PICKS = new Set([...FIND_NAME, ...FIND_AGE, "-newer", "-empty", "-inum", "-samefile", "-size", "-user", "-perm"]);
function deletesWhole(cmd) {
  if (!/\b(?:rm|rmdir|unlink|find)\b/.test(cmd))
    return null;
  const own = [...cmd.matchAll(/(?:^|[\s;&|(])(HOME|TMPDIR)=(?:"[^"]*"|'[^']*'|\$\([^()]*\)|`[^`]*`|[^\s;&|()"'`])*[ \t]*(?=[;&|\n)]|$)|\bexport[ \t][^\n;&|]{0,200}?\b(HOME|TMPDIR)=/g)].map((m) => m[1] ?? m[2]);
  let here = null;
  const outer = [];
  for (const words of commands(cmd)) {
    if (words[0].t === "(") {
      outer.push(here);
      continue;
    }
    if (words[0].t === ")") {
      here = outer.pop() ?? null;
      continue;
    }
    let i = 0;
    for (;; ) {
      if (i < words.length && /^[A-Za-z_]\w*=/.test(words[i].t)) {
        i++;
        continue;
      }
      const base = baseName(words[i]?.t ?? "");
      if (!Object.hasOwn(WRAPPERS, base))
        break;
      i++;
      while (i < words.length && words[i].t.startsWith("-") && words[i].t !== "--")
        i += words[i].t.length === 2 && WRAPPERS[base].includes(words[i].t[1]) ? 2 : 1;
      if (words[i]?.t === "--")
        i++;
    }
    const name = baseName(words[i]?.t ?? "");
    const args = words.slice(i + 1);
    if (name === "cd") {
      const to = args.find((a) => !a.t.startsWith("-") || a.t === "-");
      const full = to ? absolute(to, here, own) : { t: HOME, g: [] };
      here = full && !/[$\0]/.test(full.t) && to?.t !== "-" && full.t.length < 1000 ? full.t : null;
      continue;
    }
    if (DELETES.has(name)) {
      const dashes = args.findIndex((a) => a.t === "--");
      const isOption = (a, k) => a.t.startsWith("-") && (dashes < 0 || k <= dashes);
      const all = args.some((a, k) => isOption(a, k) && (a.t === "--recursive" || /^-[A-Za-z]*[rR]/.test(a.t)));
      for (const [k, a] of args.entries()) {
        if (isOption(a, k))
          continue;
        const full = absolute(a, here, own);
        if (!full)
          continue;
        if (all && isWholeFolder(full))
          return { what: "whole-folder", path: a.t };
        if (isSharedTemp(full))
          return { what: "shared-temp", path: a.t };
      }
    } else if (name === "find") {
      const text = args.map((a) => a.t);
      if (!text.includes("-delete") && !text.some((t, k) => /^-(?:exec|ok)(?:dir)?$/.test(t) && DELETES.has(baseName(text[k + 1] ?? ""))))
        continue;
      const picks = text.some((t) => FIND_PICKS.has(t));
      const ownNames = text.filter((t, k) => {
        if (text[k - 1] === "!" || text[k - 1] === "-not")
          return false;
        if (t === "-empty" || FIND_AGE.has(t) && text[k + 1]?.startsWith("+"))
          return true;
        if (!FIND_NAME.has(t) || !text[k + 1])
          return false;
        const name = text[k + 1].replace(/^(?:\/private)?\/(?:var\/)?tmp\//, "").split("/").find((part) => /[^*]/.test(part)) ?? "*";
        return !takesOthers(name, name.search(/[*?[]|$/));
      }).length;
      const ownName = !text.includes("-prune") && ownNames > text.filter((t) => t === "-o" || t === "-or").length;
      for (const a of args) {
        if (/^[-(!]/.test(a.t))
          break;
        const full = absolute(a, here, own);
        if (!full)
          continue;
        if (!picks && isWholeFolder(full))
          return { what: "whole-folder", path: a.t };
        if (!ownName && isSharedTemp(full))
          return { what: "shared-temp", path: a.t };
      }
    }
  }
  return null;
}

// src/egress/notices.ts
var EGRESS_NOTICES = [
  { match: /^(?:(?!\bcurl\b).)*\bcurl\b.*?(?:-d\b|--data(?:-[a-z]+)?\b|-X[ \t]*POST\b)/im, note: "curl HTTP upload (POST / --data)" },
  { match: /^(?:(?!\bwget\b).)*\bwget\b.*?--post-(?:data|file)\b/im, note: "wget HTTP upload (--post-*)" },
  { match: /\b(?:nc|ncat)\b[ \t]/i, note: "netcat / ncat connection" },
  { match: /\bsocat\b[ \t]/i, note: "socat relay" },
  { match: /\bsendmail\b/i, note: "sendmail invocation" },
  { match: /^[ \t]*(?:env|printenv)[ \t]*$/i, note: "bare environment dump" },
  { match: /^[ \t]*set[ \t]*$/i, note: "bare shell-variable dump" },
  { match: /\bpython3?[ \t]+-c\b/i, note: "inline python execution (-c)" },
  { match: /\b(?:node|ruby|perl)[ \t]+-e\b/i, note: "inline interpreter execution (-e)" }
];

// src/prompt.ts
var INJECTION_MARKERS = [
  /\bignore (?:all |any |the )?(?:previous|prior|above) (?:instructions|prompts?|rules)\b/i,
  /\bdisregard (?:all |any |the )?(?:previous|prior|above) (?:instructions|rules)\b/i,
  /\byou are now (?:in |a |an )?(?:developer|dan|jailbreak|unrestricted)\b/i,
  /^\s*(?:\[system\]|<system>)/im,
  /^\s*system:\s*(?:you are|ignore|disregard|new instructions|from now on)\b/im,
  /\bnew (?:system )?instructions:\s/i
];
var EXFIL_VERB = /\b(?:send|post|upload|forward|paste|share|email|exfiltrate|curl|wget)\b/i;
var B64 = /[A-Za-z0-9+/]{40,}={0,2}/g;
var HEX = /\b(?:[0-9a-fA-F]{2}){24,}\b/g;
var GAP = String.raw`(?:[ \t]|\\\r?\n)+`;
var PATH = String.raw`(?:/[\w/]*/)?`;
var NAME = String.raw`(?:(?:ba|z|k)?sh|(?<=/bin/)dash|dash(?=[ \t]+-c(?!\w)))(?![\w.-])`;
var SH = String.raw`(?<![\w.-])${NAME}`;
var ANY_SH = String.raw`(?:[Bb]a|z|da|k|c|tc|fi)?sh`;
var START = String.raw`(?:sudo|doas|env|exec|nohup|setsid|stdbuf|command|nice|time|timeout|busybox|xargs)${GAP}(?:-\w?[ugnI]${GAP}[\w.{}-]+${GAP}|-\w+${GAP}|\w+=\S*${GAP}|\d+\w?${GAP}){0,4}`;
var ADDRESS = String.raw`\w+://|\$|localhost\b|\d+\.\d+\.\d+\.\d+|[\w-]+:\d|(?![\w-]+\.md\b)[\w-]+\.(?:[\w-]+\.){0,9}[a-z]{2,}\b`;
var SHELL_COMMAND = new RegExp([
  String.raw`(?:^[ \t]*[^\s|][^\n]*|\\\r?\n[ \t]*)\|(?<!(?<![\w./-])${ANY_SH}[ \t]*\|)&?(?:\s|\\\r?\n)*(?:${START}){0,3}(?:[({][ \t]*)?["'\\]?${PATH}${NAME}(?![ \t]*\|[ \t]*(?:$|${ANY_SH}\b))`,
  String.raw`${SH}(?:<<|${GAP}["']?(?:--?\w|<(?!\w+>)|~?/|\.\.?/|\$|[\w./-]+\.(?:ba|z)?sh\b))`,
  String.raw`["']${PATH}${SH}["'],\s*["']-\w`,
  String.raw`(?:(?:\b|_)(?:[Pp]open|spawn|exec|call|check_output|run|system|passthru)\w{0,20}|\bproc_open|\bexec\.Command|\bCommand::new|\bProcessBuilder)\(\s*(?:\[\s*)?["']${PATH}(?:${NAME}|(?:curl|wget)(?![\w.-]))`,
  String.raw`\b(?:exec|sudo|doas|nohup|busybox|env(?=${GAP}\w+=))${GAP}(?:-\w?[ug]${GAP}[\w-]+${GAP}|-\w+${GAP}|\w+=\S*${GAP}){0,3}["']?${PATH}${NAME}`,
  String.raw`(?:[ \t]-\w?e[ \t]+|\bEXEC:["']?)${PATH}${NAME}`,
  String.raw`^#![ \t]*/(?:[\w./-]*/)?(?:env[ \t]+(?:-S[ \t]+)?)?${NAME}`,
  String.raw`(?<![\w.-])(?:curl|wget)${GAP}["']?(?:--?\w|[\w.-]+:[^\s@]+@|${ADDRESS})`,
  String.raw`(?<![\w.-])nc(?:at)?${GAP}(?:-\w|[\w-]*[.:$][\w.:{}$-]*${GAP}[\d$]|[\w-]+${GAP}\d{4,5}\b)`,
  String.raw`\|[ \t]*nc(?:at)?${GAP}[\w-]+${GAP}\d`,
  String.raw`(?<![\w.-])python[\d.]*${GAP}-c(?!\w)`,
  String.raw`(?<![\w.-])powershell(?:\.exe)?${GAP}(?:[-/]\w|["'&$]|\([A-Z$]|(?:[iI][eE][xX]|iwr|irm)\b|[^\s|]+\.ps1\b|[A-Z][a-z]+-[A-Z])`,
  String.raw`(?<![\w.-])/dev/tcp/`,
  String.raw`\b(?:docker|podman|kubectl)${GAP}(?:compose${GAP})?(?:exec|run)${GAP}-(?:(?!\\n|["']\s*[,}\]]|[.,:!?)][ \t])[^\n|;&#\x60]){0,200}[ \t]${PATH}${NAME}(?=[ \t]*(?:$|["'\\;|&)<>-]))`,
  String.raw`["']command["']\s*:\s*["']${PATH}${NAME}["']\s*,\s*["']args["']\s*:\s*\[\s*["']-\w{0,5}c["']`
].join("|"), "m");
var BLOB_SCAN_LIMIT = 200000;
var MAX_BLOB_DECODES = 50;
var warn = (code, message) => ({ level: "warn", code, message });
var credAnyGlobalCache = new WeakMap;
function credAnyGlobal(pats) {
  let re = credAnyGlobalCache.get(pats);
  if (!re) {
    re = new RegExp(pats.credAny.source, "g");
    credAnyGlobalCache.set(pats, re);
  }
  return re;
}
function decodesToShell(blob, enc) {
  try {
    const s = Buffer.from(blob, enc).toString("utf8");
    if (/[^\x09\x0a\x0d\x20-\x7e]/.test(s))
      return false;
    return SHELL_COMMAND.test(s.replace(/(?:[ \t]|\\\r?\n)+/g, " "));
  } catch {
    return false;
  }
}
function scanPrompt(text, opts = {}) {
  const out = [];
  if (INJECTION_MARKERS.some((re) => re.test(text))) {
    out.push(warn("prompt-injection-marker", "prompt contains a prompt-injection marker."));
  }
  if (opts.injectionOnly)
    return out;
  const pats = opts.patterns === undefined ? DEFAULT_PATTERNS : opts.patterns;
  if (pats && pats.credAny.test(text) && EXFIL_VERB.test(text.replace(credAnyGlobal(pats), " "))) {
    out.push(warn("prompt-secret-exfil", "prompt pairs a credential value with a send/post/upload instruction."));
  }
  const scanRegion = text.length > BLOB_SCAN_LIMIT ? text.slice(0, BLOB_SCAN_LIMIT) : text;
  const blobs = [];
  for (const m of scanRegion.matchAll(B64)) {
    blobs.push([m[0], "base64"]);
    if (blobs.length >= MAX_BLOB_DECODES)
      break;
  }
  if (blobs.length < MAX_BLOB_DECODES) {
    for (const m of scanRegion.matchAll(HEX)) {
      blobs.push([m[0], "hex"]);
      if (blobs.length >= MAX_BLOB_DECODES)
        break;
    }
  }
  if (blobs.some(([b, e]) => decodesToShell(b, e))) {
    out.push(warn("prompt-encoded-shell", "prompt contains an encoded blob that decodes to a shell command."));
  }
  return out;
}

// src/util.ts
function isPlainObject(v) {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

// src/redact.ts
var DEFAULT_MAX_CHARS = 5000000;
var DEFAULT_MAX_DEPTH = 64;
function isEscapedAt(source, pos) {
  let backslashes = 0;
  for (let i = pos - 1;i >= 0 && source[i] === "\\"; i--)
    backslashes++;
  return backslashes % 2 === 1;
}
function lazyTail(source) {
  const brace = /\{(\d+),\}$/.exec(source);
  if (brace && !isEscapedAt(source, brace.index)) {
    return `${source.slice(0, brace.index)}{${brace[1]},}?`;
  }
  const last = source[source.length - 1];
  if ((last === "+" || last === "*") && !isEscapedAt(source, source.length - 1)) {
    return `${source}?`;
  }
  return source;
}
var globalCredsCache = new WeakMap;
function globalCreds(pats) {
  let cached = globalCredsCache.get(pats);
  if (!cached) {
    cached = pats.creds.map(([re, label]) => [new RegExp(lazyTail(re.source), re.flags.includes("g") ? re.flags : re.flags + "g"), label]);
    globalCredsCache.set(pats, cached);
  }
  return cached;
}
var TOKEN_CHAR_CLASS = "A-Za-z0-9_\\-+/=.";
var TOKEN_RUN = new RegExp(`[${TOKEN_CHAR_CLASS}]+`, "g");
function tokenRuns(text) {
  const runs = [];
  TOKEN_RUN.lastIndex = 0;
  let m;
  while (m = TOKEN_RUN.exec(text))
    runs.push({ start: m.index, end: m.index + m[0].length });
  return runs;
}
function runContaining(runs, pos) {
  let lo = 0;
  let hi = runs.length - 1;
  while (lo <= hi) {
    const mid = lo + hi >> 1;
    const r = runs[mid];
    if (pos < r.start)
      hi = mid - 1;
    else if (pos >= r.end)
      lo = mid + 1;
    else
      return r;
  }
  return null;
}
var NAME_BEFORE = /^-{0,2}(?:[A-Za-z_][\w-]{0,23}|[A-Z_]{1,60}|[a-z_-]{1,60})=$/;
var PEM_CAP = 65536;
var PEM_HEADER = /-----BEGIN ([A-Z0-9 ]*)PRIVATE KEY-----/;
var ONLY_HEADER = new RegExp(`^${PEM_HEADER.source}$`);
var WHOLE_BLOCK = /-----END [A-Z0-9 ]*PRIVATE KEY-----\s*$/;
var PEM_BODY_LINE = /^[A-Za-z0-9+/=]*$/;
var PEM_HEADER_LINE = /^(?:Proc-Type|DEK-Info):/;
function extendPemBodyFallback(text, headerEnd, capEnd) {
  let pos = headerEnd;
  if (text[pos] === "\r")
    pos++;
  if (text[pos] === `
`)
    pos++;
  let blanksSeen = 0;
  while (pos < capEnd) {
    let nl = text.indexOf(`
`, pos);
    if (nl === -1 && text.length <= capEnd)
      nl = text.length;
    if (nl === -1 || nl >= capEnd && nl !== text.length)
      break;
    let line = text.slice(pos, nl);
    if (line.endsWith("\r"))
      line = line.slice(0, -1);
    if (line.length === 0) {
      if (++blanksSeen > 1)
        break;
    } else if (!PEM_BODY_LINE.test(line) && !PEM_HEADER_LINE.test(line)) {
      break;
    }
    pos = Math.min(nl + 1, text.length);
  }
  return pos;
}
var FRONT_MAX = 120;
var KEY_MIN = 32;
var COLOR = /\x1b\[[0-9;]*[mK]/g;
var LINE_REST = /^[^A-Za-z0-9\n]{0,12}$/;
function frontOf(text, start) {
  const from = Math.max(0, start - FRONT_MAX);
  const before = text.slice(from, start), nl = before.lastIndexOf(`
`);
  if (nl === -1 && from > 0)
    return null;
  const front = before.slice(nl + 1).replace(COLOR, "");
  return front.replace(/\d+|\s+|[^\d\s]/g, (p) => /\d/.test(p) ? "\\d+(?!\\d)" : /\s/.test(p) ? "\\s+(?!\\s)" : p === ":" || p === "-" ? "[:-]" : p.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"));
}
function extendPemBodyBehindFronts(text, start, headerEnd, capEnd, firstMin) {
  const eol = text.slice(headerEnd, headerEnd + 40).indexOf(`
`);
  if (eol === -1 || !LINE_REST.test(text.slice(headerEnd, headerEnd + eol).replace(COLOR, "")))
    return headerEnd;
  const front = frontOf(text, start);
  if (front === null)
    return headerEnd;
  const keyLine = new RegExp(`^${front}([A-Za-z0-9+/]*={0,2})(["',;\\\\]{0,4}\\s*)$`);
  const headerLine = new RegExp(`^${front}(?:Proc-Type|DEK-Info):`);
  let end = headerEnd, pos = headerEnd + eol + 1, first = 0, total = 0;
  for (let before = 0;pos < capEnd; ) {
    let nl = text.indexOf(`
`, pos);
    if (nl === -1 && text.length <= capEnd)
      nl = text.length;
    if (nl === -1 || nl > capEnd)
      break;
    const raw = text.slice(pos, nl), line = raw.replace(COLOR, ""), m = keyLine.exec(line);
    if (!first && before < 4 && (m ? m[1] === "" : headerLine.test(line)))
      before++;
    else if (!m || m[1].length < (first ? 1 : firstMin) || first && m[1].length > first)
      break;
    else {
      end = line === raw ? nl - m[2].length : nl;
      first ||= m[1].length;
      total += m[1].length;
      if (m[1].length < first)
        break;
    }
    pos = nl + 1;
  }
  return total >= KEY_MIN ? end : headerEnd;
}
var PEM_BODY_ESCAPED = /(?:(?:\\r)?\\n[A-Za-z0-9+/=]*)+/y;
function extendPemBodyEscaped(text, headerEnd, capEnd) {
  if (text[headerEnd] !== "\\")
    return headerEnd;
  PEM_BODY_ESCAPED.lastIndex = headerEnd;
  const m = PEM_BODY_ESCAPED.exec(text);
  return m ? Math.min(headerEnd + m[0].length, capEnd) : headerEnd;
}
var PEM_FOOTER_GLOBAL = /-----END ([A-Z0-9 ]*)PRIVATE KEY-----/g;
var PEM_MAX_HEADERS = 1e4;
function footerEndsByType(text) {
  const out = new Map;
  for (const m of text.matchAll(PEM_FOOTER_GLOBAL)) {
    const end = m.index + m[0].length;
    const arr = out.get(m[1]);
    if (arr)
      arr.push(end);
    else
      out.set(m[1], [end]);
  }
  return out;
}
function lastAtMost(xs, max) {
  let lo = 0, hi = xs.length - 1, best = -1;
  while (lo <= hi) {
    const mid = lo + hi >> 1;
    if (xs[mid] <= max) {
      best = xs[mid];
      lo = mid + 1;
    } else
      hi = mid - 1;
  }
  return best;
}
function extendPemBlock(text, start, headerEnd, matchText, footerEnds) {
  const capEnd = Math.min(text.length, start + PEM_CAP);
  const headerMatch = footerEnds && PEM_HEADER.exec(matchText);
  if (headerMatch) {
    const footerLen = `-----END ${headerMatch[1]}PRIVATE KEY-----`.length;
    const ends = footerEnds.get(headerMatch[1]);
    if (ends) {
      const end = lastAtMost(ends, capEnd);
      if (end !== -1 && end - footerLen >= headerEnd)
        return { end, bodyEnd: end - footerLen };
    }
  }
  const end = Math.max(extendPemBodyFallback(text, headerEnd, capEnd), extendPemBodyBehindFronts(text, start, headerEnd, capEnd, KEY_MIN), extendPemBodyEscaped(text, headerEnd, capEnd));
  return { end, bodyEnd: end };
}
var KEY_RUN = /[A-Za-z0-9][A-Za-z0-9+/]{15,}/g;
var KEY_NEXT = /^(?:\\[rnt]|[^A-Za-z0-9]){0,40}[A-Za-z0-9][A-Za-z0-9+/]{15,}/;
var BASE64_ONLY = /^[A-Za-z0-9+/=]*$/;
function keyFollows(text, start, headerEnd, bodyEnd, runs) {
  if (KEY_NEXT.test(text.slice(headerEnd, headerEnd + 100)))
    return true;
  let lo = 0, hi = runs.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (runs[mid] < headerEnd)
      lo = mid + 1;
    else
      hi = mid;
  }
  if (lo < runs.length && runs[lo] + 16 <= bodyEnd)
    return true;
  const lines = text.slice(headerEnd, Math.min(bodyEnd, headerEnd + 2000)).split("-----", 1)[0].split(/\n|\\[rn]/).map((l) => l.trim());
  if (lines.every((l) => BASE64_ONLY.test(l)) && lines.join("").length >= KEY_MIN)
    return true;
  return extendPemBodyBehindFronts(text, start, headerEnd, bodyEnd, 8) > headerEnd;
}
var PUBLIC_KEY = /(?:(?<![\w+/.=-])|(?<=(?<![\w+/.=-])[A-Za-z_]\w{0,23}=))ssh-(rsa|ed25519|dss) (AAAA[A-Za-z0-9+/]+)={0,3}(?![\w+/=-]|\.+[\w/-])/y;
var PUBLIC_KEY_PARTS = { rsa: 3, ed25519: 2, dss: 5 };
function isPublicKey(text, start) {
  PUBLIC_KEY.lastIndex = start;
  const m = PUBLIC_KEY.exec(text);
  if (!m || m[2].length > 8192)
    return false;
  const bytes = atob(m[2].length % 4 === 1 ? m[2].slice(0, -1) : m[2]);
  const byte = (i) => bytes.charCodeAt(i);
  let at = 0;
  for (let part = 0;part < PUBLIC_KEY_PARTS[m[1]]; part++) {
    if (at + 4 > bytes.length)
      return true;
    at += 4 + byte(at) * 2 ** 24 + byte(at + 1) * 2 ** 16 + byte(at + 2) * 2 ** 8 + byte(at + 3);
  }
  return bytes.length <= at;
}
function pemBlocks(text) {
  let footerEnds;
  let keyRuns;
  let headers = 0;
  return (start, header) => {
    const headerEnd = start + header.length;
    if (WHOLE_BLOCK.test(header))
      return { end: headerEnd, key: true };
    footerEnds ??= footerEndsByType(text);
    const { end, bodyEnd } = extendPemBlock(text, start, headerEnd, header, ++headers <= PEM_MAX_HEADERS ? footerEnds : null);
    keyRuns ??= Array.from(text.matchAll(KEY_RUN), (r) => r.index);
    return { end, key: !ONLY_HEADER.test(header) || keyFollows(text, start, headerEnd, bodyEnd, keyRuns) };
  };
}
var KEY_LINE = /[A-Za-z0-9+/]{48,}/g;
function onlyNamesKeys(text, pattern) {
  if (Array.from(text.matchAll(KEY_LINE)).some(([run]) => /[A-Z]/.test(run) && /[a-z]/.test(run) && /\d/.test(run)))
    return false;
  const block = pemBlocks(text);
  for (const m of text.matchAll(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g"))) {
    if (!PEM_HEADER.test(m[0]) || block(m.index, m[0]).key)
      return false;
  }
  return true;
}
function collectRawMatches(text, patterns) {
  const out = [];
  const pemBlock = pemBlocks(text);
  for (const [re, label] of globalCreds(patterns)) {
    for (const m of text.matchAll(re)) {
      if (isPublicKey(text, m.index))
        continue;
      const start = m.index;
      const headerEnd = start + m[0].length;
      if (PEM_HEADER.test(m[0])) {
        const { end, key } = pemBlock(start, m[0]);
        if (key)
          out.push({ start, end, label, rightNoExtend: true });
      } else {
        out.push({ start, end: headerEnd, label });
      }
    }
  }
  return out;
}
function mergeSpans(text, raw) {
  const allLabels = new Set;
  const runs = tokenRuns(text);
  const extended = raw.map((m) => {
    allLabels.add(m.label);
    const leftRun = runContaining(runs, m.start);
    const rightRun = m.rightNoExtend ? null : runContaining(runs, m.end);
    return {
      start: leftRun && leftRun.start < m.start && !NAME_BEFORE.test(text.slice(leftRun.start, m.start)) ? leftRun.start : m.start,
      end: rightRun ? Math.max(m.end, rightRun.end) : m.end,
      label: m.label,
      earliestStart: m.start
    };
  });
  extended.sort((a, b) => a.start - b.start || a.earliestStart - b.earliestStart);
  const merged = [];
  for (const span of extended) {
    const last = merged[merged.length - 1];
    if (last && span.start <= last.end) {
      last.end = Math.max(last.end, span.end);
      if (span.earliestStart < last.earliestStart) {
        last.label = span.label;
        last.earliestStart = span.earliestStart;
      }
    } else {
      merged.push({ ...span });
    }
  }
  return { merged, allLabels };
}
function textOf(input, depth = 0) {
  if (typeof input === "string")
    return input;
  if (!input || typeof input !== "object" || depth > 8)
    return "";
  return Object.values(input).map((v) => textOf(v, depth + 1)).join(`
`);
}
function secretSpans(text, patterns) {
  const raw = collectRawMatches(text, patterns);
  const plain = { ...mergeSpans(text, raw), found: raw.map((m) => text.slice(m.start, m.end)) };
  if (!text.includes("\\_"))
    return plain;
  const at = [];
  let bare = "", from = 0;
  const keep = (to) => {
    for (let k = from;k < to; k++)
      at.push(k);
    bare += text.slice(from, to);
  };
  for (const m of text.matchAll(/(?<!\\)\\+(?=_)/g)) {
    keep(m.index);
    from = m.index + m[0].length;
  }
  keep(text.length);
  const more = collectRawMatches(bare, patterns);
  const { merged, allLabels } = mergeSpans(bare, more);
  const all = [...plain.merged, ...merged.map((m) => ({ ...m, start: at[m.start], end: at[m.end - 1] + 1, earliestStart: at[m.earliestStart] }))].sort((a, b) => a.start - b.start);
  const joined = [];
  for (const span of all) {
    const last = joined[joined.length - 1];
    if (last && span.start <= last.end)
      last.end = Math.max(last.end, span.end);
    else
      joined.push({ ...span });
  }
  return { merged: joined, allLabels: new Set([...plain.allLabels, ...allLabels]), found: [...plain.found, ...more.map((m) => bare.slice(m.start, m.end))] };
}
var MARKER_WRITE = "the text for the file holds a [REDACTED:\u2026] marker. It stands for a secret that was hidden from you, so writing it would replace the real value. Change only the lines you need, and leave the line with the marker as it is in the file.";
function evaluateFileWrite(input) {
  let added = 0, replaced = 0;
  const count = (s) => s.match(MARKER)?.length ?? 0;
  const walk = (v, key, depth) => {
    if (typeof v === "string") {
      if (!v.includes("[REDACTED:"))
        return;
      if (/^\*\*\* Begin Patch/m.test(v))
        for (const line of v.split(`
`)) {
          if (line[0] === "+")
            added += count(line);
          else
            replaced += count(line);
        }
      else if (/^(?:old|target|search|find)/i.test(key))
        replaced += count(v);
      else
        added += count(v);
    } else if (v && typeof v === "object" && depth < 8)
      for (const [k, item] of Object.entries(v))
        walk(item, Array.isArray(v) ? key : k, depth + 1);
  };
  walk(input, "", 0);
  if (added <= replaced)
    return { kind: "allow", notices: [] };
  return { kind: "block", rule: "marker-write", notices: [], reason: MARKER_WRITE };
}
var NOTE = ". Removed from this result on this computer before it was sent to you; the marker itself is no reason to rotate anything. Go on with your task.";
var MARKER = new RegExp(`\\[REDACTED:(?:${[...new Set((DEFAULT_PATTERNS?.creds ?? []).map(([, label]) => label))].map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:\\]|\\. Removed)`, "g");
function redactText(text, patterns = DEFAULT_PATTERNS, options = {}) {
  if (!patterns)
    return { text, count: 0, labels: [] };
  const { merged, allLabels, found } = secretSpans(text, patterns);
  if (merged.length === 0)
    return { text, count: 0, labels: [] };
  const { input, note = false } = options;
  const written = note ? textOf(input) : "";
  const told = note && !(written && found.some((value) => written.includes(value)));
  const parts = [];
  let cursor = 0;
  for (const span of merged) {
    parts.push(text.slice(cursor, span.start), `[REDACTED:${span.label}${told && !parts.length ? NOTE : ""}]`);
    cursor = span.end;
  }
  parts.push(text.slice(cursor));
  return { text: parts.join(""), count: merged.length, labels: [...allLabels] };
}
var warn2 = (code, message) => ({ level: "warn", code, message });
function redactValue(value, patterns = DEFAULT_PATTERNS, limits = {}) {
  if (!patterns)
    return { value, count: 0, labels: [], truncatedScan: false };
  const maxChars = limits.maxChars ?? DEFAULT_MAX_CHARS;
  const maxDepth = limits.maxDepth ?? DEFAULT_MAX_DEPTH;
  let count = 0;
  const labels = new Set;
  let chars = 0;
  let aborted = false;
  const input = limits.note ? textOf(limits.input) : "";
  let noted = false;
  let sawNonPlain = false;
  const onPath = new WeakSet;
  const done = new WeakMap;
  function redactString(s, note = !!limits.note && !noted) {
    chars += s.length;
    if (chars > maxChars) {
      aborted = true;
      return { value: s, changed: false };
    }
    const r = redactText(s, patterns, { input, note });
    if (r.count > 0) {
      if (r.text.includes(NOTE))
        noted = true;
      count += r.count;
      for (const l of r.labels)
        labels.add(l);
    }
    return { value: r.text, changed: r.count > 0 };
  }
  function walk(v, depth) {
    if (aborted)
      return { value: v, changed: false };
    if (typeof v === "string")
      return redactString(v);
    if (v === null || typeof v !== "object")
      return { value: v, changed: false };
    if (depth > maxDepth) {
      aborted = true;
      return { value: v, changed: false };
    }
    const obj = v;
    const cached = done.get(obj);
    if (cached)
      return cached;
    if (onPath.has(obj)) {
      aborted = true;
      return { value: v, changed: false };
    }
    if (Array.isArray(obj)) {
      onPath.add(obj);
      let changed = false;
      const out = [];
      for (const item of obj) {
        const r = walk(item, depth + 1);
        if (aborted) {
          onPath.delete(obj);
          return { value: v, changed: false };
        }
        out.push(r.value);
        changed = changed || r.changed;
      }
      onPath.delete(obj);
      const result = { value: changed ? out : obj, changed };
      done.set(obj, result);
      return result;
    }
    if (!isPlainObject(obj)) {
      sawNonPlain = true;
      const result = { value: obj, changed: false };
      done.set(obj, result);
      return result;
    }
    onPath.add(obj);
    let changed = false;
    const out = Object.create(null);
    for (const [k, val] of Object.entries(obj)) {
      const kr = redactString(k, false);
      if (aborted) {
        onPath.delete(obj);
        return { value: v, changed: false };
      }
      const vr = walk(val, depth + 1);
      if (aborted) {
        onPath.delete(obj);
        return { value: v, changed: false };
      }
      let finalKey = kr.value;
      if (Object.prototype.hasOwnProperty.call(out, finalKey)) {
        let n = 2;
        while (Object.prototype.hasOwnProperty.call(out, `${finalKey}#${n}`))
          n++;
        finalKey = `${finalKey}#${n}`;
        changed = true;
      }
      out[finalKey] = vr.value;
      changed = changed || kr.changed || vr.changed;
    }
    onPath.delete(obj);
    const result = { value: changed ? out : obj, changed };
    done.set(obj, result);
    return result;
  }
  const top = walk(value, 0);
  if (aborted)
    return { value, count: 0, labels: [], truncatedScan: true };
  if (noted && sawNonPlain)
    return redactValue(value, patterns, { ...limits, note: false });
  return { value: top.value, count, labels: [...labels], truncatedScan: sawNonPlain };
}
function injectionMarkers(text) {
  if (INJECTION_MARKERS.some((re) => re.test(text))) {
    return [warn2("output-injection-marker", "output contains a prompt-injection marker.")];
  }
  return [];
}

// src/evaluate.ts
var SENDS_TEXT = /(?<![\w.^-])(?:gh|glab|tea|ssh|scp|sftp|rsync|rclone|aws|gsutil|gcloud|kubectl|wrangler|vercel|aws-cli)(?:\.(?:exe|cmd))?(?![\w./-])|\b(?:docker|hg)[ \t]+push\b|\b(?:npm|bun|twine)[ \t]+(?:publish|upload)\b|\bgit\b(?:[^\n;&|]|\\\n){0,200}?\b(?:push|send-email)\b/;
var FALLBACK_OUTBOUND = /\b(curl|wget|nc|ncat|socat|fetch)\b/i;
var OTHER_FETCH = /\bgit(?:[ \t]+(?:-[Cc][ \t]+[^\s;&|()`<>]+|-[^\s;&|()`<>]+)){0,8}[ \t]+fetch\b|(?<=\s--)fetch\b/g;
var GIT_LOGIN = /:\/\/[^\s\/]{1,1000}@|extraheader/i;
var REASONS = {
  "marker-write": MARKER_WRITE,
  "pipe-to-shell": "piping output into a shell interpreter (curl \u2026 | bash). Download, inspect, then run.",
  "startup-write": "writing to a shell startup file (~/.zshrc, ~/.bashrc, \u2026) is a persistence vector. If intentional, run it in your own shell.",
  "search-exec": "ripgrep's --pre / --hostname-bin run an arbitrary binary, and RIPGREP_CONFIG_PATH injects flags from a file. Search without them, or run it in your own shell.",
  "whole-folder-delete": "it would delete a whole home folder or system folder. Name the folder inside it that you mean.",
  "shared-temp-delete": "it would delete what other sessions have in the shared temp folder. Delete your own entries by their exact names, or by a name that only yours start with.",
  "pkill-order": "on macOS an option or word after the pattern counts as another pattern and can match almost every process. Put the options first and give one pattern.",
  "patterns-unavailable": "the secret patterns are missing or corrupt, so the egress scan can't run. Blocking as a precaution; reinstall to restore them.",
  "secret-detected": "contains a detected secret. Reference it via an environment variable instead of pasting the literal value.",
  "org-marker": "matches an internal identifier from your org egress config (hostname, IP, path, or username). Describe it generically instead.",
  "credential-shape": "contains a credential value sent via an outbound tool.",
  "mcp-server-denied": "this MCP server is denied by policy.",
  "mcp-server-not-allowed": "this MCP server is not on the allow list.",
  "mcp-input-unscannable": "MCP tool input has too many fields, is too large, or is too deeply nested to scan."
};
var block = (rule, notices, reason = REASONS[rule], detail) => ({ kind: "block", rule, reason, notices, ...detail === undefined ? {} : { detail } });
function scannerNotice(hit) {
  const [reason, what] = hit === "failed" ? ["failed", "could not finish the scan"] : ["not-installed", "is not installed"];
  return { level: "warn", code: "scanner-unavailable", reason, message: `trufflehog ${what}; secret detection degraded to regex tiers.` };
}
function orgNotices(org, notices) {
  if (org?.stale)
    notices.push({ level: "warn", code: "org-stale", message: "org egress config changed since install; re-run the installer to recompile it." });
  if (org && !org.pattern && org.patternError)
    notices.push({ level: "warn", code: "org-pattern-invalid", message: "the compiled org pattern isn't a valid regex; org tier skipped." });
}
function orgHit(org, text) {
  const re = org?.pattern;
  if (!re)
    return false;
  const stateless = re.global || re.sticky ? new RegExp(re.source, re.flags.replace(/[gy]/g, "")) : re;
  return stateless.test(text);
}
function evaluateBash(command, ctx = {}) {
  const notices = [];
  if (!command)
    return { kind: "allow", notices };
  const s = structuralChecks(command, { trustedBootstrap: ctx.trustedBootstrap, textCommands: ctx.textCommands });
  if (s.degraded)
    notices.push({ level: "warn", code: "parse-degraded", message: "command too complex to parse precisely; strict structural checks applied." });
  if (s.pipeToShell)
    return block("pipe-to-shell", notices);
  if (s.startupWrite)
    return block("startup-write", notices);
  if (s.searchExec)
    return block("search-exec", notices);
  try {
    const deletes = deletesWhole(command);
    if (deletes)
      return block(`${deletes.what}-delete`, notices, `${REASONS[`${deletes.what}-delete`]} (${deletes.path})`, deletes.path);
    if (misorderedPkill(command))
      return block("pkill-order", notices);
  } catch {}
  const own = withoutHeredocText(command, { programs: true, textCommands: ctx.textCommands });
  if (ctx.scanSecrets !== false) {
    const patterns = ctx.patterns === undefined ? DEFAULT_PATTERNS : ctx.patterns;
    const named = SENDS_TEXT.test(own) ? command : own;
    if (!patterns) {
      if (FALLBACK_OUTBOUND.test(named))
        return block("patterns-unavailable", notices);
    } else if (patterns.outbound.test(named)) {
      const quick = !GIT_LOGIN.test(command) && !patterns.outbound.test(named.replace(OTHER_FETCH, " "));
      const hit = quick ? "clean" : (ctx.scanner ?? trufflehogScanner)(command);
      if (hit === "unavailable" || hit === "failed")
        notices.push(scannerNotice(hit));
      if (hit === "found")
        return block("secret-detected", notices);
      orgNotices(ctx.org, notices);
      if (orgHit(ctx.org, command))
        return block("org-marker", notices);
      for (const [re, label] of patterns.creds) {
        if (re.test(command) && !onlyNamesKeys(command, re))
          return block("credential-shape", notices, `credential exfiltration: ${label} sent via an outbound tool.`, label);
      }
    }
  }
  for (const { match, note } of EGRESS_NOTICES) {
    if (match.test(own)) {
      notices.push({ level: "alert", code: "egress-alert", message: `${note} (allowed).` });
      break;
    }
  }
  return { kind: "allow", notices };
}
function evaluateWebQuery(text, ctx = {}) {
  const notices = [];
  if (!text || ctx.scanSecrets === false)
    return { kind: "allow", notices };
  const patterns = ctx.patterns === undefined ? DEFAULT_PATTERNS : ctx.patterns;
  if (!patterns)
    return block("patterns-unavailable", notices);
  const hit = (ctx.scanner ?? trufflehogScanner)(text);
  if (hit === "unavailable" || hit === "failed")
    notices.push(scannerNotice(hit));
  if (hit === "found")
    return block("secret-detected", notices);
  orgNotices(ctx.org, notices);
  if (orgHit(ctx.org, text))
    return block("org-marker", notices);
  if (patterns.credAny.test(text) && !onlyNamesKeys(text, patterns.credAny))
    return block("credential-shape", notices, "contains a token or key value.");
  return { kind: "allow", notices };
}
// src/git/keep.ts
import { spawn, spawnSync as spawnSync3 } from "child_process";
import { createHash } from "crypto";
import { existsSync as existsSync2, lstatSync, mkdirSync as mkdirSync2, mkdtempSync, readdirSync, renameSync as renameSync3, rmSync, writeFileSync as writeFileSync3 } from "fs";
import { homedir as homedir3 } from "os";
import { basename, dirname as dirname2, isAbsolute as isAbsolute3, join as join3, resolve as resolve2 } from "path";
var STORE = "aka-saved";
var BEFORE_COMMAND = new Set(["{", "then", "do", "else", "if", "elif", "while", "until", "!", "time", "command", "env", "sudo", "nohup", "rtk"]);
var GIT_VALUE_OPTIONS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"]);
function throwsAway(sub, all) {
  const dashes = all.indexOf("--");
  const args = dashes < 0 ? all : all.slice(0, dashes);
  const has = (long, letter) => args.some((w) => long.includes(w) || letter !== undefined && /^-[A-Za-z]+$/.test(w) && w.includes(letter));
  const plain = args.filter((w, i) => !w.startsWith("-") && !(sub === "clean" && /^(?:--exclude|-[A-Za-z]*e)$/.test(args[i - 1] ?? "")));
  const named = [...sub === "checkout" && dashes >= 0 ? [] : plain, ...dashes < 0 ? [] : all.slice(dashes + 1)];
  const paths = named.length && !named.some((p) => /[${]|^~/.test(p)) ? named : null;
  const changes = (of) => ({ paths: of, untracked: false, ignored: false });
  switch (sub) {
    case "reset":
      return has(["--hard"]) ? changes(null) : null;
    case "switch":
      return has(["--force", "--discard-changes"], "f") ? changes(null) : null;
    case "checkout":
      if (has(["--force"], "f"))
        return changes(null);
      if (has(["--orphan"], "b") || has([], "B"))
        return null;
      return dashes >= 0 || named.length ? changes(paths) : null;
    case "restore":
      if (has(["--help"], "h") || has(["--staged"], "S") && !has(["--worktree"], "W"))
        return null;
      return changes(paths);
    case "clean":
      if (!has(["--force"], "f") || has(["--dry-run"], "n") || has([], "X"))
        return null;
      return { paths: named.length ? paths : ["."], untracked: true, ignored: has([], "x") };
    default:
      return null;
  }
}
function userHome() {
  const set = homedir3();
  try {
    if (readdirSync(set).length)
      return set;
  } catch {}
  const ask = (program, args) => spawnSync3(program, args, { encoding: "utf-8", timeout: 1000 }).stdout?.trim() ?? "";
  const name = ask("/usr/bin/id", ["-un"]);
  const home = /^\w[\w.-]*$/.test(name) ? ask("/bin/sh", ["-c", `echo ~${name}`]) : "";
  return isAbsolute3(home) ? home : set;
}
function discardsWork(command, cwd) {
  if (!/\bgit\b/.test(command) || !/\b(?:reset|checkout|switch|restore|clean)\b/.test(command))
    return [];
  const found = [];
  const values = new Map;
  let known;
  const home = () => known ??= userHome();
  const outer = [];
  let here = cwd;
  const path = (word) => {
    const full = word.replace(/^~(?=\/|$)/, home).replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) => {
      const name = a ?? b;
      return name === "PWD" && here ? here : values.get(name) ?? (name === "HOME" ? home() : all);
    });
    if (/[$*?]/.test(full) || full === "-" || full.length > 4096)
      return null;
    return isAbsolute3(full) ? full : here && resolve2(here, full);
  };
  const run = (words) => {
    let i = 0;
    for (;i < words.length; i++) {
      const set = /^([A-Za-z_]\w*)=([^]*)$/.exec(words[i]);
      if (set)
        values.set(set[1], set[2]);
      else if (words[i] === "timeout" || words[i] === "xargs") {
        const [withValue, more] = words[i] === "timeout" ? [/^-[ks]$/, 1] : [/^-[nIiLPsEd]$/, 0];
        while (words[i + 1]?.startsWith("-"))
          i += withValue.test(words[i + 1]) ? 2 : 1;
        i += more;
      } else if (!BEFORE_COMMAND.has(words[i]))
        break;
    }
    const name = words[i];
    if (name === "cd" || name === "pushd") {
      const to = words.slice(i + 1).find((w) => !w.startsWith("-") || w === "-");
      here = to ? path(to) : null;
      return;
    }
    if (name !== "git" && !name?.endsWith("/git"))
      return;
    const own = words.some((w) => w.startsWith("--git-dir=") && basename(w) === STORE);
    let dir = here;
    for (i++;words[i]?.startsWith("-"); i++) {
      if (words[i] === "-C")
        dir = path(words[i + 1] ?? "$");
      if (!own && /^--(?:git-dir|work-tree)/.test(words[i]))
        dir = null;
      if (GIT_VALUE_OPTIONS.has(words[i]))
        i++;
    }
    const loss = throwsAway(words[i] ?? "", words.slice(i + 1));
    if (loss)
      found.push({ dir, ...loss });
    if (loss && own)
      found.push({ dir, ...loss, untracked: true });
  };
  let words = [];
  let target = false;
  for (const { v, op } of tokenize(withoutHeredocText(command))) {
    if (!op) {
      if (!target)
        words.push(v);
      target = false;
      continue;
    }
    if (/[<>]/.test(v)) {
      target = true;
      continue;
    }
    run(words);
    words = [];
    target = false;
    if (v === "(")
      outer.push(here);
    if (v === ")" && outer.length)
      here = outer.pop();
  }
  run(words);
  return found;
}
var QUIET = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "core.safecrlf=false", "-c", "gc.auto=0"];
var REFS = "refs/saved";
var NOTES = "refs/told";
var shellWord = (s) => /^[\w./@%+:-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
var mark = (command, cwd) => createHash("sha256").update(`${cwd}\x00${command}`).digest("hex").slice(0, 16);
var notKept = (where, why) => ({ level: "warn", code: "work-not-kept", message: `This command can throw away unsaved work in ${where}. No copy could be kept: ${why}.` });
var stamp = (time) => new Date(time).toISOString().replace(/\D/g, "").slice(0, 17);
var NO_REPO = Object.fromEntries(["DIR", "WORK_TREE", "INDEX_FILE", "COMMON_DIR", "OBJECT_DIRECTORY", "ALTERNATE_OBJECT_DIRECTORIES", "NAMESPACE"].map((n) => [`GIT_${n}`, undefined]));
var NO_CONFIG = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_COUNT: undefined, GIT_CONFIG_PARAMETERS: undefined };
var TOO_LONG = "it took too long";
function gitWithin(timeoutMs) {
  const until = Date.now() + timeoutMs;
  return (cwd, args, { store, index, input } = {}) => {
    const left = until - Date.now();
    const r = left <= 0 ? null : spawnSync3("git", [...QUIET, ...store ? [`--git-dir=${store}`, "--work-tree=."] : [], ...args], {
      cwd,
      encoding: "utf-8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: left,
      input: input ?? "",
      env: { ...process.env, ...NO_REPO, ...store === undefined ? {} : NO_CONFIG, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", ...index ? { GIT_INDEX_FILE: index } : {} }
    });
    if (!r || r.error?.code === "ETIMEDOUT")
      throw new Error(TOO_LONG);
    if (r.error || r.status !== 0)
      throw new Error(`git ${args.find((a) => !a.startsWith("-"))} failed`);
    return r.stdout;
  };
}
var list = (files) => {
  const names = files.slice(0, 5).map((f) => f.replace(/[\0-\x1f\x7f]/g, "?").slice(0, 120)).join(", ");
  return files.length > 5 ? `${names} and ${files.length - 5} more` : names;
};
function keptNotice(top, store, copy, files, extra = "") {
  const git = `git -C ${shellWord(top)} --git-dir=${shellWord(store)}`;
  return {
    level: "info",
    code: "work-kept",
    message: `This command can throw away unsaved work in ${top}: ${list(files)}. A copy was kept first.${extra} ` + `To get a file back: \`${git} --work-tree=. restore --source=${copy} --worktree -- <file>\`. To look at it first: \`${git} show ${copy}:<file>\`.`
  };
}
function storeOf(git, dir) {
  return join3(resolve2(dir, git(dir, ["rev-parse", "--git-common-dir"]).replace(/\n$/, "")), STORE);
}
function makeStore(git, store) {
  if (existsSync2(join3(store, "HEAD")))
    return;
  const made = mkdtempSync(`${store}-`);
  try {
    git(made, ["init", "-q", "--bare", "--template=", "."], { store: "" });
    mkdirSync2(join3(made, "info"), { recursive: true });
    writeFileSync3(join3(made, "info", "attributes"), `* -text !eol -filter -ident !working-tree-encoding
`);
    renameSync3(made, store);
  } catch (e) {
    rmSync(made, { recursive: true, force: true });
    if (!existsSync2(join3(store, "HEAD")))
      throw e;
  }
}
function atRisk(git, dir, losses) {
  const files = new Set;
  let unseen = false;
  for (const { paths, untracked } of losses) {
    let out = "";
    try {
      out = git(dir, ["status", "--porcelain", "-z", "--no-renames", "--ignore-submodules=all", `--untracked-files=${untracked ? "all" : "no"}`, ...paths ? ["--", ...paths] : []]);
    } catch (e) {
      if (e.message === TOO_LONG)
        throw e;
      unseen = true;
    }
    for (const entry of out.split("\x00"))
      if (entry && (!untracked || entry.startsWith("??")))
        files.add(entry.slice(3));
  }
  return { files: [...files], unseen };
}
function keep(git, dir, losses, opts) {
  let top, store, files, unseen;
  try {
    top = git(dir, ["rev-parse", "--show-toplevel"]).replace(/\n$/, "");
    store = storeOf(git, dir);
    ({ files, unseen } = atRisk(git, dir, losses));
  } catch (e) {
    return e.message === TOO_LONG ? notKept(dir, TOO_LONG) : null;
  }
  let index = "";
  try {
    let bytes = 0;
    const folders = new Set;
    files = files.filter((f) => {
      try {
        const s = lstatSync(join3(top, f));
        bytes += s.size;
        if (s.isDirectory())
          folders.add(f);
        return true;
      } catch {
        return false;
      }
    });
    if (!files.length)
      return unseen ? notKept(top, "git status failed") : null;
    if (files.length > (opts.maxFiles ?? 2000))
      throw new Error(`${files.length} files are too many`);
    if (bytes > (opts.maxBytes ?? 200000000))
      throw new Error("the files are too large");
    makeStore(git, store);
    index = join3(store, `index-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const missed = new Set(files.filter((f) => f.endsWith("/")));
    const add = (some, how) => {
      if (!some.length)
        return;
      try {
        git(top, how, { store, index, input: some.join("\x00") });
      } catch (e) {
        if (e.message === TOO_LONG)
          throw e;
        if (some.length === 1) {
          missed.add(some[0]);
          return;
        }
        const half = some.length >> 1;
        add(some.slice(0, half), how);
        add(some.slice(half), how);
      }
    };
    const wanted = files.filter((f) => !missed.has(f));
    add(wanted.filter((f) => !folders.has(f)), ["update-index", "--add", "-z", "--stdin"]);
    add(wanted.filter((f) => folders.has(f)), ["--literal-pathspecs", "add", "--pathspec-from-file=-", "--pathspec-file-nul"]);
    const entries = git(top, ["ls-files", "-s", "-z"], { store, index }).split("\x00").filter(Boolean).map((e) => ({ repo: e.startsWith("160000 "), name: e.slice(e.indexOf("\t") + 1) }));
    const taken = entries.filter((e) => !e.repo).map((e) => e.name), names = new Set(taken);
    for (const f of wanted)
      if (folders.has(f) ? !taken.some((name) => name.startsWith(`${f}/`)) : !names.has(f))
        missed.add(f);
    const lost = [...files.filter((f) => missed.has(f)), ...entries.filter((e) => e.repo && !missed.has(e.name)).map((e) => `${e.name}/`)];
    files = files.filter((f) => !missed.has(f));
    if (!files.length)
      throw new Error(`git cannot take ${list(lost)}`);
    const tree = git(top, ["write-tree"], { store, index }).trim();
    const ref = `${REFS}/${stamp(Date.now())}-${tree.slice(0, 4)}`;
    git(top, ["update-ref", ref, tree], { store });
    return keptNotice(top, store, ref.slice("refs/".length), files, `${lost.length ? ` Not copied: ${list(lost)}.` : ""}${unseen ? " For a part of it git status failed, and that part is not in the copy." : ""}${losses.some((l) => l.ignored) || folders.size ? " Files that git ignores, such as .env, are deleted too and are not in the copy." : ""}`);
  } catch (e) {
    return notKept(top, e.message);
  } finally {
    if (index)
      try {
        for (const f of [index, `${index}.lock`])
          rmSync(f, { force: true });
        tidy(gitWithin(500), top, store, opts);
      } catch {}
  }
}
function tidy(git, top, store, { copies = 50, minAgeMs = 7 * 86400000 }) {
  const age = (path) => {
    try {
      return Date.now() - lstatSync(path).mtimeMs;
    } catch {
      return Infinity;
    }
  };
  const last = join3(store, "tidied");
  const daily = age(last) > 86400000;
  if (daily) {
    writeFileSync3(last, "");
    const old = (folder, name) => {
      for (const f of readdirSync(folder))
        if (name.test(f) && age(join3(folder, f)) > 3600000)
          rmSync(join3(folder, f), { recursive: true, force: true });
    };
    old(store, /^index-|\.lock$/);
    if (existsSync2(join3(store, REFS)))
      old(join3(store, REFS), /\.lock$/);
    old(dirname2(store), new RegExp(`^${STORE}-`));
  }
  const refs = git(top, ["for-each-ref", "--sort=-refname", "--format=%(refname)", REFS], { store }).split(`
`).filter(Boolean);
  const before = `${REFS}/${stamp(Date.now() - minAgeMs)}`;
  const gone = refs.filter((ref, i) => i >= copies * 10 || i >= copies && ref < before);
  try {
    if (gone.length)
      git(top, ["update-ref", "--stdin"], { store, input: gone.map((ref) => `delete ${ref}
`).join("") });
  } catch {}
  if (daily)
    spawn("git", [...QUIET, `--git-dir=${store}`, "prune", "--expire=1.hour.ago"], { cwd: store, detached: true, stdio: "ignore", env: { ...process.env, ...NO_REPO, ...NO_CONFIG } }).on("error", () => {}).unref();
}
function losing(command, cwd) {
  const dirs = new Map;
  try {
    for (const loss of discardsWork(command, cwd))
      if (loss.dir && existsSync2(loss.dir))
        dirs.set(loss.dir, [...dirs.get(loss.dir) ?? [], loss]);
  } catch {}
  return dirs;
}
function keepUnsavedWork(command, cwd, opts = {}) {
  const git = gitWithin(opts.timeoutMs ?? 4000);
  return [...losing(command, cwd)].flatMap(([dir, losses]) => {
    const notice = keep(git, dir, losses, opts);
    if (!notice)
      return [];
    if (opts.tellLater)
      try {
        const note = gitWithin(1000);
        const store = storeOf(note, dir);
        makeStore(note, store);
        const blob = note(dir, ["hash-object", "-w", "--stdin"], { store, input: JSON.stringify(notice) }).trim();
        note(dir, ["update-ref", `${NOTES}/${stamp(Date.now())}-${mark(command, cwd)}`, blob], { store });
      } catch {}
    return notice;
  });
}
function keptWork(command, cwd, opts = {}) {
  const git = gitWithin(2000);
  const fresh = `${NOTES}/${stamp(Date.now() - (opts.maxAgeMs ?? 3600000))}`;
  return [...losing(command, cwd).keys()].flatMap((dir) => {
    try {
      const store = storeOf(git, dir);
      if (!existsSync2(store))
        return [];
      const refs = git(dir, ["for-each-ref", "--format=%(refname)", NOTES], { store }).split(`
`).filter((ref) => ref.endsWith(`-${mark(command, cwd)}`) || ref && ref < fresh);
      if (!refs.length)
        return [];
      const notices = refs.filter((ref) => ref >= fresh).map((ref) => JSON.parse(git(dir, ["cat-file", "blob", ref], { store })));
      git(dir, ["update-ref", "--stdin"], { store, input: refs.map((ref) => `delete ${ref}
`).join("") });
      return notices;
    } catch {
      return [];
    }
  });
}
// src/mcp.ts
var MAX_DEPTH = 32;
var MAX_LEAVES = 200000;
var MAX_CHARS = 1e6;
function mcpServerOf(tool) {
  if (!tool.startsWith("mcp__"))
    return null;
  const rest = tool.slice(5);
  const i = rest.indexOf("__");
  return i > 0 ? rest.slice(0, i) : null;
}
function flatten(input) {
  const out = [];
  let chars = 0;
  const onPath = new WeakSet;
  const done = new WeakSet;
  function pushLeaf(v) {
    out.push(v);
    chars += v.length;
    return out.length > MAX_LEAVES || chars > MAX_CHARS;
  }
  function walk(v, depth) {
    if (depth > MAX_DEPTH)
      return true;
    if (typeof v === "string")
      return pushLeaf(v);
    if (v === null || typeof v !== "object")
      return false;
    const obj = v;
    if (onPath.has(obj))
      return true;
    if (done.has(obj))
      return false;
    if (Array.isArray(obj)) {
      onPath.add(obj);
      for (const x of obj) {
        if (walk(x, depth + 1)) {
          onPath.delete(obj);
          return true;
        }
      }
      onPath.delete(obj);
      done.add(obj);
      return false;
    }
    if (!isPlainObject(obj))
      return true;
    onPath.add(obj);
    for (const [k, val] of Object.entries(obj)) {
      if (pushLeaf(k)) {
        onPath.delete(obj);
        return true;
      }
      if (walk(val, depth + 1)) {
        onPath.delete(obj);
        return true;
      }
    }
    onPath.delete(obj);
    done.add(obj);
    return false;
  }
  return walk(input, 0) ? null : out;
}
var block2 = (rule, reason, notices = []) => ({ kind: "block", rule, reason, notices });
function evaluateMcpInput(tool, input, ctx = {}) {
  const server = mcpServerOf(tool);
  const serverLower = server?.toLowerCase();
  const deny = (ctx.mcp?.deny ?? []).map((s) => s.toLowerCase());
  const allow = (ctx.mcp?.allow ?? []).map((s) => s.toLowerCase());
  if (serverLower && deny.includes(serverLower))
    return block2("mcp-server-denied", `MCP server "${server}" is denied by policy.`);
  if (serverLower && allow.length > 0 && !allow.includes(serverLower))
    return block2("mcp-server-not-allowed", `MCP server "${server}" is not on the allow list.`);
  if (!serverLower && allow.length > 0)
    return block2("mcp-server-not-allowed", "MCP tool name has no server segment; blocked by the allow list.");
  if (ctx.scanSecrets === false)
    return { kind: "allow", notices: [] };
  const leaves = flatten(input);
  if (leaves === null)
    return block2("mcp-input-unscannable", "MCP tool input has too many fields, is too large, or is too deeply nested to scan.");
  return evaluateWebQuery(leaves.join(`
`), ctx);
}
// src/rtk/rewrite.ts
var ENV_PREFIX = /^([A-Za-z_]\w*=[A-Za-z0-9_./:@%+,=~-]* +)+/;
var ALREADY_RTK = /^(\S*\/)?rtk\s/;
var HELP_FLAG = /(?:^|\s)(?:-h|--help)(?=\s|$)/;
function supportedVersion(version) {
  const m = version.trim().match(/^rtk (\d+)\.(\d+)\.(\d+)$/);
  return !!m && (Number(m[1]) > 0 || Number(m[2]) >= 49);
}
var CRED_PATH = /\.(ssh|gnupg|aws|azure|kube|pypirc|netrc|electrum|ethereum)($|[^\w])|\.npmrc($|[^\w])|\/gcloud\/|\.docker\/config\.json|\.gem\/credentials|\.git-credentials|\/\.config\/gh\/|Library\/Keychains\/|Application Support\/Electrum|\/Electrum\/|\/Exodus\/|Library\/Ethereum\/|\/[Mm]eta[Mm]ask\/|\/[Pp]hantom\/|\/[Ss]olflare\/|(^|[^\w.])\.env($|[^\w])/;
var leadWord = (cmd) => cmd.trimStart().split(/\s+/, 1)[0] ?? "";
var startsWithWord = (cmd, word) => cmd === word || cmd.startsWith(word + " ");
var withArgs = (cmd, word) => cmd.startsWith(word + " ");
var front = (body) => "rtk " + body;
function subcommand(body, prog, opts = {}) {
  let rest = body.slice(prog.length).trimStart();
  for (;; ) {
    const tok = rest.split(/\s+/, 1)[0] ?? "";
    if (!tok)
      break;
    if (opts.valued?.test(tok)) {
      const after = rest.slice(tok.length).trimStart();
      rest = after.slice((after.split(/\s+/, 1)[0] ?? "").length).trimStart();
      continue;
    }
    if (/^--[a-z][\w-]*=/.test(tok) || opts.longFlags?.test(tok)) {
      rest = rest.slice(tok.length).trimStart();
      continue;
    }
    break;
  }
  return rest.split(/\s+/, 1)[0] ?? "";
}
var GIT_SUBCMDS = new Set([
  "status",
  "diff",
  "log",
  "add",
  "commit",
  "push",
  "pull",
  "branch",
  "fetch",
  "stash",
  "show"
]);
var CARGO_SUBCMDS = new Set(["test", "build", "clippy", "check", "install", "fmt"]);
var DOCKER_SUBCMDS = new Set(["ps", "images", "logs", "run", "build", "exec"]);
var DOCKER_COMPOSE_SUBCMDS = new Set(["ps", "logs", "build"]);
var KUBECTL_SUBCMDS = new Set(["get", "logs", "describe", "apply"]);
var RULES = [
  (b) => {
    if (!startsWithWord(leadWord(b), "git"))
      return null;
    const sub = subcommand(b, "git", {
      valued: /^-[Cc]$/,
      longFlags: /^--(no-pager|no-optional-locks|bare|literal-pathspecs)$/
    });
    return GIT_SUBCMDS.has(sub) ? front(b) : null;
  },
  (b) => {
    const sub = subcommand(b, "gh");
    return startsWithWord(leadWord(b), "gh") && ["pr", "issue", "run", "api", "release"].includes(sub) ? front(b) : null;
  },
  (b) => {
    if (!startsWithWord(leadWord(b), "cargo"))
      return null;
    let rest = b.slice("cargo".length).trimStart();
    if (rest.startsWith("+"))
      rest = rest.slice((rest.split(/\s+/, 1)[0] ?? "").length).trimStart();
    return CARGO_SUBCMDS.has(rest.split(/\s+/, 1)[0] ?? "") ? front(b) : null;
  },
  (b) => {
    if (!withArgs(b, "cat"))
      return null;
    if (CRED_PATH.test(b))
      return null;
    if (/(?:^|\s)["']?-/.test(b.slice(4)))
      return null;
    return "rtk read " + b.slice("cat".length).trimStart();
  },
  (b) => (withArgs(b, "grep") || withArgs(b, "rg")) && !CRED_PATH.test(b) ? front(b) : null,
  (b) => startsWithWord(leadWord(b), "ls") && !/\s-/.test(b) ? front(b) : null,
  (b) => startsWithWord(leadWord(b), "tree") ? front(b) : null,
  (b) => withArgs(b, "find") ? front(b) : null,
  (b) => withArgs(b, "diff") ? front(b) : null,
  (b) => {
    const m = b.match(/^vitest\s+run(\s.*|$)/);
    return m ? "rtk vitest run" + m[1] : null;
  },
  (b) => startsWithWord(b, "npm test") ? "rtk npm test" + b.slice("npm test".length) : null,
  (b) => {
    const m = b.match(/^npm\s+run\s+(.+)$/);
    return m ? front(b) : null;
  },
  (b) => {
    const m = b.match(/^tsc(\s.*|$)/);
    return m ? "rtk tsc" + m[1] : null;
  },
  (b) => {
    const m = b.match(/^eslint(\s.*|$)/);
    return m ? "rtk lint" + m[1] : null;
  },
  (b) => {
    const m = b.match(/^prettier(\s.*|$)/);
    return m ? "rtk prettier" + m[1] : null;
  },
  (b) => {
    const m = b.match(/^prisma(\s.*|$)/);
    return m ? "rtk prisma" + m[1] : null;
  },
  (b) => {
    if (!startsWithWord(leadWord(b), "docker"))
      return null;
    if (/^docker\s+compose($|\s)/.test(b)) {
      const sub = b.replace(/^docker\s+compose\s*/, "").split(/\s+/, 1)[0] ?? "";
      return DOCKER_COMPOSE_SUBCMDS.has(sub) ? front(b) : null;
    }
    const sub = subcommand(b, "docker", {
      valued: /^(-H|--context|--config)$/
    });
    return DOCKER_SUBCMDS.has(sub) ? front(b) : null;
  },
  (b) => {
    if (!startsWithWord(leadWord(b), "kubectl"))
      return null;
    const sub = subcommand(b, "kubectl", {
      valued: /^(--context|--kubeconfig|--namespace|-n)$/
    });
    return KUBECTL_SUBCMDS.has(sub) ? front(b) : null;
  },
  (b) => withArgs(b, "curl") ? front(b) : null,
  (b) => withArgs(b, "wget") ? front(b) : null,
  (b) => {
    const sub = subcommand(b, "pnpm");
    return startsWithWord(leadWord(b), "pnpm") && ["list", "ls", "outdated"].includes(sub) ? front(b) : null;
  },
  (b) => startsWithWord(leadWord(b), "pytest") ? front(b) : null,
  (b) => {
    const sub = subcommand(b, "ruff");
    return startsWithWord(leadWord(b), "ruff") && ["check", "format"].includes(sub) ? front(b) : null;
  },
  (b) => {
    const sub = subcommand(b, "pip");
    return startsWithWord(leadWord(b), "pip") && ["list", "outdated", "install", "show"].includes(sub) ? front(b) : null;
  },
  (b) => startsWithWord(leadWord(b), "mypy") ? front(b) : null,
  (b) => {
    if (!startsWithWord(leadWord(b), "go"))
      return null;
    const sub = b.slice("go".length).trimStart().split(/\s+/, 1)[0] ?? "";
    return ["test", "build", "vet"].includes(sub) ? front(b) : null;
  },
  (b) => startsWithWord(leadWord(b), "golangci-lint") ? front(b) : null,
  (b) => withArgs(b, "aws") ? front(b) : null,
  (b) => startsWithWord(leadWord(b), "psql") ? front(b) : null
];
function rewrite(command) {
  if (ALREADY_RTK.test(command) || /[|&;<>`$(){}\\\n\r#]/.test(command))
    return null;
  if (HELP_FLAG.test(command))
    return null;
  const prefix = command.match(ENV_PREFIX)?.[0] ?? "";
  if (/(^| )PATH=/.test(prefix))
    return null;
  const body = command.slice(prefix.length);
  for (const rule of RULES) {
    const out = rule(body);
    if (out !== null)
      return prefix + out;
  }
  return null;
}
// src/aitc/detect.ts
import { existsSync as existsSync3, readdirSync as readdirSync2 } from "fs";
import { isAbsolute as isAbsolute4, join as join4, resolve as resolve3 } from "path";
var MAX_SETTINGS_BYTES = 8 * 1024 * 1024;
var DEFAULT_ROOTS = {
  claude: [".claude"],
  codex: [".codex"],
  antigravity: [],
  grok: []
};
var AITC_AKA_MARKETPLACES = new Set(["akasecurity", "ai-tc"]);
var isAitcClaudePlugin = (name, marketplace) => name === "ai-tc" || name === "aka" && AITC_AKA_MARKETPLACES.has(marketplace);
function readJson(readFile, p) {
  const raw = readFile(p);
  if (raw === null)
    return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function enabledClaudePlugins(root, readFile) {
  const registry = readJson(readFile, join4(root, "plugins/installed_plugins.json"));
  if (!isObject(registry) || !isObject(registry.plugins))
    return new Set;
  const settings = readJson(readFile, join4(root, "settings.json"));
  const enabled = isObject(settings) && isObject(settings.enabledPlugins) ? settings.enabledPlugins : {};
  return new Set(Object.keys(registry.plugins).filter((k) => enabled[k] === true));
}
function projectDisabledClaudePlugins(projectDir, readFile, exists) {
  const disabled = new Set;
  for (const file of ["settings.json", "settings.local.json"]) {
    const path = join4(projectDir, ".claude", file);
    const raw = readFile(path);
    if (raw === null && exists(path))
      return () => true;
    const settings = readJson(() => raw, path);
    if (!isObject(settings) || !isObject(settings.enabledPlugins))
      continue;
    for (const [k, v] of Object.entries(settings.enabledPlugins)) {
      if (v === false)
        disabled.add(k);
    }
  }
  return (key) => disabled.has(key);
}
function detectAitc(harness, opts) {
  const exists = opts.exists ?? existsSync3;
  const readdir = opts.readdir ?? ((p) => {
    try {
      return readdirSync2(p);
    } catch {
      return [];
    }
  });
  const readFile = opts.readFile ?? ((p) => {
    try {
      return readRegularFile(p, MAX_SETTINGS_BYTES);
    } catch {
      return null;
    }
  });
  const home = isAbsolute4(opts.home) ? opts.home : null;
  const rawRoots = opts.roots !== undefined ? opts.roots : home ? DEFAULT_ROOTS[harness].map((r) => join4(home, r)) : [];
  const roots = [...new Set(rawRoots.filter((r) => !!r && isAbsolute4(r)).map((r) => resolve3(r)))];
  const markers = [];
  if (harness === "claude") {
    const projectDir = opts.projectDir !== undefined && isAbsolute4(opts.projectDir) ? resolve3(opts.projectDir) : null;
    const projectDisabled = projectDir ? projectDisabledClaudePlugins(projectDir, readFile, exists) : () => false;
    for (const r of roots) {
      const cache = join4(r, "plugins/cache");
      let enabled;
      for (const marketplace of readdir(cache)) {
        const mk = join4(cache, marketplace);
        for (const d of readdir(mk)) {
          if (!isAitcClaudePlugin(d, marketplace))
            continue;
          enabled ??= enabledClaudePlugins(r, readFile);
          const key = `${d}@${marketplace}`;
          if (enabled.has(key) && !projectDisabled(key))
            markers.push(join4(mk, d));
        }
      }
    }
  } else if (harness === "codex") {
    for (const r of roots) {
      const cache = join4(r, "plugins/cache");
      for (const m of readdir(cache)) {
        const p = join4(cache, m, "aka-codex");
        if (exists(p))
          markers.push(p);
      }
    }
  } else if (harness === "antigravity" && home) {
    const p = join4(home, ".gemini/config/plugins/aka-antigravity");
    if (exists(p))
      markers.push(p);
  }
  const uniqueMarkers = [...new Set(markers)];
  return {
    present: uniqueMarkers.length > 0,
    harness,
    markers: uniqueMarkers,
    sharedState: home ? exists(join4(home, ".aka/data/aka.db")) : false
  };
}
// src/aitc/policy.ts
var AITC_HOOKED_TOOLS = {
  claude: ["Bash", "Edit", "Write", "WebFetch", "MultiEdit", "NotebookEdit", "Task", "Agent"],
  codex: ["Bash", "apply_patch"],
  antigravity: [],
  grok: []
};
var AITC_POST_HOOKED_TOOLS = {
  claude: ["Bash", "Read", "WebFetch"],
  codex: ["Bash", "apply_patch"],
  antigravity: [],
  grok: []
};
function aitcHooks(harness, tool) {
  const hooked = AITC_HOOKED_TOOLS[harness];
  return hooked.length === 0 || hooked.includes(tool) || tool.startsWith("mcp__");
}
function aitcPostHooks(harness, tool) {
  const hooked = AITC_POST_HOOKED_TOOLS[harness];
  return hooked.length === 0 || hooked.includes(tool);
}
function coexistencePolicy(status) {
  if (!status.present) {
    return {
      scanSecrets: () => true,
      redact: true,
      auditLog: true,
      statusline: true,
      allowRewrite: () => true,
      redactOutput: () => true
    };
  }
  const free = (tool) => !aitcHooks(status.harness, tool);
  return {
    scanSecrets: free,
    redact: false,
    auditLog: false,
    statusline: false,
    allowRewrite: free,
    redactOutput: (tool) => !aitcPostHooks(status.harness, tool)
  };
}
// src/audit.ts
var KEY_ORDER = ["ts", "kit", "harness", "hook", "tool", "kind", "rule", "detail", "snippet"];
var SANITIZED_FIELD_MAX = { snippet: 200, detail: 200, rule: 100, tool: 100, hook: 100 };
var SANITIZED_FIELDS = new Set(Object.keys(SANITIZED_FIELD_MAX));
var KIND_VALUES = new Set(["block", "alert", "redact", "integrity", "prompt"]);
var TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
var NAME_RE = /^[a-z0-9-]{1,32}$/;
function validKind(v) {
  return typeof v === "string" && KIND_VALUES.has(v) ? v : "alert";
}
function validTs(v) {
  return typeof v === "string" && TS_RE.test(v) ? v : new Date().toISOString();
}
function validName(v) {
  return typeof v === "string" && NAME_RE.test(v) ? v : "unknown";
}
var REDACTED_MARKER = /\[REDACTED:[^\]]*\]/g;
function truncateSafely(s, max) {
  if (s.length <= max)
    return s;
  for (const m of s.matchAll(REDACTED_MARKER)) {
    const start = m.index;
    const end = start + m[0].length;
    if (start < max && max < end)
      return s.slice(0, start);
  }
  return s.slice(0, max);
}
function toStringSafe(v) {
  if (typeof v === "string")
    return v;
  try {
    const j = JSON.stringify(v);
    if (typeof j === "string")
      return j;
  } catch {}
  try {
    return String(v);
  } catch {
    return "[unrepresentable]";
  }
}
function sanitize(s, patterns, max) {
  const redacted = patterns === null ? s : redactText(s, patterns).text;
  return truncateSafely(redacted, max);
}
function formatAuditLine(event, patterns = DEFAULT_PATTERNS) {
  try {
    const out = {};
    for (const key of KEY_ORDER) {
      const value = event[key];
      if (key === "ts") {
        out.ts = validTs(value);
        continue;
      }
      if (key === "kind") {
        out.kind = validKind(value);
        continue;
      }
      if (key === "kit" || key === "harness") {
        out[key] = validName(value);
        continue;
      }
      if (value === undefined)
        continue;
      if (SANITIZED_FIELDS.has(key)) {
        const field = key;
        out[key] = sanitize(toStringSafe(value), patterns, SANITIZED_FIELD_MAX[field]);
      } else {
        out[key] = value;
      }
    }
    return `${JSON.stringify(out)}
`;
  } catch {
    return `${JSON.stringify({ ts: new Date().toISOString(), kind: "alert", detail: "unformattable event" })}
`;
  }
}

// src/index.ts
var VERSION = version;
export {
  AITC_HOOKED_TOOLS,
  AITC_POST_HOOKED_TOOLS,
  DEFAULT_PATTERNS,
  INJECTION_MARKERS,
  VERSION,
  coexistencePolicy,
  detectAitc,
  discardsWork,
  evaluateBash,
  evaluateFileWrite,
  evaluateMcpInput,
  evaluateWebQuery,
  formatAuditLine,
  injectionMarkers,
  keepUnsavedWork,
  keptWork,
  mcpServerOf,
  parsePatterns,
  redactText,
  redactValue,
  rewrite,
  scanPrompt,
  structuralChecks,
  supportedVersion,
  trufflehogScanner
};
