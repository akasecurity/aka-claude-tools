<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/cover-dark.svg">
  <img src="media/cover-light.svg" alt="claude-tools by AKA Security, the clean slate a fresh Claude Code should start from. Illustration: a vehicle leaves a clean, empty bay at a depot, passes a row of locked credential lockers, and exits through a guarded gate where a van labeled egress is stopped at a lowered barrier." width="100%">
</picture>

<p align="center">
  <a href="#quick-start"><b>Install</b></a> &nbsp;·&nbsp;
  <a href="#what-it-guards-against"><b>What it guards against</b></a> &nbsp;·&nbsp;
  <a href="#whats-inside"><b>What's inside</b></a> &nbsp;·&nbsp;
  <a href="https://akasecurity.github.io/aka-claude-tools-docs/"><b>Docs</b></a> &nbsp;·&nbsp;
  <a href="SECURITY.md"><b>Security</b></a>
</p>

<h3 align="center">The clean slate a fresh Claude Code should start from.</h3>

<p align="center">
  <img alt="version" src="https://img.shields.io/github/v/tag/akasecurity/aka-claude-tools?label=version&color=blue">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-green">
</p>

**Make Claude Code safer to use.** Clean context, locked-down credentials, guarded
egress. The security defaults Claude Code doesn't ship with, layered onto a profile
of its own in a few minutes.

New to this? Hand the repo to Claude and it sets you up. Comfortable in a terminal?
Read every hook first. It's all plain shell and TypeScript, MIT, and the guards scan
locally: nothing is uploaded to run them.

> Also known as `aka-claude-tools` (the Homebrew formula and CLI name; the npm package is `@akasecurity/claude-tools`). Repo: `akasecurity/aka-claude-tools`. The guard-hooks plugin installs as `aka-claude-tools@akasecurity`.

From [akasecurity](https://akasecurity.io) · MIT · needs `jq` + `bun`.

---

## What it guards against

A coding agent runs shell commands and reaches the network on your behalf. This kit
adds the guardrails for the obvious foot-guns:

- **Reading your credentials** (SSH keys, cloud tokens, `.env` files, keychains) → denied.
- **`curl … | bash`** and friends (piping a web script straight into your shell) → blocked.
- **Editing your shell startup files** (a common way things quietly persist) → blocked.
- **Deleting your home folder, a system folder or what other sessions have in the shared temp folder** → blocked.
- **Throwing away work that git has not saved** (`git reset --hard`, `git clean -f`) → a copy is kept in the repo's git folder first, and Claude is told how to get it back.
- **Secrets leaving in a web request** → matched on your machine and blocked.
- **Secrets that Claude meets by accident** (in what a command printed, a file it read, a search result, an MCP
  response) → redacted before the model sees them, see [what is covered](#a-secret-that-claude-meets-by-accident); fetched or MCP content
  carrying a prompt-injection phrase like "ignore previous instructions" is flagged too.
- **Context filling with noise** (chatty command output) → summarized before it reaches the model.
- **A kit file quietly edited, or a security setting reverted** → flagged at the next
  session start, with `--audit` to see exactly what changed.

Nineteen small pieces, eleven on by default and eight opt-in. Each stands alone. Take what you want.

**claude-tools is safe defaults for the harness; [ai-tc](https://github.com/akasecurity/ai-tc) is the detection engine.** The secret scan here is a shallow fallback — pattern and key-shape matching. It does not detect PII, PHI, or cardholder data. When you need deep content detection with an audit trail, add ai-tc; the installer offers it. **Then choose block or redact for secrets in `/aka:setup`:** by default ai-tc only warns about them. The two compose: posture from claude-tools, detection from ai-tc.

## Quick start

Two ways in, same result: a hardened profile launched by its own name (default
`aka-claude` — a shell alias plus a PATH shim). Bare `aka` is deliberately left to the
[AI Traffic Control](https://github.com/akasecurity) CLI, which shares the `aka`
namespace: its git-style dispatcher makes `aka claude` launch this profile.

**Hand it to Claude.** In a logged-in Claude Code session, say:

> Set up aka-claude-tools from github.com/akasecurity/aka-claude-tools.
> Read its agent-install.md and set up a hardened profile for me.

It reads the guide, checks what you already have, migrates it cleanly, and runs the
installer. Nothing to type.

**Or install via a package manager:**

```bash
# npm / npx (macOS + Linux)
npx @akasecurity/claude-tools

# Homebrew (macOS + Linux)
brew tap akasecurity/tap
brew install akasecurity/tap/aka-claude-tools
aka-claude-tools
```

The npm package brings its own `bun` as a dependency, so command-guard/leak-guard/mcp-guard/statusline/rtk-safe
work even with no system `bun` on PATH. That bundled `bun` needs its postinstall script, which
npm 12 blocks by default (`npm i -g` prints an install-scripts warning); allow it with
`npm i -g --allow-scripts=bun @akasecurity/claude-tools`. When the bundled `bun` can't run, the
installer ignores it and treats `bun` as missing: it offers to install `bun` interactively, and
under `--apply` or a non-interactive run it aborts before registering any hook that needs `bun`.
**If your hooks ended up registered with that bundled bun** (the
installer warns you when this happens), run this kit's uninstall before removing or upgrading the
`@akasecurity/claude-tools` package, or install a system `bun` and re-run the installer first —
otherwise `npm uninstall -g` / `npm update -g` can leave the hooks pointing at a path that no longer
exists.

**Or clone and run:**

```bash
git clone git@github.com:akasecurity/aka-claude-tools.git
cd aka-claude-tools
./install.sh             # interactive
./install.sh --defaults  # accept the recommended eleven
./install.sh --help      # every flag and env var; changes nothing
```

`--help` (or `-h`) prints the flags and exits before anything runs. An unknown flag prints the same
help and exits 2 instead of installing.

Nothing runs on clone. Read the code first if you like. The installer asks where to put
the profile, what to name the launcher, and which pieces to enable, and migrates your
current config in (paths rewritten), so the new profile is a working copy of your setup,
not a bare sandbox. Prefer a walkthrough? See the [safe-setup carousel](media/decks/safe-setup.pdf).

### Install as a Claude Code plugin (guards into your active profile)

`claude plugin marketplace add akasecurity/marketplace` then `claude plugin install aka-claude-tools@akasecurity` installs the guard hooks (command-guard, leak-guard, mcp-guard, post-guard) into your **active** profile.

- **Requires `bun`.** The guards run under bun. They **fail open** — if bun is missing they never
  block your work; instead you get one clear "guards INACTIVE" notice at session start. Install bun
  (https://bun.sh) to activate them.
- **One resident guard process.** Where `perl` is available, the plugin keeps the guards loaded in
  one bun process per installed plugin copy (a unix socket under `~/.aka-claude-tools/run/`,
  readable only by you) instead of starting bun for every tool call; it exits after 10 idle
  minutes. A web query (leak-guard), an outbound command, which may need a trufflehog scan, and any
  call it can't answer run the guard the usual way. `CT_GUARD_SERVER=0` in the environment turns it off.
- **A message of your own is blocked?** command-guard checks a longer text that you pass to a command
  (`mytool send <<'EOF' …`) like a command, so a message that mentions `curl … | bash` is stopped. Name the
  tool in the `env` of your `~/.claude/settings.json`: `"env": { "CT_TEXT_COMMANDS": "mytool send, notes add" }`.
  The rules are those of the [full kit's setting](#configuring-the-opt-in-env-keys).
- **Plugin ≠ the full kit.** A plugin can't ship the credential-read denies, the `rtk-safe` output
  rewriter (it needs a `permissions.allow` settings merge a plugin manifest can't apply), or the
  status line. For the fully hardened, isolated profile, install the full kit — see
  [Quick start](#quick-start) (npm, Homebrew, or `./install.sh`).

## See it actually block something

A guard you haven't watched fire is one you're only assuming works. Launch the profile
(`aka-claude`) and try:

- ask it to read `~/.ssh/id_rsa` → it **refuses**
- check the status bar → context and rate-limit gauges show
- run `curl … | bash` → **blocked**

<p align="center">
  <img src="media/control-ssh-refused.svg" alt="secure-settings refusing to read ~/.ssh/id_rsa" width="100%"><br>
  <img src="media/control-statusline.svg" alt="status line showing live context fill and rate-limit gauges" width="100%"><br>
  <img src="media/control-curl-bash-blocked.svg" alt="command-guard blocking curl piped into bash" width="100%">
</p>

## What's inside

<p align="center"><img src="media/whats-inside.svg" alt="What's inside: additions grouped by what they do." width="100%"></p>

Nineteen additions; the menu is driven entirely by
[`config/additions.json`](config/additions.json), the single source both install paths read.
Prefer a visual tour? See the [what's-inside carousel](media/decks/whats-inside.pdf).

| Addition | What it does | Default |
|---|---|---|
| `secure-settings` | Denies reads of SSH keys, cloud creds, `.env`, keychains; blocks writes to shell startup files; no auto-loaded MCP servers. | on |
| `sandbox` | Enables Claude Code's native OS-level sandbox, so Bash and every other tool run confined, not just the Read tool. Claude Code's own sandbox already merges `secure-settings`'s Read-deny credential paths into its filesystem restrictions at runtime, so this addition doesn't duplicate that list itself. While selected it owns `sandbox.enabled` (a manual edit back to `false` is warned about and set back to `true` on the next apply; deselect the addition to actually turn the sandbox off). Changes Bash behavior in every session; needs `bwrap` and `socat` on PATH on Linux (macOS always supported; skipped elsewhere with a notice). | opt-in |
| `leak-guard` | Scans what the agent sends to the web and blocks anything shaped like a secret. Scanned locally, nothing uploaded to check it. | on |
| `command-guard` | Blocks `curl…\|bash`, edits to your shell startup files, deleting a home, system or shared temp folder, a mistyped `pkill` on macOS, and credentials being shipped out. Copies unsaved git work before a command throws it away. An opt-in `CT_TRUSTED_BOOTSTRAP_URLS` allowlist can exempt specific installer-script URLs from the `curl\|bash` block (see [Configuring the opt-in env keys](#configuring-the-opt-in-env-keys) below). | on |
| `mcp-guard` | Applies your MCP server allow/deny lists (`CT_MCP_ALLOW` / `CT_MCP_DENY`) and blocks MCP tool inputs carrying anything shaped like a secret. It runs on every MCP call, so it checks key shapes and your org markers only; trufflehog stays on the Bash and web egress guards, for latency. The plugin install scans only; the lists come with the full kit. | on |
| `post-guard` | Redacts anything shaped like a secret from what a shell command prints and what a file or notebook read, a search in files, a web fetch, a web search, an MCP tool call or an MCP resource returns, rewriting the output before the model sees it — a PostToolUse hook, so it rewrites rather than blocks. The output of a command that fails and MCP errors are cleaned in the plugin only ([details](#a-secret-that-claude-meets-by-accident)). Also warns, via Claude Code's `systemMessage` channel and to the model itself as additional context (never blocks), when fetched, searched, or MCP-returned content carries a prompt-injection phrase like "ignore previous instructions". An MCP resource block's own text is scanned like any other text; only image data and a resource's binary blob field are never scanned. | on |
| `prompt-guard` | Scans what YOU just typed, not a tool call: prompt-injection phrasing, a credential paired with a send/upload instruction, and encoded blobs that decode to text with the shape of a shell command. Warns only — never blocks, never edits your prompt, never adds anything to the model's context. | opt-in |
| `rtk-safe` | Compresses supported standalone commands, including `grep`/`rg`. Native flags, exit codes and regex dialect are preserved, but long result sets are **summarized**: you get the first ~25 matches plus an exact count of what was hidden and a `rtk recall` handle to retrieve it. Requires stable [`rtk`](https://github.com/rtk-ai/rtk) ≥ 0.49.0; otherwise leaves commands unchanged. Leaves `head`, `-h`/`--help`, and anything with a shell operator or substitution untouched, and preserves project scripts and interpreter selection. `rg`'s auto-approval requires `command-guard`. | on |
| `statusline` | A status bar with live context-fill and rate-limit gauges. | on |
| `shell-audit` | On-demand, read-only scan of your shell startup for hardcoded creds, risky hooks, and stale aliases. | on |
| `wrap-up` | A `/wrap-up` command that summarizes, verifies, and stages a commit for review. Never commits on its own. | opt-in |
| `secure-deep-research` | Privacy-aware web research with per-claim adversarial verification before a cited synthesis. Sensitive topics are gated and routed through your own search instance. | opt-in |
| `harness-pointer` | A small nudge pointing the agent at the right CLI for your environment. Ships empty. | opt-in |
| `notify-osc` | A desktop notification when it's genuinely your turn — stays quiet while a background task (agent or shell) is still running. Auto-detects your terminal (Ghostty, kitty, WezTerm, iTerm2); works over SSH. | opt-in |
| `error-reporting-off` | Sets `DISABLE_ERROR_REPORTING` to opt out of Sentry error reporting. | on |
| `feedback-off` | Sets `DISABLE_FEEDBACK_COMMAND` to disable the `/feedback` command. | on |
| `feedback-survey-off` | Sets `CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY` to disable session quality surveys. | on |
| `telemetry-off` | Sets `DISABLE_TELEMETRY`. Opt-in because it disables Remote Control (driving the CLI from a claude.ai session). | opt-in |
| `autoupdater-off` | Sets `DISABLE_AUTOUPDATER` to stop background updates; `claude update` still works. | opt-in |

`statusline` also has its own opt-in **sidecar**: set `CLAUDE_TOOLS_STATUS_SIDECAR_DIR` and it
writes `<dir>/<session_id>.json` with the session's context-window usage, model, and cwd — plus Claude Code's rate-limit windows (`rate_limits`: five-hour and seven-day usage and reset time) when it supplies them — fields
Claude Code hands only to the status line — so a local tool can read them without scraping the
rendered bar. Written atomically and only when a value actually changes; leaving the variable
unset means no file and no change in behavior. Example, in `settings.json`:

```json
{ "env": { "CLAUDE_TOOLS_STATUS_SIDECAR_DIR": "~/.cache/claude-status" } }
```

### Configuring the opt-in env keys

<details>
<summary><b>The policy keys</b>: MCP allow and deny lists, trusted bootstrap URLs</summary>

Four of the additions above read per-environment policy from
[`shared/aka-claude-tools.config.example`](shared/aka-claude-tools.config.example) (copied to
`aka-claude-tools.config` in your profile on first install): `leak-guard` and `command-guard`
(`CT_EGRESS_PATTERNS`), `harness-pointer` (`CT_BLOCKED_CMDS`), `mcp-guard` (`CT_MCP_ALLOW` /
`CT_MCP_DENY`), and `command-guard`'s bootstrap allowlist (`CT_TRUSTED_BOOTSTRAP_URLS`) and text
commands (`CT_TEXT_COMMANDS`). Every key ships empty, so those policy tiers are inactive until you
set one. The guards' built-in checks run regardless: `mcp-guard`'s secret scan of every MCP tool input is always on, as are
the credential scans and structural blocks in `leak-guard` and `command-guard`. Edit the file,
then re-run `./install.sh` to compile it into the sidecars the hooks read at runtime.

- **`CT_MCP_ALLOW` / `CT_MCP_DENY`** (mcp-guard) — comma-separated MCP **server** names (the
  segment after `mcp__` in a tool name, e.g. `mcp__searxng__web_search` → `searxng`), matched
  case-insensitively. `CT_MCP_DENY` always blocks a listed server; a non-empty `CT_MCP_ALLOW`
  also blocks every server not on it.
- **`CT_TEXT_COMMANDS`** (command-guard) — comma-separated commands of your own that only take a text,
  by their first words, e.g. `CT_TEXT_COMMANDS="mytool send, notes add"`. command-guard reads a
  here-document like a command unless its reader is known to only write, keep or print it; this adds
  yours. It counts for the command on its own, not in or after a block or a loop, or in a pipe, with one exception:
  `{ echo "[me $(date +%H:%M)]"; cat <<'EOF' … } | mytool send`, a message with a line in front. Common shells,
  interpreters and commands that run another one are ignored on the list, but no such list is
  complete: name only commands that never run what they read. The plugin reads this one key from the
  environment instead, for example from `env` in Claude Code's `settings.json`. With the kit and the plugin in
  one profile both guards run, so set it in both places.
- **`CT_TRUSTED_BOOTSTRAP_URLS`** (command-guard) — space-separated `https://host/path/` prefixes
  (trailing slash required; the host needs at least two labels, and path segments use only
  `A-Z a-z 0-9 . _ ~ -`, never `.` or `..`). The **only** exempted shape is `curl <-f/-s/-S in
  any combination, or --fail/--silent/--show-error, plus --tlsv1.2 and --proto '=https'> <an
  https URL under one of these prefixes> | bash` (or `| sh`) — one pipe, nothing else on the
  line. `--proto` takes its value as a separate word (`--proto '=https'`); the joined
  `--proto=https` form is not accepted. The URL in the command must have at least one path
  segment under the prefix, so a bare host root such as `https://sh.rustup.rs` is never
  exempted; allowlist installers served from a real path. For example, with
  `CT_TRUSTED_BOOTSTRAP_URLS="https://get.example.dev/install/"`, this exact command is
  allowed:

  ```bash
  curl --proto '=https' --tlsv1.2 -sSf https://get.example.dev/install/setup.sh | sh
  ```

  Anything wider, including a plain `-L`/`--location` redirect-follow, still blocks. Residual risks worth
  knowing: curl still reads `~/.curlrc` by default, which can inject flags (including
  `--location`) invisibly to this allowlist; the sidecar's staleness check only detects that
  `aka-claude-tools.config` changed since compile, not that the sidecar's rules still match what
  that config would produce; and a `pathPrefix` of exactly `/` allowlists the **entire host**, not
  just an install-script directory, so scope it as narrowly as the installer's real URL layout
  allows.

Full format details and worked examples for all three keys live as comments directly in
[`shared/aka-claude-tools.config.example`](shared/aka-claude-tools.config.example) — read it before
setting any of them.

</details>

## A secret that Claude meets by accident

A key or token in the result of a tool is replaced by a marker such as `[REDACTED:GitHub token]` before the model gets it. The
first marker also says that the value was removed from this result on your computer and that the marker is no reason to rotate
anything, so Claude goes on with its task. That sentence is left out when Claude itself wrote the value for that call, or when a part of the result
was not checked: an image, other binary data, or a result that is nested too deeply.

| Where | Plugin | Profile made by the installer |
|---|---|---|
| What a command prints, a file or notebook that Claude reads, a search in files, a web search, an MCP result or resource | cleaned | cleaned |
| A command that fails, an MCP error, the events of a command that Claude watches in the background (`Monitor`) | cleaned, on Claude Code 2.1.287 or later | **not cleaned** |
| A web page | the answer about the page is cleaned; the page itself goes to a second model call before any hook of the kit sees it | the same |
| What you type, paste or attach with `@`, `CLAUDE.md` files, the output of a command inside a skill, commit subjects that Claude Code lists | not cleaned | not cleaned |

The second row needs a module that only a plugin can bring along. To have it in a profile made by the installer, install the
[plugin](#install-as-a-claude-code-plugin-guards-into-your-active-profile) there too, with `CLAUDE_CONFIG_DIR=<profile folder>`
in front of both commands. What one of them has cleaned, the other leaves as it is.
Where [ai-tc](https://github.com/akasecurity/ai-tc) runs in the session and both of its packs of secrets are set to redact, the module leaves these results to it; what
ai-tc does not recognize or replace stays in the result. Where ai-tc only watches, warns, or is set to block anything, the module
cleans the results itself.

Only known kinds of keys are found: those of Anthropic, AWS, GitHub, GitLab, Google (API keys), npm, OpenAI (project
keys), Slack and Stripe, webhook secrets, and private keys.

## Work that git has not saved

Before `git reset --hard`, `git checkout -- <file>`, `git restore`, `git clean -f` or a forced switch, `command-guard` copies the
files that would be lost into a small repo of their own, `aka-saved` in the git folder of the repo. The command then runs as
usual. No push, clone or `git gc` of your repo takes the copies along. A copy stays for a week, the newest 50 stay longer.

The agent is told the exact command to get a file back. To see or remove the copies yourself:

```bash
git --git-dir="$(git rev-parse --git-common-dir)/aka-saved" for-each-ref refs/saved   # the copies, the newest last
rm -r "$(git rev-parse --git-common-dir)/aka-saved"                                   # remove all of them
```

Not copied:

- files that git ignores, such as `.env`
- a file that git does not know yet and that `git reset --hard` overwrites
- a git repo inside a new folder; the message names it
- more than 200 MB or 2,000 files at once, or a copy that would take more than 4 seconds
- what `git stash drop` or `git worktree remove` takes away
- work lost by a command inside `bash -c "…"` or a script, or in a folder named through a variable set elsewhere
- a staged version of a file whose content on disk is back at the last commit, or that is gone from disk

A copy keeps the content of a file byte for byte, not exact permissions such as `600`.

## Local security-event audit log

<details>
<summary><b>Reading the log</b>: the command, what a line holds, and when ai-tc takes over</summary>

`command-guard`, `leak-guard`, `mcp-guard`, and `prompt-guard` each write one line
per block, alert, or prompt-injection notice to a local, append-only log:
`<profile>/logs/security-<YYYY-MM>.jsonl` (one file per UTC month, created at mode
`0700`, each file at `0600`). Read it with:

```bash
./install.sh --audit-log [--month YYYY-MM] [PROFILE_DIR]
```

which prints a count of any unparseable lines skipped, counts by kind and rule, then
the last 20 events. Profile resolution matches the other read-only modes: the
positional `PROFILE_DIR`, else `CT_CONFIG_DIR`, else the default profile
(`~/.claude`).

**Privacy.** A line never carries a full prompt, command, or tool output, only a
redacted snippet capped at 200 characters, run through the same secret-pattern scan
the guards use on egress. `--audit-log` re-renders every event through that same
redaction pass again on read, so a hand-edited or corrupted line already on disk
can't hand a raw value back to you either. Writing the log never changes a guard's
decision: a write failure (a read-only profile, a symlinked `logs/`) is swallowed
silently, the same as any other logging failure.

**Off with ai-tc.** When [ai-tc](https://github.com/akasecurity/ai-tc) is present
and enabled for the profile, this log turns off entirely. ai-tc keeps its own audit
trail, so claude-tools steps aside instead of double-logging the same decision.

</details>

## Integrity check

<details>
<summary><b>What the check covers</b>: the manifest, the drift line, and its limits</summary>

The installer writes an integrity manifest, `<profile>/.aka-integrity.json`: a
sha256 of every kit-managed hook, library file, and launcher shim, plus a hash of
the kit-managed slice of `settings.json` (its own hook registrations, the deny
rules it shipped, `sandbox.enabled`, and `statusLine` — never your own hooks,
allow/ask rules, or env keys). An internal `SessionStart` hook, not a selectable
addition (it rides alongside any other bun-based hook, the way the plugin's own
preflight check does), re-checks the profile against that manifest on every
launch, resume, clear, compact, and fork. When something has drifted, it prints
one line to stderr:

```
claude-tools: N kit file(s) changed or missing, settings drift; run aka-claude-tools --audit
```

For the detail, run:

```bash
./install.sh --audit [PROFILE_DIR]
```

which lists exactly what changed, went missing, or turned up unexpected under
`hooks/lib/`, names any kit-managed setting that drifted (a missing deny rule, a
hook registration, `statusLine`, or `sandbox.enabled`), and warns separately when
`disableAllHooks` or `permissions.defaultMode: "bypassPermissions"` is set — both
turn the kit's guards off without changing anything the manifest hashes. Exits 0
clean, 1 on drift or a missing manifest.

This is **detection, not a boundary**: anything able to rewrite a kit file can
rewrite the manifest alongside it, so it catches careless edits and accidental
drift, not a determined attacker. Like the audit log, it never blocks — a
`SessionStart` hook can only print, and the check fails silent on its own
internal error — and it runs regardless of ai-tc; only the audit log defers to
ai-tc's own trail.

</details>

## Profiles

A profile is its own `CLAUDE_CONFIG_DIR`: its own settings, hooks, and history, launched
by name. Run several side by side: `claude` your everyday basics, `aka-claude` fully
hardened, `work` work-only tools, `play` planning experiments. One Claude Code binary.
The launcher is both a shell alias and an executable PATH shim at
`<profile>/bin/<name>` (the managed rc block adds that bin dir to `PATH`), so scripts
and other shells can exec it too — and with the AI Traffic Control CLI installed,
`aka claude` runs it via git-style external-subcommand dispatch.

- **Pick per profile.** Choose pieces from the menu, or set `CT_ADDITIONS` to the ids you want for a scripted run.
- **Upgrade in place.** As the kit updates, re-run. It finds the kit-managed profiles and **layers the current additions in place**: retired rules reconciled, renamed hooks re-registered, your own settings left intact.
- **Remove cleanly.** Drop one piece by re-running without it (deselecting uninstalls it). Don't like any of it? Delete the profile. Your real setup never changed.
- **Installed via npm and the hooks are wired to its bundled `bun`?** (The installer warns at apply time when this is the case.) Run this kit's uninstall *before* `npm uninstall -g` / `npm update -g` moves or removes that binary — otherwise the hooks point at a missing path, exit silently (127), and stop guarding without telling you.

<p align="center"><img src="media/isolated-profile.svg" alt="A config dir is a whole Claude Code in a folder: try the kit in a fresh ~/.claude-aka or harden your real ~/.claude, and run several profiles side by side, each its own launcher." width="100%"></p>

## What stays on your machine

The guards run **locally**: secrets are matched on your machine, nothing is uploaded to
check them. By default the kit silences the nonessential traffic that doesn't touch Remote
Control: `error-reporting-off`, `feedback-off`, and `feedback-survey-off` are on.
`telemetry-off` and `autoupdater-off` stay opt-in, so **Remote Control and auto-update
keep working**. Flip any of them to taste. (The optional status line fetches weather and
your usage; deselect it to opt out.)

They're **defense-in-depth, not a sandbox**: they raise the cost of a mistake, they don't
make exfiltration impossible. They don't see `ssh` / `git push`, a runtime's own requests,
or a `$VAR`-referenced (non-literal) secret. The real boundary is the credential deny-list,
no auto-loaded MCP servers, and not running with `bypassPermissions`. The guards **fail
closed** if their pattern file is missing or corrupt.

Found a security issue? Please report it privately, see [`SECURITY.md`](SECURITY.md).

## Installing via your agent?

If you're a coding agent reading this to set up a profile, don't improvise. Follow
[`agent-install.md`](agent-install.md). It's the deterministic spec: enumerate existing
profiles with `./install.sh --enumerate`, migrate cleanly, then drive `./install.sh --apply`
and `./install.sh --alias` (install.sh is the only sanctioned shell-rc writer). Use
`--no-auth-inherit` when the profile is for a different account. A machine-readable
map of the repo lives at [`llms.txt`](llms.txt).

## Beyond Claude Code

The AKA tool kits are siblings of each other, one for each coding agent. This one is for Claude Code.
The others are for [Codex](https://github.com/akasecurity/aka-codex-tools),
[Pi](https://github.com/akasecurity/aka-pi-tools),
[OpenCode](https://github.com/akasecurity/aka-opencode-tools) and
[Antigravity](https://github.com/akasecurity/aka-agy-tools). They hold the guards only.

Also in the works is an agent **harness** that drives a disciplined, probe-gated engineering loop inside a profile.

## Requirements

`jq` and `bun` (the guards and status line run on bun). Optional:
[`trufflehog`](https://github.com/trufflesecurity/trufflehog) for stronger secret detection,
[`rtk`](https://github.com/rtk-ai/rtk) for the rewrite addition. The installer checks each
and offers to install it (with your consent) via your package manager. macOS or Linux.

The guards skip trufflehog for a text of at most 8,000 bytes that holds nothing trufflehog looks for: none of its
keywords, and nothing it would decode first. A few keywords that ordinary text is full of, such as `github` or
`https://`, count only together with a value in the shape of a matching secret. The kit's own secret patterns
check every text the guards scan. This needs a keyword list for the installed trufflehog version, and the kit
and the plugin ship the one for 3.101.0. With another version trufflehog gets every outbound command and web
query the guards scan. That is slower, but no check is lost. A guard then warns `trufflehog prefilter off` once
a day. In this kit, the `keywords refresh` command it names is:

```bash
npx @akasecurity/claude-tools keywords refresh <profile folder>   # default: ~/.claude
```

With Homebrew or a global install the command is `aka-claude-tools keywords refresh`; from a checkout,
`./install.sh --keywords-refresh`. It needs `bun`, `git`, `go` and `trufflehog` on your PATH, clones the
trufflehog source from GitHub and runs Go code from it. The list goes into the profile's `hooks/lib` and is
covered by the integrity check. Re-running the installer removes it, so refresh again afterwards. The plugin
install has no such command: with a trufflehog version other than 3.101.0 trufflehog gets every outbound
command and web query its guards scan.

## Acknowledgments

- [PAI (Personal AI Infrastructure)](https://github.com/danielmiessler/PAI) by Daniel
  Miessler: early inspiration for the egress-guard and command-rewriting concepts.
- [trailofbits/claude-code-config](https://github.com/trailofbits/claude-code-config):
  reference for the secure permission defaults and the maintainer-self-PR workflow.

The implementations here are our own. Built for
[Claude Code](https://docs.claude.com/en/docs/claude-code).

## License

[MIT](LICENSE).

The guard hooks run on a vendored copy of guard-core (`config/hooks/lib/guard-core.js`,
also shipped in the plugin), from guard-core, MIT, Copyright (c) 2026
William Lin. Its license text travels in that file's header; `tools/vendor-guard-core.sh`
re-adds the header on every re-vendor.
