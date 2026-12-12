import { DateTime } from "luxon";
import { getWeeklyTrendPage, getAllTimeStats, aggregateWeeklyData } from "../../utils/analytics.js";
import { REVISION_HEADER } from "../../utils/revision.js";
import { hasCronAuth, httpsEndpoint, matches } from "../../utils/auth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const manual = matches(req.headers?.["x-report-secret"], process.env.WEEKLY_REPORT_SECRET);
  const scheduled = !manual && req.method === "GET" && hasCronAuth(req);
  const backfill = req.query?.backfill === "true";
  if ((!manual && !scheduled) || (backfill && !manual)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (process.env.VERCEL_ENV !== "production") {
    return res.status(503).json({ error: "Production reports only" });
  }

  const expected = req.headers?.[REVISION_HEADER];
  if (expected !== undefined && expected !== process.env.VERCEL_GIT_COMMIT_SHA) {
    return res.status(409).json({ error: "Production revision changed" });
  }

  try {
    if (backfill) {
      const weeks = Math.min(Math.max(Number.parseInt(req.query.weeks, 10) || 4, 1), 8);
      const results = [];
      for (let i = 1; i <= weeks; i++) {
        const target = DateTime.utc().minus({ weeks: i }).toISODate();
        results.push(await aggregateWeeklyData(target, { force: true }));
      }
      return res.status(200).json({ success: true, backfill: results });
    }

    if (manual) {
      const report = await generateWeeklyReport();
      return res.status(200).json({ success: true, preview: true, stats: report.summary });
    }

    const aggregation = await aggregateWeeklyData();
    const report = await generateWeeklyReport();
    await sendSlackReport(report);
    return res.status(200).json({
      success: true, message: "Weekly report sent to Slack", aggregation, stats: report.summary,
    });
  } catch {
    return res.status(500).json({ error: backfill ? "Backfill failed" : "Weekly report failed" });
  }
}

async function generateWeeklyReport() {
  const trendData = await getWeeklyTrendPage();
  const allTimeData = await getAllTimeStats();

  const completedWeeks = trendData.weeklyTotals;
  const thisWeek = completedWeeks[completedWeeks.length - 1];
  const lastWeek = completedWeeks[completedWeeks.length - 2];

  const thisWeekTotal = thisWeek ? thisWeek.total : 0;
  const lastWeekTotal = lastWeek ? lastWeek.total : 0;

  const totalEventsTrend = lastWeekTotal > 0
    ? Math.round(((thisWeekTotal - lastWeekTotal) / lastWeekTotal) * 100)
    : (thisWeekTotal > 0 ? 100 : 0);

  const getTrendIndicator = (trend) => {
    if (trend > 5) return '↗️';
    if (trend < -5) return '↘️';
    return '➡️';
  };

  return {
    period: {
      start: thisWeek ? thisWeek.weekStart : '',
      end: thisWeek ? thisWeek.weekEnd : '',
    },
    summary: {
      thisWeekTotal,
      lastWeekTotal,
      totalEventsTrend,
      trendIndicator: getTrendIndicator(totalEventsTrend),
    },
    allTime: {
      totalEvents: allTimeData.totalEvents,
    },
    weeklyTotals: completedWeeks, // only completed weeks
  };
}

async function sendSlackReport(report) {
  const webhookUrl = httpsEndpoint(process.env.SLACK_WEBHOOK_URL);
  if (!webhookUrl) throw new Error("Slack unavailable");

  const { summary, allTime, period, weeklyTotals } = report;
  const trendSign = summary.totalEventsTrend >= 0 ? '+' : '';

  // Horizontal bar chart — last 8 weeks, plain text (no code block to avoid orange styling)
  const recent8 = weeklyTotals.slice(-8);
  const maxVal = Math.max(...recent8.map(w => w.total), 1);
  const barWidth = 12;
  const padLabel = week => week.weekEnd.slice(5).replace("-", "/");
  const maxCount = Math.max(...recent8.map(w => w.total));
  const countWidth = String(maxCount).length;
  const chartRows = recent8.map((w, i) => {
    if (w.total === null) return `${padLabel(w)}  No data`;
    const filled = Math.round((w.total / maxVal) * barWidth);
    const empty = barWidth - filled;
    const bar = '█'.repeat(filled) + '░'.repeat(empty);
    const count = String(w.total).padStart(countWidth);
    const isLatest = i === recent8.length - 1;
    const isLastWeek = i === recent8.length - 2;
    const suffix = isLatest ? '  ← latest full week' : (isLastWeek ? '  ← prior full week' : '');
    return `${padLabel(w)}  ${bar}  ${count}${suffix}`;
  }).join('\n');

  const payload = {
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: '📅 Add-to-Calendar for Kit — Weekly Report',
          emoji: true,
        },
      },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `${period.start} → ${period.end} · Unverified public renders, including previews and tests`,
          },
        ],
      },
      {
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Latest Full Week*\n${summary.thisWeekTotal}`,
          },
          {
            type: 'mrkdwn',
            text: `*Week-over-Week*\n${summary.trendIndicator} ${trendSign}${summary.totalEventsTrend}%`,
          },
          {
            type: 'mrkdwn',
            text: `*All-Time Total*\n${allTime.totalEvents.toLocaleString()}`,
          },
          {
            type: 'mrkdwn',
            text: `*Prior Full Week*\n${summary.lastWeekTotal}`,
          },
        ],
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*8-Week Trend*\n${chartRows}`,
        },
      },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `<https://kit-app-build.vercel.app/api/dashboard|View Dashboard>`,
          },
        ],
      },
    ],
  };

  const response = await fetch(webhookUrl, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (response.ok) {
    return true;
  } else {
    throw new Error(`Slack webhook failed: ${response.status}`);
  }
}
