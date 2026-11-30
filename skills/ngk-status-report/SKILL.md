---
name: ngk-status-report
description: Build the NGK weekly status report, or the sprint report on a sprint-end Friday, with one layout (completed work, top 5, top tenants, releases by type, defects, status, scope added, clean-up, important tickets not done, by-tenant table). Triggers on "/ngk-status-report", "weekly report", "weekly status", "sprint report", "status report for W48", "report for sprint 230".
---

# NGK Status Report

One executive report in two modes: the weekly report on a normal Friday, the sprint report on a sprint-end Friday. Rules only, no AI rewriting. Scripts are in `~/Documents/git/projects/my-jira-tracker/backend/delivery` (`scripts/report.mjs`, `lib/execreport.mjs`). It needs the user's Jira login, so run node commands in the user's terminal. Read-only for Jira and GitHub.

## Inputs

- **mode** (optional): `auto` (default), `weekly` or `sprint`.
- **week** (optional): e.g. `2026-W48`. **sprint** (optional): e.g. `230`.

## Steps

1. `node scripts/report.mjs which` shows which mode auto would pick. A sprint report runs when it is a sprint-report Friday or the active sprint ends within 2 days.
2. `node scripts/report.mjs build [--mode ..] [--week W | --sprint N]` reads Jira and the release ledger, saves json + md, and prints the report.
3. Show the report. Lead with a 3-line headline: completed, red important tickets, and anything printed as "unavailable".
4. Ask what to change. Edits to the layout or rules go in `lib/execreport.mjs`; show a draft in chat first.
5. `report.mjs show | list`, and `narrative <id> --file` if the user wants polished wording.

## Output

- Saved to `/Users/smagar/Library/CloudStorage/OneDrive-TillsterInc/databases/reports/weekly-sprint` (override with `NGK_STATUS_DIR` or config.json `statusDir`) as `2026-Www.md/.json` or `sprint-N.md/.json`. The folder is shared.
- The Friday 3 PM Claude scheduled task `ngk-friday-reports` runs this in auto mode.

## Notes

- Ready for QA or later is done; waiting/blocked is shown apart, not as "not done".
- Release type comes from the release ticket's Component field (Software / Config / Content / Other; override in config.json `releaseTypes`).
- Top 5 uses hours booked, else the size of the ask. "Quiet 60+ days" uses Jira Updated, which bulk edits reset.
- Never rank or evaluate named people. Ticket keys in tables are Jira links.
