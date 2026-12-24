#!/usr/bin/env bash
# Scenario — tools/plugin-validate-gate.sh passes only the approved #444 name warning.
# The "Provides:" hook lines and the "Plugin directory checks" section are not counted;
# any other warning or error line, including one AFTER the Provides list, still fails.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1
source tests/lib.sh
G=tools/plugin-validate-gate.sh
NAME='  ❯ name: Plugin name "aka-claude-tools" reads as one of Anthropic'"'"'s own. Name it for what it does.'
HOOK='  ❯ hooks: PreToolUse Bash command "x/command-guard.ts"'
DIRS=$'Plugin directory checks for /p. A subset.\n\n⚠ Found 1 plugin directory warning:\n\n  ❯ icon: No icon.'
base() { printf '⚠ Found 1 warning:\n\n%s\n\nProvides:\n\n%s\n%s\n' "$NAME" "$HOOK" "$HOOK"; }
gate() { bash "$G"; }

echo "plugin-validate-gate"
base | gate >/dev/null; assert_eq "approved warning + Provides list passes" 0 "$?"
{ base; printf '\nHosts not read for: hooks (3)\n\n%s\n' "$DIRS"; } | gate >/dev/null
assert_eq "directory-checks section is ignored" 0 "$?"
MOD='  ❯ ./clean-results.js hooks: session.append{door=response|tool-result|delivery|prompt}
  ❯ ./clean-results.js gating hook without .catch: session.append{door=response|tool-result|delivery|prompt}
  ❯ ./clean-results.js env writes: nothing
  ❯ ./clean-results.js env reads: HOME
  ❯ ./clean-results.js calls: '
CALLS='$.clock.now (via leftToAitc), $.env.get (via leftToAitc), $.fs.read (via leftToAitc), $.fs.stat (via leftToAitc), $.session.id (via leftToAitc)'
withmod() { printf '⚠ Found 1 warning:\n\n%s\n\nValidating hooks: x\n\n%s\n\nProvides:\n\n  ❯ modules: hooks/%s\n%s\n' "$NAME" "$MOD$1" "$2" "$HOOK"; }
withmod "$CALLS" clean-results.js | gate >/dev/null; assert_eq "the plugin's own module passes" 0 "$?"
withmod "$CALLS, \$.fs.write (via leftToAitc)" clean-results.js | gate >/dev/null; assert_eq "a module that calls something else fails" 1 "$?"
withmod "$CALLS" clean-results.js | sed 's/env reads: HOME/env reads: HOME, API_KEY/' | gate >/dev/null; assert_eq "a module that reads another variable fails" 1 "$?"
withmod "$CALLS" clean-results.js | sed 's/env writes: nothing/env writes: PATH/' | gate >/dev/null; assert_eq "a module that writes a variable fails" 1 "$?"
withmod "$CALLS" other.js | gate >/dev/null; assert_eq "another module fails" 1 "$?"
{ base; printf '\n⚠ Found 1 warning:\n\n  ❯ other: something else\n'; } | gate >/dev/null
assert_eq "extra warning after the Provides list fails" 1 "$?"
{ base; printf '\n✘ Found 2 errors:\n'; } | gate >/dev/null
assert_eq "error line after the Provides list fails" 1 "$?"
{ base; printf '  ❯ manifest: bad field\n'; } | gate >/dev/null
assert_eq "non-hooks bullet inside the Provides list fails" 1 "$?"
{ printf '⚠ Found 1 warning:\n\n  ❯ other: x\n\nProvides:\n\n%s\n' "$HOOK"; } | gate >/dev/null
assert_eq "wrong warning (name warning absent) fails" 1 "$?"
t_summary
