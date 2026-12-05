#!/usr/bin/env bash
# Publish a built preview site to michalemccain/Calculus-III-preview (gh-pages).
#   scripts/publish_preview.sh <site-dir> <branch> <sha>
# The site is published only at latest/ (one permanent address). The preview
# root redirects to latest/. Any leftover /b/* snapshots are removed.
# Auth: DEPLOY_KEY (CI secret, SSH deploy key on the preview repo) or, on the box,
# the logged-in gh/git HTTPS credentials. Never pushes to the live repo.
set -euo pipefail
SITE=$(cd "$1" && pwd); BRANCH=$2; SHA=${3:-unknown}
[ -n "$BRANCH" ] || { echo "empty branch name" >&2; exit 1; }
[ "$BRANCH" != "main" ] || { echo "refusing to publish main as a preview" >&2; exit 1; }
grep -q 'name="robots" content="noindex' "$SITE/index.html" || { echo "not a preview build (no noindex); run build.py --preview" >&2; exit 1; }
REPO=michalemccain/Calculus-III-preview
if [ -n "${DEPLOY_KEY:-}" ]; then
  mkdir -p ~/.ssh; KEYFILE=$(mktemp); printf '%s\n' "$DEPLOY_KEY" > "$KEYFILE"; chmod 600 "$KEYFILE"
  ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts 2>/dev/null
  export GIT_SSH_COMMAND="ssh -i $KEYFILE -o IdentitiesOnly=yes"
  URL="git@github.com:$REPO.git"
else
  URL="https://github.com/$REPO.git"
fi
WORK=$(mktemp -d)
git clone -q --depth 1 --branch gh-pages "$URL" "$WORK"
cd "$WORK"
# Replace the whole tree (except .git): drop old /b/* snapshots and the previous latest/.
find . -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
mkdir -p latest
cp -a "$SITE"/. latest/
cat > index.html <<'HTML'
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="robots" content="noindex, nofollow">
  <meta http-equiv="refresh" content="0; url=latest/">
  <title>Latest preview</title>
</head>
<body>
  <p>The latest preview is at <a href="latest/">https://michalemccain.github.io/Calculus-III-preview/latest/</a>.</p>
</body>
</html>
HTML
printf 'User-agent: *\nDisallow: /\n' > robots.txt
touch .nojekyll
printf '{"branch":"%s","sha":"%s","published":"%s"}\n' "$BRANCH" "$SHA" "$(date -u +%FT%TZ)" > latest/preview.json
# one orphan commit, force-pushed: the preview repo never accumulates history
git checkout -q --orphan fresh && git add -A
git -c user.name="Preview bot" -c user.email="michalemccain@users.noreply.github.com" commit -qm "Preview: $BRANCH @ ${SHA:0:7}"
git push -q -f origin fresh:gh-pages
echo "Published $BRANCH @ ${SHA:0:7}"
echo "  latest: https://michalemccain.github.io/Calculus-III-preview/latest/"
