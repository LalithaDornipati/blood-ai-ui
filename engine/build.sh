#!/bin/sh
# Checks, tests and builds the engine in a sealed container.
#   ./build.sh test   linter and tests
#   ./build.sh        tests, then writes src/engine/wasm.ts
set -e
cd "$(dirname "$0")"
docker build -q -t blood-ai-ui-engine . >/dev/null
box() {
  docker run --rm --init --network none --cap-drop ALL --security-opt no-new-privileges --read-only \
    --memory 4g --pids-limit 512 --tmpfs /work:rw,exec,mode=1777,size=2g --tmpfs /tmp:rw,exec,mode=1777,size=512m \
    -e HOME=/work -e BLOOD_OFFLINE=1 -v "$PWD:/src:ro" -w /work blood-ai-ui-engine \
    sh -ec "cp -r /home/demo/pkgs pkgs && export BLOOD_PKG_CACHE=/work/pkgs && mkdir app && cp /src/*.blood /src/package.lock app/ && cd app && $1"
}
if [ "$1" = test ]; then
  box 'blood check && blood lint && blood test --release'
else
  box 'blood build -o /work/engine.wasm --target wasm32-unknown-unknown --emit cdylib --opt 3 >&2 && cat /work/engine.wasm' > /tmp/blood-ai-ui-engine.wasm
  node embed.js /tmp/blood-ai-ui-engine.wasm ../src/engine/wasm.ts
fi
