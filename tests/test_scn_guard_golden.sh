#!/usr/bin/env bash
# Guard hooks' exact exit/stderr/stdout must match the captured golden output: run as a script
# (`bun <guard>.ts`), through the plugin launcher one-shot, and answered by the plugin's resident
# guard server.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
command -v rtk >/dev/null || { echo "SKIP: rtk not installed"; exit 0; }
unset CT_GUARD_SERVER
bun tools/capture-guard-golden.ts --check
bun tools/capture-guard-golden.ts --check --via oneshot
if command -v perl >/dev/null; then bun tools/capture-guard-golden.ts --check --via served
else echo "SKIP served: perl not installed"; fi
