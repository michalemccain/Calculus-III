#!/usr/bin/env bash
# Box fallback for previews (when CI is slow or unavailable): build in preview mode
# locally and publish to the preview repo with the box's GitHub login.
#   scripts/preview.sh            (uses the current git branch)
# Publishes to https://michalemccain.github.io/Calculus-III-preview/latest/
set -euo pipefail
cd "$(dirname "$0")/.."
BRANCH=$(git rev-parse --abbrev-ref HEAD); SHA=$(git rev-parse HEAD)
git fetch --no-tags origin main:refs/remotes/origin/main >/dev/null 2>&1 || true
built=$(TZ=America/Los_Angeles date '+%a %b %-d, %-I:%M %p PT')
mapfile -t subjects < <(git log origin/main..HEAD --format=%s 2>/dev/null || true)
n=${#subjects[@]}
if [ "$n" -eq 0 ]; then
  whats='Same as the live book.'
else
  joined=""
  for i in 0 1 2; do
    [ "$i" -lt "$n" ] || break
    [ -n "$joined" ] && joined="$joined · "
    joined="$joined${subjects[$i]}"
  done
  [ "$n" -gt 3 ] && joined="$joined · …"
  whats="What's new: $joined"
fi
OUT=$(mktemp -d)/site
TB_PREVIEW_BRANCH="$BRANCH" TB_PREVIEW_SHA="$SHA" TB_PREVIEW_BUILT="$built" \
  TB_PREVIEW_WHATS_NEW="$whats" venv/bin/python scripts/build.py --preview --output "$OUT"
bash scripts/publish_preview.sh "$OUT" "$BRANCH" "$SHA"
