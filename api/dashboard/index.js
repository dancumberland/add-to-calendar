import { createHmac, randomBytes } from "node:crypto";
import { configured, matches } from "../../utils/auth.js";
import { getWeeklyTrendPage, getAllTimeStats } from "../../utils/analytics.js";

const RANGE_OPTIONS = [8, 12, 24, 52];

function numberParam(value, fallback) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? number : fallback;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

const COOKIE = "__Host-kit-dashboard";
const LIFETIME = 3600;
const PATH = "/api/dashboard";

function signature(key, value) {
  return createHmac("sha256", key).update(`kit-dashboard:v1:${value}`).digest("base64url");
}

function hasSession(req, key, now) {
  const cookie = req.headers?.cookie?.split(/;\s*/).find(part => part.startsWith(COOKIE + "="));
  const value = cookie?.slice(COOKIE.length + 1);
  if (!value || !/^\d{10}\.[\w-]{22}\.[\w-]{43}$/.test(value)) return false;
  const [expires, nonce, mac] = value.split(".");
  return Number(expires) > now && Number(expires) <= now + LIFETIME &&
    matches(mac, signature(key, `${expires}.${nonce}`));
}

function login(res, failed = false) {
  return res.status(401).send(`<!DOCTYPE html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kit Calendar sign in</title>
<style>
  body { background:#0f172a; color:#f1f5f9; font:1rem system-ui; padding:1rem }
  form { max-width:22rem; margin:12vh auto; background:#1e293b; padding:1.5rem; border-radius:12px }
  h1 { font-size:1.3rem; margin:0 0 1.5rem }
  input, button { box-sizing:border-box; width:100%; padding:.75rem; margin-top:.6rem; font:inherit; border-radius:.4rem; border:none }
  button { color:white; background:#1d4ed8; cursor:pointer }
</style></head><body><form method="post" action="${PATH}">
<h1>Kit Calendar dashboard</h1>
${failed ? '<p role="alert">Sign-in failed. Check the dashboard key.</p>' : ""}
<label>Dashboard key<input name="key" type="password" autocomplete="current-password" required></label>
<button>Sign in for one hour</button></form></body></html>`);
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  const key = process.env.DASHBOARD_SECRET;
  if (!configured(key) || key.length < 32) return res.status(503).send("Dashboard unavailable");
  const now = Math.floor(Date.now() / 1000);
  if (req.method === "POST") {
    const logout = req.body?.logout === "1";
    if (!logout && !matches(req.body?.key, key)) return login(res, true);
    const payload = `${now + LIFETIME}.${randomBytes(16).toString("base64url")}`;
    const token = logout ? "" : `${payload}.${signature(key, payload)}`;
    res.setHeader("Set-Cookie", `${COOKIE}=${token}; Max-Age=${logout ? 0 : LIFETIME}; Path=/; Secure; HttpOnly; SameSite=Strict`);
    res.setHeader("Location", PATH);
    return res.status(303).end();
  }
  if (req.method !== "GET") return res.status(405).send("Method not allowed");
  if (Object.keys(req.query).some(name => !["weeks", "page"].includes(name))) {
    res.setHeader("Location", PATH);
    return res.status(303).end();
  }
  if (!hasSession(req, key, now)) return login(res);

  const weeks = RANGE_OPTIONS.includes(numberParam(req.query.weeks, 12))
    ? numberParam(req.query.weeks, 12)
    : 12;
  const page = Math.max(0, numberParam(req.query.page, 0));
  let trend;
  let allTimeData;
  let latestTrend;
  try {
    allTimeData = await getAllTimeStats();
    trend = await getWeeklyTrendPage({ weeks, page, firstEvent: allTimeData.firstEvent });
    // The fixed summary cards always compare the latest two completed weeks,
    // regardless of which historic page is selected in the chart.
    latestTrend = weeks === 12 && page === 0
      ? trend
      : await getWeeklyTrendPage({ weeks: 12, page: 0, firstEvent: allTimeData.firstEvent });
  } catch {
    return res.status(503).send("Dashboard data unavailable");
  }

  const completedWeeks = latestTrend.weeklyTotals;
  const thisWeek = completedWeeks.at(-1)?.total ?? 0;
  const lastWeek = completedWeeks.at(-2)?.total ?? 0;
  const allTime = allTimeData.totalEvents ?? 0;
  const wowPct = lastWeek > 0 ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : null;
  const wowSign = wowPct !== null && wowPct >= 0 ? "+" : "";
  const wowColor = wowPct === null ? "#94a3b8" : wowPct >= 0 ? "#22c55e" : "#ef4444";
  const firstEvent = allTimeData.firstEvent ?? "—";
  const lastEvent = allTimeData.lastEventDate ?? "—";
  const max = Math.max(1, ...trend.weeklyTotals.map(row => row.total));
  const rows = trend.weeklyTotals.map(({ week, total }) => `<li>
    <span>${escapeHtml(week)}</span>
    ${total === null ? "<span></span>" : `<meter min="0" max="${max}" value="${total}" aria-label="Public renders"></meter>`}
    <strong>${total === null ? "No data" : total.toLocaleString()}</strong>
  </li>`).join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Kit Calendar — Dashboard</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #0f172a; color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; min-height: 100vh; padding: 32px 24px; }
  main { max-width: 1100px; margin: 0 auto; }
  h1 { font-size: 1.25rem; font-weight: 600; color: #f1f5f9; margin-bottom: 4px; }
  .subtitle { font-size: 0.8rem; color: #a5b4c8; margin-bottom: 28px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 16px; margin-bottom: 32px; }
  .card, .chart-card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; }
  .card { padding: 20px; }
  .card-label { font-size: 0.72rem; color: #a5b4c8; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 8px; }
  .card-value { font-size: 2rem; font-weight: 700; color: #f1f5f9; line-height: 1; }
  .card-sub { font-size: 0.78rem; color: #a5b4c8; margin-top: 6px; }
  .chart-card { padding: 24px; margin-bottom: 24px; }
  .chart-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; flex-wrap: wrap; margin-bottom: 18px; }
  .chart-title { font-size: 0.85rem; font-weight: 600; color: #cbd5e1; margin-bottom: 5px; }
  .period-label, .chart-note { font-size: 0.75rem; color: #a5b4c8; }
  .controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  select, button { border: 1px solid #475569; border-radius: 7px; background: #0f172a; color: #e2e8f0; font: inherit; font-size: 0.8rem; min-height: 36px; padding: 7px 10px; }
  button { cursor: pointer; }
  button:hover:not(:disabled), select:hover { border-color: #3b82f6; }
  button:focus-visible, select:focus-visible { outline: 2px solid #60a5fa; outline-offset: 2px; }
  button:disabled { cursor: not-allowed; color: #a5b4c8; opacity: 0.55; }
  .page-indicator { min-width: 76px; text-align: center; color: #94a3b8; font-size: 0.75rem; }
  li { display: grid; grid-template-columns: 13rem 1fr 5rem; align-items: center; gap: 12px; font-size: .8rem; padding: 6px 0; }
  li strong { text-align: right; grid-column: -2; grid-row: 1; }
  li span:empty { display: none; }
  meter { width: 100%; height: 22px; }
  form { display: flex; align-items: center; gap: .5rem; }
  .logout { float: right; }
  @media (max-width: 560px) { li { grid-template-columns: 1fr auto; gap: 0; } meter { grid-area: 2 / 1 / 3 / 3; } }
  .chart-note { min-height: 1em; margin-top: 10px; }
  .footer { font-size: 0.72rem; color: #a5b4c8; margin-top: 16px; text-align: center; }
  @media (max-width: 560px) { body { padding: 24px 14px; } .chart-card { padding: 17px 13px; } .controls { width: 100%; } .controls select { flex: 1; } }
</style>
</head>
<body>
<main>
<form class="logout" method="post" action="${PATH}"><button name="logout" value="1">Sign out</button></form>
<h1>📅 Kit Calendar</h1>
<div class="subtitle">Unverified public renders, including previews and tests · Generated ${new Date().toISOString().substring(0, 16).replace("T", " ")} UTC</div>
<section class="cards" aria-label="Weekly summary">
  <div class="card"><div class="card-label">Latest Full Week</div><div class="card-value">${thisWeek.toLocaleString()}</div><div class="card-sub">renders</div></div>
  <div class="card"><div class="card-label">Prior Full Week</div><div class="card-value">${lastWeek.toLocaleString()}</div><div class="card-sub">renders</div></div>
  <div class="card"><div class="card-label">Week-over-Week</div><div class="card-value" style="color:${wowColor}">${wowPct !== null ? `${wowSign}${wowPct}%` : "—"}</div><div class="card-sub">${wowPct !== null ? (wowPct >= 0 ? "up from prior full week" : "down from prior full week") : "no prior data"}</div></div>
  <div class="card"><div class="card-label">All-Time</div><div class="card-value">${allTime.toLocaleString()}</div><div class="card-sub">since ${escapeHtml(firstEvent)}</div></div>
</section>
<section class="chart-card" aria-label="Completed week trend chart">
  <div class="chart-head">
    <div><div class="chart-title">Completed-Week Trend</div><div class="period-label">${trend.startDate ? `${escapeHtml(trend.startDate)} through ${escapeHtml(trend.endDate)}` : "No completed weeks available"}</div></div>
    <div class="controls">
      <form method="get" action="${PATH}">
      <label for="range">Show</label>
      <select name="weeks" id="range" aria-label="Weeks shown">
        ${RANGE_OPTIONS.map((option) => `<option value="${option}" ${option === weeks ? "selected" : ""}>${option === 52 ? "1 year" : `${option} weeks`}</option>`).join("")}
      </select>
      <button>Apply</button></form>
      <form method="get" action="${PATH}">
        <input type="hidden" name="weeks" value="${weeks}">
        <button name="page" value="${trend.page + 1}" ${trend.hasPrevious ? "" : "disabled"}>← Older</button>
        <span class="page-indicator">Page ${trend.page + 1} of ${trend.pageCount}</span>
        <button name="page" value="${Math.max(0, trend.page - 1)}" ${trend.hasNext ? "" : "disabled"}>Newer →</button>
      </form>
    </div>
  </div>
  <ol>${rows}</ol>
  <div class="chart-note">Weeks run Monday through Sunday. The current partial week is excluded. No data means the aggregate is unavailable.</div>
</section>
<div class="footer">Last event: ${escapeHtml(lastEvent)} &nbsp;·&nbsp; kit-app-build.vercel.app</div>
</main>
</body>
</html>`;
  return res.status(200).send(html);
}
