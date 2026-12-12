import { execFileSync } from "node:child_process";
import { configured } from "../utils/auth.js";
import { aliasMatches } from "../utils/releaseStatus.js";
import { PRODUCTION_ORIGIN, REVISION_HEADER } from "../utils/revision.js";

// Older handlers could notify on a manual request. Require the expected
// production revision on a credential-free download check first.
export async function manualRequest(path) {
  if (!["/api/test-calendars", "/api/weekly-report"].includes(path)) throw new Error("Unexpected endpoint");
  const header = path === "/api/test-calendars" ? "x-test-secret" : "x-report-secret";
  const revision = process.env.GITHUB_SHA ||
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: new URL("..", import.meta.url), encoding: "utf8" }).trim();
  const key = process.env.WEEKLY_REPORT_SECRET;
  if (!configured(key) || !await aliasMatches(revision)) throw new Error("Unavailable release");
  const response = await fetch(new URL(path, PRODUCTION_ORIGIN), {
    headers: { [header]: key, [REVISION_HEADER]: revision },
    redirect: "error", signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error("Calendar check failed");
  return { revision, result: await response.json() };
}
