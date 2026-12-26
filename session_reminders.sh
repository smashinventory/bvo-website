#!/bin/bash
# Design-session reminders + the dead-man switch.
#
# ── SCHEDULE ───────────────────────────────────────────────────────────
# hPanel cron line — THE REAL PATH, not a placeholder:
#
#   5 * * * * /bin/bash /home/u222311468/domains/bathroomvanitiesoutlet.com/hbuilds/current/nodejs/session_reminders.sh
#
# ⚠️ IT IS THE PHASE THAT MATTERS, NOT THE FREQUENCY. This was first written as
# `* * * * *` on the reasoning that a dead-man switch should poll constantly.
# The owner pushed back, and the numbers agreed with him:
#
#   EVERY SLOT STARTS AT MINUTE 0. SLOT_STEP_MINS is 60 and the windows are
#   whole hours (noon-5 weekdays, noon-4 Saturday), so the distinct
#   minute-of-hour across every candidate slot is exactly [0].
#
# The escalation fires ESCALATE_AFTER_MIN (5) minutes after an unstarted
# session's start time. If starts are always at HH:00, then HH:05 is the only
# instant the escalation ever needs to run — so hourly at minute 5 has the SAME
# worst-case latency as every-minute polling, at 24 runs a day instead of 1440.
#
# The tempting alternatives are both worse, and for the same reason:
#   `0 * * * *`    a 12:00 session escalates at 13:00 — 58 minutes late
#   `0,30 * * * *` a 12:00 session escalates at 12:30 — 25 minutes late
# Neither is about frequency; both land in the wrong place in the hour.
#
# ⚠️ THIS COUPLING IS LOAD-BEARING AND GATED. If SLOT_STEP_MINS ever stops
# being 60, or a window starts on a half hour, sessions can begin off the hour
# and minute 5 no longer catches them promptly. gate_design_sessions.js asserts
# the coupling so that change cannot land quietly — if it goes red here, the
# cron expression has to change with it (to `5,35 * * * *` for a 30-minute
# step, and so on).
#
# Minute 5 also collides with nothing: jmv_rollup.sh and
# brevo_consent_reconcile.sh fire at minute 0, cart_recovery.sh at minute 12.
# Cron forks rather than queues, so staggering keeps three node processes off
# the same shared-hosting memory ceiling.
#
# Guarded by a lockfile: the job is idempotent at the DB level (every send is
# claimed by a conditional UPDATE) but overlapping runs still waste connections.
set -e
cd "$(dirname "$0")"

# logs/ is gitignored and therefore absent on a fresh deploy. Without this the
# redirect below fails, the job dies before node starts, and the only evidence
# is a silent cron — the exact failure this script exists to prevent.
mkdir -p logs

LOCK=/tmp/bvo_session_reminders.lock
exec 9>"$LOCK"
flock -n 9 || exit 0
node src/jobs/sessionReminders.js >> logs/session_reminders.log 2>&1
