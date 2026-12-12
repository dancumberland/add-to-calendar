// ABOUTME: Analytics tracking and aggregation for usage metrics
// ABOUTME: Stores daily metrics (short-lived) and weekly aggregates (persistent)
//
// TIMEZONE DESIGN DECISION:
// All analytics use UTC for consistency. This means:
// - Daily counts are based on UTC days, not user local days
// - A user in Brisbane creating an event at 8 AM local (Feb 5) will be counted
//   under Feb 4 UTC if it's before 10 AM Brisbane time (midnight UTC)
// - This is intentional: server-side analytics should use consistent UTC time
//   to avoid DST issues and enable accurate global aggregation
// - No event metadata is retained in the public counters.

import { kv } from "@vercel/kv";
import { DateTime } from "luxon";
import { getDashboardPageWindow } from "./dashboardPaging.js";

// No caller-supplied keys or category values. These separate counters include
// anonymous traffic, previews and synthetic tests. Historical usage:* remains
// read-only and is also treated as unverified in every report.
export async function trackPublicRender() {
  const day = DateTime.utc().toISODate();
  const daily = `public:renders:daily:${day}`;
  await kv.multi()
    .incr(daily).expire(daily, 2592000)
    .incr("public:renders:total")
    .set("public:renders:first", day, { nx: true })
    .set("public:renders:last", day)
    .exec();
}

async function combinedCount(period, date) {
  const [legacy, renders] = await Promise.all([
    kv.get(`usage:${period}:${date}`),
    kv.get(`public:renders:${period}:${date}`),
  ]);
  // New weekly snapshots already include any remaining pre-cutover days.
  if (period === "weekly" && renders != null) return Number(renders);
  if (legacy == null && renders == null) return null;
  return (Number(legacy?.count) || 0) + (Number(renders) || 0);
}

// Aggregate daily data into weekly totals
// Call this at end of week to lock in historical data
// Note: Uses UTC for week boundaries (see design decision at top of file)
export async function aggregateWeeklyData(targetDate = null, { force = false } = {}) {
  const now = DateTime.utc();
  const week = targetDate ? DateTime.fromISO(targetDate, { zone: "utc" }) : now.minus({ weeks: 1 });
  const start = week.startOf("week");
  const end = week.endOf("week").toISODate();
  const key = `public:renders:weekly:${end}`;
  if (start < now.minus({ days: 30 }).startOf("day")) return { status: "expired", week: end };
  if (!force && await kv.get(key) != null) return { status: "already_aggregated", week: end };

  // An existing historical snapshot is authoritative for a closed legacy week.
  if (await kv.get(`usage:weekly:${end}`) != null) return { status: "legacy", week: end };
  const days = await Promise.all(Array.from({ length: 7 }, (_, offset) =>
    combinedCount("daily", start.plus({ days: offset }).toISODate())));
  const count = days.reduce((sum, day) => sum + (Number(day) || 0), 0);
  await kv.set(key, count, { ex: 31536000 });
  return { status: "aggregated", week: end, count };
}

// Return a page of completed Mon-Sun weeks for the dashboard. Page 0 is the
// newest page; increasing page numbers move backwards through retained history.
// The all-time first-event date bounds navigation, while weekly aggregates are
// preferred and recent daily data is used only when an aggregate is not ready.
export async function getWeeklyTrendPage({ weeks = 12, page = 0, firstEvent = null } = {}) {
  const now = DateTime.utc();
  const window = getDashboardPageWindow({ now: now.toJSDate(), firstEvent, weeks, page });
  const weeklyTotals = await Promise.all(window.weekRanges.map(async (range) => {
    const weekEnd = DateTime.fromISO(range.weekEnd, { zone: 'utc' });
    const weekStart = weekEnd.minus({ days: 6 });
    let weekTotal = 0;
    const aggregate = await combinedCount("weekly", range.weekEnd);
    if (aggregate !== null) {
      weekTotal = aggregate;
    } else if (weekStart >= now.minus({ days: 30 }).startOf('day')) {
      // Daily records expire after 30 days, so this fallback only fills recent
      // weeks when the weekly aggregation has not run yet.
      const dayData = await Promise.all(Array.from({ length: 7 }, (_, dayOffset) => {
        const date = weekStart.plus({ days: dayOffset }).toISODate();
        return combinedCount("daily", date);
      }));
      weekTotal = dayData.reduce((sum, day) => sum + (Number(day) || 0), 0);
    } else {
      // A missing old aggregate is not equivalent to zero: weekly keys expire
      // after a year, so preserve the gap rather than implying no usage.
      weekTotal = null;
    }

    return {
      week: `${weekStart.toFormat('MMM d, yyyy')} – ${weekEnd.toFormat('MMM d, yyyy')}`,
      total: weekTotal,
      weekStart: weekStart.toISODate(),
      weekEnd: weekEnd.toISODate(),
    };
  }));

  return {
    weeklyTotals,
    ...window,
  };
}

// Get all-time statistics
export async function getAllTimeStats() {
  const [legacy, total, first, last] = await Promise.all([
    kv.get("usage:total"), kv.get("public:renders:total"),
    kv.get("public:renders:first"), kv.get("public:renders:last"),
  ]);
  return {
    totalEvents: (Number(legacy?.totalEvents) || 0) + (Number(total) || 0),
    firstEvent: legacy?.firstEvent || first,
    lastEventDate: last || legacy?.lastEventDate,
  };
}
