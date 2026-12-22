#!/bin/sh
# Runs the end-to-end tests inside Playwright's Ubuntu image. Needed where Playwright's WebKit
# can't run on the host (e.g. Fedora); CI on Ubuntu runs them directly.
# Usage: npm run test:e2e:container -- [playwright args], e.g. -- --project=webkit
set -e
V=$(node -p "require('@playwright/test/package.json').version")
RUN=$(command -v podman || command -v docker)
# Two tests at a time: with more, browsers in the container crash ("Target page ... has been closed").
# A --workers in the arguments comes later and wins.
exec "$RUN" run --rm --ipc=host -v "$PWD":/work:z -w /work "mcr.microsoft.com/playwright:v$V-noble" npx playwright test --workers=2 "$@"
