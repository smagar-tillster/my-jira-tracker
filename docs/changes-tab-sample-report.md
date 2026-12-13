# Changes tab: sample report (design preview, nothing implemented)

Real data is used where I have it. **Local repo clones are stale** (kiosk-ui last fetched Dec 9, the others in Aug/Sep) and **the S3 mirror was last synced Nov 30**, so this is not "yesterday". Lines marked *(format only)* are invented to show the layout, because the mirror keeps no history to diff yet.

Filters (same look as Released): search box, date range (default: yesterday), Env chips `UAT` `PROD`, Tenant, Repo, Category.

---

## 1. Repo changes, by build (tags)

### kiosk-ui — `v1.298.0-21` · Dec 9, 15:57 PT · 46 commits, 25 files (+1,438 / −68)
Since `v1.298.0-20`.

| Tenant | Ticket | Change |
|---|---|---|
| BK-NC | NGK-106167 | Fixed back button overlap on drinks screen when an item is in the cart |
| PLK-US | NGK-106399 | Fixed missing price range in Customize Flavor and Chicken step |
| AVOL-US | NGK-92939 | Slide-up languages restyle, pubSubLite listener deregistration check, button type fix |
| TH-ES | NGK-103034 | Toast redesign |
| JM-UK | NGK-106330 | Promo code button collapsing when all recommended items are added |

Associated releases: *(from the release ledger, by ticket, e.g. NGK-106399 → its release ticket and date)*

### kiosk-menu-service — `26.158` · Sep 30 · 1 change since `26.157`
- NGK-100808: Add description translation with unique name
- (release plugin commits hidden)

Builds with no real change (release-plugin commits only) are collapsed into one line.

---

## 2. S3 changes (UAT and PROD only)

Source: bucket `bk-kiosk-deploy`, synced first. A failed sync, for example an expired login, shows a red banner and the report shows the last good copy.

### Nov 30 (latest in the mirror) — 20+ tenants touched

▾ **BK-US** · PROD · 8 files
- ▸ Software: `deploy.json` *(format only: KIOSK 1.0 → 1.1)*
- ▸ Menu: `menu/menu_item.csv`, `menu_item_attribute.csv`, `occ_menu_meta.json`, `occ_menumeta_dump.sql`, `menu/BRINK/menu.properties`, `skumap.xml`, `attract-loop.properties`
- ▸ Assets: `media/layout/config.json`
- ▸ Content: `docs/translations/en-us.json`, `es-us.json`
- ▸ Promos: `promos/products-availability.json`
- ▸ Loyalty: `loyalty/rbi-loyalty-id-mapping.json`

▾ **PLK-US** · UAT · 5 files — Content: translations (en-us, es-us) · Menu: MICROS-SIMPHONY-STS2 and NCR `menu.properties`, `skumap.xml`

▾ **PLK-CR** · PROD · 4 files — Content: translations (en-us, es-es) · Menu: NCR `menu.properties`, `skumap.xml`

▾ **TH-ES** · kiosk-configuration · PROD — Config: `tenant-config.json` changed *(sizes only, values never shown, no credentials)*

Other tenants that day: BK-Germany UAT 9, BK-PF 4+4, KFC-GT 1+2, BK-Spain 2+2, BK-KW 1+1, PC-SV UAT 1, KFC-MX PROD 1, BK-PT PROD 1, PLK-ES PROD 1.

Software changes come from the `deploy.json` module diff (module, old → new version). Config and menu files show that they changed, with size.

---

## 3. By tenant view (toggle)
Same data pivoted: tenant → env → category, with the kiosk-ui tickets that name that tenant and their releases underneath.

---

## What I need from you
1. **Run the sync** (I can't run `aws s3`; the app's Refresh button does the same later):
   ```
   aws s3 sync s3://bk-kiosk-deploy /Users/smagar/Documents/git/data/bk-kiosk-deploy --only-show-errors --exclude "*" --include "*.json" --include "*.csv" --include "*.xml" --include "*.properties" --include "*.sql" --exclude "*credential*" --exclude "*secret*"
   ```
   Whole-bucket listing was slow last time. The app already syncs per tenant prefix, which is what the button will use.
2. Repo list: which repos count (all under `~/Documents/git/kiosk`?), and may Refresh run `git fetch --tags` on them?
3. Data gaps: "yesterday" needs history. The mirror holds only the current state, so changes before the first scan can't be shown. S3 file times give the date a file changed, but the old `deploy.json` versions come only from my snapshots. Is that acceptable?
4. 10 AM schedule: launchd job (Mac must be on) or a Claude scheduled task?
