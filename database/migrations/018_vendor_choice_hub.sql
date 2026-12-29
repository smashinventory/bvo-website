-- ============================================================
-- 018_vendor_choice_hub.sql
--
-- Build-plan item 3.1 — the vendor-choice hub at /pages/why-buy-from-bvo.
--
-- WHY THIS PAGE EXISTS
-- Keyword plan §2.5a: a 5,540/mo cluster (best bathroom vanities 1,600,
-- best places to buy bathroom vanities 1,300, high quality bathroom
-- vanities 720, and the tail) where the searcher has finished choosing a
-- PRODUCT and is choosing a SELLER. The organic results for those terms
-- are magazine listicles, so no retailer is defending the position the
-- way they defend "48 inch bathroom vanity".
--
-- STRUCTURE — §2.3a pillar order, and the order is the argument.
--   A  you won't be guessing          (protects the DECISION)
--   B  it arrives right               (protects the transaction)
--   C  no surprises at checkout       (protects the transaction)
-- A leads because the fear is not that the cabinet is bad. It is that the
-- buyer will choose wrong and look at it every morning for fifteen years.
-- Quality sits underneath all three as substantiation, never as a pillar,
-- because every dealer claims it.
--
-- EVERY AUTHORITY CLAIM CARRIES ITS PROOF LINK (§8.4). "We know vanities"
-- that links to nothing is an assertion; one that hands over the knowledge
-- is evidence. All six targets verified live 2026-12-28.
--
-- OPERATIONAL PROMISES, confirmed by the owner 2026-12-28:
--   plumbing photo review .......... yes, every time, on request
--   door swing / toilet clearance .. yes, every time, on request
--   faucet drilling match .......... yes, every time, on request
--   hours and channels ............. stated; NO response-time promise
--   "same person fixes it" ......... NOT guaranteed — see below
--
-- ⚠️ ONE PROMISE WAS DELIBERATELY WEAKENED. §2.3b calls "the same person
-- who took your order is the person who fixes it" the strongest sentence
-- available to BVO. The owner confirmed it is usual but not guaranteed,
-- so the page says "you will not be handed to a different department" —
-- true about how the company is organised, without promising a named
-- individual who may be on vacation. Do not strengthen it back without
-- re-confirming, because this is the kind of promise that breaks in a
-- review rather than in a log.
--
-- ⚠️ HOURS ARE A TOKEN, NOT TEXT. {{contact_hours}} is substituted by
-- pagesController from settings.global.contact_hours. themeSettings.js
-- records what two copies cost last time: product.ejs said Mon–Sat
-- 9am–5:30pm while the Contact Us page said Mon–Fri 9am–5pm, so a
-- customer could call at 4pm Saturday and reach nobody. Do not replace
-- the token with literal hours in this file or in the admin editor.
--
-- ⚠️ QUILL HAZARD. Opening this page in the admin rich-text editor will
-- silently strip markup it does not recognise. The token survives (it is
-- plain text) but check the page after any admin edit.
--
-- REVERSIBLE: a backup table is taken first, and the DELETE at the bottom
-- of this comment restores the prior state.
--   DELETE FROM pages WHERE slug = 'why-buy-from-bvo';
-- ============================================================

-- ── Backup, before anything is written ───────────────────────
DROP TABLE IF EXISTS pages_backup_018_20261228;
CREATE TABLE pages_backup_018_20261228 AS
  SELECT * FROM pages WHERE slug = 'why-buy-from-bvo';

-- ── The page ─────────────────────────────────────────────────
INSERT INTO pages (slug, title, content, meta_title, meta_desc, is_visible, sort_order)
VALUES (
'why-buy-from-bvo',
'Buying a vanity is a decision you make once a decade',
'<p>You are probably not comparing cabinets any more. You have narrowed it down, and now you are trying to work out who to buy from — which is a harder question, because every site shows the same photo at roughly the same price.</p>

<p>So here is the honest version. We are an authorized dealer for the brands we carry, which means the cabinet you order from us is the identical cabinet you would get anywhere else that is authorized. The box is the same. Nothing about the furniture is our doing.</p>

<p>What differs is everything either side of the box: whether anyone checks that it fits before you spend the money, what happens when a freight company drops it, and whether the price you see is the price you pay.</p>

<p>That is what this page is about. Judge us on it, and judge anyone else you are considering on it too.</p>

<h2>You will not be guessing</h2>

<p>Our team includes former builders and contractors — people who have actually built bathrooms, not only sold furniture. Collectively we have served over 12,000 bathroom remodeling buyers.</p>

<p>That matters for one specific reason: a $4,000 vanity is bought about once a decade, and almost nobody buying one has done it before. You are choosing width, depth, top material, sink configuration, faucet drilling, finish and hardware — most of which you did not know were separate decisions until this week. The anxiety is not that the cabinet is bad. It is that you will choose wrong and look at it every morning for fifteen years.</p>

<h3>What we check before you order</h3>

<p>Ask, and we will do all three. Not a callback promise — just send it over.</p>

<p><strong>Your door swing and toilet clearance.</strong> The most common measuring mistake we see is a vanity that fits the wall perfectly and then fouls the door or leaves the toilet too tight to use. Send us the room&rsquo;s measurements and we will tell you. <a href="/inspiration/bathroom-vanity-measuring-mistakes">These are the ten measuring mistakes we see most</a> — worth reading before you order anything, from anyone.</p>

<p><strong>Your plumbing.</strong> Send a photo of the wall behind where the vanity goes. We will tell you whether the cabinet&rsquo;s back panel clears your supply lines and drain, which is the thing people otherwise discover on installation day. <a href="/inspiration/bathroom-vanity-depth-guide">Here is how vanity depth actually works</a>, if you want to understand it yourself first.</p>

<p><strong>Your faucet.</strong> If you have already bought one, tell us which. Tops come pre-drilled — single hole, 4-inch spread or 8-inch — and a mismatch means either a new faucet or a new top. <a href="/inspiration/vanity-faucet-drilling-guide">What drilling means, in plain terms</a>.</p>

<h3>Opinions, not just specifications</h3>

<p>A filter cannot tell you that marble stains and a seven-year-old will find out. For a kids&rsquo; or guest bath we will usually steer you to quartz — same look, none of the babysitting — even though it is the cheaper top. <a href="/inspiration/bathroom-vanity-top-material-guide">Quartz, marble and granite compared honestly</a>.</p>

<p>At 60 inches, a double sink leaves roughly eight inches of usable counter each side. People doing a primary bath are often happier with one large sink at that width. We will say so, even when the double costs more.</p>

<p>And if you are stuck between two, send us both. We will tell you which one we would put in our own house, and why. If it helps to know what other people are choosing, <a href="/inspiration/whats-selling-right-now">here is what is actually moving right now</a> — read from supplier movement data, not written by us.</p>

<h3>How to reach a person</h3>

<p>Phone, text and email. <strong>{{contact_hours}}.</strong> You will not be handed to a different department when something goes wrong — we are a small team, and whoever picks up can see your order.</p>

<p><a href="/text-us">Text us a photo or a question →</a></p>

<h2>It arrives right, or we make it right</h2>

<p>A vanity is around 300 pounds on a freight pallet. Anyone who tells you damage never happens is hoping you do not ask twice. It happens across this whole industry, to every seller, and what matters is what follows.</p>

<ul>
<li>We inspect before dispatch, so the common failures are caught here rather than on your floor.</li>
<li>Delivery is by appointment, with a lift gate — a freight truck has no way to get 300 pounds off its deck otherwise.</li>
<li><strong>If it arrives damaged, we file the carrier claim.</strong> Not you. You send us photos; we handle the freight company.</li>
</ul>

<p>Exactly what to do, with the timing that protects your claim, is written down: <a href="/pages/returns-policy">our damage and returns terms</a>. Read them before you buy — from us or anyone. A seller who will not show you this page before the sale is telling you something.</p>

<h2>No surprises at checkout</h2>

<ul>
<li><strong>Cabinet, top and sink are one price.</strong> Not a cabinet price with the top discovered later.</li>
<li><strong>Freight is stated before you pay</strong>, not estimated after.</li>
<li><strong>Returns are written down</strong> rather than described, with the conditions and the costs visible on the page above.</li>
</ul>

<p>We are not the cheapest place to buy a vanity and we will not pretend to be. What we will do is make sure the number you see is the number.</p>

<h2>What we actually sell</h2>

<p>We carry solid-wood, furniture-grade cabinets — James Martin Vanities and ER Vanities among them — rather than the particleboard-cored units that dominate the big-box price points. That is a construction difference you can check yourself on any vanity, ours or anyone else&rsquo;s: <a href="/inspiration/real-wood-bathroom-vanity-guide">how to tell real wood from a photograph of wood</a>.</p>

<p><a href="/collections/bathroom-vanities">Browse the vanities →</a></p>

<h2>If you are comparing us with someone else</h2>

<p>Fair. Here is the short list of questions worth asking any vanity seller, including us:</p>

<ol>
<li>Will you look at my measurements before I order?</li>
<li>Who files the freight claim if it arrives damaged — you or me?</li>
<li>Is the top included in that price?</li>
<li>What is the return window, and what does it cost me?</li>
<li>Can I speak to the same company after the sale, or is support somewhere else?</li>
</ol>

<p>If the answers are good, buy from them. If you cannot find the answers at all, that is an answer too.</p>',
'Where to Buy a Bathroom Vanity — How to Judge a Seller | BVO',
'Most vanity sellers list the same cabinets. What differs is who checks your measurements before you order, and who answers when something goes wrong. Here is how we work.',
1,
20
)
ON DUPLICATE KEY UPDATE
  title      = VALUES(title),
  content    = VALUES(content),
  meta_title = VALUES(meta_title),
  meta_desc  = VALUES(meta_desc),
  is_visible = VALUES(is_visible),
  sort_order = VALUES(sort_order);

-- ── Verify ───────────────────────────────────────────────────
-- Expect: 1 row, token_present = 1, and 7 internal links.
SELECT
  slug,
  LENGTH(content)                                              AS content_bytes,
  content LIKE '%{{contact_hours}}%'                           AS token_present,
  ROUND((LENGTH(content) - LENGTH(REPLACE(content,'<a href="/','')))/10) AS internal_links,
  content LIKE '%white glove%'                                 AS banned_white_glove,
  content LIKE '%lifetime warranty%'                           AS banned_lifetime,
  content LIKE '%risk-free%'                                   AS banned_riskfree,
  content LIKE '%lowest price%'                                AS banned_lowest
FROM pages WHERE slug = 'why-buy-from-bvo';
