#!/bin/sh
# Runs the UI suite in Playwright's own Linux arm64 image, which draws the pictures as CI does.
# Arguments go to `pnpm test`.
set -eu

cd "$(dirname "$0")/.."

# The image must hold the browser of the installed Playwright.
version=$(node -p "require('@playwright/test/package.json').version")

# The container installs its own node_modules, so the Linux binaries never replace the ones on this machine.
exec docker run --rm --init --ipc=host --platform linux/arm64 \
  -v "$PWD:/work" -v /work/node_modules -w /work \
  -e PLAYWRIGHT_HTML_OPEN=never -e STORYBOOK_DISABLE_TELEMETRY=1 \
  "mcr.microsoft.com/playwright:v$version-noble" \
  sh -c '
    set -e
    npm install --global --silent "$(node -p "require(\"./package.json\").packageManager")"
    pnpm install --frozen-lockfile
    pnpm test "$@"
  ' sh "$@"
