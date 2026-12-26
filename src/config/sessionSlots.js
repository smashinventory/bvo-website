'use strict';
/* ───────────────────────────────────────────────────────────────────────────
 * sessionSlots.js — the complimentary design session: capacity, display
 * throttle, and the questionnaire allow-lists.
 *
 * DATA AND PURE FUNCTIONS. No DB, no clock of its own — every function takes
 * `now` so the gate can execute it against fixed dates instead of grepping it.
 *
 * TWO POLICIES, DELIBERATELY SEPARATE
 * ───────────────────────────────────
 * CAPACITY is how many sessions can actually be run in a day. DISPLAY is how
 * many of the remaining ones any single shopper is shown. They are different
 * numbers and they change for different reasons: capacity rises as the team
 * takes on more (6 -> 12 -> 24), while the display rule stays put because it
 * is about how the offer feels, not about how many people are free.
 *
 * Owner, 2026-12-25: "We will have 6 slots per day, but will only show one of
 * the remaining, 'available' slots to each customer. We are not truly limiting
 * the opportunity to one session a day."
 *
 * So the scarcity is real in feel and false in fact, and that is fine — the
 * capacity behind it is genuine, nobody is turned away, and the display is
 * curating a choice rather than rationing a service.
 *
 * WHY THROTTLING THE DISPLAY IS GOOD FOR MORE THAN SCARCITY
 * ────────────────────────────────────────────────────────
 * One slot is a yes/no decision. Eighteen slots is a scheduling problem. The
 * choice reduction is likely worth more than the scarcity signal.
 *
 * WHAT THIS MODULE DELIBERATELY DOES NOT DO
 * ─────────────────────────────────────────
 * No slot holds. No per-visitor slot pinning. No conflict resolution. Six
 * staff can each take a session, so two bookings at the same hour are two
 * people being busy rather than a clash, and at an expected 2-6 requests a
 * WEEK the collision those mechanisms guard against cannot meaningfully
 * happen. Adding them would be solving for a volume this business does not
 * have. Revisit when it does.
 * ─────────────────────────────────────────────────────────────────────────── */

/* ── Capacity: when sessions can actually run ───────────────────────────────
 * Owner-set hours, 2026-12-25: noon to 5pm Monday to Friday, noon to 4pm
 * Saturday, closed Sunday. Local time, 24h.
 *
 * PER DAY OF WEEK, not one global list, because Saturday is genuinely
 * different. 0 = Sunday. A day absent from this map is closed. */
const WINDOWS_BY_DAY = {
  1: [{ startHour: 12, endHour: 17 }],   // Mon  12, 13, 14, 15, 16
  2: [{ startHour: 12, endHour: 17 }],   // Tue
  3: [{ startHour: 12, endHour: 17 }],   // Wed
  4: [{ startHour: 12, endHour: 17 }],   // Thu
  5: [{ startHour: 12, endHour: 17 }],   // Fri
  6: [{ startHour: 12, endHour: 16 }],   // Sat  12, 13, 14, 15
};

const SLOT_MINUTES   = 45;
const SLOT_STEP_MINS = 60;   // one per hour; the 15 min spare is the buffer

/** Days sessions run, derived from the windows so the two cannot drift. */
const OPEN_DAYS = new Set(Object.keys(WINDOWS_BY_DAY).map(Number));

/** ⚠️ THE HOURS ARE THE REAL CAP, NOT capacityPerDay.
 *  Mon-Fri yields 5 candidate hours and Saturday 4, so a capacityPerDay of 6
 *  never binds — the window length does. Six staff could in principle run two
 *  sessions in the same hour, but the display offers distinct times, so the
 *  practical ceiling is one per hour. At 2-6 requests a week that is ample.
 *  If capacity ever needs to exceed the hours, widen the windows rather than
 *  raising the number: the number alone would do nothing. */
function slotsPerDay(dayOfWeek) {
  return (WINDOWS_BY_DAY[dayOfWeek] || [])
    .reduce((n, w) => n + Math.ceil((w.endHour - w.startHour) / (SLOT_STEP_MINS / 60)), 0);
}

/** Hours of notice required before the next bookable slot. Stops someone
 *  booking a session for eleven minutes from now. */
const MIN_NOTICE_HOURS = 2;

/** How far ahead the booking page will look. */
const HORIZON_DAYS = 7;

/* ── Display: how many of the open slots any one shopper sees ───────────────
 * Index 0 is today, 1 is tomorrow, and so on. The last value repeats for the
 * rest of the horizon. Owner's spec: 1 today, 1 tomorrow, 2, then 3. */
const DISPLAY_PER_DAY = [1, 1, 2, 3];

function displayCountForOffset(dayOffset) {
  if (dayOffset < 0) return 0;
  return DISPLAY_PER_DAY[Math.min(dayOffset, DISPLAY_PER_DAY.length - 1)];
}

/* ── The questionnaire ──────────────────────────────────────────────────────
 * ⚠️ THE ALLOW-LISTS ARE THE VALIDATION. A <select> offering a value is not
 * evidence the value is legitimate — the form is public and anyone can post
 * whatever they like. Every one of these is checked server-side on submit.
 *
 * VARCHAR columns rather than ENUM for the same reason sale_discount_type is
 * VARCHAR: MySQL in non-strict mode stores an EMPTY STRING for an
 * out-of-range ENUM instead of refusing the write, so the database is not a
 * dependable last line. The allow-list here is. */
const BATHROOM_TYPES = Object.freeze({
  master:    'Master / primary bathroom',
  powder:    'Powder room',
  hall:      'Hall bathroom',
  secondary: 'Secondary / guest bathroom',
  basement:  'Basement bathroom',
});

/* Mirrors the catalogue's own size buckets exactly — pathFilters.js FACETS
 * size: 20-, 25, 30, 36, 42, 48, 60, 72, 84+. Matching them means the
 * specialist can pre-pull real candidates before the call rather than
 * translating an answer into a filter by hand.
 *
 * 'unsure' is NOT a gap in the data. It is the single most useful answer on
 * the form: it says the session is a measurement check, which is the service
 * this buyer most needs and the one a competitor's spec table cannot give. */
const APPROX_SIZES = Object.freeze({
  '20-':   'Under 24"',
  '25':    'About 24-25"',
  '30':    'About 30"',
  '36':    'About 36"',
  '42':    'About 42"',
  '48':    'About 48"',
  '60':    'About 60"',
  '72':    'About 72"',
  '84+':   '84" or wider',
  'unsure': "Not sure — I'd like help measuring",
});

/* The sharpest qualifier of the three. '2-4w' is a live buyer; 'later' is a
 * browser. The admin list sorts by this. */
const TIMEFRAMES = Object.freeze({
  '2-4w':  'In 2-4 weeks',
  '4-6w':  'In 4-6 weeks',
  '6-8w':  'In 6-8 weeks',
  'later': 'Later than that',
});

const TIMEFRAME_RANK = Object.freeze({ '2-4w': 0, '4-6w': 1, '6-8w': 2, 'later': 3 });

const STATUSES = Object.freeze(
  ['booked', 'started', 'completed', 'no_show', 'cancelled']);

/** Validate one questionnaire answer. Returns the value, or null.
 *  Never throws, never passes anything through unchecked. */
function validAnswer(field, value) {
  const maps = {
    bathroom_type: BATHROOM_TYPES,
    approx_size:   APPROX_SIZES,
    timeframe:     TIMEFRAMES,
  };
  const map = maps[field];
  if (!map) return null;
  const v = String(value == null ? '' : value).trim();
  return Object.prototype.hasOwnProperty.call(map, v) ? v : null;
}

/* ── TIME ZONE ──────────────────────────────────────────────────────────────
 *
 * ⚠️ THE BUSINESS IS IN EASTERN TIME. THE SERVER IS NOT.
 *
 * This was shipped wrong and caught before anybody could book: the first
 * version built slots with `new Date(y, m, d, 12)`, which means noon in
 * whatever zone the PROCESS happens to run in. Hostinger runs this process on
 * UTC. Measured 2026-12-25: UTC said 2026-12-26 02:04 while Eastern said
 * 2026-12-25 21:04, and the booking page duly announced "Today, Dec 26" at
 * nine in the evening on the 25th.
 *
 * The damage was not only the date label. Every published hour was five hours
 * out: the owner's noon-to-five became 7am-to-noon Eastern, under a caption
 * reading "All times Eastern." Worse, the confirmation email formats with an
 * explicit America/New_York zone, so the PAGE and the EMAIL disagreed about
 * the same booking by five hours.
 *
 * ⚠️ DO NOT "FIX" THIS BY SETTING process.env.TZ. It is one line and it would
 * work here, but every report, cron window and rollup in this app has computed
 * on a UTC clock for months — cart_recovery's sending window, the JMV and WC
 * daily rollups, every CURDATE() comparison. Flipping the process clock
 * silently redefines "day" for all of them. The zone belongs to this feature,
 * so it is declared here and nowhere else.
 *
 * DST is handled by asking Intl what the offset actually is on the date in
 * question, rather than assuming -5. On the second Sunday in March the answer
 * changes and this code does not. */
const BUSINESS_TZ = 'America/New_York';

const _PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: BUSINESS_TZ, hour12: false,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** The business-zone wall clock for a given instant, as plain numbers. */
function zoneParts(date) {
  const p = {};
  for (const { type, value } of _PARTS.formatToParts(date)) p[type] = value;
  const hour = Number(p.hour) % 24;          // Intl can emit "24" at midnight
  return {
    year: Number(p.year), month: Number(p.month), day: Number(p.day),
    hour, minute: Number(p.minute), second: Number(p.second),
    // day-of-week OF THE BUSINESS DATE, not of the server's date
    weekday: new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)))
      .getUTCDay(),
  };
}

/** The zone's UTC offset in ms at a given instant. Negative for Eastern. */
function zoneOffsetMs(date) {
  const p = zoneParts(date);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
       - Math.floor(date.getTime() / 1000) * 1000;
}

/** A business-zone wall clock time -> the real instant it denotes.
 *  Applied twice because the first guess can land on the wrong side of a DST
 *  transition, which changes the offset that should have been used. */
function zonedToUtc(year, month, day, hour) {
  const asIfUtc = Date.UTC(year, month - 1, day, hour, 0, 0);
  let guess = new Date(asIfUtc - zoneOffsetMs(new Date(asIfUtc)));
  const corrected = new Date(asIfUtc - zoneOffsetMs(guess));
  return corrected;
}

/* ── Slot generation ────────────────────────────────────────────────────────
 * Every candidate slot in the horizon, before capacity or display is applied.
 * `now` is injected so this is testable against fixed dates.
 *
 * Days are counted in the BUSINESS zone and hours are business wall-clock
 * hours; what comes out is a real instant (a UTC Date). "Today" means today
 * in Georgia, not today in UTC. */
function candidateSlots(now) {
  const out = [];
  const earliest = new Date(now.getTime() + MIN_NOTICE_HOURS * 3600 * 1000);
  const today = zoneParts(now);

  for (let d = 0; d < HORIZON_DAYS; d++) {
    /* Walk the business calendar by UTC-noon anchors: noon is far enough from
       either DST boundary that adding whole days never skips or repeats one. */
    const anchor = new Date(Date.UTC(today.year, today.month - 1, today.day + d, 12));
    const cal = {
      year: anchor.getUTCFullYear(), month: anchor.getUTCMonth() + 1,
      day: anchor.getUTCDate(), weekday: anchor.getUTCDay(),
    };

    const windows = WINDOWS_BY_DAY[cal.weekday];
    if (!windows) continue;                  // closed that day

    for (const w of windows) {
      for (let h = w.startHour; h < w.endHour; h += SLOT_STEP_MINS / 60) {
        const slot = zonedToUtc(cal.year, cal.month, cal.day, h);
        if (slot < earliest) continue;        // past, or inside the notice window
        out.push({ at: slot, dayOffset: d });
      }
    }
  }
  return out;
}

/** Slots per day that capacity allows, minus what is already booked.
 *  `bookedCounts` is { 'YYYY-MM-DD': n } from the caller's DB query. */
function openSlots(now, bookedCounts = {}, capacityPerDay = 6) {
  const byDay = new Map();
  for (const s of candidateSlots(now)) {
    const key = _dayKey(s.at);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(s);
  }
  const out = [];
  for (const [key, slots] of byDay) {
    const remaining = capacityPerDay - (bookedCounts[key] || 0);
    if (remaining <= 0) continue;
    out.push(...slots.slice(0, remaining));
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Pick `want` items spread evenly across `list`, always including the first.
 *
 *  ⚠️ WHY EVEN SPREAD AND NOT THE FIRST N — this was wrong twice.
 *
 *  First attempt took the first N of each day. With the original three
 *  windows that produced "10:00, 11:00, 14:00" on every single date: three
 *  near-identical morning options, repeated down the page, reading as a
 *  machine filling a grid rather than times somebody chose.
 *
 *  The fix then was a round-robin across windows. The owner's hours of
 *  2026-12-25 — noon to 5 — collapsed three windows into one contiguous
 *  block, which silently turned that round-robin back into first-N and
 *  reintroduced the clustering as "12:00, 13:00, 14:00". A fix that depended
 *  on the shape of the config was not a fix.
 *
 *  Even spread has no such dependency. One window or five, it gives
 *  "12:00, 14:00, 16:00" — a real choice of time of day, and it still reads
 *  as considered.
 *
 *  The first item is always included deliberately: when only one slot is
 *  shown it must be the EARLIEST one. "Today at noon" converts better than
 *  "today at 4pm", and a single mid-afternoon offer looks arbitrary. */
function spreadPick(list, want) {
  if (want <= 0 || list.length === 0) return [];
  if (want >= list.length) return list.slice();
  if (want === 1) return [list[0]];
  const out = [];
  for (let i = 0; i < want; i++) {
    out.push(list[Math.round((i * (list.length - 1)) / (want - 1))]);
  }
  return out;
}

/** What one shopper is shown: the display throttle applied to the open slots. */
function displayedSlots(now, bookedCounts = {}, capacityPerDay = 6) {
  const byDay = new Map();
  for (const s of openSlots(now, bookedCounts, capacityPerDay)) {
    if (!byDay.has(s.dayOffset)) byDay.set(s.dayOffset, []);
    byDay.get(s.dayOffset).push(s);
  }
  const shown = [];
  for (const [dayOffset, slots] of [...byDay.entries()].sort((a, b) => a[0] - b[0])) {
    shown.push(...spreadPick(slots, displayCountForOffset(dayOffset)));
  }
  return shown.sort((a, b) => a.at - b.at);
}

/** Is this exact datetime one the shopper could legitimately have been offered?
 *
 *  ⚠️ THE POSTED DATETIME IS A REQUEST, NEVER A FACT. Without this the form
 *  accepts 3am on a Sunday, or a slot on a day that is already full, because
 *  the <select> is attacker-controlled like every other field. Checked against
 *  openSlots rather than displayedSlots on purpose: the throttle is a display
 *  decision, and a shopper who saw a different slot on an earlier page load
 *  should not be rejected for booking it. */
function isBookableSlot(now, iso, bookedCounts = {}, capacityPerDay = 6) {
  const want = new Date(iso);
  if (isNaN(want.getTime())) return false;
  return openSlots(now, bookedCounts, capacityPerDay)
    .some(s => s.at.getTime() === want.getTime());
}

/** ⚠️ THE BUSINESS DAY, NOT THE SERVER DAY. Capacity is per Eastern day; on a
 *  UTC server a 7pm Eastern session already belongs to tomorrow's date. */
function _dayKey(d) {
  const p = zoneParts(d);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Render an instant in the business zone. Every customer-facing time string
 *  goes through one of these — nothing calls toLocale* without a zone, which
 *  is how "All times Eastern" became false the first time. */
function dayLabel(d) {
  return d.toLocaleDateString('en-US', { timeZone: BUSINESS_TZ, weekday: 'long' });
}
function dateLabel(d) {
  return d.toLocaleDateString('en-US', { timeZone: BUSINESS_TZ, month: 'short', day: 'numeric' });
}
function timeLabel(d) {
  return d.toLocaleTimeString('en-US', { timeZone: BUSINESS_TZ, hour: 'numeric', minute: '2-digit' });
}

module.exports = {
  WINDOWS_BY_DAY, SLOT_MINUTES, SLOT_STEP_MINS, OPEN_DAYS,
  MIN_NOTICE_HOURS, HORIZON_DAYS, DISPLAY_PER_DAY,
  BATHROOM_TYPES, APPROX_SIZES, TIMEFRAMES, TIMEFRAME_RANK, STATUSES,
  displayCountForOffset, validAnswer, slotsPerDay, spreadPick,
  candidateSlots, openSlots, displayedSlots, isBookableSlot,
  BUSINESS_TZ, zoneParts, zonedToUtc, dayLabel, dateLabel, timeLabel,
  _dayKey,
};
