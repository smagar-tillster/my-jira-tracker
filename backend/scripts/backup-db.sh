#!/bin/bash
# Copies the live local database to OneDrive as ONE consistent file (sqlite3 backup: no write-ahead log files to sync).
# Run it by hand, or from a launchd job. Usage: backend/scripts/backup-db.sh [DATA_DIR] [BACKUP_DIR]
set -euo pipefail
DATA="${1:-$HOME/Documents/git/data/MyTracker}"
OUT="${2:-$HOME/Library/CloudStorage/OneDrive-TillsterInc/databases/MyTracker/backup}"
[ -f "$DATA/tracker.db" ] || { echo "No tracker.db in $DATA"; exit 1; }
mkdir -p "$OUT"
TMP="$OUT/.tracker-backup.tmp.db"
rm -f "$TMP"
sqlite3 "$DATA/tracker.db" ".backup '$TMP'"
[ "$(sqlite3 "$TMP" 'PRAGMA integrity_check;')" = "ok" ] || { echo "Integrity check failed; backup not replaced"; rm -f "$TMP"; exit 1; }
mv -f "$TMP" "$OUT/tracker-backup.db"
for f in tags.json important.json feteam.json; do [ -f "$DATA/$f" ] && cp -p "$DATA/$f" "$OUT/$f"; done
echo "Backed up to $OUT/tracker-backup.db ($(date '+%Y-%m-%d %H:%M:%S'))"
