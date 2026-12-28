#!/bin/sh
# End-to-end tests in a disposable Linux container, on a virtual display.
# Needs Apple's `container` tool, or Docker (CONTAINER_TOOL=docker).
set -e
cd "$(dirname "$0")/.."
tool=${CONTAINER_TOOL:-container}
version() { node -p "require('./package.json').devDependencies['$1']"; }
electron=$(version electron)
image=stackedit-desktop-e2e:$electron
[ -f dist/renderer/index.html ] || { echo "Run npm run build:renderer first." >&2; exit 1; }
if ! $tool image inspect "$image" >/dev/null 2>&1; then
  $tool build -t "$image" -f test/e2e/Containerfile \
    --build-arg ELECTRON="$electron" --build-arg PLAYWRIGHT="$(version playwright-core)" test/e2e
fi
tar cf - package.json src dist/renderer test | $tool run --rm -i --name "stackedit-e2e-$$" --cpus 4 --memory 4g "$image" sh -c '
  tar xf - --warning=no-unknown-keyword 2>/dev/null
  Xvfb :99 -screen 0 1440x900x24 >/dev/null 2>&1 & export DISPLAY=:99
  sleep 1
  node --test --test-reporter=spec --test-timeout=90000 '"${*:-test/e2e/*.test.js}"
