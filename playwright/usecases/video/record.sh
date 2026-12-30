#!/bin/sh
# Records the use cases as videos in playwright/videos. It needs Docker or podman, and nothing else.
#   record.sh [<id>] [--no-voice] [--audio <dir>] [--workers <n>, default 2]
set -eu

cd "$(dirname "$0")/../../.."

if [ "${1:-}" != --in-container ]; then
  id='' video=voice audio='' workers="${WORKERS:-2}"
  while [ $# -gt 0 ]; do
    case "$1" in
      --no-voice) video=silent ;;
      --audio) audio=$(cd "${2:?--audio needs a folder}" && pwd); shift ;;
      --workers) workers=${2:?--workers needs a number}; shift ;;
      -*) echo "Unknown option $1" >&2; exit 2 ;;
      *) id=$1 ;;
    esac
    shift
  done
  engine=$(command -v docker || command -v podman) || { echo 'Install Docker or podman first.' >&2; exit 1; }
  "$engine" build --tag passflow-usecase-video playwright/usecases/video
  # At most 4 processors for each worker. An engine refuses more than its machine has.
  cpus=$("$engine" run --rm passflow-usecase-video nproc)
  [ "$cpus" -lt $((workers * 4)) ] || cpus=$((workers * 4))
  # The container installs its own node_modules, so the Linux binaries never replace the ones on this machine.
  exec "$engine" run --rm --init --ipc=host --pids-limit=4096 --cpus "$cpus" \
    --add-host app.example.com:127.0.0.1 --add-host demo.passflow.cloud:127.0.0.1 \
    -v "$PWD:/work" -v /work/node_modules -w /work ${audio:+-v "$audio:/audio:ro"} \
    -e USECASE_ID="$id" -e USECASE_VIDEO="$video" -e USECASE_AUDIO="${audio:+/audio}" -e WORKERS="$workers" \
    passflow-usecase-video sh playwright/usecases/video/record.sh --in-container
fi

# An entry without a surface has no screen. grep fails when no file is left.
files=$(find playwright/tests/usecases -name "[0-9][0-9]-${USECASE_ID:-*}.usecase.ts" -exec grep -l "surface: '" {} +) || true
[ -n "$files" ] || { echo "No use case with a screen to record has the id $USECASE_ID" >&2; exit 1; }

if [ "$USECASE_VIDEO" = voice ]; then
  [ -n "$USECASE_AUDIO" ] || { export USECASE_AUDIO=/tmp/usecase-audio; download=--download; }
  # shellcheck disable=SC2086 # An empty option is none.
  node --experimental-strip-types --no-warnings playwright/usecases/video/audio.mjs "$USECASE_AUDIO" ${download:-}
fi

pnpm install --frozen-lockfile

# Only the recording browser accepts this certificate, by its fingerprint, and the requests of the tests by its file.
export USECASE_KEY=/tmp/usecase-key.pem USECASE_CERT=/tmp/usecase-cert.pem NODE_EXTRA_CA_CERTS=/tmp/usecase-cert.pem
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout "$USECASE_KEY" -out "$USECASE_CERT" -subj /CN=usecases \
  -addext 'subjectAltName=DNS:app.example.com,DNS:demo.passflow.cloud' 2>/dev/null
USECASE_SPKI=$(openssl x509 -in "$USECASE_CERT" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64)
export USECASE_SPKI

export NODE_ENV=development USECASE_API=https://demo.passflow.cloud
pnpm exec vite build --config playwright/demo.vite.config.ts --mode development --logLevel warn

screen=0
while [ "$screen" -lt "$WORKERS" ]; do
  Xvfb ":$((90 + screen))" -screen 0 1430x1974x24 -dpi 192 -nolisten tcp >/dev/null 2>&1 &
  screen=$((screen + 1))
done
# The pointer is drawn for a screen of double density, like the page.
export XCURSOR_THEME=Adwaita XCURSOR_SIZE=48

status=0
for surface in sdk hosted; do
  # shellcheck disable=SC2086 # No path of a use case has a space.
  grep -q "surface: '$surface'" $files || continue
  case $surface in
    sdk) origin=https://app.example.com ;;
    hosted) origin=https://demo.passflow.cloud ;;
  esac
  USECASE_SURFACE=$surface USECASE_ORIGIN=$origin pnpm exec playwright test --config playwright/usecases/video/playwright.config.ts || status=$?
done
exit $status
