import test from "node:test";
import assert from "node:assert/strict";
import { data, reads, request } from "./local.js";
const dashboard = (await import("../api/dashboard/index.js")).default;
const key = "fixture-".repeat(5);

async function login() {
  process.env.DASHBOARD_SECRET = key;
  const page = await request(dashboard, { method: "POST", body: { key } });
  assert.equal(page.code, 303);
  assert.equal(page.headers.Location, "/api/dashboard");
  const cookie = page.headers["Set-Cookie"];
  assert.match(cookie, /^__Host-kit-dashboard=.+; Max-Age=3600; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  assert.ok(!cookie.includes(key));
  return cookie.split(";")[0];
}

test("dashboard requires its own key and never authorizes a URL", async () => {
  process.env.WEEKLY_REPORT_SECRET = key;
  assert.equal((await request(dashboard)).code, 503);
  process.env.DASHBOARD_SECRET = key;
  const redirect = await request(dashboard, { query: { secret: key } });
  assert.equal(redirect.headers.Location, "/api/dashboard");
  assert.equal(redirect.headers["Set-Cookie"], undefined);
  assert.equal((await request(dashboard)).code, 401);
  assert.equal((await request(dashboard, { method: "POST", body: { key: "wrong" } })).code, 401);
  assert.equal(reads.length, 0);
});

test("dashboard rejects tampering and expired sessions and clears the cookie on logout", async t => {
  const cookie = await login();
  const wrong = cookie.slice(0, -1) + (cookie.endsWith("a") ? "b" : "a");
  assert.equal((await request(dashboard, { headers: { cookie: wrong } })).code, 401);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 3600000);
  assert.equal((await request(dashboard, { headers: { cookie } })).code, 401);
  assert.equal(reads.length, 0);
  const logout = await request(dashboard, { method: "POST", body: { logout: "1" } });
  assert.match(logout.headers["Set-Cookie"], /Max-Age=0/);
});

test("authenticated dashboard preserves completed weeks, old pages and clean controls", async () => {
  const cookie = await login();
  data.set("usage:total", { firstEvent: "2025-08-19", totalEvents: 12345 });
  data.set("usage:weekly:2026-09-27", { count: 72 });
  for (const weeks of [8, 12, 24, 52, 10]) {
    const page = await request(dashboard, { headers: { cookie }, query: { weeks } });
    assert.equal(page.code, 200);
    assert.match(page.headers["Content-Security-Policy"], /script-src 'none'/);
    assert.equal(page.headers["Referrer-Policy"], "no-referrer");
    assert.match(page.headers["Cache-Control"], /no-store/);
    assert.doesNotMatch(page.body, /<script|https?:|secret/i);
    assert.ok(!page.body.includes(key));
    const expected = weeks === 10 ? 12 : weeks;
    assert.ok(page.body.includes(`value="${expected}" selected`));
    assert.equal(page.body.match(/<li>/g).length, expected);
    assert.match(page.body, /through 2026-09-27/);
    assert.match(page.body, /Sep 21, 2026 – Sep 27, 2026/);
    assert.match(page.body, /Weeks run Monday through Sunday/);
    assert.match(page.body, /Unverified public renders/);
  }
  const older = await request(dashboard, { headers: { cookie }, query: { weeks: "8", page: "1" } });
  assert.match(older.body, /2026-06-08 through 2026-08-02/);
  assert.match(older.body, /name="page" value="2" >← Older/);
  assert.match(older.body, /name="page" value="0" >Newer/);
  assert.match(older.body, /card-value">72</);
  assert.match(older.body, /No data/);
});
