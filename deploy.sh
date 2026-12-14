#!/usr/bin/env bash
# Build the admin dashboard on the server and put it live.
#
#   cd /var/www/admin-src && bash deploy.sh
#
# 1. Pulls the latest code (when this folder is a git clone with a remote branch).
# 2. Installs packages, but only when package.json or a lock file changed.
# 3. Builds into a temporary folder. If the build fails, the live dashboard is not touched.
# 4. Swaps the new build in and keeps the previous one as v-dental.bak-<date> (newest 3 kept).

set -euo pipefail

SRC_DIR="${SRC_DIR:-/var/www/admin-src}"
LIVE_DIR="${LIVE_DIR:-/var/www/dashboard/v-dental}"
# nginx serves the dashboard at https://www.vdentaleg.com/admin/
BASE_HREF="/admin/"
KEEP_BACKUPS=3

main() {
  local new_dir="$LIVE_DIR.new"
  local backup_dir
  backup_dir="$LIVE_DIR.bak-$(date +%F-%H%M%S)"
  export NG_CLI_ANALYTICS=false

  cd "$SRC_DIR"

  echo "==> Getting the latest code"
  local before after
  before=$(git rev-parse HEAD 2>/dev/null || echo none)
  if git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
    git pull --ff-only
  else
    echo "    no git remote branch here, building the files as they are"
  fi
  after=$(git rev-parse HEAD 2>/dev/null || echo none)

  echo "==> Packages"
  if [ ! -d node_modules ] ||
    { [ "$before" != "$after" ] && ! git diff --quiet "$before" "$after" -- package.json package-lock.json pnpm-lock.yaml; }; then
    if [ -d node_modules/.pnpm ]; then pnpm install; else npm install --no-audit --no-fund; fi
  else
    echo "    unchanged, skipping install"
  fi

  echo "==> Building (production)"
  rm -rf "$new_dir"
  npx ng build --configuration production --base-href "$BASE_HREF" --output-path "$new_dir"
  if [ ! -f "$new_dir/browser/index.html" ]; then
    echo "Build output is missing browser/index.html. The live dashboard was NOT changed." >&2
    exit 1
  fi
  if ! grep -q "<base href=\"$BASE_HREF\"" "$new_dir/browser/index.html"; then
    echo "The build is not set to $BASE_HREF, so it would show a blank page. The live dashboard was NOT changed." >&2
    exit 1
  fi

  echo "==> Going live"
  if [ -d "$LIVE_DIR" ]; then
    chown -R --reference="$LIVE_DIR" "$new_dir" 2>/dev/null || true
    mv "$LIVE_DIR" "$backup_dir"
  fi
  mv "$new_dir" "$LIVE_DIR"

  # Keep only the newest backups (their names start with the date, so name order is age order).
  { ls -1d "$LIVE_DIR".bak-* 2>/dev/null || true; } | sort -r | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -rf

  echo
  echo "Done. The new dashboard is live in $LIVE_DIR"
  if [ -d "$backup_dir" ]; then
    echo "Previous version saved as $backup_dir"
    echo "To undo:  mv $LIVE_DIR $LIVE_DIR.broken && mv $backup_dir $LIVE_DIR"
  fi
}

# Running everything from a function means bash has read the whole script
# before git pull can replace this file.
main "$@"
exit
