#!/bin/bash
# My Tracker: interactive setup for a Mac. Run it from the cloned repo:  ./setup-mac.sh
#   ./setup-mac.sh --dry-run   shows what it would do and changes nothing (still asks the questions)
#   ./setup-mac.sh --check     only checks the tools and sign-ins
# Secrets (Jira token) are typed hidden, written only to backend/.env (mode 600), and never printed.
set -u

DRY=0; CHECK=0
for a in "$@"; do case "$a" in --dry-run) DRY=1 ;; --check) CHECK=1 ;; -h|--help) sed -n 2,6p "$0"; exit 0 ;; esac; done

REPO="$(cd "$(dirname "$0")" && pwd)"
B=$'\033[1m'; G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; N=$'\033[0m'
say()  { printf '\n%s%s%s\n' "$B" "$*" "$N"; }
ok()   { printf '  %s✓%s %s\n' "$G" "$N" "$*"; }
warn() { printf '  %s!%s %s\n' "$Y" "$N" "$*"; }
bad()  { printf '  %s✗%s %s\n' "$R" "$N" "$*"; }
run()  { if [ "$DRY" = 1 ]; then printf '  [dry-run] %s\n' "$*"; else "$@"; fi; }
have() { command -v "$1" >/dev/null 2>&1; }

# ask "question" "default"  -> answer in $REPLY_VAL
ask() { local d="${2:-}" a; if [ -n "$d" ]; then read -r -p "  $1 [$d]: " a; else read -r -p "  $1: " a; fi; REPLY_VAL="${a:-$d}"; }
yes_no() { local d="${2:-y}" a; read -r -p "  $1 [$( [ "$d" = y ] && echo Y/n || echo y/N )]: " a; a="${a:-$d}"; case "$a" in y|Y|yes|YES) return 0 ;; *) return 1 ;; esac; }

[ "$(uname)" = Darwin ] || { bad "This script is for macOS."; exit 1; }
[ -f "$REPO/backend/package.json" ] || { bad "Run this from the my-jira-tracker folder."; exit 1; }
[ "$DRY" = 1 ] && warn "Dry run: nothing will be changed."

# ------------------------------------------------------------------ 1. tools
say "1. Tools"
MISSING=()
node_ok=0
if have node; then
  major="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
  if [ "${major:-0}" -ge 20 ]; then ok "Node $(node -v)"; node_ok=1; else bad "Node $(node -v) is too old (need 20 or newer)"; MISSING+=(node); fi
else bad "Node.js not found"; MISSING+=(node); fi
have git && ok "git" || { bad "git not found"; MISSING+=(git); }
have gh  && ok "GitHub CLI (gh)" || { bad "GitHub CLI not found"; MISSING+=(gh); }
have aws && ok "AWS CLI" || { bad "AWS CLI not found"; MISSING+=(awscli); }
if have claude || [ -x "$HOME/.local/bin/claude" ]; then ok "Claude Code CLI"; else warn "Claude Code CLI not found (needed only for AI summaries and PR reviews). Install it from its official page."; fi

if [ "${#MISSING[@]}" -gt 0 ]; then
  if have brew; then
    if [ "$CHECK" = 0 ] && yes_no "Install ${MISSING[*]} with Homebrew now?"; then
      run brew install "${MISSING[@]}"
    else warn "Install later with: brew install ${MISSING[*]}"; fi
  else
    warn "Homebrew not found. Install it from https://brew.sh, then run: brew install ${MISSING[*]}"
  fi
fi

# ------------------------------------------------------------------ 2. sign-ins
say "2. Sign-ins"
if have gh; then
  if gh auth status >/dev/null 2>&1; then ok "gh is signed in"; else
    warn "gh is not signed in"
    [ "$CHECK" = 0 ] && yes_no "Sign in to GitHub now?" && run gh auth login
  fi
fi
if have aws; then
  if aws sts get-caller-identity >/dev/null 2>&1; then ok "AWS credentials work"; else
    warn "AWS credentials are missing or expired. The S3 Changes tab needs read access to s3://bk-kiosk-deploy."
    warn "Renew them (portal keys or 'aws configure sso'), then check with: aws sts get-caller-identity"
  fi
fi
if have claude || [ -x "$HOME/.local/bin/claude" ]; then
  warn "Claude CLI: run 'claude' once and type /login if you have not (AI summaries need it)."
fi
[ "$CHECK" = 1 ] && { say "Check done."; exit 0; }

# ------------------------------------------------------------------ 3. dependencies
say "3. Install dependencies"
if [ "$node_ok" = 1 ]; then
  (cd "$REPO/backend"  && run npm install) || bad "backend npm install failed (try: xcode-select --install)"
  (cd "$REPO/frontend" && run npm install) || bad "frontend npm install failed"
else warn "Skipped: install Node 20+ first, then run this script again."; fi

# ------------------------------------------------------------------ 4. kiosk repos
say "4. Kiosk repositories"
ask "Folder for the kiosk repos" "$HOME/Documents/git/kiosk"; KIOSK="${REPLY_VAL/#\~/$HOME}"
run mkdir -p "$KIOSK"
DEFAULT_REPOS="$(sed -n 's/.*"repos": *\[\(.*\)\].*/\1/p' "$REPO/backend/delivery/config.json" | tr -d '", ')"
if [ -z "$DEFAULT_REPOS" ]; then
  DEFAULT_REPOS="$(python3 -c "import json;print(','.join(json.load(open('$REPO/backend/delivery/config.json'))['repos']))" 2>/dev/null || true)"
fi
echo "  The PR report tracks: ${DEFAULT_REPOS//,/, }"
CLONE_LIST=()
if yes_no "Clone those repos (existing ones are kept)?"; then IFS=',' read -r -a CLONE_LIST <<< "$DEFAULT_REPOS"; fi
ask "Other repo names to clone too (comma separated, blank for none)" ""
if [ -n "$REPLY_VAL" ]; then IFS=',' read -r -a EXTRA <<< "${REPLY_VAL// /}"; CLONE_LIST+=("${EXTRA[@]}"); fi
ORG="tillster"
for r in ${CLONE_LIST[@]+"${CLONE_LIST[@]}"}; do
  [ -n "$r" ] || continue
  if [ -d "$KIOSK/$r/.git" ]; then ok "$r already there"; continue; fi
  if have gh && gh auth status >/dev/null 2>&1; then
    (cd "$KIOSK" && run gh repo clone "$ORG/$r") && ok "cloned $r" || bad "could not clone $ORG/$r (name or access?)"
  else warn "gh is not signed in; skipped $r"; fi
done

# ------------------------------------------------------------------ 5. data and config
say "5. Data and settings"
# Two database files: your own data (small, synced through OneDrive when it is there) and a local cache that a Refresh rebuilds.
OD="$HOME/Library/CloudStorage/OneDrive-TillsterInc/databases/MyTracker"
STATE_DEFAULT="$HOME/Documents/git/data/MyTracker"; [ -d "$HOME/Library/CloudStorage/OneDrive-TillsterInc" ] && STATE_DEFAULT="$OD/state"
ask "Folder for the local cache database" "$HOME/Documents/git/data/MyTracker"; DATA_DIR_VAL="${REPLY_VAL/#\~/$HOME}"
ask "Folder for your own data (state file; use a OneDrive folder to keep it between machines)" "$STATE_DEFAULT"; STATE_DIR_VAL="${REPLY_VAL/#\~/$HOME}"
run mkdir -p "$DATA_DIR_VAL" "$STATE_DIR_VAL"
if [ -f "$STATE_DIR_VAL/tracker-state.db" ]; then ok "found your state file there and will use it"
elif [ -f "$DATA_DIR_VAL/tracker.db" ]; then ok "found an older tracker.db there; the backend copies your data into the state file on first start (the old file is not changed)"
elif [ -f "$OD/backup/tracker-backup.db" ] && yes_no "Found an older database backup in OneDrive. Use it to restore your data?" y; then
  run cp "$OD/backup/tracker-backup.db" "$DATA_DIR_VAL/tracker.db" && ok "copied it; the backend moves your data into the state file on first start"
else ok "no earlier data found: starting empty (Refresh fills the cache)"; fi

ENVF="$REPO/backend/.env"
WRITE_ENV=1
if [ -f "$ENVF" ]; then
  warn "backend/.env already exists."
  yes_no "Keep it as it is?" y && WRITE_ENV=0
fi
if [ "$WRITE_ENV" = 1 ]; then
  echo "  Jira settings. The token is typed hidden and is not shown again."
  ask "Jira URL" "https://tillster.atlassian.net"; J_HOST="$REPLY_VAL"
  ask "Your Jira email" ""; J_EMAIL="$REPLY_VAL"
  printf '  Jira API token (create at https://id.atlassian.com/manage-profile/security/api-tokens): '
  read -r -s J_TOKEN; echo
  ask "Jira filter ID for the Tasks tab (the number in the filter URL)" ""; F_SPRINT="$REPLY_VAL"
  ask "Jira filter ID for the Me view" ""; F_ME="$REPLY_VAL"
  ask "Backend port" "3050"; PORT_VAL="$REPLY_VAL"
  ask "Folder for status reports (blank = the app default)" ""; STATUS_VAL="${REPLY_VAL/#\~/$HOME}"
  ask "AWS profile for S3 (blank = default profile)" ""; S3P="$REPLY_VAL"
  if [ "$DRY" = 1 ]; then
    echo "  [dry-run] would write backend/.env (mode 600) with: JIRA_HOST JIRA_EMAIL JIRA_API_TOKEN JIRA_FILTER_ID_SPRINT JIRA_FILTER_ID_ME PORT DATA_DIR STATE_DIR$( [ -n "$STATUS_VAL" ] && echo ' NGK_STATUS_DIR')$( [ -n "$S3P" ] && echo ' S3_PROFILE')$( [ "$KIOSK" != "$HOME/Documents/git/kiosk" ] && echo ' KIOSK_REPOS_DIR KIOSK_ROOT')"
  else
    ( umask 077
      {
        echo "JIRA_HOST=$J_HOST"
        echo "JIRA_EMAIL=$J_EMAIL"
        echo "JIRA_API_TOKEN=$J_TOKEN"
        echo "JIRA_FILTER_ID_SPRINT=$F_SPRINT"
        echo "JIRA_FILTER_ID_ME=$F_ME"
        echo "PORT=$PORT_VAL"
        echo "DATA_DIR=$DATA_DIR_VAL"
        echo "STATE_DIR=$STATE_DIR_VAL"
        [ -n "$STATUS_VAL" ] && echo "NGK_STATUS_DIR=$STATUS_VAL"
        [ -n "$S3P" ] && echo "S3_PROFILE=$S3P"
        if [ "$KIOSK" != "$HOME/Documents/git/kiosk" ]; then echo "KIOSK_REPOS_DIR=$KIOSK"; echo "KIOSK_ROOT=$KIOSK"; fi
        if [ "$REPO" != "$HOME/Documents/git/projects/my-jira-tracker" ]; then echo "MYTRACKER_DIR=$REPO"; fi
      } > "$ENVF" )
    chmod 600 "$ENVF"; ok "wrote backend/.env (mode 600)"
  fi
  J_TOKEN=""
else
  PORT_VAL="$(sed -n 's/^PORT=//p' "$ENVF" | head -1)"; PORT_VAL="${PORT_VAL:-3050}"
fi

# ------------------------------------------------------------------ 6. build
say "6. Build the frontend"
if [ "$node_ok" = 1 ]; then (cd "$REPO/frontend" && run npm run build) && ok "built" || bad "frontend build failed"; fi

# ------------------------------------------------------------------ 7. run
say "7. Run it"
NODE_BIN="$(command -v node || echo /usr/local/bin/node)"
LA="$HOME/Library/LaunchAgents"; LOGS="$HOME/Library/Logs/MyTracker"
if lsof -ti :"${PORT_VAL:-3050}" >/dev/null 2>&1; then warn "Port ${PORT_VAL:-3050} is already in use. Stop that program first (or choose another port in backend/.env)."; fi

if yes_no "Start My Tracker automatically at login (macOS launch agents: backend on ${PORT_VAL:-3050}, page on 3051)?" y; then
  run mkdir -p "$LA" "$LOGS"
  mkplist() { # label, workdir, log, args...
    local label="$1" wd="$2" log="$3"; shift 3
    local f="$LA/$label.plist"
    if [ "$DRY" = 1 ]; then echo "  [dry-run] would write $f"; return; fi
    {
      echo '<?xml version="1.0" encoding="UTF-8"?>'
      echo '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'
      echo '<plist version="1.0"><dict>'
      echo "<key>Label</key><string>$label</string>"
      echo '<key>ProgramArguments</key><array>'
      for x in "$@"; do echo "<string>$x</string>"; done
      echo '</array>'
      echo "<key>WorkingDirectory</key><string>$wd</string>"
      echo "<key>EnvironmentVariables</key><dict><key>PATH</key><string>$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>"
      echo '<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>'
      echo "<key>StandardOutPath</key><string>$log.out.log</string><key>StandardErrorPath</key><string>$log.err.log</string>"
      echo '</dict></plist>'
    } > "$f"
    launchctl bootout "gui/$(id -u)/$label" >/dev/null 2>&1
    launchctl bootstrap "gui/$(id -u)" "$f" && ok "started $label" || bad "could not start $label (see $log.err.log)"
  }
  mkplist com.mytracker.backend  "$REPO/backend"  "$LOGS/backend"  "$NODE_BIN" src/index.js
  mkplist com.mytracker.frontend "$REPO/frontend" "$LOGS/frontend" "$NODE_BIN" node_modules/serve/build/main.js -s dist -l 3051
  echo "  Logs: $LOGS   Stop with: launchctl bootout gui/\$(id -u)/com.mytracker.backend (and .frontend)"
else
  echo "  Start by hand, in two Terminal tabs:"
  echo "    cd \"$REPO/backend\" && npm start"
  echo "    cd \"$REPO/frontend\" && npx serve -s dist -l 3051"
fi

if [ "$DRY" = 0 ]; then
  sleep 4
  if curl -s -o /dev/null -w '%{http_code}' "http://localhost:${PORT_VAL:-3050}/api/health" | grep -q 200; then ok "backend answers on port ${PORT_VAL:-3050}"; else warn "backend not answering yet; check the logs above"; fi
fi

say "Done"
cat <<EOF
  Open http://localhost:3051, then in the app:
    1. Release & PRs > Run latest report         (reads Jira and GitHub)
    2. Release & PRs > S3 Changes > Refresh      (first run copies the bucket, about 360 MB; needs valid AWS credentials)
    3. Release & PRs > PRs > Repo updates > Fetch latest builds
  Re-run this script any time; it keeps what already exists.
  Full guide: docs/SETUP-NEW-MACHINE.md
EOF
