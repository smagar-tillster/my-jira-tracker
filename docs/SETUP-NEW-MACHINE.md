# Set up My Tracker on another Mac

Step by step, from a clean Mac to a running app. Do the steps in order. Secrets (Jira token, AWS keys) are typed on the new machine and never copied by chat, email or git.

Time: about 30 minutes, plus the first S3 sync.

## Quick way: the setup script

After cloning the repo (step 1 below), run the interactive script from the repo folder. It does steps 2 to 9 for you and asks before each choice:

```bash
./setup-mac.sh            # interactive setup
./setup-mac.sh --check    # only check tools and sign-ins
./setup-mac.sh --dry-run  # show what it would do, change nothing
```

It checks Node, git, gh, AWS CLI and Claude CLI (offers `brew install` for missing ones), installs dependencies, clones the kiosk repos you pick, writes `backend/.env` (your Jira token is typed hidden, file mode 600, never printed), builds the frontend, and can install launch agents so the app starts at login. You still sign in to `gh`, AWS and `claude` yourself. It is safe to run again: it keeps what exists. The manual steps below are the same thing written out.

## 0. What you need first

| Need | Why | Check |
|---|---|---|
| macOS with Terminal | the app uses Mac paths and `launchd` | |
| Node.js 20 or newer (the dev machine runs 24) | backend and frontend | `node -v` |
| Git and GitHub access to `smagar-tillster/my-jira-tracker` | get the code | `git --version` |
| GitHub CLI (`gh`), signed in | PR list, releases, PR data | `gh auth status` |
| AWS CLI with read access to bucket `bk-kiosk-deploy` | S3 Changes tab | `aws sts get-caller-identity` |
| Claude Code CLI (`claude`), signed in | AI summaries and PR reviews | `claude --version`, then `/login` once |
| A Jira API token for your own account | all Jira data | create at id.atlassian.com → Security → API tokens |
| The kiosk repos cloned under `~/Documents/git/kiosk` | Repo updates, PR data, build tags | step 4 |
| OneDrive signed in (optional) | shared report folders and the database folder | step 3 |

Install the tools with Homebrew if missing:

```bash
brew install node gh awscli git
```

Install Claude Code from its official page, then run `claude` once and `/login`.

## 1. Get the code

```bash
mkdir -p ~/Documents/git/projects
cd ~/Documents/git/projects
git clone https://github.com/smagar-tillster/my-jira-tracker.git
cd my-jira-tracker
```

Use `master`, or the branch of the PR you want. The path above matters: several scripts default to `~/Documents/git/projects/my-jira-tracker`. If you clone somewhere else, set `MYTRACKER_DIR` to that path in step 5.

## 2. Install dependencies

```bash
cd backend && npm install && cd ../frontend && npm install && cd ..
```

If `better-sqlite3` fails to build, install Xcode command line tools (`xcode-select --install`) and run it again.

## 3. Decide where the data lives

The app keeps its data in one SQLite file (`tracker.db`) in a folder called `DATA_DIR`.

- **Fresh start (simplest):** leave `DATA_DIR` unset. The database is created in `backend/data/` and starts empty. Tags, My Day, tenant pages, trend history and saved AI answers are not carried over.
- **Keep your existing data:** copy the dev machine's `tracker.db` folder to the new Mac. Quit the app on the old Mac first. The three files `tracker.db`, `tracker.db-wal` and `tracker.db-shm` belong together.
  - On the old Mac the live database is in the OneDrive folder `~/Library/CloudStorage/OneDrive-TillsterInc/databases/MyTracker/data`.
  - **Never run the app on two Macs against the same OneDrive database at the same time.** SQLite is not safe on a synced folder with two writers, and OneDrive has already caused one "disk I/O error". Use one machine at a time, or give each machine its own copy.

## 4. Clone the kiosk repos

The Changes and PR features read local clones. Clone the ones you use under one folder:

```bash
mkdir -p ~/Documents/git/kiosk && cd ~/Documents/git/kiosk
gh repo clone tillster/kiosk-ui
gh repo clone tillster/kiosk-web-service
gh repo clone tillster/kiosk-menu-service
gh repo clone tillster/kiosk-device-service
gh repo clone tillster/rbi-loyalty-client
gh repo clone tillster/kiosk-avolta-loyalty-client
gh repo clone tillster/kiosk-loyalty-api
gh repo clone tillster/rbe-loyalty-client
gh repo clone tillster/kiosk-pos-integration
```

These nine are the ones the PR report tracks (list in `backend/delivery/config.json`). "Repo updates" looks at every folder under `~/Documents/git/kiosk` that is a git repo, so clone any others you want covered. A different folder: set `KIOSK_REPOS_DIR` (and `KIOSK_ROOT` for the PR scripts).

## 5. Create `backend/.env`

Create the file `backend/.env` (it is git-ignored; type the values yourself):

```bash
JIRA_HOST=https://tillster.atlassian.net
JIRA_EMAIL=<your Tillster email>
JIRA_API_TOKEN=<your own Jira API token>
JIRA_FILTER_ID_SPRINT=<filter id for the Tasks tab>
JIRA_FILTER_ID_ME=<filter id for the Me view>
PORT=3050
# Optional, only if you want data somewhere else:
# DATA_DIR=/path/to/folder/with/tracker.db
# NGK_DATA_DIR=/path/for/delivery/caches
# MYTRACKER_DIR=/path/to/my-jira-tracker
# NGK_STATUS_DIR=/path/where/status/reports/are/written
# S3_PROFILE=<aws profile name>        (only if not using the default profile)
# S3_MIRROR_DIR=/path/for/the/s3/copy  (default ~/Documents/git/data/bk-kiosk-deploy)
# KIOSK_REPOS_DIR=/path/to/kiosk/repos (default ~/Documents/git/kiosk)
# REPORTS_DIR_NEWRELIC / REPORTS_DIR_MYTESTER / REPORTS_DIR_DEFECTS
```

Get the filter IDs from your Jira filters (the number in the filter's URL). Never paste the token into chat or commit it. `frontend/.env` is optional: the page finds the backend on port 3050 of the same host by itself.

**Important:** `backend/delivery/lib/execreport.mjs` has a default report folder with the original user's name in it. On another account, set `NGK_STATUS_DIR` or the status report will try to write there.

## 6. Sign in to the CLIs

```bash
gh auth login
aws sts get-caller-identity
claude
```

- `gh`: follow the prompts (GitHub.com, HTTPS, browser).
- `aws`: the tracker only needs read access to `s3://bk-kiosk-deploy`. If your login is temporary, renew it before using the S3 Changes Refresh. The app shows "AWS login problem" when it has expired. Ask your SRE team for the SSO details (`aws configure sso`) if you have none.
- `claude`: say yes to trusting the folder, then type `/login`.

## 7. Build and start

Backend:

```bash
cd ~/Documents/git/projects/my-jira-tracker/backend
npm start
```

You should see "Jira Tracker Backend running on http://localhost:3050". Leave it running.

Frontend, in a second Terminal tab:

```bash
cd ~/Documents/git/projects/my-jira-tracker/frontend
npm run build
npx serve -s dist -l 3051
```

Open http://localhost:3051. For development with live reload use `npm run dev` in `frontend` instead (also port 3051). After pulling new code, run `npm run build` again for the served version.

Quick check that the backend is healthy:

```bash
curl -s http://localhost:3050/api/health
```

## 8. First-time actions in the app

1. **Tasks / Me:** should load from Jira. If empty, check the filter IDs and token.
2. **Release & PRs → Run latest report:** builds the release and PR data (reads Jira and GitHub; a few minutes). The app also runs it by itself every day at 8:00 AM Pacific while it is running.
3. **Release & PRs → S3 Changes → Refresh:** first run copies the bucket to `~/Documents/git/data/bk-kiosk-deploy` (about 360 MB, several minutes) and stores a starting point. Changes appear from the second Refresh.
4. **Release & PRs → PRs → Repo updates → Fetch latest builds:** updates the repos' tags. Then "Write AI summary" if you want it.
5. **Reports → Ticket trend:** press Refresh once to read Jira.

## 9. Keep it running (optional)

Plain `npm start` stops when you close the Terminal or restart. Options:

- **Quick:** `npm run dev` in `backend` restarts the server when files change (`node --watch`).
- **Always on:** run the backend under `launchd` or a process manager of your choice. The repository has no backend launch agent yet. It does have `backend/delivery/launchd/com.tillster.ngk-status-report.plist` (the Friday status report), which has the original user's home path inside; edit the paths before loading it with `launchctl load`.

To restart by hand: `kill $(lsof -ti :3050)`, then start it again (a supervisor, if you have one, restarts it for you).

## 10. Things that are tied to the original Mac

| Item | What to do on the new Mac |
|---|---|
| `~/Documents/my-rag` checkout | Used by PR reviews and defect patterns. Clone it there, or the review pieces that read it are skipped. |
| `skills/` and `~/.claude` skills and scheduled tasks (PR review drafts, status report) | These live in Claude's own settings, not in the app. Copy the `skills/` folder you need or recreate the scheduled tasks. |
| OneDrive report folders | Install and sign in to OneDrive, or point `REPORTS_DIR_*` and `NGK_STATUS_DIR` at local folders. |
| Docker or Windows service (see `RUN.md`) | An older way to run it. `RUN.md` describes Windows services; this guide is the Mac path. |

## 11. If something fails

| Symptom | Likely cause and fix |
|---|---|
| Page loads but every list is empty or errors | Backend not running or wrong port: run `curl -s http://localhost:3050/api/health`. |
| Jira errors / 401 | Wrong `JIRA_EMAIL` or `JIRA_API_TOKEN`; create a new token and update `backend/.env`, then restart. |
| "AWS login problem" in S3 Changes | Credentials expired. Renew them, check `aws sts get-caller-identity`, press Refresh. |
| "The Claude CLI login has expired" | Run `claude`, then `/login`. |
| "disk I/O error" | The database is on a synced folder (OneDrive). Close other copies of the app, or move `DATA_DIR` to a local folder. |
| Repo updates shows no builds | Clone the repos (step 4) and press "Fetch latest builds". |
| `better-sqlite3` install error | `xcode-select --install`, then `npm install` again; check `node -v` is 20 or newer. |
