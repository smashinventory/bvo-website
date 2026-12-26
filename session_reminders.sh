#!/bin/bash
# Design-session reminders + the dead-man switch.
#
# ⚠️ EVERY MINUTE, not every five. A 5-minute tick means a session can be up to
# 10 minutes dead before anyone is told, which is past the point where an
# apology still lands. hPanel cron line:
#
#   * * * * * /bin/bash /home/USER/domains/DOMAIN/public_html/session_reminders.sh
#
# Guarded by a lockfile: the job is idempotent at the DB level (every send is
# claimed by a conditional UPDATE) but overlapping runs still waste connections.
set -e
cd "$(dirname "$0")"
LOCK=/tmp/bvo_session_reminders.lock
exec 9>"$LOCK"
flock -n 9 || exit 0
node src/jobs/sessionReminders.js >> logs/session_reminders.log 2>&1
