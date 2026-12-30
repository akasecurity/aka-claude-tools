# Changelog

All notable changes to **aka-claude-tools** are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Pre-1.0: minor versions may carry breaking changes; they are called out below.

## [Unreleased]

## [0.7.4] The bun that comes with the npm package has a security fix

The npm package now brings bun 1.4.5 instead of 1.4.2. It includes the fix for a flaw in bun's brotli decoder
([GHSA-663w-cv8g-jj2p](https://github.com/advisories/GHSA-663w-cv8g-jj2p)), which the status line could meet when it
asks an outside service for information.

Look at the hook commands in your profile's `settings.json` to see which bun they run on.

If the bun path has no `node_modules` in it, it is your own bun: **upgrade it to 1.4.4 or later**.

If the path has `node_modules` in it, it is the package's bun. Update with this command, also if you used `npx`
before, then run `aka-claude-tools` (not `npx`) again for each profile:

```bash
npm i -g --allow-scripts=bun @akasecurity/claude-tools@latest
```

**Keep `--allow-scripts=bun`.** Without it, npm 12 leaves a bun that cannot run, and the hooks stop guarding.

If you also have your own bun, upgrade it to 1.4.4 or later first: `aka-claude-tools` uses your own bun when there is
one.

If the bun path changed, the old guard entries stay next to the new ones. To remove them, run the installer once
without the additions that need bun, then again with them. Those guards are off between the two runs.

## [0.7.3] A killed run no longer stops old copies being removed

Profiles made with the installer get this change when you **run the installer again for each profile**. Updating the
package alone does not change a profile. For the plugin, update it.

- A lock left by a run that was killed no longer stops old copies of unsaved work from being removed.

## [0.7.2] `ls` with a flag stays as typed, a `trufflehog` from inside the project is not run

Profiles made with the installer get these changes when you **run the installer again for each profile**. Updating the
package alone does not change a profile. For the plugin, update it.

### Fixed
- **`ls` with a flag stays as typed.** With rtk installed, a command such as `ls -la` was run as `rtk ls`, which does not
  show everything that was asked for.
- **A `trufflehog` from inside the project is not run.** The guards look for it on the `PATH`, and now pass over one that
  sits in the project being worked on, or in a relative `PATH` entry.

## [0.7.1] The name of a hidden key stays, unsaved work is copied in more setups

Profiles made with the installer get these changes when you **run the installer again for each profile**. Updating the
package alone does not change a profile. For the plugin, update it.

### Added
- **More kinds of keys are found:** fine-grained GitHub tokens, GitLab tokens, npm tokens and Google API keys. They are
  replaced in results, and stopped in commands and MCP input like the others.

### Fixed
- **The name of a hidden key stays.** In a line of an `.env` file the marker took the name with it. It is now
  `GITHUB_TOKEN=[REDACTED:…]`. Without the name, Claude often took the line for a leaked secret and suggested a rotation.
- **Unsaved git work is copied also when a guard runs without the user's `HOME`,** as in a setup that starts the guards with an
  empty environment. A command such as `cd ~/x && git reset --hard` got no copy there, and nobody was told.
- **A secret in a result over 5 million characters is replaced too.** Such a result was passed on unchecked, with a warning.
  The warning is now only for a result that is nested too deeply to check.

## [0.7.0] Secrets met by accident stay out of the model, unsaved git work is kept

Profiles made with the installer get these changes when you **run the installer again for each profile**. Updating the
package alone does not change a profile. For the plugin, update it.

### Added
- **Claude goes on when a secret was hidden from it.** The first marker in a cleaned result now says that the value was
  removed from this result on this computer and that the marker is no reason to rotate anything. The sentence
  is left out when Claude wrote the value itself for that call, or when a part of the result was not checked, such as an image.
- **The plugin also cleans the output of a command that fails, MCP errors, and the events of a command that Claude watches
  in the background.** It does so with a module (`hooks/clean-results.js`) that Claude Code 2.1.287 or later loads. A profile made
  by the installer cannot load one, so there these stay as they are, unless the plugin is installed in it too. Where
  ai-tc is set to redact secrets, the module leaves these results to it; what ai-tc does not recognize stays in them.
- **post-guard cleans notebooks, the results of Grep, and MCP resources.** Images and other binary data in them stay as
  they are. In an MCP result it now also cleans addresses, names and descriptions, not only the text.
- **A token in a page that was turned into Markdown is found,** where `_` is written as `\_`.
- **Work that git has not saved is copied before a command throws it away,** such as `git reset --hard`, `git checkout --
  <file>` or `git clean -f`. The command runs, and Claude is told how to get a file back. The copies are in a small repo of
  their own, `aka-saved` in the git folder, which no push or clone takes along. They stay for a week, the newest 50 for
  longer. Not copied: files that git ignores, more than 200 MB, and more than 2,000 files at once.
- **A command that deletes your home folder or a system folder is stopped.**
- **post-guard also cleans what a shell command prints.** A key or token in the output of a command is replaced before the
  model reads it, as in the output of the other tools. With ai-tc installed, post-guard leaves it to ai-tc.

### Changed
- **post-guard is registered also on `Grep` and `ReadMcpResourceTool`.** The installer replaces its old registration; one that
  you changed yourself stays as it is.
- **The rule for shared temp folders is narrower.** `rm /tmp/x3-*` with a short prefix of one's own passes; `/tmp/*` and
  `/tmp/tmp.*` are still stopped.
- **The rule for `pkill` on macOS stops only an option behind the pattern.** Two patterns, a comment behind it and `pgrep`
  pass.
- **`git fetch` starts no trufflehog scan any more,** nor does an option `--fetch`. Known key shapes are still checked.
  A secret that only trufflehog knows is no longer found in such a command.

### Fixed
- **A `BEGIN PRIVATE KEY` line without a key may be sent,** for example in a search for that text.
- **A private key that is cut off is replaced as a whole.** With line numbers or other text in front of each line, only its
  first line was replaced before.
- **Text that only looks like a key stays:** a `BEGIN PRIVATE KEY` line in source code, and a public SSH key that stands alone.

## [0.6.2] Fewer messages are stopped by mistake

Profiles made with the installer get these changes when you **run the installer again for each profile**. Updating the
package alone does not change a profile. For the plugin, update it.

### Changed
- **A message built in a block is left alone when it goes into a command named in `CT_TEXT_COMMANDS`:**
  `{ echo "[me $(date +%H:%M)]"; cat <<'EOF' … } | mytool send`. Only this shape counts: at most one `echo`, one `cat` with
  its tag in quotes, and nothing behind the command but `tail` or `head`.
- **The guards start trufflehog less often:** a commit id next to `gh`, `github` or `sid` no longer starts a scan.

### Fixed
- **The text for a shell could pass unchecked in unusual forms of a command:** in zsh after `>! cat bash <<'EOF'`, and with
  a name in `CT_TEXT_COMMANDS` also when another first word only ended in that name, such as `A=/opt/mytool bash <<'EOF'`.
- **zsh's `>! ~/.zshrc` and `>>| ~/.zshrc` count as writes to a startup file.** They were not recognized before.

## [0.6.1] Here-documents are read more strictly

Profiles made with the installer get these changes when you **run the installer again for each profile**. Updating the
package alone does not change a profile. For the plugin, update it.

### Changed
- **Three of the plugin's guards are answered by a resident guard server.** command-guard, mcp-guard and post-guard no
  longer start bun and load the guard for every tool call: the plugin launcher hands the call to a small
  perl client (`hooks/guard-client.pl`), which asks a bun process that keeps the guards loaded
  (`hooks/guard-server.ts`) over a unix socket in an owner-only `~/.aka-claude-tools/run/`. The answer (exit code,
  stderr, stdout) is the same as the one-shot guard's. The server runs no scan: an outbound command that gets as
  far as trufflehog runs `bun <guard>.ts` as before. So does every call without a complete answer (no server yet, no
  perl, a stale socket, no answer within 5 seconds, a guard file changed on disk, a payload over 1 MiB, a
  here-document while `CT_TEXT_COMMANDS` is set). Set `CT_GUARD_SERVER=0` to turn it off. leak-guard and
  installer-registered hooks are unchanged.
- **The kit and the plugin ship trufflehog's keyword list for 3.101.0** instead of 3.100.1. With another version, run
  `aka-claude-tools keywords refresh` to keep the guards from handing trufflehog every text.
- **`CT_TEXT_COMMANDS` names commands of your own that only take a text**, such as `mytool send`, so that a message
  which mentions a dangerous command is not blocked. Empty by default. The kit reads it from
  `aka-claude-tools.config`, the plugin from the environment (`env` in Claude Code's `settings.json`).
- **The daily `trufflehog prefilter off` notice says what it means:** the guards are slower, and no check is lost.

### Fixed
- **command-guard reads here-documents more strictly.** The text of one is checked like a command unless its reader only
  writes, keeps or prints it, such as `cat`, `tee`, a commit message or a pull request. **If you have a command of your
  own that takes a message this way,** a message that mentions a dangerous command can be blocked now where it was not
  before: name the command in `CT_TEXT_COMMANDS`. The text of a Python program is scanned for secrets when it names an
  outbound tool, and so is a text that the same command sends away, for example with `git push`, `gh`, `scp` or `ssh`.
- **prompt-guard no longer warns about encoded text that only holds a word such as `bash`, `curl` or `example.sh`.** It
  now looks for the shape of a command, such as a pipe into a shell or `bash -c`, and names less than before.

## [0.6.0] The guards run trufflehog less often

Profiles made with the installer get these changes when you **run the installer again for each profile**. Updating the
package alone does not change a profile. For the plugin, update it.

### Added
- **`aka-claude-tools keywords refresh [profile folder]`** (`./install.sh --keywords-refresh`) builds the keyword list for
  the installed trufflehog version, places it in the profile's `hooks/lib` and records it in the integrity manifest. A
  list the manifest does not vouch for is removed first. Re-running the installer removes the list.

### Changed
- **The guards no longer run trufflehog on every outbound command and web query they scan.** One of at most 8,000 bytes
  that holds none of trufflehog's keywords, and nothing trufflehog would decode first, is not handed to it. A few very
  common keywords, such as `github` or `https://`, count only together with a value in the shape of a matching secret.
  The kit's own secret patterns still check every text the guards scan. This applies to the kit and the plugin when a
  keyword list matches the installed trufflehog: both ship the one for 3.100.1. With any other version trufflehog gets
  every outbound command and web query the guards scan, as before, and a guard says so on stderr once a day. The guards
  count those scans in `~/.cache/guard-core/prefilter-off.json`.
- **A project settings file that cannot be read counts as turning ai-tc off,** also one over 8 MB, so the guards keep
  scanning for secrets there. It was ignored before.

### Fixed
- **A guard no longer waits without end for a trufflehog that does not answer.** The scan gets 15 seconds, and the version
  check before it 5. If trufflehog had found a secret by then, the command or web query is blocked. If not, a guard warns
  and the other checks decide.
- **A guard warns when trufflehog stops with an error.** The text counted as clean before, without a word.

## [0.5.8] Fixes for the installer, the status line and prompt-guard

### Fixed
- **prompt-guard warns about encoded shell commands with ai-tc enabled too.** It skipped that check there, and ai-tc has
  no such warning. Secrets in a prompt are still left to ai-tc.
- **The status line no longer waits for a git that does not answer.** git gets 5 seconds in all. When `git status` runs
  out of time or prints too much, the count of changed files shows as `*?`.
- **The installer fixes hook commands from before 0.5.7 in a profile folder with an apostrophe in its name too.** It now
  leaves a command with a part like `./x` or `--env-file=.env` alone, which starting from `/` would break, and names it.
- **An install with `CT_ADDITIONS` no longer fails now and then with "unknown addition id"** for an id that exists.

## [0.5.7] Hooks start from the root folder

### Security
- **The full kit's hooks and status line no longer start in the session's folder.** Files in the repo you work in could
  change how a guard runs. Now they start from `/`. Who has to do something:
  - Profiles made with the installer (npm, Homebrew or a clone), up to 0.5.6: **run the installer again for each
    profile**. Updating the package alone does not change a profile. The installer adds the
    fixed commands. One that you changed yourself may stay as it is; the installer names those it finds. Remove such a
    command, or start it from `/` as ours do.
  - The plugin from 0.4.1 to 0.5.4: update it. This one is fixed since 0.5.5.
- `--audit` names hook commands that still start in the session's folder.
- **A settings file in a project can no longer keep a guard waiting.** With ai-tc enabled too, a guard could run out of time
  on such a file and give no verdict. This affects the plugin and the full kit, 0.5.0 to 0.5.6: update the plugin, or run
  the installer again for each profile.

### Changed
- The installer and the README say that ai-tc only warns about secrets until you choose block or redact in its setup.

### Fixed
- **post-guard leaves a trace when one of its scans fails.** If the redaction pass or the injection scan throws, the output
  still passes through and the other scan still runs, and post-guard now prints one fixed line to stderr. The line is
  in the hook transcript; the session does not show it.

## [0.5.6] The guards now work on Linux

### Security
- **The guards now work on Linux.** From 0.1.1 through 0.5.5 the kit's bun hooks opened their input as `/dev/stdin`. Claude
  Code passes it on a socket, which Linux cannot open by path, so command-guard, leak-guard, post-guard and
  prompt-guard checked nothing there, mcp-guard blocked every MCP call, and rtk-safe and the status line got no input.
  All of them now read file descriptor 0. macOS was not affected.
- **When reading its input fails, a guard no longer stays silent.** command-guard, leak-guard and mcp-guard block the call
  and say why and how to turn the guard off; post-guard and prompt-guard, which never block, show a notice.

## [0.5.5] command-guard resilience and profile-root hardening

### Security
- **The guard hooks no longer take their profile from `CLAUDE_CONFIG_DIR`.** Whether ai-tc is installed (which turns
  off some of the guards' own secret scans) and where the audit log is written were decided from `CLAUDE_CONFIG_DIR`
  first. Environment set by a project's settings reaches hooks, so pointing it at a directory that only looked like an
  ai-tc profile switched the scans off. Each hook now derives its profile from its own file location
  (`<profile>/hooks/` or `<profile>/plugins/cache/…/hooks/`); from any other location ai-tc counts as absent and every
  scan runs. The SessionStart integrity check resolves its profile the same way.

### Fixed
- **command-guard falls back to the conservative checks if it throws.** An unexpected error inside the guard no longer
  lets the command through unchecked; the built-in conservative checks run instead.

### Changed
- **command-guard is loaded once by a resident hook client** instead of being started for every command, which cuts the
  per-command hook latency.

## [0.5.4] leak-guard covers every SearXNG MCP tool

### Fixed
- **The web leak-guard now checks SearXNG MCP tools.** Its PreToolUse matcher `WebSearch|WebFetch|mcp__searxng__`
  has only exact-match characters, so Claude Code read the bare `mcp__searxng__` as a tool name that matches nothing, and
  SearXNG calls skipped the guard. The matcher is now `WebSearch|WebFetch|mcp__searxng__.*`; install and upgrade rewrite
  the old registration (one registration, no double-fire). Hand-tuned matchers are left alone.

## [0.5.3] command-guard temp and pkill guards

### Fixed
- **command-guard blocks globbed `rm` over the shared temp folders.** `rm`/`rmdir`/`unlink` and `find -delete` / `-exec rm`
  are refused when a path in `/tmp`, `/var/tmp` or the per-user `/var/folders/*/*/T` (also `$TMPDIR`) globs in the root,
  selects among its entries with a short or generic prefix (`tmp.*`, `t*`), or is the root itself, so other sessions on the
  host keep their working directories. A distinctive own prefix (`/tmp/myrun-*`), a literal name, quoted globs and variables still pass.
- **command-guard blocks BSD `pkill`/`pgrep` with a word after the first pattern (macOS only).** BSD option
  parsing stops at the first pattern, so `pkill -f foo -u 501 --` treats `-u`, `501` and `--` as extra OR'd
  patterns and matches almost every process. The block message says to put options first and join patterns with `|`.
- **`install.sh --help` no longer installs.** `-h`/`--help` now prints usage and exits 0 before anything
  runs; previously the flag was ignored and the install went ahead. An unknown flag now prints usage and
  exits 2 instead of being silently ignored.
- **The gcloud credential deny is narrowed to the credential files.** `Read(~/.config/gcloud/**)` also blocked
  harmless reads such as listing `configurations/`. It is replaced by denies on `credentials.db`,
  `access_tokens.db`, `legacy_credentials/**` and `application_default_credentials.json`, so configurations,
  properties and logs stay readable. A new `Read(~/.config/gcloud-sa/**)` covers service-account key files
  kept outside the gcloud config dir. The old rule is retired in `managed-permissions.json`, so an upgrade
  offers to drop it from existing profiles.

## [0.5.2] plugin renamed to aka-claude-tools

### Changed
- **Plugin renamed for 0.5.2: `claude-tools` is now `aka-claude-tools`** (the `plugin.json` name and the
  akasecurity marketplace entry). Claude Code's plugin validator reserves names that start with `claude-`,
  so the old name could not stay. The repo, npm package, Homebrew formula and CLI keep their names. The old
  `claude-tools@akasecurity` marketplace entry stays for one release as a pointer to the same plugin, then
  goes away. **Reinstall to move over** (there is no in-place rename; do both steps so the guards do not
  run twice):
  1. `claude plugin uninstall claude-tools@akasecurity`
  2. `claude plugin install aka-claude-tools@akasecurity`
  `claude plugin validate --strict` warns that the new name reads as one of Anthropic's own (it contains
  `claude` as a whole word). That one warning is accepted; CI allows exactly that message and fails
  on any other.

## [0.5.1] launcher-name fixes, notify-osc and npm trusted publishing

### Changed
- **The release workflow publishes to npm with trusted publishing (OIDC) and publishes before it creates the GitHub Release.**
  No `NPM_TOKEN` secret is used any more; the workflow runs on Node 24 (trusted publishing needs npm 11.5.1+), and a
  failed publish can no longer leave a GitHub Release without an npm package.

### Fixed
- **`--delete-alias` keeps the profile's current alias record.** Deleting an older launcher alias left over from a
  rename no longer clears the profile's recorded alias; the record is cleared only when the deleted alias is the
  recorded one.
- **Re-running the installer keeps the profile's recorded launcher name.** A default re-run for
  `~/.claude-aka` used to switch to the new `aka-claude` default even when the profile had recorded
  an older name (such as `aka` or a custom one), leaving two launchers and overwriting the recorded
  alias. It now offers the recorded name as the default. Fresh installs still default to `aka-claude`.
- **Launcher shim no longer overwrites a user file.** If `<profile>/bin/<name>` already exists and is not a
  launcher shim written by this kit, the installer now leaves it untouched and treats the name as taken
  (strict mode refuses; interactive mode offers another name). Previously it was silently replaced when that
  `bin` directory was not on the installer's `PATH`. Kit-written shims are still refreshed on re-run.
- **Alternate launcher name no longer shadows an existing alias.** When the launcher name is taken, the installer
  offers an alternate (default `<name>2`). It now checks that alternate against aliases already defined in your
  shell rc and the files it sources, not only against commands on `PATH`, and writes no alias instead of shadowing
  yours.
### Added
- `notify-osc` opt-in addition: a Stop/Notification hook that fires a native desktop
  notification only when it's genuinely your turn — it stays silent when a turn ends while a
  background task (subagent or shell) is still running, reading the `background_tasks` array
  Claude Code added to the Stop payload (2.1.145). Auto-detects the terminal and emits exactly
  one OSC dialect (OSC 99 kitty, OSC 777 Ghostty/WezTerm/urxvt/rio/foot, OSC 9 iTerm2 +
  fallback) through the `terminalSequence` hook output, so it works over SSH and inside
  tmux/screen. Pure shell (no bun). Override detection with `CLAUDE_NOTIFY_OSC=777|99|9|off`.
  Deselecting it removes the hook and both registrations.
### Changed
- The vendored `guard-core.js` (profile and plugin copies) now carries guard-core's MIT licence and attribution
  header. The code is unchanged.

- `CITATION.cff` now states the current version. It was left at 0.4.0 through the
  0.4.1 and 0.5.0 releases; the version test now pins it to `VERSION`.

## [0.5.0] guard-core, audit log, MCP gating and the aka-claude launcher shim

The PATH-visible launcher shim and name-conflict gate are Joshua Scott's work (#4, #5).

### Added
- **Status sidecar `rate_limits`.** The opt-in status line sidecar now also mirrors Claude Code's five-hour and seven-day
  rate-limit windows (usage and reset time) when Claude Code supplies them. Additive; nothing changes without
  `CLAUDE_TOOLS_STATUS_SIDECAR_DIR`, and the rendered status line is unchanged.

### Removed
- **`secure-research`** moved to `akasecurity/preflight-skills`, where it runs in every harness that
  preflight supports. It can now spread its researchers across the `claude`, `codex`, `agy` and
  `grok` CLIs and a self-hosted SearXNG. In Claude Code it is `/preflight:secure-research`. The
  installer no longer places `workflows/secure-research.js`. An existing copy in a profile's
  `workflows/` keeps working but gets no updates, so delete it once preflight is installed.
  `secure-deep-research` stays here. **Breaking for scripted installs:** `CT_ADDITIONS` rejects
  unknown ids, so drop `secure-research` from any saved `CT_ADDITIONS` list.

### Added
- Status line **sidecar** (opt-in): set `CLAUDE_TOOLS_STATUS_SIDECAR_DIR` and the status line
  writes `<dir>/<session_id>.json` with the session's context-window usage, model and cwd — the
  fields Claude Code only exposes to the status line — so local tools can read them. Written
  atomically, only on change; unset means no file and no behavior change. `CLAUDE_TOOLS_STATUS_SIDECAR_DIR`
  must be an absolute path (or `~/…`, expanded against `$HOME`) — anything else writes nothing.
- **`post-guard`**: a new PostToolUse guard on `Read`, `WebFetch`, `WebSearch`, and every
  MCP tool's output (`mcp__*`), on by default. Redacts anything shaped like a secret from
  a file read, a fetched page, a search result, or an MCP tool's returned content,
  rewriting the tool's output before the model ever sees it — a PostToolUse hook can't
  block a call that already ran, so this only rewrites or passes through unchanged, never
  denies. Also warns, via Claude Code's `systemMessage` channel, never a block, when
  fetched, searched, or MCP-returned content carries a prompt-injection phrase ("ignore
  previous instructions", …), since that's content the agent didn't author and should
  treat as untrusted data; the same warning is also passed to the model itself as
  additional context. An MCP resource block's own text is scanned and redacted like any
  other text content; only image data and a resource's binary blob field are never
  scanned. Requires `bun`, a hard
  dependency like the other bun-based guards. Defers to ai-tc for `Read` and `WebFetch`
  when ai-tc already covers those tools in the profile; `WebSearch`, `mcp__*`, and the
  injection-marker warning always run regardless.
- **Local security-event audit log**: `command-guard`, `leak-guard`, `mcp-guard`, and
  `prompt-guard` now each write one redacted, capped JSON line per block, alert, or
  prompt-injection notice to `<profile>/logs/security-<YYYY-MM>.jsonl` (one file per UTC
  month, `logs/` at mode `0700`, each file at `0600`). A new read-only
  `./install.sh --audit-log [--month YYYY-MM] [PROFILE_DIR]` mode prints counts by kind
  and rule, then the last 20 events, re-rendered through the same redaction pass on read.
  Writing the log never changes a guard's decision; a write failure is swallowed silently.
  Off entirely when ai-tc is present for the profile — ai-tc keeps its own audit trail.
- **Integrity manifest, a `SessionStart` drift check, and `--audit`**: the installer now
  writes `<profile>/.aka-integrity.json` (a sha256 of every kit-managed hook, library
  file, and launcher shim, plus a hash of the kit-managed slice of `settings.json`) at
  the end of every apply. An internal `SessionStart` hook — not a selectable addition, it
  rides alongside any other bun-based hook — re-checks the profile against that manifest
  on every launch, resume, clear, compact, and fork, and prints one stderr line naming
  how many kit files changed or went missing and whether settings drifted, pointing at
  `aka-claude-tools --audit` for detail. The new read-only `./install.sh --audit
  [PROFILE_DIR]` mode lists exactly what changed, went missing, or turned up unexpected,
  names the specific kit-managed setting that drifted, and warns separately when
  `disableAllHooks` or `permissions.defaultMode: "bypassPermissions"` is set. Detection,
  not a boundary: anything able to rewrite a kit file can rewrite the manifest alongside
  it. Never blocks; fails silent on its own internal error; runs regardless of ai-tc.
- **`mcp-guard`**: a new PreToolUse guard on every MCP tool call (`mcp__*`), on by default.
  Applies an MCP server allow/deny policy first (`CT_MCP_DENY` blocks named servers; a
  non-empty `CT_MCP_ALLOW` blocks every server not on it, both case-insensitive, compiled
  into an install-time `mcp-policy.json` sidecar), then scans the whole tool input, keys
  and values at any depth, for token/SSH-key shapes and configured org markers. Regex tiers
  only (no trufflehog, for per-call latency); input too large or too deeply nested to scan
  is blocked rather than passed. Defers to ai-tc for content detection where ai-tc covers
  MCP tools in the profile, while the server policy still applies.
- **Trusted bootstrap allowlist** for `command-guard`: an opt-in `CT_TRUSTED_BOOTSTRAP_URLS`
  (space-separated `https://host/path/` prefixes) that exempts a narrow `curl <-f/-s/-S
  flags only> <an allowed https URL> | bash`/`| sh` shape from the pipe-to-shell block, for
  legitimate installer scripts. Off by default; anything outside that exact shape (an extra
  flag, an unlisted host or path) still blocks. Compiled into an install-time
  `trusted-bootstrap.json` sidecar; a stale sidecar (config changed since compile) still
  applies with a warning rather than silently disabling.
- **`prompt-guard`**: a new opt-in `UserPromptSubmit` hook that warns, never blocks, on
  content in what you typed: prompt-injection phrasing, a credential value paired with a
  send/post/upload verb, and base64/hex blobs that decode to a shell command. Surfaces via
  Claude Code's `systemMessage` channel; never edits the prompt or adds anything to the
  model's context. Narrows to the injection-marker check alone when ai-tc is installed and
  covers prompt content for the profile.
- **`sandbox`**: a new opt-in addition that sets `sandbox.enabled`, turning on Claude Code's
  native OS-level sandbox (`sandbox-exec` on macOS, `bwrap` plus `socat` on Linux) so Bash and every other
  tool run confined at the OS level, not just the Read tool's own deny rules. Deliberately
  does not also write `sandbox.filesystem.denyRead` — Claude Code's own sandbox already
  merges `secure-settings`'s `Read(...)` credential-deny rules into its effective filesystem
  denylist at runtime with correct glob resolution, so a kit-written copy would be
  re-resolved under the sandbox's own narrower path rules and silently protect nothing. A
  pre-existing `sandbox.enabled` value is stashed and restored if the addition is later
  deselected; deselecting re-disables it (a manual edit back to `false` while selected is
  warned about and reverted on the next apply).
- Vendored **guard-core 0.3.1**, the shared decision-logic library `command-guard`,
  `leak-guard`, `rtk-safe`, and now `mcp-guard` run on.
- `command-guard` blocks ripgrep's arbitrary-execution vectors: `--pre`,
  `--hostname-bin`, and `RIPGREP_CONFIG_PATH` (which points `rg` at a file of flags,
  injecting `--pre` without either flag appearing in the command text). All three are
  confirmed live. The detector resolves the effective command first, so the vectors are
  caught behind `env`/`command`/`nice`/`nohup` wrappers, behind `export`/`declare -x`
  in the same call, behind rtk's own pre-subcommand options (`rtk -v rg …`), and inside
  brace groups. Ordinary searches are unaffected, including `rg -- --pre`, `--preview`
  and `--pretty=`. `--search-zip` is intentionally not blocked — it spawns only rg's
  built-in decompressors, so the caller chooses no binary.
- **PATH-visible launcher shim**: alongside the shell alias, the installer now writes an
  executable shim at `<profile>/bin/<name>` and adds a guarded `PATH` export to the managed
  rc block, so scripts, non-interactive shells, and the ai-tc `aka` CLI's git-style external
  subcommand dispatch can launch the profile.
  `--delete-alias` removes the shim with the block (marker-gated — a user file that merely
  shares the name is never deleted), and `uninstall.sh`'s profile removal covers it for free.
- **PATH-conflict check**: `--alias` refuses (strict) or offers an alternate name
  (interactive) before claiming a launcher name that is already a command on PATH.
  A profile path containing a `:` gets the alias and shim but no `PATH` entry — a
  colon would split it into a relative `PATH` entry — and the installer says so.
- **Deferral to ai-tc** when it is installed and enabled for the profile: the kit skips
  secret scanning on tools ai-tc's own hooks, never rewrites those tools, and does not
  install its status line, so a profile running both never double-scans a secret, never
  rewrites the same tool call twice, and never shows two status lines. Structural blocks
  (pipe-to-shell, startup-file write, ripgrep exec) still apply regardless. A project that sets
  `"ai-tc@akasecurity": false` under `enabledPlugins` in its `.claude/settings.json` or
  `.claude/settings.local.json` turns the deferral off for sessions in that project.

### Changed
- **Upgrade: `mcp-guard` turns on for existing installs.** It is a recommended addition, so an
  interactive installer re-run defaults it to Y and `--defaults` selects it; an explicit
  `CT_ADDITIONS` list installs it only if the list names it. Plugin users get it with the
  plugin update. What changes once it is on:
  - It fails closed: if the guard itself errors (guard-core missing or incompatible,
    unparseable hook input, an unexpected exception), the MCP call is blocked.
  - It blocks MCP tool inputs it cannot fully scan: more than 1,000,000 characters of string
    content (about 1 MB), more than 200,000 values, or nesting deeper than 32 levels.
  - Every MCP tool call starts one `bun` process for the hook.
- **Default launcher name is `aka-claude`** (was `aka`) for `~/.claude-aka` and the fallback
  derivation. Bare `aka` is reserved for the ai-tc AI Traffic Control CLI so `aka claude` can
  dispatch to this launcher. Basename-derived names (`~/.claude-work` → `work`) are unchanged.
  Existing profiles keep whatever alias they recorded; re-running does not rename them.
- The guards (`command-guard`, `leak-guard`, `rtk-safe`) now run on the vendored guard-core
  library, with output unchanged from the previous standalone implementation (pinned by the
  golden output in `tests/golden/guard-output.json`; guard-core's own conformance fixtures run
  as a separate suite).
- The npm package now brings `bun` in as a dependency (pinned to 1.4.2), and the installer uses
  it when no system `bun` is on `PATH` and the bundled one actually runs. Under npm 12's default
  script policy its postinstall is blocked (allow it with `--allow-scripts=bun`) and the
  placeholder left behind is ignored: the installer treats `bun` as missing, so it offers an
  install interactively and aborts under `--apply` rather than registering a hook that can't
  block. If that bundled `bun` is later moved or removed (an `npm
  uninstall -g` or an `npm update -g` that relocates the package), the hooks registered against
  its absolute path stop resolving and exit 127 without blocking; `install.sh` now warns once per
  run when a hook is registered against a bundled `bun` so this doesn't fail silently. The plugin
  (git-subdir source) can't declare npm dependencies, so its launcher stays fail-open and
  unchanged: without `bun` it still fails open with the `INACTIVE` notice.

### Fixed
- `rtk-safe` restores standalone `grep`/`rg` rewriting on stable RTK >= 0.49.0, with
  native flags, exit codes, and regex dialect preserved. Older, missing, prerelease,
  or unresponsive binaries leave commands unchanged. Shell operators, substitutions,
  and command-local `PATH` overrides are skipped so compressed output cannot corrupt
  pipelines or files. Both forms are auto-approved so this adds no prompt friction.
  Long result sets are summarised rather than returned whole: roughly the first 25
  matches, plus an exact count of what was hidden and a `rtk recall` handle for the
  remainder. That is deliberate and is the difference from the `head -N` rule removed
  below — the count is accurate and the rest is retrievable, where `rtk read --max-lines`
  silently rendered about half the requested window.
- A standalone `-h`/`--help` now suppresses the rewrite. `rtk`'s own argument parser
  claims those before they reach the underlying tool, so `grep -h pat a b` (and
  `ls -h`, `wc -h`, `diff -h`, `git -h …`) printed `rtk` usage and exited 0 — a silent
  empty result. Bundled forms (`-lh`, `-rh`, `-nh`) are unaffected.
- `head -N` is no longer rewritten. `rtk read --max-lines N` is not a `head`
  equivalent: it renders about half the requested lines (`head -1` returned none), so
  the model silently received a smaller window than it asked for.
- Preserve `npm run` script semantics and stop substituting tools for project
  scripts, package-manager runners, and explicit Python/uv invocations.
- New auto-approvals `Bash(rtk grep:*)` and `Bash(rtk rg:*)`, so the restored search
  rewriting doesn't cost a prompt on the most frequent command class. `rtk grep` is
  safe standalone (it dispatches to the system `grep`, which cannot exec or write).
  `Bash(rtk rg:*)` is safe **only because command-guard blocks ripgrep's exec flags**,
  so the two are coupled in both directions: a fresh install without `command-guard`
  withholds that one approval, and an upgrade that **deselects** `command-guard` now
  removes an approval already in the profile rather than leaving it live with nothing
  behind it. Either way the `rg` compression is kept — it just prompts — and the
  installer says which happened.
- Retire broad `rtk find` and `rtk git branch` approvals on upgrade: these commands
  can execute/delete files or mutate branches. Retirement now also applies when the
  addition contributing a permission array is **deselected** — previously the profiles
  that turned `rtk-safe` off were the only ones that kept `Bash(rtk find:*)`.
- Added hook-protocol, real-RTK equivalence, and permission-migration regressions;
  CI pins RTK 0.49.0 and verifies its checksum.

## [0.4.1] plugin distribution + a dead permission-rule fix

### Added
- `claude-tools` Claude Code **plugin** form: the guard hooks (command-guard, leak-guard)
  installable via `claude plugin install` into your active profile. Generated from
  `config/additions.json` by `tools/build-plugin.sh`. Guards fail open with a loud SessionStart
  notice when bun is missing. `rtk-safe` (like `secure-settings` and the status line) stays
  installer-only — it needs a `permissions.allow` settings merge a plugin manifest can't apply.
  The isolated-profile installer is unchanged.

### Fixed
- `secure-settings` no longer ships the six `Write(~/.bash_profile)`-style deny rules.
  Claude Code's startup permission-check validation now rejects them: `Edit(path)` rules
  already cover every file-editing tool (including Write), so the separate `Write(...)`
  entries were always redundant and now surface as a startup error for anyone with
  `secure-settings` installed. The `Edit(...)` rules for the same paths are unchanged.

## [0.4.0] telemetry opt-in toggles and a lighter research workflow

Makes Claude Code's nonessential-traffic opt-outs individual toggles so Remote
Control works by default, adds a second research workflow, and refreshes the
visual assets.

### Added
- Individual nonessential-traffic toggles, replacing the bundled telemetry
  opt-out in `secure-settings`. `error-reporting-off`, `feedback-off`, and
  `feedback-survey-off` ship on by default; `telemetry-off` and `autoupdater-off`
  are opt-in. `secure-settings` no longer sets `DISABLE_TELEMETRY`, so Remote
  Control (driving the CLI from a claude.ai session) works out of the box.
- `secure-research` workflow: an everyday privacy-aware multi-source research
  path (parallel researchers into a grounded, cited report), lighter than
  `secure-deep-research`.

### Changed
- Both research workflows tier their models: search and fetch on Haiku, the
  adversarial verify on Sonnet, scope and synthesis inherit the session model.
- Refreshed the what's-inside graphic and deck for the fifteen additions.

## [0.3.0] — guard hardening + agent-driven alias & migration

Closes several command-guard bypasses surfaced in review, adds agent-driven alias
removal and a clean-start migration path, and makes hook registrations host-portable.

### Added
- `install.sh --delete-alias` — the sole sanctioned way for an agent to remove a
  managed launcher-alias block from the shell rc, mirroring `--alias`'s rc-write gate.
  An optional `CT_CONFIG_DIR` refuses a cross-profile clobber, and it fails closed on
  an unparsable managed block (#112, #116).
- agent-install (Path A) offers a **clean-start** path when an existing config is
  notably layered — a minimal, hardened, secure-by-default profile instead of a full
  migration — while still running the shell-startup security pass and auth seeding (#107).

### Security
- command-guard: hardened pipe-to-shell and startup-file-write detection. A named
  script that ignores stdin (`… | bash ./script.sh`) is no longer false-flagged as a
  `curl | bash` pipe-to-shell (#94), while forms that previously slipped through are
  blocked again — inline code (`… | bash -c '<code>'`, including `-ic`/`-lc` and
  `sh`/`zsh -c`), a value-less option mistaken for a script arg (`… | bash -O && ls`),
  env-assignment-prefixed pipes and writes (`IFS=x curl | bash`, `FOO=bar tee ~/.zshrc`),
  and absolute-path startup writes (`/usr/bin/tee ~/.zshrc`) (#110, #111, #104, #114, #115).

### Fixed
- Registered hook/statusLine commands now use a host-portable `$HOME'<dir>'/hooks/…`
  form instead of an absolute `/Users/<user>/…` path when the config dir is under
  `$HOME`. A profile that is backed up / synced across machines no longer breaks when a
  sibling host pulls it; deselect/stash matching recognises both the new portable form
  and the legacy absolute form, so upgrades are seamless, and non-`$HOME` config dirs
  keep the absolute form unchanged (#118).
- rtk-safe strips the `uv pip` subcommand prefix with a regex rather than a fixed-width
  slice, so irregular whitespace (`uv  pip …`, tab-separated) rewrites correctly (#37, #108).

### Documentation
- Optimised the repo for agentic discovery — `llms.txt`, an Open Graph card, and
  canonicalisation (#106).
- Clean-slate tagline and brand-asset refresh (#113).
- `settings.base.json`: corrected the stale maintainer note — Bash-redirection writes
  to startup files *are* covered by command-guard (#98, #109).
- `wrap-up` command: only flag genuinely at-risk work as loose ends; durably-captured
  follow-ups go under a separate note (#105).

## [0.2.0] — public-ready prep

First public-ready release: the kit is scrubbed of internal traces, the docs are
rewritten for a public audience, and the legacy upgrade path is dropped.

### Added
- `install.sh --version` (and `-V`) prints the kit version from the new top-level
  `VERSION` file. Runs before any dependency check, so it works on a bare checkout.
- This `CHANGELOG.md`.

### Changed
- Lean README rewrite for public release — benefit-led, grouped by what each piece
  does, with the deeper mechanics linked out rather than inlined (#74).

### Removed
- Legacy pre-marker hook migration. The public kit has no pre-rename installs, so the
  one-time migration shim and its helpers are gone (#73). **Breaking** only for a
  profile first installed before the hook-rename marker existed (not applicable to
  any public install).

### Fixed
- command-guard no longer treats a `case` statement's pattern-list alternations
  (`case "$ext" in py|sh|bash|zsh)`) as a pipe-to-shell — a false positive — while
  still blocking real pipes to a shell near or inside a `case` (#75, #77).

### Security / hygiene
- Test fixtures genericized: removed a real fleet host and a `myframework/` path from the
  fixtures (#76), and scrubbed the last environment hints — the planted-leak fixture
  now uses a synthetic RFC1918 address and the auth-inherit fixture a neutral terminal
  name (#78). The only remaining external-project reference is the README acknowledgment.
- `setup_alias` (the sole shell-rc writer) now rejects an alias name or config dir that
  can't be safely embedded in the launcher block instead of writing it verbatim. An
  unsafe name (a shell metacharacter or leading `-`) or dir (a quote, `$`, backtick,
  backslash, or control character) could otherwise break out of the
  `alias NAME='CLAUDE_CONFIG_DIR="DIR" claude'` quoting and inject code — at rc-source
  time or, because the `"DIR"` is reparsed inside live double quotes when the alias is
  invoked, at alias-expansion time (`$()` / backtick / `${}`). It now fails closed with
  a clear message at every write path. The accepted alias-name charset also excludes `.`
  so an accepted name carries no regex metacharacter for the collision/enumerate greps (#90).

## [0.1.1] — pre-public-prep checkpoint

Hot-path hooks ported from bash to TypeScript (bun), behavior-preserving. Marks the
state before the v0.2.0 public-ready prep.

### Changed
- `rtk-safe.sh` → `rtk-safe.ts` (#70) — ~2.8× faster, byte-identical rewrites.
- command-guard egress-alert table restructured (#71) — deny semantics unchanged.
- `leak-guard.sh` → `leak-guard.ts` (#72) — verified against the prior bash version
  with 196-case differential parity.

### Removed
- The bun-less soft-skip hedge in leak-guard. **Breaking:** leak-guard now requires
  bun (already a hard dependency of command-guard).

## [0.1.0] — initial internal deployment

Initial internal deployment of the isolated-profile installer, the secure-defaults
base, and the guard hooks.

[Unreleased]: https://github.com/akasecurity/aka-claude-tools/compare/v0.7.4...HEAD
[0.7.4]: https://github.com/akasecurity/aka-claude-tools/compare/v0.7.3...v0.7.4
[0.7.3]: https://github.com/akasecurity/aka-claude-tools/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/akasecurity/aka-claude-tools/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/akasecurity/aka-claude-tools/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/akasecurity/aka-claude-tools/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/akasecurity/aka-claude-tools/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/akasecurity/aka-claude-tools/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/akasecurity/aka-claude-tools/compare/v0.5.8...v0.6.0
[0.5.8]: https://github.com/akasecurity/aka-claude-tools/compare/v0.5.7...v0.5.8
[0.5.7]: https://github.com/akasecurity/aka-claude-tools/compare/v0.5.6...v0.5.7
[0.5.6]: https://github.com/akasecurity/aka-claude-tools/compare/v0.5.5...v0.5.6
[0.5.5]: https://github.com/akasecurity/claude-tools/compare/v0.5.4...v0.5.5
[0.5.4]: https://github.com/akasecurity/claude-tools/compare/v0.5.3...v0.5.4
[0.5.3]: https://github.com/akasecurity/claude-tools/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/akasecurity/claude-tools/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/akasecurity/claude-tools/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/akasecurity/claude-tools/compare/v0.4.1...v0.5.0
[0.4.0]: https://github.com/akasecurity/claude-tools/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/akasecurity/claude-tools/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/akasecurity/claude-tools/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/akasecurity/claude-tools/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/akasecurity/claude-tools/releases/tag/v0.1.0
