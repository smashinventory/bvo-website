-- ============================================================
-- 017_whats_selling_guide.sql
-- Build plan Stage 2.5 — the live demand guide.
--
-- The page carries a marker:
--     <div data-bvo-panel="finish-demand"></div>
-- inspirationController sees it, queries the last 90 days of
-- movement, and the guide view renders a bar panel in its place.
-- No marker, no query, no panel. The marker is positioned where
-- the chart should appear, so moving it moves the chart.
--
-- ⚠️ DO NOT EDIT THIS PAGE IN THE ADMIN EDITOR. Quill keeps only
-- the formats it knows and a bare div with a data attribute is not
-- one of them — saving once silently deletes the marker and the
-- chart disappears with it. Edit via SQL until the editor is fixed.
-- Same hazard as the .inspo-cta blocks in 014.
--
-- WORDING. The data is James Martin inventory drawdown: units
-- leaving the manufacturer across all their dealers. So the page
-- says "the collections we carry" and "what is moving in the
-- market" — it never says these are BVO's own sales, because they
-- are not, and the honest version happens to be the stronger one.
--
-- Safe to re-run: INSERT IGNORE on a unique slug.
-- Run in phpMyAdmin against the BVO database.
-- ============================================================

INSERT IGNORE INTO pages
  (slug, title, content, meta_title, meta_desc, is_visible, sort_order, page_type)
VALUES
('whats-selling-right-now',
 'What Is Selling Right Now',
 '<p>Most "most popular" lists on furniture sites are a guess, or a page somebody wrote two years ago and never touched. This one is not written at all. It is read straight from movement data across the collections we carry and it changes on its own as the market changes.</p>

<p>Here is what is moving over the last ninety days.</p>

<div data-bvo-panel="finish-demand"></div>

<h2>How to use this, and how not to</h2>
<p>This is useful for one specific thing: a sanity check. If you have narrowed to two finishes and one of them is near the top of this list, that tells you a lot of other people reached the same conclusion recently, and that resale, availability and the chance of a matching mirror still being in stock all tend to follow demand.</p>

<p>What it is not is an instruction. The best finish for your bathroom is the one that suits your light, your tile and your fittings. A finish near the bottom of this chart is not a worse product — it is a narrower taste, and sometimes that is exactly the point of not buying from a big box.</p>

<h2>Why the popular finishes are popular</h2>
<p>The pattern is consistent and it is not really about fashion. Light, warm neutrals dominate because they do three things at once: they make a small room read larger, they hide water spots and daily marks far better than a flat dark finish, and they stay compatible with whatever tile and hardware arrive in the next renovation. A white or light wood vanity is a decision that stays easy to live with.</p>

<p>Darker and more saturated finishes move in smaller numbers and behave differently — they anchor a room rather than open it, and they reward good lighting. In a powder room with no natural light, a deep finish can look dramatic or can look like a cave, and the difference is usually the lighting, not the cabinet.</p>

<h2>What demand does not tell you</h2>
<p>Two things worth saying plainly. Popularity is partly a supply story: a finish offered across more models and more widths will always show more movement than one offered in two sizes, so the chart rewards range as well as taste. And a ninety-day window catches seasonality — finishes do not move evenly across a year, and a reading taken in spring will not match one taken in November.</p>

<p>So read it as a signal, not a verdict. It is one more input, and it is a more honest one than a list somebody wrote once and left alone.</p>

<h2>Still deciding?</h2>
<p>If you are torn between two finishes, order samples — a finish in your own bathroom light is worth more than any chart. And if you want an opinion, tell us the two you are weighing and what the room gets for light, and we will tell you which one we would put in our own house, and why.</p>

<div class="inspo-cta"><p>Narrowed it down to two? Tell us the room and we will give you a straight answer.</p><a href="/pages/contact-us">Ask us</a></div>

<h2>Before you order</h2>
<p>Whatever finish you land on, the measurements are what decide whether the project goes smoothly. Read <a href="/inspiration/bathroom-vanity-measuring-mistakes">the ten measuring mistakes we see most</a> first, and if the cabinet is going between two walls, read it twice.</p>

<p>Browse <a href="/collections/bathroom-vanities">all bathroom vanities</a>, or see <a href="/inspiration/real-wood-bathroom-vanity-guide">how to tell real wood on any vanity</a>.</p>',
 'What Is Selling Right Now: Bathroom Vanity Finishes | BVO',
 'Live demand data on bathroom vanity finishes across the collections we carry, updated automatically over a rolling 90-day window — and how to read it.',
 1, 1050, 'inspiration');

-- ── Verify ───────────────────────────────────────────────────
SELECT slug, title, CHAR_LENGTH(content) AS len,
       content LIKE '%data-bvo-panel="finish-demand"%' AS has_marker,
       content LIKE '%inspo-cta%'                      AS has_cta
  FROM pages WHERE slug = 'whats-selling-right-now';

-- ── Rollback ─────────────────────────────────────────────────
-- DELETE FROM pages WHERE slug = 'whats-selling-right-now';
