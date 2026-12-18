# BVO — RESOLVED ITEMS (archive)

> Closed work, with the evidence that closed it. Split out of OPEN_ITEMS.md
> on 2026-12-09 so that file holds only what is actually outstanding.
>
> NOTHING WAS DELETED. If an item here turns out not to be closed after all,
> move it back — do not re-investigate from scratch, the findings are below.

Original item numbers preserved.

---

### 4. Rate limiter — ✅ DONE 2026-09-28

> **Applied: `windowMs 5 min, max 150`, and `/sitemap.xml` exempted.**
>
> Done ahead of cutover rather than on the day, because the change is
> **not a relaxation**:
>
> ```
> before   67 req/min sustained, up to 15 minutes locked out
> after    30 req/min sustained, at most  5 minutes locked out
> ```
>
> Tighter on throughput, three times gentler on the lockout. There was no
> exposure in applying it early.
>
> Auth limiters untouched — customer 10/15min, admin login 5/15min.
> Gated by `gates/gate_rate_limiter.js`, 9/9 mutations caught, including
> "sitemap route path changed", which would have made the exemption
> silently never match.
>
> **NOT done, deliberately:** verified-Googlebot bypass by reverse DNS.
> Only worth it if Search Console shows real crawl errors after launch.
>
> The original reasoning is kept below.

*Logged 2026-09-12 · deliberate pre-launch posture, do not "fix" early*

Currently `windowMs 15 min, max 1000`, with `/css`, `/js`, `/images`,
`/docs/uploads`, `favicon.ico` and `/robots.txt` exempt (commit `2ea972c`).
The tight setting was chosen deliberately out of caution while the site is
not live. **Leave it alone until www.BathroomVanitiesOutlet.com moves off
Shopify to the Hostinger instance.**

At cutover, the reasoning to apply:

**This is a scraping control, not DDoS protection.** A request reaching
`express-rate-limit` has already cost a TCP connection, a TLS handshake and
event-loop time. Volumetric defence belongs at the edge. Against scraping the
number buys little either way — 5,311 URLs takes 6.6 hours at 200/15min and
80 minutes at 1,000, and anyone serious rotates IPs past both.

**The lockout shape matters more than the ceiling.** The penalty is the
remainder of the window, measured at `Retry-After: 641` — eleven minutes on
every route including the homepage. Sustained 429s are read by Google as a
failing server and crawl rate drops, which is the real risk to a site whose
rankings are being migrated.

Suggested at cutover:

```
windowMs  5 min,  max 150     same order of protection, 5-min worst case
```

Plus **exempt `/sitemap.xml`** — currently counted, and a 429 there breaks
URL discovery for the whole site. One cheap file.

Optional, only if Search Console shows crawl errors after launch: bypass
*verified* Googlebot via reverse DNS, which cannot be spoofed the way a
user-agent can. Real work; not worth it speculatively.

**Do not touch the auth limiters** — customer 10/15min, admin login 5/15min.
Those guard credentials and are the ones doing real security work.

---


### 6a. Original analysis — reference only
*Logged 2026-09-13 · **re-measured 2026-09-23** · full detail in `docs/briefs/HOTLINKED_IMAGES_HANDOFF.md`*

> **STATUS 2026-09-23 — the original 14 are largely closed, and the problem
> has recurred.** Category cards, hero and supporting imagery are now on the
> Bunny pull zone `images.bathroomvanitiesoutlet.com`. All eight gstatic cache
> keys are gone, as are lampsplus and bathvanityexperts.
>
> ### RE-MEASURED FROM THE DATABASE, 2026-09-28 — it is ELEVEN, not four
>
> The homepage DOM shows only what the homepage renders. Querying the
> curated fields directly:
>
> | where | count | detail |
> |---|---|---|
> | `pages.og_image` | **10** | inspiration-guide cards + their JSON-LD `image` |
> | `model_groups.custom_image` | 1 | Brittany tile |
> | `categories.image_url` | **0** | the ten gstatic ones are genuinely closed |
> | `product_images.url` | **0** | all ~57k rows clean — `cdnUrl.js` is working |
>
> Hosts: usbathstore ×2, jamesmartinvanities ×3, bathgems, ak1.ostkcdn,
> cdn.shopify, keetchen, i5.walmartimages.
>
> **Owner, 2026-09-28: these are all James Martin product images that
> happen to be hosted on other retailers' sites — not third-party
> photography.** So it is a fragility and dependency problem, not a
> rights problem. Fix by matching to the same image in our own catalogue
> where the filename identifies it (Brittany 36 Smokey Celadon,
> Breckenridge 36 Light Natural Oak, Allamari 48 Sable are all
> identifiable), and uploading the rest to Bunny.
>
> ### WHY THE EXISTING CONTROLS DID NOT CATCH THESE
>
> Both controls work. Neither can see this case:
>
> - `views/partials/admin/hotlink-warn.ejs` (global, via
>   `layouts/admin.ejs:418`) fires when someone TYPES a foreign URL into
>   an admin form. These were never typed.
> - `cdnUrl.js` rewrites vendor hosts on product import. These are not
>   product images.
>
> The ten arrived with the inspiration-page content build, straight into
> the database. **A gate cannot catch it either** — gates run with no
> database credentials, and the URLs are in no committed `.sql` file.
>
> So the gap is filled by `scripts/auditImageHosts.js` (2026-09-28):
> reads the database, classifies every image URL against the ONE owned-host
> list in `cdnUrl.js`, exits non-zero if any are foreign. **Run it before
> cutover and after any bulk content import.**
>
> ### RESOLVED 2026-09-28 — `migrations/2026-09-28_repoint_hotlinked_images_RUNME.sql`
>
> Ten of the eleven repointed at products in our own catalogue, resolved
> **by SKU rather than by pasting a Bunny URL** — imports legitimately
> replace product photography, so a hard-coded URL would rot back into a
> stale link, which is the same failure being fixed.
>
> | target | product | same model as the original? |
> |---|---|---|
> | farmhouse | `330-V36-LNO-3EJP` Breckenridge 36″ LNO w/ Eternal Jasmine Pearl | exact, including the top |
> | floating | `D640-V48-SBL` Allamari 48″ Sable | yes |
> | 60-inch | `545-V60D-LNO-1WZ` Laurent 60″ Double LNO | yes |
> | buying-guide | `D225-V72-SSO` Solene 72″ Double Seaside Oak | yes |
> | modern | `983-V36-AGR-RG` Columbia 36″ Ash Gray, Radiant Gold | yes |
> | white | `E645-V60S-GW` Athens 60″ Glossy White | yes |
> | double-sink | `670-V60D-M-WLT` Amberly 60″ Double, Mid-Century Walnut | same model, different finish |
> | master | De Soto 82″ if stocked, else `E444-V72-GW-3EJP` Addison 72″ | self-resolving |
> | small | `E444-V30-GW-3EJP` Addison 30″ Glossy White | **SUBSTITUTED — see below** |
> | Brittany tile | `650-V36-SC` Brittany 36″ Smokey Celadon | exact |
>
> **The one substitution.** `small-bathroom-vanity-ideas` pointed at
> ak1.ostkcdn "Boston 31 1/2 Rectangular", which resolves EXACTLY to our
> `055BK16BNK31.5WG2` — *"Two Boston 15.25″ Wall Brackets w/ 31.5″ glass
> shelf"*. Perfect match, wrong content: a shelf bracket is a poor hero
> for a guide about small vanities.
>
> **One left.** `how-to-choose-a-bathroom-vanity` uses a James Martin
> 2026 **collections banner**, not a product, so there is nothing to
> point at. Owner uploading it to Bunny. `scripts/auditImageHosts.js`
> reports exactly that one until the URL is set — which is the check
> working, not a failure.
>
> **Two probe errors of mine on the way, both self-inflicted:** a
> `LIMIT 8` hid the Amberly 60″ rows so I reported it unstocked when it
> is stocked, and a size filter of 72/84/94 never looked for De Soto 82
> at all. The migration resolves De Soto dynamically rather than relying
> on either answer.
>
> The 2026-09-23 homepage measurement is kept below for history.

> Measured on the live homepage DOM — four hosts still not ours:
>
> | host | what | on the original list? |
> |---|---|---|
> | `jamesmartinvanities.com` | Brittany model tile | yes, never closed |
> | `ak1.ostkcdn.com` | Overstock product shot | **no — new** |
> | `bathgems.com` | Allamari vanity | **no — new** |
> | `usbathstore.com` | Breckenridge vanity | **no — new** |
>
> Three appeared *while the list was being worked through*. That is the
> argument for the control raised at the bottom of this item and never
> approved — an admin warning when an image URL points outside our own hosts,
> at the point of entry. Four fixed, three new, one never closed, in ten days.
>
> Separately and larger: every Huntington Brass faucet hotlinks
> `huntingtonbrass.com` by design (`importHuntingtonBrass.js:32`, marked
> "temporary"). Not counted above — HB products do not appear on the homepage.
>
> **The detail below is the 2026-09-13 snapshot, kept for reference.**


Fourteen images on the site are served from hosts we do not control. **All of
them are hand-entered curation. The product catalogue itself is clean** — 56,811
`product_images` rows come from `images.salsify.com`, which ships with the JM
feed, and 341 from your own Cloudinary account. Nothing below is feed data, so
nothing below gets repaired by a re-import.

**Replace all fourteen before the domain moves.** Every one is editable through
the admin UI. No code, no migration.

**Category cards — 10** · `/admin/categories` → edit → image field

| Category | Slug | Host |
|---|---|---|
| Bathroom Vanities- All Products | `bathroom-vanities` | gstatic |
| Bathroom Vanities With Tops | `bathroom-vanities-with-tops` | gstatic |
| Bathroom Vanity Cabinets - Cabinet Only | `bathroom-vanity-cabinets` | gstatic |
| Bathroom Vanity Tops - Top Only | `bathroom-vanity-tops` | gstatic |
| Bathroom Mirrors | `bathroom-mirrors` | gstatic |
| Faucets | `faucets` | gstatic |
| Storage | `storage` | gstatic |
| Vanity Models | `vanity-models` | gstatic |
| Lighting | `lighting` | image.lampsplus.com |
| Samples | `samples` | www.bathvanityexperts.com |

**Model tile — 1** · `/admin/models` · Brittany / James Martin Vanities ·
`jamesmartinvanities.com/cdn/shop/...`

**Product — 1** · `/admin/products` · Huntington Brass Sevaun Widespread
(`huntington-brass-sevaun-widespread`) · `plumbtile.com/cdn/shop/...`

**Hero — 2** · Theme Editor · `hero.mobile_image_url` and
`hero_mobile.image_url`, both gstatic. These live in `theme_settings.json`, not
a table, so the SQL below will not show them.

**Two different problems, same list.**

The eight `encrypted-tbn0.gstatic.com` URLs are Google Images *cache keys*, not
addresses. They rotate and expire on Google's schedule. When they go you get
blank images on the homepage's main category row with nothing in a log to
explain it.

The other four are someone else's product photography served from their
bandwidth — `lampsplus.com`, `bathvanityexperts.com`, `plumbtile.com`,
`jamesmartinvanities.com`. That is a different kind of exposure on a commercial
storefront, and independently they can rename a file or block hotlinking at any
time.

**Practical shortcut:** you already own 56,811 Salsify images. Eight of the ten
categories can take a product shot from inside that category — nothing to
source, no licensing question, and a better-matched image than a Google
thumbnail. Samples and Lighting have thin inventory to draw from.

**Re-run before cutover to confirm the list is empty** (excludes the two hero
images — check those in the Theme Editor by eye):

```sql
SELECT 'category' AS what, name AS label, slug AS ref, image_url AS url
  FROM categories
 WHERE image_url LIKE 'http%'
   AND image_url NOT LIKE '%salsify.com%'
   AND image_url NOT LIKE '%res.cloudinary.com%'
UNION ALL
SELECT 'model', model_name, brand, custom_image
  FROM model_groups
 WHERE custom_image LIKE 'http%'
   AND custom_image NOT LIKE '%salsify.com%'
   AND custom_image NOT LIKE '%res.cloudinary.com%'
UNION ALL
SELECT 'model-og', model_name, brand, og_image
  FROM model_groups
 WHERE og_image LIKE 'http%'
   AND og_image NOT LIKE '%salsify.com%'
   AND og_image NOT LIKE '%res.cloudinary.com%'
UNION ALL
SELECT 'product', name, slug, primary_image_url
  FROM products
 WHERE primary_image_url LIKE 'http%'
   AND primary_image_url NOT LIKE '%salsify.com%'
   AND primary_image_url NOT LIKE '%res.cloudinary.com%';
```

`model_groups.og_image` returned nothing on 2026-09-13 — kept in the query
because it is a second image column on that table and would otherwise be a
blind spot.

**Not chosen, raised once:** nothing prevents this recurring. A warning in the
admin when an image URL points outside your own hosts would stop the next one
at entry rather than at cutover. Separate task, not approved.


### 14. Every cron wrapper hardcodes the OLD domain directory
*Logged 2026-09-30, ~03:00, during DNS cutover night · START HERE tomorrow*

> ## ✅ THE BLOCKING QUESTION IS ANSWERED — 2026-10-06, confirmed by Sam
>
> **"Does the old path still exist?"** — moot. The wrappers AND the crontab
> entries were updated to the new directory on the day of the rename, and the
> JM feed has run every night since. Confirmed by Sam 2026-10-06, with the
> hPanel Cron Jobs list showing all nine entries invoking
> `/home/u222311468/domains/bathroomvanitiesoutlet.com/…`.
>
> **Therefore:**
> - **Item 14's emergency is over.** Do not spend the "first hour tomorrow" on
>   it. Nothing is silently dead.
> - **Item 15 (four half-hourly crons not running) is RESOLVED** — they run.
> - **Item 17 (JM feed did not arrive 2026-09-30) is EXPLAINED and CLOSED** —
>   the rename, fixed the same day. The "deploy wipe" hypothesis is DISPROVED:
>   four deploys ran on 2026-10-06 and the feed kept working, so the deploy
>   does not overwrite the account-root wrappers.
> - **Item 16 (`jm_feed_guard.sh` cannot prove it is alive) is UNCHANGED.**
>   That is observability, not breakage, and nothing above touches it.
>
> **What is still genuinely open from this item — the only part.** The scripts
> were repaired by writing the new literal into each one. Item 14's own advice
> was not to do that: *"Do not hand-edit 14 files with a new literal — that is
> the same bug again, one rename later. Derive BASE from the script's own
> location."* That remains the right fix and remains undone. It is not urgent;
> it matters only on the next rename. Needs server-side edits.
>
> **The repo copies of five wrappers are stale** — `bundle_catalogue.sh`,
> `bvosync_cloudinary.sh`, `bvosync_manuals.sh`, `jmv_rollup.sh`,
> `shipment_status_poll.sh` are tracked in git and still carry the old literal
> (13 references). They are NOT deployed, so this is harmless day to day. Not
> worth syncing: Sam takes a nightly server backup on a rolling week, which is
> the real restore path. `jmsync.sh`, `gvssync.sh` and `jm_feed_guard.sh` are
> server-only and were never in git.


> **SUPERSEDED IN DETAIL by `docs/architecture/SERVER_CRON_TOPOLOGY.md`**
> (written 2026-09-30). The rename is now CONFIRMED, not suspected — the
> Hostinger activity log records it at 00:37:54 and the live directory
> string was read untruncated off the FTP Accounts page. That document has
> the full chain map, the exact line to change in each of the 14 scripts,
> and three open unknowns that must be resolved before any edit. Read it
> first; this entry is kept for the original reasoning trail.

**This is the root item. 15, 16 and 17 are all downstream of it, and the
first hour tomorrow should be spent establishing the one fact below before
touching anything else.**

All 14 shell wrappers at the account root begin with the same line:

```
BASE=/home/u222311468/domains/slategrey-falcon-350174.hostingersite.com
```

`bundle_catalogue.sh` · `bvosync_cloudinary.sh` · `bvosync_manuals.sh` ·
`gvssync.sh` · `gvssync_append.sh` · `gvssync_cloudinary.sh` ·
`gvssync_envcheck.sh` · `gvssync_images.sh` · `gvssync_purge.sh` ·
`gvssync_resize.sh` · `jm_feed_guard.sh` · `jmsync.sh` · `jmv_rollup.sh` ·
`shipment_status_poll.sh`

**Why it is suddenly a question.** On cutover night the domain
`bathroomvanitiesoutlet.com` was attached to the Hostinger site. Two
things on the hPanel FTP Accounts page changed with it:

- FTP username is now `u222311468.bathroomvanitiesoutlet.com` — previously
  it would have been `u222311468.slategrey-falcon-350174.hostingersite.com`
- The "create FTP account" Directory prefix reads
  `/home/u222311468/domains/bathroomvanitiesoutlet.co…`

Both suggest the account's primary-domain identity moved. **Not proven.**
File Manager still shows everything where it was, but that proves nothing
either way — it is chrooted to the domain directory and presents it as
root, and `public_html` is a symlink that would follow a rename.

**THE ONE FACT TO ESTABLISH FIRST.** Does
`/home/u222311468/domains/slategrey-falcon-350174.hostingersite.com/`
still exist? File Manager cannot answer this. Use hPanel → Advanced →
**Cron Jobs**, which lists the registered command lines verbatim, or SSH
if the plan has it.

- **Path intact** → nothing here is cutover damage. Items 15 and 16 stand
  on their own and are older than tonight.
- **Path moved** → all 14 wrappers are dead right now, silently, and
  every nightly job (01:00, 04:30, 05:30, 06:30, 13:00) fails tonight
  with nothing in any inbox.

**The fix, once known.** Do not hand-edit 14 files with a new literal —
that is the same bug again, one rename later. Derive BASE from the
script's own location, e.g. `BASE="$(cd "$(dirname "${BASH_SOURCE[0]}")"
&& pwd)"`, so a future rename cannot break them. Needs Sam's approval;
also needs a decision on whether the JM/Salsify FTP path and the
`jmv_sync/` PHP side reference the literal anywhere.

---


### 15. The four half-hourly crons appear not to be running
*Logged 2026-09-30, ~03:00 · evidence is circumstantial*

> **THE "PREDATES CUTOVER" CLAIM IS RETRACTED.** The original heading read
> "and this PREDATES cutover". That was written before the domain rename
> was confirmed. Two other explanations now fit the same evidence at least
> as well: the wrappers may be running and failing, with their errors
> written to a ghost `jmv_sync/logs/` on the dead path; or the crontab
> entries themselves may still point at the dead path, in which case the
> scripts never execute and log nowhere at all. See
> `docs/architecture/SERVER_CRON_TOPOLOGY.md` §6 and §7a. Do not act on
> the timing claim below.

| job | log file | schedule |
|---|---|---|
| `bvosync_cloudinary.sh` | `jmv_sync/logs/bvo_cloudinary.log` | `0,30 * * * *` |
| `bvosync_manuals.sh` | `jmv_sync/logs/bvo_manuals.log` | `0,30 * * * *` |
| `gvssync_append.sh` | `jmv_sync/logs/append_cron.log` | `0,30 * * * *` |
| `gvssync_cloudinary.sh` | `jmv_sync/logs/cloudinary_cron.log` | `0,30 * * * *` |

These write **unconditionally** on every run, before doing any work —
`bvosync_cloudinary.sh:37` and `gvssync_append.sh:91` both
`echo "=== $(date) ===" >> $LOG`. So a live job leaves a fresh log every
30 minutes, whether or not it had anything to do.

**Observed 2026-09-30 ~03:00:** a File Manager listing of
`jmv_sync/logs/`, sorted newest-first, showed the most recent file at
**7 hours old** (`shipment-status-poll.log`), then `cron.log` and
`sync_2026-09-29.log` at 13 hours, then everything else a day or older.
None of the four log files above appeared at the top of the listing.
Fourteen scheduled runs should have landed in that window.

**Not yet confirmed**, and this is the honest limit of the evidence: the
listing was not scrolled to the bottom, so the files may exist further
down — but if they were being written every 30 minutes they could not
sort below a 7-hour-old file. Confirm by searching the directory for
those four names and reading their last line.

**Why it matters that this is old.** If these have been dead for days or
weeks, then ER Vanities Cloudinary pushes, JMV image appends and manuals
have all been silently stale, and nobody would have seen an error. Check
how far back the last entries go before assuming the data is current.

---


### 17. JM feed did not arrive on 2026-09-30 — deploy wipe is the leading explanation
*Logged 2026-09-30, ~03:00 · Sam: "resolve tomorrow, let it go"*

Feed was due and did not arrive. Established that night:

- **Not a DNS problem.** Salsify's FTP destination is configured with
  **Host `82.25.87.178`** — a raw IP, not a hostname. Port 21, path
  `/JM_Feed`, user `JMTeam`. DNS could not have affected it.
- `JM_Feed/` exists, is **empty**, mtime ~1 hour before 03:00.
- `JM_Feed/archive` empty. `JM_Feed_Repo` had no new file.
- `public_html` and `hbuilds` both mtime ~1 hour → **an hbuilds deploy
  fired**, almost certainly triggered by attaching the domain.
- The "Service unavailable." banner in the Salsify dialog is **stale** —
  that issue was resolved two months ago; transfers have run nightly since.

**Leading explanation, from `jm_feed_guard.sh`'s own header:** Hostinger's
hbuilds deploy system rebuilds `public_html` on every push, and `JM_Feed`
lives inside it because that is the only place JM's FTP account can write.
"If JM's FTP connects while the folder is missing, the transfer fails at
THEIR end. Nothing arrives, nothing is logged here, and the morning import
reports 'No .xlsx file found'." This exact failure happened on 31 Aug and
is why the guard was written.

**Still unchecked when work stopped:**

1. `jmv_sync/logs/feed_guard.log` — a `RECREATED … (deploy wipe)` line
   timestamped ~02:00 would confirm it. (It was a day old in the
   directory listing, which points the other way — see item 16.)
2. `JM_Feed_Repo/inbox` — the guard's rescue location, dated
   `YYYY-MM-DD_<filename>`. Only `archive` was checked. Tonight's feed may
   be sitting there intact.
3. Whether `JMTeam` still exists as an FTP sub-account. It was **not**
   visible in the hPanel FTP Accounts list, but it is unclear whether that
   page renders sub-accounts at all. Settle it by connecting with
   FileZilla to `82.25.87.178:21` as `JMTeam`.

**Note for the standing fix:** the Salsify config has **"Use .filepart"
unchecked**, so a failed transfer leaves a truncated real file rather than
a temp file, and nothing downstream can tell it is incomplete. Worth
turning on.

**Also noted:** this is plain FTP on port 21 — credentials and feed cross
the wire unencrypted. Hostinger account has no SFTP. **FTPS** (Salsify's
FTP Type dropdown) would fix it with the same IP, port, account and path.

---


### 19. TABLED — move the JM drop zone out of `public_html`
*Logged 2026-09-30 · Sam: "Lets table this. It is back to where it was
before." · design work is DONE, nothing built*

**Current state is the original working one**, restored 2026-09-30:

- FTP account `u222311468.JMTeam` **was wiped by the domain rename** and has
  been **recreated** — Directory `/public_html`, same username, same
  password. Write access confirmed by FileZilla upload test.
- Salsify needs no change: host `82.25.87.178`, port 21, path `/JM_Feed`.
- The only instruction-sheet edit for the JM team is the alternate
  hostname, `ftp.slategrey-falcon-350174.hostingersite.com` →
  **`ftp.bathroomvanitiesoutlet.com`**. The IP form never needed changing.
- Sam is asking JM to resend the missed drop.

**The idea, for when it comes back up.** `public_html` is Hostinger's
document root and hbuilds rebuilds it on every deploy, taking `JM_Feed`
with it — the cause of the 31 Aug and 30 Sept incidents. Moving the drop
zone to `/JM_Drop/JM_Feed`, outside `public_html`, makes the wipe
impossible and lets `jm_feed_guard.sh` retire.

**READ `docs/architecture/SERVER_CRON_TOPOLOGY.md` §2b FIRST.** It has the
pipeline traced from source, and it overturns the two things that seem
obviously true:

- the archive step in `syncJMFeed.js` is **not** a redundant hop, it is the
  input to `jmv_shopify_sync.php`
- the `.csv.gz` is in `jmv_sync/snapshots/`, **not** in `JM_Feed_Repo` —
  the Repo holds XLSX, and its filename is regex-parsed by the rollup

Both of those were assumed wrong in this session, from memory, by both of
us. The §2b trace is the corrective.

**Sam's chosen shape:** run the new path in parallel — new folder, new FTP
account, a second cron reading from it — and retire the old crons only
after cutover. No flag day. The clean hook is `FEED_DROP_DIR`, an env
override already present at `jmv_shopify_sync.php:366`, which needs one
added export in `gvssync.sh` and no edit to third-party `jmv_sync/`.

**Also decided and NOT done:** tightening the FTP chroot to
`/public_html/JM_Feed` so the vendor account cannot see or delete
`.htaccess` (FileZilla reported `adfrw` on it — read, write, rename,
delete). Sam: *"I trust them. No need to overcomplicate this. We will just
be extra tight on step 2."* The chroot change needs Salsify's Path to
become `/`, which is Sam's field to change, not the JM team's.

---


## Cutover — completed 2026-09-30 ~02:00, verified

Recorded so nobody re-checks these. All confirmed live on the day.

| item | result |
|---|---|
| DNS | A `@` → 82.25.87.178, CNAME `www` → apex, both TTL 600, propagated |
| DNS method | **Connect via DNS records**, NOT nameservers — mail, Brevo, and the `images` → `bvo-zone.b-cdn.net` CNAME all live in the GoDaddy zone and would have been lost |
| TLS | Hostinger Lifetime SSL, Active, covers apex + www. No CAA record, so issuance was unblocked |
| robots.txt | `Allow: /` on www with sitemap; `Disallow: /` on apex |
| Sitemap | submitted to the **Domain property** `sc-domain:bathroomvanitiesoutlet.com` (the URL-prefix property is apex-only and would not cover www) |
| Stripe webhook | endpoint **edited** to `https://www.bathroomvanitiesoutlet.com/checkout/webhook` — editing preserves the signing secret, so no env change and no restart. 7 events intact |
| Bunny | origin type is **Storage Zone `bvo-images`**, not a pull zone over a URL — cutover could not affect it. 50/50 images verified loading on the live domain |
| CDN purge | **deliberately skipped.** Bunny serves only `/images` from its own storage; nothing changed. Purging would cost a re-fetch and zero the 57% cache HIT for no benefit |
| Old Shopify URLs | spot-checked, one hop, 200 at destination |

**Correction worth carrying forward:** the working assumption that
`images.bathroomvanitiesoutlet.com` is a pull zone over vendor masters,
with nothing writable, was **wrong** — it is a Bunny Storage Zone. That
assumption drove the decision to do card framing in CSS rather than
regenerating images. The CSS framing shipped, is gated and measured well,
and is not being reopened — but the constraint as stated was false and
should not be relied on for future decisions.

**Do not cancel or downgrade the Shopify store yet.** Its Google &
YouTube app is the only thing currently feeding Google Merchant Center.
Order must be: build a replacement feed → verify in GMC → disconnect the
Shopify app → cancel Shopify. No ad spend is running, so there is no
clock, but doing it out of order loses the listings.

---


## Resolved

### Homepage CLS — hero, tablet band, and image-with-text
*Logged 2026-09-23 · resolved 2026-09-24 · commits `45ff9c9` `bfde140`
`248e048` `126b638d` `50b9325` `e112e55` `56ab5fb`*

CLS 0.321 → **0** on PageSpeed mobile; performance 89-90 → **99**.

Three separate defects, one shape: a box nothing was holding.

- **Hero ≤480 and 481-860.** The stacked layout sets
  `grid-template-rows:auto auto`, and `auto` is zero until the image resolves.
  Reserving space on `.hero-image` could never hold `.hero-content` down —
  the ROW had to be sized. Each band now takes an explicit height from the
  shape of the file it actually shows (`927/1160` phone, `927/1604` tablet),
  the second verified against measurements at five widths.
- **Image with Text.** A hardcoded `380x285` asserted 4:3 for a 1:1 logo, and
  the alignment control reached the text column only — `.iwt-img` is a block
  box, which ignores `text-align` and answers only to auto margins.

Full arithmetic and the wrong turns: `CHANGE_LOG_BRIEF.md`, 2026-09-23→24.

**Standing lesson.** Warm-cache verification is worthless for a reserved-box
bug: with the image loaded the box is correct whether or not the rule works.
Two fixes shipped on that false check before it was caught.

### Typography served Lora + Lato while the owner believed it was system fonts
*Resolved 2026-09-24 · commits `4f7da63` `d7d5f5c` `117afb9`*

Sam had made this decision before; it came undone because **it was never
written down**, and a search of the whole docs tree confirmed no typography
decision existed anywhere.

Now Georgia + System UI, no webfonts, and no option that could reintroduce
one: `src/utils/fontStacks.js` holds the entire allow-list, and `resolve()`
enforces it at render time rather than at the dropdown, because settings also
arrive from `theme_settings.json` and the DB without passing through the form.

Rationale, the 2020 cache-partitioning reason, the measured side-by-side and
the procedure for adding a face: **`docs/briefs/BVO_TYPOGRAPHY_DECISION.md`**,
linked from `INDEX.md`.


### Mobile hero alignment had two settings and neither worked
*Logged and resolved 2026-09-23 · commit `cb8c24c`*

Two Theme Editor controls governed one fact, and the pair produced a visible
split. Measured on the live page at 375px before the fix:

```
.hero-content   text-align:      left
.hero-ctas      justify-content: center
```

Copy left, buttons centred, on every phone. Each control was half-broken:

- **`hero.text_align_mobile`** wrote `--hero-mobile-align` onto `.hero`, read
  by `.hero{text-align:…!important}` at ≤860. `.hero-ctas` is flex, and
  `text-align` does not move flex items — so it could never move the buttons.
- **`hero_mobile.text_align`** wrote `#hero-main .hero-content{text-align:…}`
  at ≤480 with no `!important`. `.hero-content` carries an **inline**
  `style="text-align:left"` from the desktop value, and inline beats any
  stylesheet rule that is not `!important` — so its text rule never applied.
  Its sibling CTA rule *did* apply, because `.hero-ctas` has no inline style.
  That asymmetry is the whole bug.

Kept `hero_mobile.text_align`: it moves the CTA row as well as the copy, its
control is the three-button `teAlignment()` group rather than a bare select,
and it sits in the Mobile Hero panel with the other mobile settings. Carried
over the only advantages the retired one had — the band is now ≤860 rather
than ≤480, and the rule sits outside the `_hmEna` gate so it still applies
with the mobile hero disabled.

Verified live at four widths after deploy; headline, `.hero-rule` divider and
CTA row share a centre to the pixel at 375/500/800, and desktop at 1280 is
unchanged.

`.hero-rule` needed no code: already `display:inline-block` inside
`.hero-content`, already `var(--hero-eyebrow, var(--color-sage,#5a7a5a))`, so
it follows both the alignment and the colour setting for free.

### Footer rendered every link twice
*Found and fixed 2026-09-13 · migration 027*

All three footer columns showed each link doubled — Bathroom Vanities,
Bathroom Vanities, Mirrors, Mirrors. Spotted by Sam looking at a live
collections page.

**Cause.** Migration 015 seeds the footer items with `INSERT IGNORE`, which
only suppresses a UNIQUE KEY violation. `nav_menu_items` had no unique key —
`PRIMARY KEY (id)` and a non-unique `idx_menu_items_sort` — so there was
nothing to violate and the insert ran unconditionally. 015 ran twice, ids
15-24 then 25-34. `nav_menus` escaped because it has `UNIQUE KEY handle`;
the difference between the two tables is the entire bug.

**Fix.** Deleted the copies keeping the lowest id per (menu_id, label, url),
then added `UNIQUE KEY uniq_menu_item`. The order is the verification: with
the constraint added second, a failed dedupe errors with #1062 rather than
succeeding on bad data. 015 is now genuinely idempotent.

`main-menu` was checked in the same pass and is clean.

**Why the audit missed it.** `AUDIT_2026-09-11.md` collected links into a
`Set` before status-checking them, so two identical links collapsed to one
entry and the report said "one broken link in 192" — true, and blind to
duplication by construction. The 375px pass measured tap targets, font sizes
and overflow, all numeric properties, and never compared content for
repetition.

**The gap to close in any future audit:** check the page for sense, not only
for validity. Duplicate links, repeated blocks and wrong-but-working content
are invisible to a crawler that deduplicates and to a DOM pass that only
measures. Look at the rendered page.

**Fourth instance of the same anti-pattern** — a guard that cannot fail is
not a guard. Migration 021, the information_schema verify in 023, a gate
written on 2026-09-12, and now `INSERT IGNORE` without a unique key.

### §8 — `demand_score` now carries Estimated Combo Demand
*Logged and resolved 2026-09-12 · commit `a16d40b` + migration 026*

Storefront popularity ranked 4,212 vanities on `min(base, top)` clamp
artifacts. Verified on production after the rollup ran:

| | before | after |
|---|---|---|
| combos scored | 3,552 | 3,560 |
| min score | 1.00 | **0.01** |
| max score | 125.00 | **11.01** |
| vanity total | 33,288.00 | **1,156.64** |
| vanity : cabinet | 38 : 1 | **0.95 : 1** |

`min 0.01` proves the DECIMAL migration took — those are the 92% that would
have truncated to zero on the old int column. `max 11.01` is the Marcello 36
Chestnut figure the admin report shows, so the storefront and the leaderboard
are reading the same number, which is what extracting the estimator bought.
The 62-unit shortfall against Cabinet is bases whose demand never reached a
combo — expected residual, not a leak.

Three parts shipped: `src/services/comboDemandEstimator.js` (extracted
byte-identically, proven against `test/fixtures/`), the controller importing
it, and the rollup zeroing vanities before applying estimates.

**Two things learned the hard way, recorded so they are not relearned:**

- The rollup is **not** called from `server.js` startup. Restarting does
  nothing; node-cron fires it at 05:30 UTC, and `jmv_rollup.sh` is the
  duplicate belt-and-braces path.
- The app DB user has **no grant on `information_schema`** — `#1044`. Use
  `SHOW COLUMNS` / `SHOW INDEX`. phpMyAdmin reports the denial against the
  *next* statement, which makes an `ALTER` look refused when the verify
  `SELECT` above it was the failure. Second time this database has punished
  `information_schema`; migration 023 hit a different version of it.

### Two `ORDER BY` clauses lacked a unique final key — §6
*Logged and resolved 2026-09-12 · commit `10a48f7`*

`homeController:124` ended in `p.created_at DESC` and `:375` in `COUNT(*) DESC`
— neither unique, so equal-scored rows could come back in any order and
paginated pages duplicate or skip. Added `p.sku ASC` and `p.model, p.brand`
respectively. `collectionsController:400` already complied.

Exact ties are the expected output here, not an edge case: combos differing
only by faucet drilling score identically on purpose.

### Rule 2 named the wrong collection, and named one at all
*Logged and resolved 2026-09-12 · commits `36a9edd`, `88725dc`*

§4 Rule 2 read `IN ('Gracyn','Kinnsden','Allamari')`. Kinnsden's cabinets are
23.13" and it has never used a Radius Cut top; the RC collection is **Lucian**.
The error pruned Lucian's 53 RC combos out of the estimator.

Replaced the list with the rule behind it — cabinets at `21" ≤ depth < 22"` —
which returns the same three and picks up a fourth automatically. Remaining
risk is logged as open item 1.

### Warranty haircut — checked, no change needed
*Checked 2026-09-12 · no commit*

§3a's 50% per-size backout is **share-neutral by construction**: every top in a
base's offer set is the same size and takes the same factor, which cancels out
of the share calculation. Measured largest per-combo difference with vs without:
**0.0000000000**. It does its work on revenue and reported top units
(2,714 → 1,773 units, −21.6% MAP revenue), not on combo ranking. Nothing to fix.

### Brittany ranking anomaly — not a bug
*Checked 2026-09-12 · no commit*

Brittany leads Collection Demand but its best SKU sits at #11, while low-demand
De Soto places at #2. Cause is the denominator: Brittany spreads 155 units
across **53 cabinet SKUs** (3.3 each); Marcello concentrates 44 units into
**3** (14.7 each). The collection chart and the SKU table answer different
questions, and a collection with deep finish choice is structurally penalised
in the second. Both figures are correct.

*(Flagged, not actioned: the two panels sit adjacent and invite the comparison.
A variant-count or per-SKU column on the SKU table would make it
self-explanatory.)*

---

---

## Swept out of OPEN_ITEMS 2026-12-18

> Three sections that had reached a conclusion and were still sitting in
> the open list. Moved verbatim, nothing edited and nothing dropped — the
> point of the 2026-12-09 restructure was that a session should not read
> closed history before doing work, not that the history goes away.


### Brevo deliverability — CLOSED 2026-09-28, no follow-up
> **Owner, same day: "all the other emails we received today were within
> 2 minutes."** Measured, not assumed — and it matches the Gmail
> greylisting explanation exactly. A sender Gmail does not recognise gets
> deferred; once it has seen a few messages accepted, delivery is normal.
> The eleven-minute case was first-contact, not a broken channel.
>
> **No action.** Checkout no longer depends on delivery either way, which
> was the point of the rework. Re-open only if delivery times regress
> after cutover, when the sending domain changes and reputation resets.
>
> The detail below is kept because that reset is a real possibility.

#### Original note — why it looked like a standing problem
The 2026-09-28 work removed checkout's dependence on email delivery. It
did **not** fix delivery. Measured that day: a code accepted at 11:59 and
delivered at 12:10 — eleven minutes — and a second still unsent after
thirteen. DKIM and DMARC both pass, so there is nothing to fix in DNS;
this is sender reputation plus Brevo's free-tier **shared IP**, where
transactional mail sits alongside other senders' marketing.

Order confirmations, delivery notices and carrier appointments all ride
the same channel, so this still matters — it is just no longer able to
cost a sale at checkout. Options: let volume build reputation, or move
transactional mail to a transactional-only provider (Postmark or SES).
Not a decision to take under time pressure.


### INFORMATION_SCHEMA — phpMyAdmin only. CLOSED, no action.
The `#1044 Access denied … to database 'information_schema'` seen on
2026-09-28 applies to the **phpMyAdmin user** (`u222311468_Admin1`), not
to the application's database user.

Verified by loading `/admin/models`, which calls
`INFORMATION_SCHEMA.COLUMNS` and `INFORMATION_SCHEMA.STATISTICS` on
every request inside `_ensureModelGroupsTable()`. The page renders
correctly — 45 models, 10 managed, brand column populated — so the
self-heal has been working throughout.

**No code change needed.** The rule is narrower than it first looked:
avoid `INFORMATION_SCHEMA` in **migrations**, because those run through
phpMyAdmin and a denial there aborts the rest of the file silently. Use
`SHOW COLUMNS` / `SHOW INDEX` / `SHOW TABLE STATUS` in `.sql` files.
Application code may continue to use it.


### Anchor-text scope — CONCLUSION SUPERSEDED 2026-10-02

**The recommendation below was acted against, and the work succeeded. Read
the correction before the original.**

This section used to conclude: *"The homepage duplicate-anchor-text warning
is structural and I recommend leaving it … the only ways to remove it are to
build the mobile menu in JavaScript (so the nav does not exist for a crawler
that does not run scripts) or a substantial shared-markup rewrite. Both trade
something real for a report number."*

The shared-markup rewrite was done on 2026-10-02 (commit f683f51) and traded
nothing. It REMOVED JavaScript rather than adding it: <details>/<summary>
gives the mobile accordion natively, so the inline accordion script was
deleted and the header now carries no scripts at all. The nav is one markup
set, present for every crawler, working on touch where the hover-only
desktop trigger never did.

| | Before | After |
|---|---|---|
| Homepage anchors | 164 | 119 |
| Duplicate anchor-text groups | 27 | **0** |
| Same text, different pages | 0 | **0** |
| Links with no anchor text | 3 | **0** |

Confirmed independently by seobility's own re-crawl: the mirrored block at
their items #45-#75 is gone, and one "Text duplicate" marker remained, which
was then also removed.

**What the original got right, and is worth keeping:** the diagnosis. It
correctly identified the duplicated mobile menu as the cause of 25 of the 27
groups, from sitechecker's own link list, and it correctly identified
same-text-different-target as the only part of the guidance describing real
harm. Both held up. Only the cost estimate was wrong.

**The lesson:** "structural, leave it" is a conclusion with a shelf life, and
this one was written before anyone had checked how other storefronts solve
it. Shopify's Dawn theme uses <details>/<summary> for exactly this. Fifteen
minutes of looking at prior art changed the answer.

The three "small, cheap, not yet done" items it listed are all done: the
footer logo alt (cc748a9), the capitalisation mismatch (the drawer that
disagreed no longer exists), and the footer social links (14f82a4). The
remaining "Shop Now ->" vs "Shop Now" pair points at the same page, which is
the harmless case, and Sam has accepted it.

---

