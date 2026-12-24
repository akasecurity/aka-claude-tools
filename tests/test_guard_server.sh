#!/usr/bin/env bash
# Wrapper so the test_*.sh glob in run.sh picks up tests/guard-server.test.ts: the plugin's
# resident guard server answers exactly as the one-shot guard does, and every failure of the
# server path runs the guard the old way. Needs bun and perl.
command -v perl >/dev/null 2>&1 || { echo "test_guard_server: SKIP (perl not installed)"; exit 0; }
unset CLAUDE_CONFIG_DIR CT_GUARD_SERVER CT_TEXT_COMMANDS
exec bun "$(dirname "${BASH_SOURCE[0]}")/guard-server.test.ts"
