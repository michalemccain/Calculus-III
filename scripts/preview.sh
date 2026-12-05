#!/usr/bin/env bash
# Box fallback for previews (when CI is slow or unavailable): build in preview mode
# locally and publish to the preview repo with the box's GitHub login.
#   scripts/preview.sh            (uses the current git branch)
set -euo pipefail
cd "$(dirname "$0")/.."
BRANCH=$(git rev-parse --abbrev-ref HEAD); SHA=$(git rev-parse HEAD)
OUT=$(mktemp -d)/site
TB_PREVIEW_BRANCH="$BRANCH" TB_PREVIEW_SHA="$SHA" venv/bin/python scripts/build.py --preview --output "$OUT"
bash scripts/publish_preview.sh "$OUT" "$BRANCH" "$SHA"
