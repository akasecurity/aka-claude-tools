#!/usr/bin/env bash
# `aka-claude-tools keywords ...` hands its arguments to the vendored guard-core CLI
# (shared/lib/guard-core-cli.js), through both the npm bin entry and the Homebrew
# wrapper; every other argument goes to install.sh. HOME is a sandbox and stdin is
# closed, so nothing here can touch a real profile.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
echo "test_keywords_passthrough:"

command -v bun >/dev/null 2>&1 || { echo "SKIP: bun not installed"; exit 0; }

USAGE='usage: guard-core keywords refresh'
home="$(sandbox)"
FORMULA="$REPO_ROOT/packaging/homebrew/aka-claude-tools.rb"

# The script the formula writes to bin/, with #{libexec} replaced by $1.
brew_wrapper() {
  local out; out="$(sandbox)/aka-claude-tools"
  awk '/<<~BASH$/{h=1;next} h&&/^ *BASH$/{h=0} h' "$FORMULA" \
    | sed -e 's/^      //' -e "s|#{libexec}|$1|g" >"$out"
  printf '%s\n' "$out"
}

# ── real CLI, real bun ────────────────────────────────────────────────────────
# A bad keywords argument must reach the CLI and get its own usage line and exit 2.
out="$(sandbox)/out"
HOME="$home" bash "$REPO_ROOT/bin/aka-claude-tools" keywords --bogus </dev/null >"$out" 2>&1; rc=$?
assert_eq   "bin: keywords with a bad argument exits 2" "2" "$rc"
assert_lit  "bin: keywords prints the guard-core CLI usage" "$USAGE" "$out"
assert_nlit "bin: keywords does not reach the installer" "install.sh:" "$out"

out="$(sandbox)/out"
HOME="$home" bash "$(brew_wrapper "$REPO_ROOT")" keywords --bogus </dev/null >"$out" 2>&1; rc=$?
assert_eq   "brew: keywords with a bad argument exits 2" "2" "$rc"
assert_lit  "brew: keywords prints the guard-core CLI usage" "$USAGE" "$out"

out="$(sandbox)/out"
HOME="$home" bash "$REPO_ROOT/bin/aka-claude-tools" --version </dev/null >"$out" 2>&1; rc=$?
assert_eq   "bin: --version still answered by the installer" "0" "$rc"
assert_lit  "bin: --version prints the kit version" "aka-claude-tools $(cat "$REPO_ROOT/VERSION")" "$out"

# ── stubbed bun and installer: exact argument forwarding ──────────────────────
# A package tree holding the real bin entry, a stub install.sh that echoes its
# arguments, and a placeholder CLI. PATH is a farm of the few tools the entry uses,
# optionally with a stub bun that echoes its arguments. bash is in the farm because
# the brew wrapper re-executes bin/aka-claude-tools through its `env bash` shebang.
farm="$(sandbox)"
for t in bash dirname readlink; do ln -s "$(command -v "$t")" "$farm/$t"; done
stub="$(sandbox)"
printf '#!/bin/sh\nprintf "BUN %%s\\n" "$*"\n' >"$stub/bun"; chmod +x "$stub/bun"
mkpkg() {  # mkpkg <dir> <with-bin:0|1>
  mkdir -p "$1/shared/lib"
  printf '#!/bin/sh\nprintf "INSTALL %%s\\n" "$*"\n' >"$1/install.sh"; chmod +x "$1/install.sh"
  : >"$1/shared/lib/guard-core-cli.js"
  if [ "$2" = 1 ]; then mkdir -p "$1/bin"; cp "$REPO_ROOT/bin/aka-claude-tools" "$1/bin/"; fi
}
pkg="$(sandbox)/pkg"; mkpkg "$pkg" 1
old="$(sandbox)/old"; mkpkg "$old" 0   # a release tarball from before bin/aka-claude-tools
CLI="$(cd "$pkg/shared/lib" && pwd)/guard-core-cli.js"   # the spelling pwd gives, as the entry computes it
run() { HOME="$home" PATH="$1" "$BASH" "${@:2}" </dev/null 2>&1; }

assert_eq "bin: keywords refresh reaches bun as <cli> keywords refresh" \
  "BUN $CLI keywords refresh" "$(run "$stub:$farm" "$pkg/bin/aka-claude-tools" keywords refresh)"
assert_eq "bin: other arguments reach the installer unchanged" \
  "INSTALL --apply x" "$(run "$stub:$farm" "$pkg/bin/aka-claude-tools" --apply x)"
assert_eq "brew: keywords refresh reaches bun as <cli> keywords refresh" \
  "BUN $CLI keywords refresh" "$(run "$stub:$farm" "$(brew_wrapper "$pkg")" keywords refresh)"
assert_eq "brew without bin/: arguments go to install.sh" \
  "INSTALL --version" "$(run "$stub:$farm" "$(brew_wrapper "$old")" --version)"
assert_eq "brew without bin/: keywords also goes to install.sh" \
  "INSTALL keywords refresh" "$(run "$stub:$farm" "$(brew_wrapper "$old")" keywords refresh)"

# ── no bun anywhere: a clear message and exit 127 ─────────────────────────────
out="$(sandbox)/out"
HOME="$home" PATH="$farm" "$BASH" "$pkg/bin/aka-claude-tools" keywords refresh </dev/null >"$out" 2>&1; rc=$?
assert_eq  "bin: keywords without bun exits 127" "127" "$rc"
assert_lit "bin: keywords without bun says bun is needed" "aka-claude-tools keywords needs bun on PATH" "$out"

t_summary
