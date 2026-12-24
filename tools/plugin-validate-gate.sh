#!/usr/bin/env bash
# tools/plugin-validate-gate.sh — decide a failed `claude plugin validate --strict` run from its output (stdin).
# Exit 0 only when the single approved #444 name warning fired and nothing else did; exit 1 otherwise.
# Not counted: the "Plugin directory checks" section (informational) and the "❯ hooks:" lines of the
# "Provides:" list, and what is said about the plugin's own module, clean-results.js, as long as it hooks
# session.append alone, reads files, the clock and the session's id for its check on ai-tc, and of the environment only HOME. Only those lines are dropped: any other line, even one after the list, still counts.
set -uo pipefail
allowed='Plugin name "aka-claude-tools" reads as one of Anthropic'
out="$(cat)"
main="$(printf '%s\n' "$out" | awk '
  /^Plugin directory checks/ { exit }
  /^Provides:/ { p = 1; print; next }
  p && /^[[:space:]]*$/ { print; next }
  p && /^[[:space:]]*❯ (hooks: |modules: hooks\/clean-results\.js$)/ { next }
  /^[[:space:]]*❯ \.\/clean-results\.js (hooks|gating hook without \.catch): session\.append\{door=response\|tool-result\|delivery\|prompt\}$/ { next }
  /^[[:space:]]*❯ \.\/clean-results\.js calls: \$\.clock\.now \(via leftToAitc\), \$\.env\.get \(via leftToAitc\), \$\.fs\.read \(via leftToAitc\), \$\.fs\.stat \(via leftToAitc\), \$\.session\.id \(via leftToAitc\)$/ { next }
  /^[[:space:]]*❯ \.\/clean-results\.js env (writes: nothing|reads: HOME)$/ { next }
  { p = 0; print }')"
msgs="$(printf '%s\n' "$main" | grep -c '^ *❯ ' || true)"
errs="$(printf '%s\n' "$main" | grep -Ec 'Found [0-9]+ error' || true)"
known="$(printf '%s\n' "$main" | grep '^ *❯ ' | grep -c -F "$allowed" || true)"
[ "$errs" -eq 0 ] && [ "$msgs" -eq 1 ] && [ "$known" -eq 1 ]
