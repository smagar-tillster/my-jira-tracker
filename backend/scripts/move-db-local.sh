#!/bin/bash
# Moves the live MyTracker database out of OneDrive to a local folder, so OneDrive can no longer lock it ("disk I/O error").
# Safe by design: it stops the backend, keeps a full timestamped copy of the OneDrive files, makes the local copy with sqlite3's own backup
# (which folds the write-ahead log in), checks it, and never deletes or edits anything in OneDrive and never edits .env.
# Usage: backend/scripts/move-db-local.sh [FROM_DATA_DIR] [TO_DATA_DIR]
set -euo pipefail

FROM="${1:-$HOME/Library/CloudStorage/OneDrive-TillsterInc/databases/MyTracker/data}"
TO="${2:-$HOME/Documents/git/data/MyTracker}"
LABEL="com.tillster.jira-tracker-backend"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
STAMP="$(date +%Y%m%d-%H%M%S)"

[ -f "$FROM/tracker.db" ] || { echo "No tracker.db in $FROM"; exit 1; }
command -v sqlite3 >/dev/null || { echo "sqlite3 is needed (it ships with macOS)"; exit 1; }
if [ -e "$TO/tracker.db" ]; then echo "$TO/tracker.db already exists. Move it away first so nothing is overwritten."; exit 1; fi

echo "From: $FROM"; echo "To:   $TO"
read -r -p "Stop the backend and copy the database now? [y/N] " ok
[ "$ok" = "y" ] || [ "$ok" = "Y" ] || { echo "Nothing changed."; exit 0; }

echo "Stopping the backend..."
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
sleep 2
if lsof -ti :3050 >/dev/null 2>&1; then echo "Something still listens on port 3050. Stop it, then run this again."; exit 1; fi

KEEP="$HOME/Documents/git/data/MyTracker-onedrive-copy-$STAMP"
mkdir -p "$KEEP" "$TO"
echo "Keeping a full copy of the OneDrive files in $KEEP"
cp -p "$FROM"/tracker.db "$FROM"/tracker.db-wal "$FROM"/tracker.db-shm "$KEEP"/ 2>/dev/null || cp -p "$FROM"/tracker.db "$KEEP"/

echo "Making the local database (this folds the write-ahead log in)..."
sqlite3 "$KEEP/tracker.db" ".backup '$TO/tracker.db'"
CHECK="$(sqlite3 "$TO/tracker.db" 'PRAGMA integrity_check;')"
[ "$CHECK" = "ok" ] || { echo "Integrity check failed: $CHECK"; rm -f "$TO/tracker.db"; exit 1; }
for f in tags.json important.json feteam.json; do [ -f "$FROM/$f" ] && cp -p "$FROM/$f" "$TO/$f"; done
echo "Local database is good: $(sqlite3 "$TO/tracker.db" "SELECT count(*) FROM sqlite_master WHERE type='table';") tables."

cat <<MSG

Next, two steps by you:
 1. In backend/.env change DATA_DIR to:
      DATA_DIR=$TO
 2. Start the backend again:
      launchctl bootstrap gui/$(id -u) $PLIST

The OneDrive files are untouched. A copy is also in $KEEP.
For a safe copy of the live database back to OneDrive at any time: backend/scripts/backup-db.sh
MSG
