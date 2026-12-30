#!/bin/bash
set -euo pipefail
c="$1/Contents"
export ENGINE="$c/Resources/Engine"
TEST_DIR=$(mktemp -d "${TMPDIR:-/tmp}/tld-tests.XXXXXXXX")
export TEST_DIR
trap 'rm -rf "$TEST_DIR"' EXIT
python3 -B tests/fixtures.py "$TEST_DIR"
HOME="$TEST_DIR" "$c/Helpers/node" --test tests/integration.mjs
