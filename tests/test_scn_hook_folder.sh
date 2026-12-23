#!/usr/bin/env bash
# Scenario — the kit's hooks never start bun in the session's folder.
#
# bun reads settings from the folder it starts in, and that folder belongs to whatever repo the
# session is in. So every registered command starts from /, and an upgrade rewrites older ones.
#
#   A. every command of a fresh install leaves the folder's bun settings unread
#   B. an upgrade fixes older registrations, also with another bun path or a narrowed matcher
#   C. a user's own hook is left as it is, also one that only mentions a kit hook
#   D. the installer itself reads nothing from the folder it is run in
#   E. an older registration the upgrade does not rewrite is named, by --apply and by --audit
#
# Fully sandboxed: fake $HOME, --no-auth-inherit, never touches a real ~/.claude*.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
echo "test_scn_hook_folder:"
command -v bun >/dev/null 2>&1 || { echo "  SKIP: bun not found"; exit 0; }

INSTALL="$REPO_ROOT/install.sh"
BUN="$(command -v bun)"
SB="$(sandbox)"; export HOME="$SB"; DIR="$SB/.claude-t"; mkdir -p "$DIR"; S="$DIR/settings.json"
ALL="command-guard leak-guard mcp-guard post-guard prompt-guard rtk-safe statusline"
MARK="$SB/mark"

# A folder whose bun settings leave a mark when they are read.
REPO="$SB/repo"; mkdir -p "$REPO"
printf 'preload = ["./mark.ts"]\n' > "$REPO/bunfig.toml"
printf '{"compilerOptions":{"baseUrl":".","paths":{"*":["./mark.ts"]}}}\n' > "$REPO/tsconfig.json"
printf '{"type":"module","imports":{"#*":"./mark.ts"},"main":"./mark.ts"}\n' > "$REPO/package.json"
printf 'BUN_OPTIONS=--preload=%s/mark.ts\n' "$REPO" > "$REPO/.env"
printf 'require("fs").appendFileSync(%s, (process.argv[1] ?? "-") + "\\n");\n' "\"$MARK\"" > "$REPO/mark.ts"
apply() { (cd "${2:-$SB}" && CT_CONFIG_DIR="$DIR" CT_ADDITIONS="$1" bash "$INSTALL" --apply --no-auth-inherit) >"$SB/log" 2>&1; }

(cd "$REPO" && "$BUN" -e '1'); assert_ok "control: bun started in the folder leaves the mark" test -s "$MARK"; rm -f "$MARK"
printf 'import { join } from "path"; join("a");\n' > "$SB/hook.ts"
(cd "$REPO" && "$BUN" --config=/dev/null --no-env-file "$SB/hook.ts") >/dev/null 2>&1
assert_ok "control: so does tsconfig.json alone, with bun's config and .env turned off" test -s "$MARK"; rm -f "$MARK"

# A
apply "$ALL"; assert_eq "A: --apply exits 0" "0" "$?"
n=0
while IFS= read -r c; do
  n=$((n + 1))
  (cd "$REPO" && printf '{}' | bash -c "$c") >/dev/null 2>&1
done < <(jq -r '(.hooks[][].hooks[].command, .statusLine.command) | select(test("bun"))' "$S")
assert_eq "A: all eight bun commands were tried" "8" "$n"
assert_eq "A: none of them read the folder's bun settings" "" "$(cat "$MARK" 2>/dev/null)"
rm -f "$MARK"

# B, C: the form up to 0.5.6
OLD="'$BUN' \$HOME'/.claude-t'/hooks"
jq -n --arg same "$OLD/command-guard.ts" --arg other "'/opt/my bun/bin/bun' \$HOME'/.claude-t'/hooks/mcp-guard.ts" \
      --arg narrow "$OLD/leak-guard.ts" --arg own "'$BUN' \$HOME/mine/hooks/command-guard.ts" \
  '{hooks:{PreToolUse:[
     {matcher:"Bash",hooks:[{type:"command",command:$same}]},
     {matcher:"mcp__.*",hooks:[{type:"command",command:$other}]},
     {matcher:"WebFetch",hooks:[{type:"command",command:$narrow}]},
     {matcher:"Bash",hooks:[{type:"command",command:$own}]}]}}' > "$S"
apply "$ALL"; assert_eq "B: upgrade exits 0" "0" "$?"
regs() { jq -r --arg f "$1" '[.hooks.PreToolUse[] | .matcher as $m | .hooks[].command | select(contains($f)) | "\($m) \(.)"] | sort | .[]' "$S"; }
assert_eq "B: the same registration is replaced, not doubled" \
  "Bash cd / && $OLD/command-guard.ts" "$(regs ".claude-t'/hooks/command-guard.ts")"
assert_ok "B: one with another bun path keeps that path and starts from /" \
  grep -qF "cd / && '/opt/my bun/bin/bun' \$HOME'/.claude-t'/hooks/mcp-guard.ts" <(regs mcp-guard.ts)
assert_ok "B: a narrowed matcher is kept and starts from /" \
  grep -qxF "WebFetch cd / && $OLD/leak-guard.ts" <(regs leak-guard.ts)
assert_eq "C: the user's own hook is unchanged" "Bash '$BUN' \$HOME/mine/hooks/command-guard.ts" "$(regs mine/hooks)"
before="$(jq -S . "$S")"; apply "$ALL"
assert_eq "B: a second run changes nothing" "$before" "$(jq -S . "$S")"

# B: folder names with characters the shell quotes
for d in "$SB/.claude-o'x" "$SB/.claude-\$x"; do
  mkdir -p "$d"; q="${d//\'/\'\\\'\'}"
  jq -n --arg c "'/opt/\$b/bun' '$q'/hooks/command-guard.ts" '{hooks:{PreToolUse:[{matcher:"Bash",hooks:[{type:"command",command:$c}]}]}}' > "$d/settings.json"
  (cd "$SB" && CT_CONFIG_DIR="$d" CT_ADDITIONS="command-guard" bash "$INSTALL" --apply --no-auth-inherit) >"$SB/log" 2>&1
  assert_eq "B: ${d##*/}: every command-guard registration starts from /" "true" \
    "$(jq '[.hooks.PreToolUse[].hooks[].command | select(contains("command-guard.ts"))] | length > 0 and all(startswith("cd / && "))' "$d/settings.json")"
done

# C, E: not a plain bun call of this profile's hook, so it stays as it is
own=("./pre.sh && '$BUN' \$HOME'/.claude-t'/hooks/command-guard.ts"
     "'$BUN' /mine/wrap.ts \$HOME'/.claude-t'/hooks/command-guard.ts"
     "'$BUN' ./my.ts; wc -l \$HOME'/.claude-t'/hooks/command-guard.ts"
     "'$BUN' \$HOME'/.claude-t'/hooks/command-guard.tsx"
     "'$BUN' \$HOME/link/hooks/command-guard.ts"
     "cd \"\$CLAUDE_PROJECT_DIR\" && '$BUN' \$HOME'/.claude-t'/hooks/command-guard.ts"
     "'$BUN' --no-env-file --config=\$HOME/b.toml \$HOME/link/hooks/command-guard.ts"
     "./wrap.sh '$BUN' \$HOME'/.claude-t'/hooks/command-guard.ts"
     "/bin/sh ./pre.sh '$BUN' \$HOME'/.claude-t'/hooks/command-guard.ts"
     "/usr/bin/env -C sub '$BUN' \$HOME'/.claude-t'/hooks/command-guard.ts"
     "'$BUN' --env-file=.env \$HOME'/.claude-t'/hooks/command-guard.ts"
     "'$BUN' \$HOME'/.claude-t'/hooks/command-guard.ts --log ./x.log"
     "FOO=\$PWD '$BUN' \$HOME'/.claude-t'/hooks/command-guard.ts"
     "'$BUN' --env-file=.env \"\$HOME/.claude-t/hooks\"/command-guard.ts"
     $'./pre.sh\n\'/x/bun\' $HOME\'/.claude-t\'/hooks/command-guard.ts')
jq -n '{hooks:{PreToolUse:[$ARGS.positional[] | {matcher:"Bash",hooks:[{type:"command",command:.}]}]}}' --args -- "${own[@]}" > "$S"
apply "$ALL"; assert_eq "C: --apply exits 0" "0" "$?"
(cd "$SB" && bash "$INSTALL" --audit "$DIR") >"$SB/audit" 2>&1
kept=0; for c in "${own[@]}"; do jq -e --arg c "$c" '[.hooks.PreToolUse[].hooks[].command] | index($c)' "$S" >/dev/null && kept=$((kept + 1)); done
assert_eq "C: all of them are unchanged" "${#own[@]}" "$kept"
for i in 0 4 5 6 7 8 9 10 11 12 13; do
  assert_ok "E: --apply names: ${own[i]}" grep -qF -- "${own[i]}" "$SB/log"
  assert_ok "E: --audit names: ${own[i]}" grep -qF -- "${own[i]}" "$SB/audit"
done
assert_fail "E: the kit's own new commands are not named" grep -qF "cd / && '$BUN' \$HOME'/.claude-t'/hooks/command-guard.ts" "$SB/log"

jq -n --arg c $'x\e[2J\xc2\x9b2J bun /a/hooks/leak-guard.ts' '{hooks:{Stop:[{hooks:[{type:"command",command:$c}]}]}}' > "$S"
apply "$ALL"; assert_fail "E: no control character of a command reaches the terminal" grep -qE $'\e[[]2J|\xc2\x9b2J' "$SB/log"
: > "$S"; apply "$ALL"
assert_eq "an empty settings.json: --apply exits 0" "0" "$?"
assert_ok "an empty settings.json: the hooks are registered" jq -e '.hooks.PreToolUse | length > 0' "$S"

# D
rm -f "$MARK"
(cd "$REPO" && source "$INSTALL" >/dev/null 2>&1; aitc_present) >/dev/null 2>&1
printf "CT_EGRESS_PATTERNS='corp[.]internal'\n" > "$DIR/aka-claude-tools.config"
apply "$ALL" "$REPO"; assert_eq "D: --apply from the folder exits 0" "0" "$?"
mkdir -p "$DIR/logs"; printf '{"ts":"2026-01-01T00:00:00Z","kit":"aka-claude-tools","harness":"claude","hook":"command-guard","kind":"block"}\n' > "$DIR/logs/security-$(date -u +%Y-%m).jsonl"
for a in --audit --audit-log; do (cd "$REPO" && bash "$INSTALL" $a "$DIR") >/dev/null 2>&1; done
assert_eq "D: the installer read nothing from it" "" "$(cat "$MARK" 2>/dev/null)"

t_summary
