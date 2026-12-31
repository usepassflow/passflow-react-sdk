#!/bin/sh
# Makes the audio of narration scripts: voice.sh <id>... [--dry-run] [--max-credits <n>] [--audio <dir>]
# Only this command gets the API key. A dry run needs none.
set -eu
case " $* " in
  *' --dry-run '*) ;;
  *) . "$HOME/.config/passflow-docs/elevenlabs.env"; export ELEVENLABS_API_KEY ;;
esac
exec node --experimental-strip-types --no-warnings playwright/usecases/video/voice.mjs "$@"
