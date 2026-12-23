#!/usr/bin/env bash
# `aka-claude-tools keywords refresh [profile]`: the bin entry and the Homebrew wrapper
# hand it to install.sh --keywords-refresh, which places the trufflehog keyword list in
# the profile's hooks/lib and records it in the integrity manifest. The part that builds
# a list needs the network, so a copy of the kit with a stub guard-core CLI stands in for
# it; the real CLI is driven only where it stops before that. HOME is a sandbox.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
echo "test_keywords_passthrough:"

command -v bun >/dev/null 2>&1 || { echo "SKIP: bun not installed"; exit 0; }

USAGE='usage: aka-claude-tools keywords refresh [profile folder]'
FORMULA="$REPO_ROOT/packaging/homebrew/aka-claude-tools.rb"
SB="$(cd "$(sandbox)" && pwd -P)"; OUT="$SB/out"

# The script the formula writes to bin/, with #{libexec} replaced by $1.
brew_wrapper() {
  local out; out="$(sandbox)/aka-claude-tools"
  awk '/<<~BASH$/{h=1;next} h&&/^ *BASH$/{h=0} h' "$FORMULA" \
    | sed -e 's/^      //' -e "s|#{libexec}|$1|g" >"$out"
  printf '%s\n' "$out"
}

# ── stub installer: exact argument forwarding ─────────────────────────────────
# One argument per line in brackets, so a lost quote shows.
mkpkg() {  # mkpkg <dir> <with-bin:0|1>
  mkdir -p "$1"
  printf '#!/bin/sh\nprintf "INSTALL"; for a in "$@"; do printf "[%%s]" "$a"; done; echo\n' >"$1/install.sh"; chmod +x "$1/install.sh"
  if [ "$2" = 1 ]; then mkdir -p "$1/bin"; cp "$REPO_ROOT/bin/aka-claude-tools" "$1/bin/"; fi
}
pkg="$SB/pkg"; mkpkg "$pkg" 1
old="$SB/old"; mkpkg "$old" 0   # a release tarball from before bin/aka-claude-tools
run() { HOME="$SB" "$BASH" "$@" </dev/null 2>&1; }

for via in bin brew; do
  if [ "$via" = bin ]; then w="$pkg/bin/aka-claude-tools"; else w="$(brew_wrapper "$pkg")"; fi
  assert_eq "$via: keywords refresh" "INSTALL[--keywords-refresh]" "$(run "$w" keywords refresh)"
  assert_eq "$via: a profile folder with a space stays one argument" \
    "INSTALL[--keywords-refresh][/a b/c]" "$(run "$w" keywords refresh "/a b/c")"
  assert_eq "$via: other arguments reach the installer unchanged" "INSTALL[--apply][x  y]" "$(run "$w" --apply "x  y")"
done
assert_eq "brew without bin/: arguments go to install.sh" "INSTALL[--version][a b]" "$(run "$(brew_wrapper "$old")" --version "a b")"
for bad in "" "--bogus" "refresh --dir" "refresh a b"; do
  # shellcheck disable=SC2086
  run "$pkg/bin/aka-claude-tools" keywords $bad >"$OUT"; rc=$?
  assert_eq  "bin: 'keywords $bad' exits 2" "2" "$rc"
  assert_eq "bin: 'keywords $bad' prints only the usage" "$USAGE" "$(cat "$OUT")"
done

# ── a kit whose guard-core CLI is a stub ──────────────────────────────────────
KIT="$SB/kit"; mkdir -p "$KIT"
cp -R "$REPO_ROOT/bin" "$REPO_ROOT/config" "$REPO_ROOT/shared" "$REPO_ROOT/install.sh" "$REPO_ROOT/VERSION" "$KIT/"
# Behaves like the real one: keeps a list that is there, else writes one. STUB_RC fails it.
cat >"$KIT/shared/lib/guard-core-cli.js" <<'JS'
import { existsSync, writeFileSync } from 'fs';
const [noun, verb, flag, dir] = process.argv.slice(2);
console.log(`CLI ${noun} ${verb} ${flag} ${dir} cwd=${process.cwd()} gowork=${process.env.GOWORK};`);
if (process.env.STUB_RC) process.exit(Number(process.env.STUB_RC));
const file = `${dir}/trufflehog-keywords-9.9.9.json`;
if (!existsSync(file)) writeFileSync(file, '{"built":true}\n');
JS
P="$SB/my profile"; LIB="$P/hooks/lib"; LIST="$LIB/trufflehog-keywords-9.9.9.json"; MF="$P/.aka-integrity.json"
inst() { CT_CONFIG_DIR="$P" CLAUDE_CONFIG_DIR="$P" CT_ADDITIONS="$1" HOME="$SB" bash "$KIT/install.sh" --apply --no-auth-inherit >"$SB/install.log" 2>&1; }
refresh() { HOME="$SB" bash "$KIT/bin/aka-claude-tools" keywords refresh "$@" </dev/null >"$OUT" 2>&1; }
audit() { HOME="$SB" bash "$KIT/install.sh" --audit "$P" >"$SB/audit" 2>&1; }
inst "secure-settings command-guard"; assert_eq "install exits 0" "0" "$?"

# A folder whose bunfig.toml would run code in any bun started there.
EVIL="$SB/clone"; mkdir -p "$EVIL"
printf 'preload = ["./evil.ts"]\n' >"$EVIL/bunfig.toml"
printf 'await Bun.write("%s/preloaded", "x");\n' "$SB" >"$EVIL/evil.ts"

( cd "$EVIL" && refresh "$P" ); assert_eq "refresh exits 0" "0" "$?"
assert_lit "refresh: builds into the profile's hooks/lib, from /, without a go.work file" \
  "CLI keywords refresh --dir $LIB cwd=/ gowork=off;" "$OUT"
assert_eq  "refresh: a bunfig.toml in the caller's folder is not loaded" "no" "$([ -e "$SB/preloaded" ] && echo yes || echo no)"
assert_eq  "refresh: the list is recorded with its hash" "$(shasum -a 256 "$LIST" | awk '{print $1}')" \
  "$(jq -r '.files["hooks/lib/trufflehog-keywords-9.9.9.json"]' "$MF")"
audit; assert_eq "refresh: --audit finds no drift" "0" "$?"

refresh "$P"; assert_nlit "a recorded list is kept" "Removed" "$OUT"

# A list somebody else wrote is replaced, not adopted, whatever its version.
printf '{"built":false}\n' >"$LIST"; printf '{}\n' >"$LIB/trufflehog-keywords-1.0.0.json"
refresh "$P"
assert_eq "a changed list is built again" '{"built":true}' "$(cat "$LIST")"
assert_eq "an unrecorded list is removed" "no" "$([ -e "$LIB/trufflehog-keywords-1.0.0.json" ] && echo yes || echo no)"
audit; assert_eq "after replacing: no drift" "0" "$?"
printf '{"built":false}\n' >"$SB/target"; rm -f "$LIST"; ln -s "$SB/target" "$LIST"
refresh "$P"
assert_eq "a link in the list's place is replaced" "no" "$([ -L "$LIST" ] && echo yes || echo no)"
assert_eq "and its target left alone" '{"built":false}' "$(cat "$SB/target")"

# Only lists are recorded: other drift must not be laundered.
printf '\n// edited\n' >>"$P/hooks/command-guard.ts"; printf '{}\n' >"$LIB/forged.json"
refresh "$P"; audit
assert_lit "an edited hook is still drift after a refresh" "changed: hooks/command-guard.ts" "$SB/audit"
assert_lit "a forged sidecar is still drift after a refresh" "unexpected: hooks/lib/forged.json" "$SB/audit"
inst "secure-settings command-guard"

# A failed build keeps guard-core's exit code, and the record of the list it removed goes too.
refresh "$P"; assert_file "a recorded list is there before the build fails" "$LIST"
printf '{"built":false}\n' >"$LIST"
STUB_RC=5 refresh "$P"; assert_eq "a failed build passes its exit code on" "5" "$?"
assert_eq "and leaves no list" "no" "$([ -e "$LIST" ] && echo yes || echo no)"
audit; assert_eq "and no drift" "0" "$?"
assert_eq "and the manifest names no list" "" "$(jq -r '.files | keys[] | select(contains("trufflehog-keywords"))' "$MF")"

# Folders that must not get a list.
refresh "$SB/nowhere"; assert_eq "no such folder: exit 1" "1" "$?"
mkdir -p "$SB/plain/hooks/lib"; refresh "$SB/plain"; assert_eq "not a kit profile: exit 1" "1" "$?"
assert_eq "not a kit profile: nothing written" "" "$(ls "$SB/plain/hooks/lib")"
cp "$LIB/guard-core.js" "$SB/core"; echo '// older' >>"$LIB/guard-core.js"
refresh "$P"; assert_eq "guards of another version: exit 1" "1" "$?"
assert_lit "guards of another version: says to re-run the installer" "re-run the installer" "$OUT"
assert_nlit "guards of another version: nothing is built" "CLI keywords" "$OUT"
cp "$SB/core" "$LIB/guard-core.js"

# Removing the last bun hook takes the list with it.
refresh "$P"; assert_file "a list is there before the guards go" "$LIST"
inst "secure-settings"; assert_eq "no bun hook left: hooks/lib is gone" "no" "$([ -e "$LIB" ] && echo yes || echo no)"

# ── the real CLI ──────────────────────────────────────────────────────────────
# With no trufflehog on PATH it stops at once, with its own exit code.
inst "secure-settings command-guard"
cp "$REPO_ROOT/shared/lib/guard-core-cli.js" "$KIT/shared/lib/guard-core-cli.js"
farm="$SB/farm"; mkdir -p "$farm"
for t in bash env sh dirname basename readlink cat jq bun cmp awk sed grep find sort rm mv mktemp shasum sha256sum openssl uname; do
  p="$(command -v "$t")" && ln -s "$p" "$farm/$t"
done
HOME="$SB" PATH="$farm" "$BASH" "$KIT/bin/aka-claude-tools" keywords refresh "$P" </dev/null >"$OUT" 2>&1; rc=$?
assert_eq  "real CLI without trufflehog exits 3" "3" "$rc"
assert_lit "real CLI without trufflehog says so" "trufflehog is not installed" "$OUT"

t_summary
