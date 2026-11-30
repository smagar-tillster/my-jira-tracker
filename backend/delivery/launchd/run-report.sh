#!/bin/bash
# Friday status report, run by launchd (com.tillster.ngk-status-report). Weekly on a normal Friday, sprint report on a sprint-end Friday.
# Read-only for Jira; the only thing written is the report in the OneDrive folder (see report.mjs where) and a log next to the Jira cache.
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin"
DELIVERY="$HOME/Documents/git/projects/my-jira-tracker/backend/delivery"
LOG_DIR="$HOME/Documents/git/projects/my-jira-tracker/backend/data/delivery/.cache"
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/status-report.log"
cd "$DELIVERY" || exit 1
{
  echo "=== $(date '+%Y-%m-%d %H:%M:%S') ==="
  node scripts/report.mjs which
  node scripts/report.mjs build
  echo "exit: $?"
} >> "$LOG" 2>&1
