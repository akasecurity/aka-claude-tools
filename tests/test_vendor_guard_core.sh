#!/usr/bin/env bash
# The vendored guard-core must match its lock byte for byte and carry no host-specific literals.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
L=config/hooks/lib
lock=$L/guard-core.lock.json
[ -f "$lock" ] || { echo "FAIL: no $lock"; exit 1; }
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
[ "$(sha $L/guard-core.js)" = "$(jq -r .sha256 "$lock")" ] || { echo "FAIL: guard-core.js hash drift"; exit 1; }
# MIT notice must travel with the vendored bundle; stripping the header block (the lines
# from "/*" through " */" right after the `// @bun` pragma) must give back upstream's bytes.
head -3 $L/guard-core.js | grep -q 'vendored from guard-core, MIT, Copyright (c) 2026 William Lin' \
  || { echo "FAIL: guard-core.js lacks the MIT licence header — re-run tools/vendor-guard-core.sh"; exit 1; }
[ "$(awk 'NR==2&&$0=="/*"{h=1;next} h&&$0==" */"{h=0;next} !h' $L/guard-core.js | shasum -a 256 | cut -d' ' -f1)" = "$(jq -r .upstreamSha256 "$lock")" ] \
  || { echo "FAIL: guard-core.js minus licence header differs from upstream dist (upstreamSha256)"; exit 1; }
[ "$(sha $L/guard-core.d.ts)" = "$(jq -r .dtsSha256 "$lock")" ] || { echo "FAIL: guard-core.d.ts hash drift"; exit 1; }
cli=shared/lib/guard-core-cli.js
[ -f "$cli" ] || { echo "FAIL: no $cli — re-run tools/vendor-guard-core.sh"; exit 1; }
head -4 "$cli" | grep -q 'vendored from guard-core, MIT, Copyright (c) 2026 William Lin' \
  || { echo "FAIL: guard-core-cli.js lacks the MIT licence header — re-run tools/vendor-guard-core.sh"; exit 1; }
[ "$(sha "$cli")" = "$(jq -r .cliSha256 "$lock")" ] || { echo "FAIL: guard-core-cli.js hash drift (cliSha256)"; exit 1; }
# The header sits after the `#!/usr/bin/env bun` and `// @bun` lines; without it the file is upstream's bytes.
[ "$(awk 'NR==3&&$0=="/*"{h=1;next} h&&$0==" */"{h=0;next} !h' "$cli" | shasum -a 256 | cut -d' ' -f1)" = "$(jq -r .cliUpstreamSha256 "$lock")" ] \
  || { echo "FAIL: guard-core-cli.js minus licence header differs from upstream dist (cliUpstreamSha256)"; exit 1; }
fixtures=tests/fixtures/guard-core-conformance.json
[ -f "$fixtures" ] || { echo "FAIL: no $fixtures"; exit 1; }
[ "$(sha "$fixtures")" = "$(jq -r .fixturesSha256 "$lock")" ] || { echo "FAIL: guard-core-conformance.json hash drift — re-run tools/vendor-guard-core.sh"; exit 1; }
if grep -nE '/Users/[a-z]|/home/[a-z]|\.ts\.net|(^|[^0-9])10\.[0-9]+\.[0-9]+\.[0-9]+|192\.168\.' $L/guard-core.js $L/guard-core.d.ts; then
  echo "FAIL: host-specific literal in vendored core"; exit 1
fi
# The guards for outgoing text read secret-patterns.json, the one for results the list inside guard-core.js.
bun -e "import('./$L/guard-core.js').then(async (m) => {
  const own = m.parsePatterns(await Bun.file('./$L/secret-patterns.json').json());
  if (String(own?.creds) !== String(m.DEFAULT_PATTERNS.creds)) process.exit(1);
})" || { echo "FAIL: secret-patterns.json differs from the list in guard-core.js — re-run tools/vendor-guard-core.sh"; exit 1; }
bun -e "import('./$L/guard-core.js').then(m => { if (m.VERSION !== '$(jq -r .version "$lock")') process.exit(1) })"
echo "PASS vendored guard-core $(jq -r .version "$lock")"
