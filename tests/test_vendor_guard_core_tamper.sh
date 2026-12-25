#!/usr/bin/env bash
# tests/test_vendor_guard_core.sh must refuse a vendored file whose licence header was
# edited: code placed inside the header block runs, so the check has to cover the
# whole file, not only the upstream bytes after the header. Runs that test against a
# copy of the vendored files in a sandbox; the real tree is never modified.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
echo "test_vendor_guard_core_tamper:"

command -v bun >/dev/null 2>&1 || { echo "SKIP: bun not installed"; exit 0; }

copy() {
  local d; d="$(sandbox)"
  mkdir -p "$d/tests/fixtures" "$d/config/hooks/lib" "$d/shared/lib"
  cp "$REPO_ROOT/tests/test_vendor_guard_core.sh" "$d/tests/"
  cp "$REPO_ROOT/tests/fixtures/guard-core-conformance.json" "$d/tests/fixtures/"
  cp "$REPO_ROOT"/config/hooks/lib/{guard-core.{js,d.ts,lock.json},secret-patterns.json} "$d/config/hooks/lib/"
  cp "$REPO_ROOT/shared/lib/guard-core-cli.js" "$d/shared/lib/"
  printf '%s\n' "$d"
}
# inject <file> <after-line>: add a statement inside the header block, after that line
# (the line after the attribution, so the attribution check still sees it).
inject() { awk -v n="$2" '{print} NR==n{print " */ globalThis.__tampered = 1; /*"}' "$1" >"$1.new" && mv "$1.new" "$1"; }

d="$(copy)"
assert_ok "an untouched copy passes the vendor check" bash "$d/tests/test_vendor_guard_core.sh"

d="$(copy)"; inject "$d/shared/lib/guard-core-cli.js" 4
assert_fail "code injected into the CLI's licence header fails the vendor check" bash "$d/tests/test_vendor_guard_core.sh"

d="$(copy)"; inject "$d/config/hooks/lib/guard-core.js" 3
assert_fail "code injected into guard-core.js's licence header fails the vendor check" bash "$d/tests/test_vendor_guard_core.sh"

d="$(copy)"; sed -i.bak '/npm token/d' "$d/config/hooks/lib/secret-patterns.json"
assert_fail "a list of key shapes that lacks one of guard-core's fails the vendor check" bash "$d/tests/test_vendor_guard_core.sh"

t_summary
