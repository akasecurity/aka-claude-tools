#!/usr/bin/env bash
# Scenario — superseded kit-MATCHER migration machinery (AKA_SUPERSEDED_MATCHERS).
#
# The kit can BROADEN a hook's MATCHER across versions while leaving the hook FILE unchanged.
# When that happens the marker-based file-rename self-clean (install.sh 4d-pre2) doesn't
# apply, and the matcher-gated dedup (prune_hook_regs_resolving) would read the stale OLD-matcher
# reg as a deliberate user tweak and keep it — leaving the guard registered under BOTH matchers
# (double-firing). build_superseded_add + AKA_SUPERSEDED_MATCHERS prune that stale KIT reg before
# the merge re-adds the current one, while a genuine user matcher tweak is preserved.
#
# AKA_SUPERSEDED_MATCHERS now holds one live entry (#2615, section 3); it was EMPTY (the one historical entry — leak-guard's SearXNG
# broadening — was subsumed by the leak-guard.sh→leak-guard.ts FILE rename, which the marker
# self-clean handles by basename; see common.sh and test_scn_upgrade_leakguard_ts.sh). So this
# test pins:
#   • the SUBSET INVARIANT (security guarantee) holds for the live (empty) set;
#   • build_superseded_add remains a correct GENERIC transform, exercised with a SYNTHETIC entry
#     so the machinery is proven independent of whether any hook currently has a live entry.
#
# Fully sandboxed: fake $HOME, --no-auth-inherit, never touches a real ~/.claude*.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
echo "test_scn_upgrade_matcher_migration:"

# ── 1. SUBSET INVARIANT (security guarantee): every AKA_SUPERSEDED_MATCHERS entry must be
#    SUBSUMED by the current kit matcher for that hook in additions.json. If a future entry
#    NARROWS coverage (the superseded matcher has a tool the current one lacks), pruning the
#    stale reg would silently drop egress scanning — exactly what this test forbids. Trivially
#    holds for the empty set; the assertions stay live so a future entry is checked. ──
SUP="$( source "$REPO_ROOT/shared/lib/common.sh" >/dev/null 2>&1; printf '%s' "$AKA_SUPERSEDED_MATCHERS" )"
assert_eq "AKA_SUPERSEDED_MATCHERS is valid JSON array" "array" "$(printf '%s' "$SUP" | jq -r 'type')"
inv="$(printf '%s' "$SUP" | jq -c --slurpfile add "$REPO_ROOT/config/additions.json" '
  [ .[] as $s
    | ($add[0].additions[] | select((.hook // "" | split("/") | last) == $s.hook) | .matcher) as $cur
    | { hook:$s.hook,
        has_current: ($cur != null),
        subset: (($cur != null) and (($cur // "" | split("|")) as $ct
          | [ ($s.matcher | split("|"))[] as $t
              | select(($ct | index($t)) == null
                       and (($ct | map(select(endswith(".*") and ($t | startswith(.[:-2])))) | length) == 0)) ]
          | length == 0)) } ]')"
assert_eq "every superseded entry has a live additions.json matcher" \
  "true" "$(printf '%s' "$inv" | jq -r 'all(.has_current)')"
assert_eq "every superseded matcher is SUBSUMED by the current kit matcher (no coverage loss)" \
  "true" "$(printf '%s' "$inv" | jq -r 'all(.subset)')"

# ── 2. build_superseded_add is a pure transform — proven GENERICALLY with a synthetic entry,
#    so the machinery is correct regardless of the live (currently empty) set. We invoke the
#    function with a temporarily-overridden AKA_SUPERSEDED_MATCHERS in the SAME subshell. ──
SB="$(sandbox)"; CFG="$SB/prof"; mkdir -p "$CFG/hooks"

# A real kit add for a HYPOTHETICAL future hook (gizmo.ts) whose matcher broadened
# "Foo" → "Foo|Bar"; the synthetic entry lists the superseded "Foo".
real_add="$(jq -nc --arg c "$CFG/hooks/gizmo.ts" '{hooks:{PreToolUse:[{matcher:"Foo|Bar",hooks:[{type:"command",command:$c}]}]}}')"
syn="$( source "$REPO_ROOT/shared/lib/common.sh" >/dev/null 2>&1
        AKA_SUPERSEDED_MATCHERS='[{"hook":"gizmo.ts","matcher":"Foo"}]'
        build_superseded_add "$real_add" )"
assert_eq "build_superseded_add maps the kit reg onto the SUPERSEDED matcher" \
  "Foo" "$(printf '%s' "$syn" | jq -r '.hooks.PreToolUse[0].matcher')"
assert_eq "build_superseded_add carries the SAME command the kit registers" \
  "$CFG/hooks/gizmo.ts" "$(printf '%s' "$syn" | jq -r '.hooks.PreToolUse[0].hooks[0].command')"

# selector is `contains` (not endswith): a kit command with an interpreter prefix / trailing
# args is still selected (selector-only; the full-command equality in the pruner is the gate).
trail="$(jq -nc --arg c "bun $CFG/hooks/gizmo.ts --flag" '{hooks:{PreToolUse:[{matcher:"Foo|Bar",hooks:[{type:"command",command:$c}]}]}}')"
assert_eq "build_superseded_add selects a command with a prefix + trailing args" \
  "Foo" "$( source "$REPO_ROOT/shared/lib/common.sh" >/dev/null 2>&1
            AKA_SUPERSEDED_MATCHERS='[{"hook":"gizmo.ts","matcher":"Foo"}]'
            build_superseded_add "$trail" | jq -r '.hooks.PreToolUse[0].matcher // "NONE"')"

# yields {} when the add registers nothing the (synthetic) superseded set names.
nonsup="$(jq -nc --arg c "$CFG/hooks/command-guard.ts" '{hooks:{PreToolUse:[{matcher:"Bash",hooks:[{type:"command",command:$c}]}]}}')"
assert_eq "build_superseded_add yields {} when the add has no superseded hook" \
  "{}" "$( source "$REPO_ROOT/shared/lib/common.sh" >/dev/null 2>&1
           AKA_SUPERSEDED_MATCHERS='[{"hook":"gizmo.ts","matcher":"Foo"}]'
           build_superseded_add "$nonsup" )"

# with the LIVE (empty) set, ANY add yields {} (no entries to map onto).
assert_eq "build_superseded_add yields {} with the live empty set" \
  "{}" "$( source "$REPO_ROOT/shared/lib/common.sh" >/dev/null 2>&1; build_superseded_add "$real_add" )"

# ── 3. LIVE entry (#2615): a profile registered under the old exact "mcp__searxng__" matcher is
#    rewritten to the prefix matcher "mcp__searxng__.*" (single reg, no double-fire). ──
if command -v bun >/dev/null 2>&1; then
  SB3="$(sandbox)"; touch "$SB3/.bashrc"; P3="$SB3/.claude-aka"; mkdir -p "$P3"
  inst() { CT_ADDITIONS="secure-settings leak-guard" SHELL=/bin/bash HOME="$SB3" bash "$REPO_ROOT/install.sh" --defaults --no-auth-inherit >"$SB3/log" 2>&1; }
  inst; assert_eq "fresh install exits 0" "0" "$?"
  OLDM='WebSearch|WebFetch|mcp__searxng__'; NEWM='WebSearch|WebFetch|mcp__searxng__.*'
  jq --arg o "$OLDM" --arg n "$NEWM" '(.hooks.PreToolUse[] | select(.matcher==$n) | .matcher) |= $o' "$P3/settings.json" > "$SB3/s.json" && mv "$SB3/s.json" "$P3/settings.json"
  assert_eq "seeded the old exact matcher" "1" "$(jq --arg o "$OLDM" '[.hooks.PreToolUse[]|select(.matcher==$o)]|length' "$P3/settings.json")"
  inst; assert_eq "upgrade install exits 0" "0" "$?"
  assert_eq "old exact matcher rewritten to the prefix matcher" "1" "$(jq --arg n "$NEWM" '[.hooks.PreToolUse[]|select(.matcher==$n)]|length' "$P3/settings.json")"
  assert_eq "no reg left on the old exact matcher" "0" "$(jq --arg o "$OLDM" '[.hooks.PreToolUse[]|select(.matcher==$o)]|length' "$P3/settings.json")"

  # post-guard learned shell output: its old matcher (PostToolUse) moves to the current one, from each version.
  SB4="$(sandbox)"; touch "$SB4/.bashrc"; P4="$SB4/.claude-aka"; mkdir -p "$P4"
  inst4() { CT_ADDITIONS="secure-settings post-guard" SHELL=/bin/bash HOME="$SB4" bash "$REPO_ROOT/install.sh" --defaults --no-auth-inherit >"$SB4/log" 2>&1; }
  posts() { jq -c '[.hooks.PostToolUse[]|.matcher]' "$P4/settings.json"; }
  inst4; assert_eq "post-guard: fresh install covers all its tools" '["Bash|WebFetch|WebSearch|Read|Grep|ReadMcpResourceTool|mcp__.*"]' "$(posts)"
  for old in 'WebFetch|WebSearch|Read|mcp__.*' 'Bash|WebFetch|WebSearch|Read|mcp__.*'; do
    jq --arg m "$old" '.hooks.PostToolUse[0].matcher = $m' "$P4/settings.json" > "$SB4/s.json" && mv "$SB4/s.json" "$P4/settings.json"
    inst4; assert_eq "post-guard: a profile with $old gets the new matcher, once" '["Bash|WebFetch|WebSearch|Read|Grep|ReadMcpResourceTool|mcp__.*"]' "$(posts)"
  done
fi

t_summary
