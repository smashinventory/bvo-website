# BVO — STANDING CONSTRAINTS

> Things that must NOT be done, and why. Each one is here because doing it
> once already cost something. This file is short on purpose: it is the one
> document worth reading in full before any structural work.

⚠️ THESE ARE NOT OPEN ITEMS. Nothing here is work to pick up. They are
standing "do not" rules extracted from OPEN_ITEMS.md on 2026-12-09, where
they were buried among 2,600 lines of mixed open work and history and so
were, in practice, unread.

Each entry keeps its original item number so older references still resolve.

---

### 6. Hotlinked images — OWNER-OWNED, NOT A BLOCKER, DO NOT ACT ON THIS
*Reclassified 2026-09-28 at the owner's instruction: "Take it off the
list completely. I will handle it when time permits."*

> **Do not attempt to fix this.** It is off the cutover list and off the
> work list entirely.
>
> An attempt on 2026-09-28 repointed nine inspiration-guide images at
> catalogue product photography, matched by SKU. It was reverted the same
> day, by hand, and the migration deleted from the repo.
>
> **Why it failed, so nobody repeats it.** The guides sit under *Ideas &
> Inspiration* and carried LIFESTYLE ROOM SHOTS. The catalogue only holds
> product photography on white. Cropped to a wide hero, one of the
> replacements rendered as a close-up of a drawer front. The section
> exists to inspire; product cutouts defeat it.
>
> The instruction had been "find the exact image on Bunny, else upload
> it". Matching by SKU returns a DIFFERENT IMAGE OF THE SAME PRODUCT,
> which is not the same thing — there was never a match to find, and the
> upload path was the only correct one.
>
> **The lesson is general: look at what an image is DOING on the page
> before proposing to replace it.** Hosting correctness does not justify
> degrading the page.
>
> Only surviving change: the Brittany model tile now uses `650-V36-SC`
> from our own CDN. That one sits in *Featured Models*, where a product
> shot is correct. Owner left it in place.
>
> `scripts/auditImageHosts.js` still reports these ten and that is fine —
> it is a report, not a queue.
>
> The original analysis is kept below for whenever the owner picks it up.


### 11a. The `collections` table is write-only — DO NOT DROP IT
*Logged 2026-10-02 · found while scoping the model-URL work*

`collections` is written on **every James Martin import run**
(`src/jobs/importJamesMartinFeed.js:177` `upsertCollection()`, called per row
at :886) and its id lands in `products.collection_id`. The ERV load scripts
also resolve `(SELECT id FROM collections WHERE slug = ?)` on every insert
(`migrations/erv_load/1_collections.sql`, `3_products.sql`).

**Nothing on the storefront reads it.** `FROM collections` appears zero times
in `collectionsController.js`. The sitemap uses `categories`, a different
table. So the importer has been maintaining a slug-per-collection table for
months that no page has ever looked at.

**It was proposed for deletion and that was wrong.** The `INSERT` sits inside
a per-row `try`, so dropping the table would not crash the import — it would
fail *silently per row*, leaving `collection_id` NULL across the whole JMV
catalogue with nothing in the logs. Sam stopped it: *"it will be problematic
if we remove it and it is needed."* Correct call.

**Question 2 is ANSWERED (2026-10-02, live DB).** Yes — JM's "Collection
Name" is the same string as `products.model`. All 47 joined rows matched:

```
distinct_models  matched_a_collection_row  no_matching_collection_row
      47                    47                         0
```

So `collections` *is* a viable slug store. Two caveats found in the same
query, and both matter:

1. **`collections.name` is not unique.** The query returned 47 rows for 45
   distinct models, because the `ON c.name = t.model` join fanned out —
   `Bristol` exists under both James Martin Vanities and ER Vanities. Any
   future use of this table must join on `(name, brand)`, never name alone.
2. **Its slugs are still inconsistently shaped** — `bristol-er-vanities`
   carries the brand, `kensington` / `london` / `oxford` / `windsor` do not.
   The JMV importer slugifies `row['Collection Name']`; the ERV load used
   hand-written slugs. Two conventions in one column, and with Bristol in
   both brands the bare-vs-suffixed split is now a live ambiguity rather
   than a tidiness complaint.

Because of (2), the model-URL work still derives its slugs independently
(`src/utils/modelSlug.js` + the committed `src/config/modelSlugs.json`)
rather than reading this table — it cannot inherit the inconsistency.
Reconciling the slug shapes, and deciding whether `collections` then becomes
the slug store or gets retired, is future scope. Question 2 being answered
makes that a cleanup rather than an investigation.

---


### 13. The three dirty `scripts/*RedirectMap.js` files are FINE — leave them
*Logged 2026-09-26 · read this before investigating them again*

`git status` shows three files permanently modified and uncommitted:

```
modified:   scripts/buildRedirectMap.js
modified:   scripts/gateRedirectMap.js
modified:   scripts/loadRedirectMap.js
```

**Do not spend time on these.** The whole diff is three path strings and
one explanatory comment. It has now cost two investigations.

**What the diff is.** The URL-migration scripts originally wrote to a
`migration/` folder created as a SIBLING of the repo — outside it. Sam
instructed that everything move into the existing `BVO Node.js/migrations/`
folder, to stop the multi-folder confusion. The files were moved; the three
scripts that point at them were edited to match and never committed. So:

- Committed code still says `../../migration/` — a path that **no longer
  exists**. Re-running any of the three from a clean clone crashes.
- The working copy says `../migrations/` — which resolves, and where
  `redirect_map.csv` actually lives.

The fourth change, in `loadRedirectMap.js`, renames its output to
`url_redirects_DATA_501rows.sql` because the old name was one character
from the schema file `2026-09-24_url_redirects.sql`, and the schema got
imported by mistake — "1 query executed", an empty table, no error.

**Why they cannot break anything running.** Verified 2026-09-26:

- Not `require()`d anywhere in `src/`. The two hits in
  `src/middleware/legacyRedirects.js` (lines 23, 114) are **comments**
  naming the script in prose.
- Not in `package.json` scripts — only `start`, `dev`, `migrate`, `seed`,
  `test`.
- No cron or workflow invokes them.
- At runtime the middleware reads the **`url_redirects` table**, already
  populated with 501 rows. These scripts only *generated* the CSV and the
  SQL that was imported. They never run in production.

**Status: Sam has seen the diff and chosen to leave them uncommitted.**
That is a deliberate decision, not an oversight. Respect it.

Committing them would also be safe, and would fix the broken path for
anyone cloning fresh — but it needs Sam's word, and it is not worth
raising a third time unless he brings it up or someone actually needs to
re-run the redirect build.

---


### 23. ⚠️ RFL has no usable sales history before January 2024 — do not rebuild one
*Logged 2026-11-24 · discovered during the WC/RFL demand analysis · **a standing
warning, not a task***

Recorded here because the bad data looks entirely usable and cost most of a
session. Full evidence in `docs/briefs/WC_MARKET_ANALYSIS.md` ⚠️ §1.

The GVS Shopify store holds POS orders for 2021–2023 (2,000 orders,
$1,935,076) that appear to be the pre-RFLPOS showroom history. **They are not.**
Revenue per store was $279K in 2023 (Shopify) against $703K in 2024 (RFLPOS) —
a 2.5x jump across a pure system change, in a year the market was falling. The
Shopify till captured roughly a **third** of actual store sales; it was never
the system of record. Corroborated three ways: 85% of its revenue carries no
product record at all (blank title, vendor and type — custom line items typed at
the register); only one undifferentiated POS location exists despite Norcross
opening May 2022 and Marietta Q2 2023; and `net_items_sold` is contaminated by
tile and laminate flooring sold through the same till, inseparable because the
lines are untyped.

**So: the usable baseline starts at the RFLPOS cutover, January 2024** (confirmed
— the only 2023 rows in RFLPOS are 1,544 `opening_stock` records, and Shopify POS
goes to zero the same month). 2024 is the only pre-decline year available. Do not
set a target, index a chart, or quote a growth rate off a longer series.

**Second warning, same document ⚠️ §2: RFLPOS `sell`/`draft` records cannot
measure conversion.** Drafts are quotes, and a converted quote is
indistinguishable from a lost one — the walk-in is finalised later as a *new*
transaction under their name while the original draft sits unresolved forever.
Customers also routinely request separate quotes to compare vanity/top
combinations, so several drafts can represent one buyer. Both biases inflate the
denominator, and not necessarily equally across stores, so even a store-vs-store
close-rate comparison is unsafe. This applies to any close-rate report inside
RFLPOS itself.

What *is* established, from final transactions only: Roswell $622,788 → $517,267
→ ~$433K annualised; Kennesaw $761,054 → $802,794 → ~$728K; Roswell's share of
the two surviving stores 45.0% → 39.2% → 37.3%. The store-level divergence is
real and is not a market effect. The **cause is open** — demand, competition,
pricing and staffing all remain live candidates and nothing currently
discriminates between them.


### 24. ⚠️ Hostinger runs the app from a versioned build directory — never use `__dirname` to reach outside the app
*Logged 2026-11-25 · cost about an hour on the WC rollup's first live run · **a
standing warning, not a task***

The Node app does not run from the path File Manager shows
(`domains/<site>/nodejs/`). It runs from a per-deploy copy at
`hbuilds/versions/<uuid>/nodejs/`, and **the UUID changes on every deploy**. Any
`__dirname`-relative path to a data folder outside the app therefore points at a
directory that does not exist, and breaks again the moment it is fixed.

Use an absolute path from an environment variable. Set so far:
`WC_SNAPSHOTS_PATH`. **Still needed: `WC_CATALOGUE_PATH`** — the WC dimension
loader reads the 2021 catalogue xlsx by relative path and will hit the same wall
the first time it runs on the server.

Symptom to recognise: a job reports `0 processed, backlog clear` while the files
are plainly there. A wrong path, an unreadable directory and unmatched filenames
are indistinguishable from outside the process, and each guess costs a deploy —
so give any disk-reading job a diagnostic that reports the resolved path and
what it can see (`describeSnapshotsDir()` is the pattern). Do not debug this by
guessing.

This does **not** affect the JMV rollup, which has run correctly for months:
`jmv_rollup.sh` is launched by system cron from the real directory, where
`__dirname` resolves. Only the web-trigger path breaks. Full note:
`docs/briefs/WC_REPORTS_SPEC.md` §8.1.


### 25. ⚠️ A validity gate whose baseline excludes rejected data is a latch, not a gate
*Logged 2026-11-25 · the WC rollup silently discarded 400 of 1,628 days · **a
standing warning, not a task***

Pattern worth remembering because it was invisible and because the same shape
exists in the JMV job. A row-count gate rejected any snapshot deviating >10%
from the trailing 7-day median, and computed that median over **days already
marked valid**. WC stepped its catalogue down on 2025-10-09, 1,553 SKUs → 1,344,
in one day. Every later day deviated from a median frozen at 1,553; being
invalid, none could move it. Result: 24.6% of history dropped, nothing after
2025-10-08 counted, and the only symptom was one card reading "No movement in
this window".

Two lessons, both general:

- **A gate's baseline must be computed from observed reality, not from data the
  gate has already approved.** Otherwise the first genuine step change latches
  it shut for ever.
- **Rejecting a day is not the same as being able to un-reject it.** Here the
  ingest path returned before computing deltas, so flipping the flag back on
  produced days marked valid that contained nothing — which reads on a
  dashboard as "no demand", a worse failure than being marked invalid. Any
  re-decidable quality flag needs a matching rebuild path.

Also: the comment asserting this could not happen was the root cause of the
misjudgement — it claimed WC's SKU count "drifts slowly", and WC does not drift,
it steps. Fixed, replay-verified (400 → 4 flagged days), and pinned by
`gate_wc_inventory.js` §10 plus `mutate_wc_inventory.sh` 11a–11d. Full note:
`docs/briefs/WC_REPORTS_SPEC.md` §8.2.

---

### 26. ⚠️ Do not force `glob` off 7.x — dev-only, and the advised upgrade breaks jest

Decided 2026-12-12. The dependency scanner flags **glob 7.2.3** (CVE-2026-144291,
moderate: an absolute `ignore` pattern is silently bypassed when `root`/`cwd`
contains braces) and advises "upgrade to 14.0.6".

**Do not.** Checked with `npm ls glob --all`:

```
bvo-website -> jest@29.7.0 -> @jest/core -> @jest/reporters -> glob@7.2.3
```

It arrives **only** through `jest`, which is a `devDependency`. Nothing under
`src/` requires `glob`, `jest`, or anything that loads them — verified by
grep, not assumed. The advisory's own precondition (a `root`/`cwd` containing
braces, with an absolute `ignore` pattern) is reachable only from jest's own
file discovery.

Why the suggested upgrade is wrong for this repo:

- It is **seven major versions**. glob removed the v7 callback API at v8 and
  restructured again after; jest 29 depends on `glob@^7` and will not run
  against 14.
- The gain is zero: it cannot be reached in production. The cost is a broken
  test runner.

⚠️ **The scanner will keep reporting this every time it runs.** That is
expected and is not new information. This note exists so the next person
(or the next session) does not spend an afternoon rediscovering it, or
worse, "fixes" it with an override and breaks `npm test`.

The same reasoning covers **js-yaml** arriving via jest: there the patch was
a free one-line override bump (`^4.3.2` → `^4.3.3`), so it was taken, but it
was never a production exposure either. Do not jump js-yaml to 5.x — only
jest consumes it.

Revisit only if: jest is removed (the 122 gates are the real test suite), or
something in `src/` starts requiring `glob` directly.

---


### 27. ⚠️ Mutation harnesses run on macOS — BSD sed, and it fails SILENTLY

Every `gates/mutate_*.sh` is developed in a Linux sandbox (GNU coreutils)
and run on the owner's MacBook (BSD). Four separate failures in two days,
2026-12-13/14, all the same shape: a construct that works in testing and
does something else, or nothing, on the machine that matters.

| Construct | GNU | BSD / macOS |
|---|---|---|
| `\b` `\w` `\s` `\+` `\?` `\|` in a sed pattern | works | **matches nothing, no error** |
| `sed -i` | takes no arg | needs `sed -i ''` |
| `sed 'ADDR i\text'` | one line | needs a literal newline |
| `\n` in a sed *replacement* | newline | literal `n` |
| `{...}` address blocks | works | different parsing |
| `timeout` | present | absent (`gtimeout` if brew coreutils) |
| `md5sum` | present | `md5 -q` |

**`\b` is the dangerous one** because it fails quietly. On 2026-12-14 a
must-stay-GREEN rename mutator ran three expressions, one with `\b` and
two without. On BSD the two without matched and the one with did not, so
the variable's USES were renamed and its DECLARATION was not —
`ReferenceError: basePrice is not defined`, the gate crashed, a crash
reads as RED, and the harness reported FALSE ALARM against a gate that was
entirely correct. The push script then refused to commit. Twenty minutes
to diagnose, and the gate was never the problem.

**The rule:** in a harness, `sed` is for plain literal substitutions only.
Anything with a character class, a word boundary, a quantifier or an
insertion goes through `perl -0pi -e`, which behaves identically on both
platforms. `hashf()` and `sedi()` in the existing harnesses show the
branching pattern for the commands that have no single portable spelling.

**And keep the must-stay-GREEN cases.** This was caught by one — a
harmless edit that the gate should ignore. Without it the broken mutator
would have sat there looking like a passing suite.

### 28. ⚠️ Backticks inside `git commit -m "..."` are COMMAND SUBSTITUTION — they delete the text they wrap

2026-12-25, `git_push_session_cron_fixes.sh`. The commit message explained a
cron schedule and wrapped the expression in backticks for emphasis, the way
one would in Markdown:

```
    So `5 * * * *` has the SAME worst-case latency as ...
```

`git commit -m` takes a DOUBLE-QUOTED string, and bash performs command
substitution inside double quotes. So bash tried to execute `5 * * * *`,
printed `line 17: 5: command not found`, substituted the empty result, and
committed:

```
    So  has the SAME worst-case latency as ...
```

The push still succeeded — `set -e` does not trip on a failed substitution
inside a string — so the only evidence was one line of stderr scrolling past
between a green gate and a successful push. The commit on `main` is now
missing the single expression the whole message was about. It was not worth
a force-push to `main` (which would also retrigger the Hostinger deploy) to
fix prose, so `658a6f2` stands with the gap.

**The rule:** NO BACKTICKS in a `git commit -m` message. Ever. Use single
quotes, 'like this', or just write the expression bare. The same applies to
`$(...)`, to a bare `$VAR` (expands), and to `!` (history expansion in an
interactive shell). Markdown habits are actively dangerous inside a
double-quoted shell string.

**Why it matters beyond typography:** these commit messages are the only
durable record of WHY a decision was made. A message that silently loses its
load-bearing clause is worse than a short one, because it reads as complete.
