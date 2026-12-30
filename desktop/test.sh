#!/bin/bash
set -euo pipefail
c="$1/Contents"
export ENGINE="$c/Resources/Engine"
TEST_DIR=$(mktemp -d "${TMPDIR:-/tmp}/tld-tests.XXXXXXXX")
export TEST_DIR
# Keep the mock home short enough for sockaddr_un on macOS.
MOCK_HOME=$(mktemp -d /tmp/tld-home.XXXXXXXX)
trap 'rm -rf "$TEST_DIR" "$MOCK_HOME"' EXIT
python3 -B tests/fixtures.py "$TEST_DIR"
HOME="$TEST_DIR" "$c/Helpers/node" --test tests/integration.mjs
HOME="$MOCK_HOME" "$c/Helpers/node" --test tests/profile.mjs
