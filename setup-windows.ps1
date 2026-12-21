# My Tracker: interactive setup for Windows. Run it from the cloned repo, in PowerShell:  .\setup-windows.ps1
#   .\setup-windows.ps1 -DryRun   shows what it would do and changes nothing (still asks the questions)
#   .\setup-windows.ps1 -Check    only checks the tools and sign-ins
# Secrets (the Jira token) are typed hidden, written only to backend\.env (readable by you only), and never printed.
# Not tested on a real Windows machine yet: if a step fails, the message says which; the guide has the manual steps.
param([switch]$DryRun, [switch]$Check)
$ErrorActionPreference = 'Continue'

$Repo = Split-Path -Parent $MyInvocation.MyCommand.Path
function Say($t)  { Write-Host ""; Write-Host $t -ForegroundColor White }
function Ok($t)   { Write-Host "  [ok] $t" -ForegroundColor Green }
function Warn($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow }
function Bad($t)  { Write-Host "  [x]  $t" -ForegroundColor Red }
function Have($n) { return [bool](Get-Command $n -ErrorAction SilentlyContinue) }
function Do($desc, [scriptblock]$b) { if ($DryRun) { Write-Host "  [dry-run] $desc" } else { & $b } }
function Ask($q, $d = '') { $p = if ($d) { "  $q [$d]: " } else { "  $q`: " }; $a = Read-Host $p.TrimEnd(); if ([string]::IsNullOrWhiteSpace($a)) { return $d } else { return $a } }
function YesNo($q, $d = $true) { $hint = if ($d) { 'Y/n' } else { 'y/N' }; $a = Read-Host "  $q [$hint]"; if ([string]::IsNullOrWhiteSpace($a)) { return $d }; return $a -match '^(y|yes)$' }

if (-not (Test-Path "$Repo\backend\package.json")) { Bad "Run this from the my-jira-tracker folder."; exit 1 }
if ($DryRun) { Warn "Dry run: nothing will be changed." }

# ------------------------------------------------------------------ 1. tools
Say "1. Tools"
$missing = @(); $nodeOk = $false
if (Have node) {
  $major = [int]((node -v) -replace '^v(\d+).*', '$1')
  if ($major -ge 20) { Ok "Node $(node -v)"; $nodeOk = $true } else { Bad "Node $(node -v) is too old (need 20 or newer)"; $missing += 'OpenJS.NodeJS.LTS' }
} else { Bad "Node.js not found"; $missing += 'OpenJS.NodeJS.LTS' }
if (Have git) { Ok "git" } else { Bad "git not found"; $missing += 'Git.Git' }
if (Have gh)  { Ok "GitHub CLI (gh)" } else { Bad "GitHub CLI not found"; $missing += 'GitHub.cli' }
if (Have aws) { Ok "AWS CLI" } else { Bad "AWS CLI not found"; $missing += 'Amazon.AWSCLI' }
if (Have claude) { Ok "Claude Code CLI" } else { Warn "Claude Code CLI not found (needed only for AI summaries and PR reviews)." }

if ($missing.Count -gt 0) {
  if (Have winget) {
    if (-not $Check -and (YesNo "Install $($missing -join ', ') with winget now?")) {
      foreach ($id in $missing) { Do "winget install $id" { winget install --id $id -e --accept-package-agreements --accept-source-agreements } }
      Warn "Close and reopen PowerShell after installing, then run this script again so the new tools are found."
    } else { Warn "Install later with: winget install <id> (for $($missing -join ', '))" }
  } else { Warn "winget not found. Install the missing tools by hand ($($missing -join ', ')), then run this again." }
}

# ------------------------------------------------------------------ 2. sign-ins
Say "2. Sign-ins"
if (Have gh) {
  gh auth status *> $null
  if ($LASTEXITCODE -eq 0) { Ok "gh is signed in" } else { Warn "gh is not signed in"; if (-not $Check -and (YesNo "Sign in to GitHub now?")) { Do "gh auth login" { gh auth login } } }
}
if (Have aws) {
  aws sts get-caller-identity *> $null
  if ($LASTEXITCODE -eq 0) { Ok "AWS credentials work" } else { Warn "AWS credentials are missing or expired. The S3 Changes tab needs read access to s3://bk-kiosk-deploy. Renew them, then check: aws sts get-caller-identity" }
}
if (Have claude) { Warn "Claude CLI: run 'claude' once and type /login if you have not (AI summaries need it)." }
if ($Check) { Say "Check done."; exit 0 }

# ------------------------------------------------------------------ 3. dependencies
Say "3. Install dependencies"
if ($nodeOk) {
  Do "npm install (backend)"  { Push-Location "$Repo\backend";  npm install; if ($LASTEXITCODE -ne 0) { Bad "backend npm install failed" };  Pop-Location }
  Do "npm install (frontend)" { Push-Location "$Repo\frontend"; npm install; if ($LASTEXITCODE -ne 0) { Bad "frontend npm install failed" }; Pop-Location }
} else { Warn "Skipped: install Node 20+ first, then run this script again." }

# ------------------------------------------------------------------ 4. kiosk repos
Say "4. Kiosk repositories"
$kiosk = Ask "Folder for the kiosk repos" (Join-Path $HOME 'Documents\git\kiosk')
Do "create $kiosk" { New-Item -ItemType Directory -Force -Path $kiosk | Out-Null }
$cfg = Get-Content "$Repo\backend\delivery\config.json" -Raw | ConvertFrom-Json
$defaultRepos = @($cfg.repos)
Write-Host "  The PR report tracks: $($defaultRepos -join ', ')"
$clone = @()
if (YesNo "Clone those repos (existing ones are kept)?") { $clone += $defaultRepos }
$extra = Ask "Other repo names to clone too (comma separated, blank for none)" ''
if ($extra) { $clone += ($extra -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }
foreach ($r in $clone) {
  if (Test-Path "$kiosk\$r\.git") { Ok "$r already there"; continue }
  gh auth status *> $null
  if ((Have gh) -and $LASTEXITCODE -eq 0) { Do "gh repo clone tillster/$r" { Push-Location $kiosk; gh repo clone "tillster/$r"; if ($LASTEXITCODE -eq 0) { Ok "cloned $r" } else { Bad "could not clone tillster/$r (name or access?)" }; Pop-Location } }
  else { Warn "gh is not signed in; skipped $r" }
}

# ------------------------------------------------------------------ 5. data and config
Say "5. Data and settings"
# Two database files: your own data (small, synced through OneDrive when it is there) and a local cache that a Refresh rebuilds.
$od = $null
foreach ($root in @($env:OneDriveCommercial, $env:OneDrive, (Join-Path $HOME 'OneDrive - Tillster Inc'))) { if ($root -and (Test-Path "$root\databases\MyTracker")) { $od = "$root\databases\MyTracker"; break } }
$stateDefault = if ($od) { "$od\state" } else { Join-Path $HOME 'Documents\git\data\MyTracker' }
$dataDir  = Ask "Folder for the local cache database" (Join-Path $HOME 'Documents\git\data\MyTracker')
$stateDir = Ask "Folder for your own data (state file; use a OneDrive folder to keep it between machines)" $stateDefault
Do "create database folders" { New-Item -ItemType Directory -Force -Path $dataDir, $stateDir | Out-Null }
if (Test-Path "$stateDir\tracker-state.db") { Ok "found your state file there and will use it" }
elseif (Test-Path "$dataDir\tracker.db") { Ok "found an older tracker.db there; the backend copies your data into the state file on first start (the old file is not changed)" }
elseif ($od -and (Test-Path "$od\backup\tracker-backup.db") -and (YesNo "Found an older database backup in OneDrive. Use it to restore your data?")) {
  Do "copy the backup to $dataDir\tracker.db" { Copy-Item "$od\backup\tracker-backup.db" "$dataDir\tracker.db" }; Ok "copied it; the backend moves your data into the state file on first start"
} else { Ok "no earlier data found: starting empty (Refresh fills the cache)" }

$envFile = "$Repo\backend\.env"
$writeEnv = $true
if (Test-Path $envFile) { Warn "backend\.env already exists."; if (YesNo "Keep it as it is?") { $writeEnv = $false } }
$port = '3050'
if ($writeEnv) {
  Write-Host "  Jira settings. The token is typed hidden and is not shown again."
  $jHost  = Ask "Jira URL" "https://tillster.atlassian.net"
  $jEmail = Ask "Your Jira email" ''
  $sec = Read-Host "  Jira API token (create at https://id.atlassian.com/manage-profile/security/api-tokens)" -AsSecureString
  $fSprint = Ask "Jira filter ID for the Tasks tab (the number in the filter URL)" ''
  $fMe     = Ask "Jira filter ID for the Me view" ''
  $port    = Ask "Backend port" "3050"
  $status  = Ask "Folder for status reports (blank = the app default)" ''
  $s3p     = Ask "AWS profile for S3 (blank = default profile)" ''
  if ($DryRun) { Write-Host "  [dry-run] would write backend\.env (readable by you only) with the Jira settings, PORT, DATA_DIR and STATE_DIR" }
  else {
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
      $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
      $lines = @("JIRA_HOST=$jHost", "JIRA_EMAIL=$jEmail", "JIRA_API_TOKEN=$token", "JIRA_FILTER_ID_SPRINT=$fSprint", "JIRA_FILTER_ID_ME=$fMe", "PORT=$port", "DATA_DIR=$dataDir", "STATE_DIR=$stateDir")
      if ($status) { $lines += "NGK_STATUS_DIR=$status" }
      if ($s3p) { $lines += "S3_PROFILE=$s3p" }
      if ($kiosk -ne (Join-Path $HOME 'Documents\git\kiosk')) { $lines += "KIOSK_REPOS_DIR=$kiosk"; $lines += "KIOSK_ROOT=$kiosk" }
      Set-Content -Path $envFile -Value $lines -Encoding ASCII
    } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr); $token = $null }
    icacls $envFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" *> $null
    Ok "wrote backend\.env (readable by you only)"
  }
} else {
  $m = Select-String -Path $envFile -Pattern '^PORT=(.+)$' | Select-Object -First 1
  if ($m) { $port = $m.Matches[0].Groups[1].Value }
}

# ------------------------------------------------------------------ 6. build
Say "6. Build the frontend"
if ($nodeOk) { Do "npm run build" { Push-Location "$Repo\frontend"; npm run build; if ($LASTEXITCODE -eq 0) { Ok "built" } else { Bad "frontend build failed" }; Pop-Location } }

# ------------------------------------------------------------------ 7. run
Say "7. Run it"
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
$logs = Join-Path $HOME 'AppData\Local\MyTracker\logs'
if (Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue) { Warn "Port $port is already in use. Stop that program first (or choose another port in backend\.env)." }
if ($node -and (YesNo "Start My Tracker automatically at sign-in (Task Scheduler: backend on $port, page on 3051)?")) {
  Do "create $logs" { New-Item -ItemType Directory -Force -Path $logs | Out-Null }
  function Register-Task($name, $dir, $argLine, $log) {
    $cmd = "Set-Location '$dir'; & '$node' $argLine *>> '$log'"
    $action  = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -Command `"$cmd`""
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    $set     = New-ScheduledTaskSettingsSet -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
    Do "register task $name" {
      Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
      Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $set -Description 'My Tracker' | Out-Null
      Start-ScheduledTask -TaskName $name
      Ok "started $name"
    }
  }
  Register-Task 'MyTracker-backend'  "$Repo\backend"  'src/index.js' "$logs\backend.log"
  Register-Task 'MyTracker-frontend' "$Repo\frontend" 'node_modules/serve/build/main.js -s dist -l 3051' "$logs\frontend.log"
  Write-Host "  Logs: $logs   Stop with: Stop-ScheduledTask MyTracker-backend (and MyTracker-frontend)"
} else {
  Write-Host "  Start by hand, in two PowerShell windows:"
  Write-Host "    cd `"$Repo\backend`"; npm start"
  Write-Host "    cd `"$Repo\frontend`"; npx serve -s dist -l 3051"
}

if (-not $DryRun) {
  Start-Sleep -Seconds 4
  try { $r = Invoke-WebRequest -UseBasicParsing "http://localhost:$port/api/health" -TimeoutSec 5; if ($r.StatusCode -eq 200) { Ok "backend answers on port $port" } }
  catch { Warn "backend not answering yet; check the log in $logs" }
}

Say "Done"
@"
  Open http://localhost:3051, then in the app:
    1. Release & PRs > Run latest report         (reads Jira and GitHub)
    2. Release & PRs > S3 Changes > Refresh      (first run copies the bucket, about 360 MB; needs valid AWS credentials)
    3. Release & PRs > PRs > Repo updates > Fetch latest builds
  Re-run this script any time; it keeps what already exists.
  Not on Windows: the weekly report launchd job and Start work (they use macOS and the Claude desktop app's Mac folders).
  Full guide: docs/SETUP-NEW-MACHINE.md
"@ | Write-Host
