import test from "node:test";
import assert from "node:assert/strict";
import { data, reads, calls, request } from "./local.js";
import { PRODUCTION_ORIGIN, REVISION_HEADER } from "../utils/revision.js";
import { verifyIntegrationResults } from "../utils/integrationResults.js";
import ics from "../api/ics/index.js";
import retired from "../api/ics/[id].js";
import suite, { TEST_CASES } from "../api/test-calendars/index.js";
const calendar = (await import("../api/calendar-block/index.js")).default;
const report = (await import("../api/weekly-report/index.js")).default;
const render = settings => request(calendar, { method: "POST", body: { settings } });
const settings = {
  title: "Fixture", start: "2026-04-10T10:00:00", duration: "60", timezone: "America/Chicago",
  description: "Private detail", custom: "Private field",
};

test("expired legacy downloads touch no database and current downloads remain public", async () => {
  assert.equal((await request(retired, { query: { id: "expired" } })).code, 410);
  const query = {
    title: "Team; ⛵," + "📅".repeat(50), description: "Save 20%\\\r\nSecond\nThird\rFourth",
    location: "A,B;C\u0000", start: "2026-04-10T15:00:00.000Z", end: "2026-04-10T16:00:00.000Z",
  };
  const file = await request(ics, { query });
  assert.equal(file.code, 200);
  assert.equal(file.headers["Content-Type"], "text/calendar; charset=utf-8");
  assert.ok(file.body.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[\r\n]/.test(file.body.replaceAll("\r\n", "")));
  for (const line of file.body.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  const lines = file.body.replaceAll("\r\n ", "").split("\r\n");
  assert.ok(lines.includes("SUMMARY:Team\\; ⛵\\," + "📅".repeat(50)));
  assert.ok(lines.includes("DESCRIPTION:Save 20%\\\\\\nSecond\\nThird\\nFourth"));
  assert.ok(lines.includes("LOCATION:A\\,B\\;C"));
  assert.ok(lines.includes("DTSTART:20260410T150000Z"));
  assert.equal((await request(ics, { query: { ...query, title: ["duplicate"] } })).code, 400);
  assert.equal(reads.length + data.size + calls.length, 0);
});

test("both Kit formats work without alerts, shared metric writes or plaintext telemetry", async () => {
  process.env.SLACK_WEBHOOK_URL = "https://slack.invalid/";
  process.env.VPS_LOG_URL = "http://receiver.invalid/log";
  process.env.VPS_LOG_SECRET = "fixture";
  const v1 = { ...TEST_CASES[0].settings, tz: "Unknown zone" };
  for (const input of [v1, settings]) {
    const result = await render(input);
    assert.equal(result.code, 200);
    assert.equal(result.body.code, 200);
    assert.match(result.body.html, /\/api\/ics\?/);
  }
  assert.equal((await render({})).body.code, 200);
  assert.equal((await render({ ...settings, duration: "bad" })).body.code, 500);
  assert.equal(calls.length, 0);
  assert.equal(data.get("public:renders:total"), 2);
  assert.ok([...data.keys()].every(key => key.startsWith("public:renders:")));
  assert.equal(reads.length, 0);
});

test("diagnostics require authenticated HTTPS without redirects or raw payloads", async () => {
  process.env.VPS_LOG_URL = "https://receiver.invalid/log";
  await render(settings);
  assert.equal(calls.length, 0);
  process.env.VPS_LOG_SECRET = "fixture";
  await render(settings);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.url, process.env.VPS_LOG_URL);
    assert.equal(call.redirect, "error");
    assert.equal(call.headers.Authorization, "Bearer fixture");
    assert.equal(JSON.parse(call.body).verified, false);
    assert.doesNotMatch(call.body, /Private|Fixture|settings_snapshot|custom/);
  }
});

test("missing config, empty credentials and old auth paths cannot invoke operations", async () => {
  for (const key of [null, "", " ", "fixture"]) {
    if (key !== null) process.env.WEEKLY_REPORT_SECRET = key;
    for (const handler of [suite, report]) {
      for (const headers of [{}, { "x-vercel-cron": "1" }, { authorization: "Bearer undefined" }]) {
        const response = await request(handler, { headers, query: { secret: key } });
        assert.equal(response.code, 401);
      }
    }
    assert.equal((await request(report, { method: "POST" })).code, 401);
  }
  process.env.CRON_SECRET = "undefined";
  assert.equal((await request(suite, { headers: { authorization: "Bearer undefined" } })).code, 401);
  assert.equal(reads.length + data.size + calls.length, 0);
});

test("only the scheduled report sends Slack, while manual previews retain migration-week history", async () => {
  process.env.VERCEL_ENV = "production";
  process.env.SLACK_WEBHOOK_URL = "https://slack.invalid/";
  process.env.CRON_SECRET = "cron-fixture";
  process.env.WEEKLY_REPORT_SECRET = "manual-fixture";
  data.set("usage:daily:2026-09-21", { count: 21 });
  data.set("public:renders:daily:2026-09-23", 42);
  const headers = { authorization: "Bearer cron-fixture" };
  assert.equal((await request(report, { headers, query: { backfill: "true" } })).code, 401);
  assert.equal((await request(report, { method: "POST", headers })).code, 401);
  const manual = { headers: { "x-report-secret": "manual-fixture" } };
  process.env.VERCEL_GIT_COMMIT_SHA = sha;
  assert.equal((await request(report, { headers: { ...manual.headers, [REVISION_HEADER]: "b".repeat(40) } })).code, 409);
  for (const opts of [manual, { ...manual, method: "POST" }]) {
    const response = await request(report, opts);
    assert.equal(response.code, 200);
    assert.equal(response.body.stats.thisWeekTotal, 63);
    assert.equal(response.body.preview, true);
    assert.equal(calls.length, 0);
    assert.equal(data.has("public:renders:weekly:2026-09-27"), false);
  }
  const sent = await request(report, { headers });
  assert.equal(sent.code, 200);
  assert.equal(sent.body.stats.thisWeekTotal, 63);
  assert.equal(calls.length, 1);
  assert.match(calls[0].body, /Unverified public renders/);
  assert.doesNotMatch(calls[0].body, /secret|fixture/);
  assert.match(calls[0].body, /\/api\/dashboard\|/);
  delete process.env.SLACK_WEBHOOK_URL;
  assert.equal((await request(report, { headers })).code, 500);
  assert.equal(calls.length, 1);
});

const sha = "a".repeat(40);
const testHeaders = { "x-test-secret": "fixture", [REVISION_HEADER]: sha };

test("previews, missing revision and stale checks never call production or send Slack", async () => {
  process.env.WEEKLY_REPORT_SECRET = "fixture";
  process.env.CRON_SECRET = "cron";
  process.env.VERCEL_ENV = "preview";
  process.env.VERCEL_GIT_COMMIT_SHA = sha;
  assert.equal((await request(suite, { headers: testHeaders })).code, 503);
  assert.equal((await request(report, { headers: { authorization: "Bearer cron" } })).code, 503);
  process.env.VERCEL_ENV = "production";
  delete process.env.VERCEL_GIT_COMMIT_SHA;
  assert.equal((await request(suite, { headers: testHeaders })).code, 503);
  process.env.VERCEL_GIT_COMMIT_SHA = sha.slice(0, -1) + "b";
  assert.equal((await request(suite, { headers: testHeaders })).code, 409);
  assert.equal(calls.length + reads.length + data.size, 0);
});

test("CI and manual failures remain silent while scheduled failures retain Slack", async () => {
  process.env.WEEKLY_REPORT_SECRET = "fixture";
  process.env.CRON_SECRET = "cron";
  process.env.SLACK_WEBHOOK_URL = "https://slack.invalid/";
  process.env.VERCEL_ENV = "production";
  process.env.VERCEL_GIT_COMMIT_SHA = sha;
  for (const headers of [testHeaders, { "x-test-secret": "fixture" }]) {
    const response = await request(suite, { headers });
    assert.equal(response.code, 500); // Mock response lacks the revision receipt.
    assert.equal(response.body.summary.failed, 6);
  }
  assert.ok(calls.every(call => call.url.startsWith(PRODUCTION_ORIGIN + "/")));
  const cron = await request(suite, { headers: { authorization: "Bearer cron" } });
  assert.equal(cron.code, 500);
  assert.equal(calls.filter(call => call.url === process.env.SLACK_WEBHOOK_URL).length, 1);
});

test("integration suite checks every production response against the full revision", async () => {
  process.env.WEEKLY_REPORT_SECRET = "fixture";
  process.env.VERCEL_ENV = "production";
  process.env.VERCEL_URL = "protected-deployment.invalid";
  process.env.VERCEL_GIT_COMMIT_SHA = sha;
  let requests = 0;
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, PRODUCTION_ORIGIN);
    assert.equal(options.redirect, "error");
    assert.equal(options.headers[REVISION_HEADER], sha);
    assert.equal(options.headers["x-test-secret"], undefined);
    requests++;
    const headers = { ...options.headers, host: parsed.host };
    const response = parsed.pathname === "/api/calendar-block"
      ? await request(calendar, { headers, method: "POST", body: JSON.parse(options.body) })
      : await request(ics, { headers, query: Object.fromEntries(parsed.searchParams) });
    return { status: response.code, headers: new Headers(response.headers),
      json: () => response.body, text: () => response.body };
  };
  const result = await request(suite, { headers: testHeaders });
  assert.equal(requests, 8);
  assert.equal(result.body.summary.unitTests, TEST_CASES.length);
  assert.equal(result.body.summary.httpTests, 6);
  assert.equal(result.body.summary.failed, 0);
  assert.match(verifyIntegrationResults(result.body, sha), /6 HTTP/);
  assert.equal(result.code, 200);
});

test("manual checks refuse stale handlers before sending an app key", async () => {
  const { manualRequest } = await import("../scripts/manual-request.js");
  process.env.GITHUB_SHA = sha;
  process.env.WEEKLY_REPORT_SECRET = "fixture";
  await assert.rejects(manualRequest("/api/weekly-report"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, PRODUCTION_ORIGIN + "/api/ics");
  assert.deepEqual(calls[0].headers, { [REVISION_HEADER]: sha });
});

test("the current revision permits only the fixed production manual paths", async () => {
  const { manualRequest } = await import("../scripts/manual-request.js");
  process.env.GITHUB_SHA = sha;
  process.env.WEEKLY_REPORT_SECRET = "fixture";
  await assert.rejects(manualRequest("/unexpected"));
  for (const [path, keyHeader] of [["/api/weekly-report", "x-report-secret"], ["/api/test-calendars", "x-test-secret"]]) {
    globalThis.fetch = async (url, options) => {
      if (String(url) === PRODUCTION_ORIGIN + "/api/ics") {
        return new Response(null, { status: 400, headers: { [REVISION_HEADER]: sha } });
      }
      assert.equal(String(url), PRODUCTION_ORIGIN + path);
      assert.equal(options.redirect, "error");
      assert.deepEqual(options.headers, { [keyHeader]: "fixture", [REVISION_HEADER]: sha });
      return Response.json({ success: true });
    };
    assert.equal((await manualRequest(path)).result.success, true);
  }
});
