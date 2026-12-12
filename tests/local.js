import { registerHooks } from "node:module";
import { beforeEach } from "node:test";
import { Settings } from "luxon";

// Only substitute the remote KV client. All endpoint and reporting code is real.
export const data = new Map();
export const reads = [];
export const calls = [];
const transaction = {
  set(key, value, options) {
    if (!options?.nx || !data.has(key)) data.set(key, value);
    return this;
  },
  incr(key) { return this.set(key, (data.get(key) || 0) + 1); },
  expire() { return this; },
  async exec() {},
};
globalThis.localKV = {
  async get(key) { reads.push(key); return data.get(key) ?? null; },
  async set(key, value) { data.set(key, value); },
  multi: () => transaction,
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@vercel/kv") return {
      shortCircuit: true, url: "data:text/javascript,export const kv = globalThis.localKV",
    };
    return next(specifier, context);
  },
});

export function reset() {
  for (const name of ["WEEKLY_REPORT_SECRET", "CRON_SECRET", "DASHBOARD_SECRET",
    "VPS_LOG_URL", "VPS_LOG_SECRET", "SLACK_WEBHOOK_URL", "VERCEL_URL", "VERCEL_GIT_COMMIT_SHA", "VERCEL_ENV", "DEBUG"]) delete process.env[name];
  data.clear();
  reads.length = calls.length = 0;
  Settings.now = () => Date.parse("2026-10-02T12:00:00Z");
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), ...options });
    return new Response("ok");
  };
}

beforeEach(reset);

export async function request(handler, { method = "GET", headers = {}, query = {}, body } = {}) {
  const res = {
    headers: {},
    status(value) { this.code = value; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    end() {},
    send(value) { this.body = value; },
    json(value) { this.body = value; },
  };
  await handler({ method, headers: { host: "local.invalid", ...headers }, query, body }, res);
  return res;
}
