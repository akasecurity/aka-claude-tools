#!/usr/bin/env bash
# `aka-claude-tools keywords ...` hands its arguments to the vendored guard-core CLI
# (shared/lib/guard-core-cli.js), through both the npm bin entry and the Homebrew
# wrapper. A bad keywords argument must reach the CLI and get its own usage line and
# exit 2, not the installer's. HOME is a sandbox and stdin is closed, so nothing here
# can touch a real profile.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
echo "test_keywords_passthrough:"

command -v bun >/dev/null 2>&1 || { echo "SKIP: bun not installed"; exit 0; }

USAGE='usage: guard-core keywords refresh'
home="$(sandbox)"

# A. npm bin entry
out="$(sandbox)/out"
HOME="$home" bash "$REPO_ROOT/bin/aka-claude-tools" keywords --bogus </dev/null >"$out" 2>&1; rc=$?
assert_eq   "bin: keywords with a bad argument exits 2" "2" "$rc"
assert_lit  "bin: keywords prints the guard-core CLI usage" "$USAGE" "$out"
assert_nlit "bin: keywords does not reach the installer" "install.sh:" "$out"

# B. Homebrew wrapper: the script the formula writes to bin/, with #{libexec} pointed
# at this checkout (the formula installs the whole tarball into libexec).
brew_dir="$(sandbox)"
awk '/<<~BASH$/{h=1;next} h&&/^ *BASH$/{h=0} h' "$REPO_ROOT/packaging/homebrew/aka-claude-tools.rb" \
  | sed -e 's/^      //' -e "s|#{libexec}|$REPO_ROOT|g" >"$brew_dir/aka-claude-tools"
assert_grep "brew: wrapper extracted from the formula" '^exec ' "$brew_dir/aka-claude-tools"
out="$(sandbox)/out"
HOME="$home" bash "$brew_dir/aka-claude-tools" keywords --bogus </dev/null >"$out" 2>&1; rc=$?
assert_eq   "brew: keywords with a bad argument exits 2" "2" "$rc"
assert_lit  "brew: keywords prints the guard-core CLI usage" "$USAGE" "$out"

# C. Other arguments still reach the installer.
out="$(sandbox)/out"
HOME="$home" bash "$REPO_ROOT/bin/aka-claude-tools" --version </dev/null >"$out" 2>&1; rc=$?
assert_eq   "bin: --version still answered by the installer" "0" "$rc"
assert_lit  "bin: --version prints the kit version" "aka-claude-tools $(cat "$REPO_ROOT/VERSION")" "$out"

t_summary
