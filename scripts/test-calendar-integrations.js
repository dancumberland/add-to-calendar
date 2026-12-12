#!/usr/bin/env node
import "dotenv/config";
import { configured, httpsEndpoint } from "../utils/auth.js";

const destination = httpsEndpoint(process.env.REPORT_URL || "https://kit-app-build.vercel.app");
const key = process.env.WEEKLY_REPORT_SECRET;
if (!destination || !configured(key)) {
  throw new Error("Configure an HTTPS REPORT_URL and WEEKLY_REPORT_SECRET");
}
try {
  const response = await fetch(new URL("/api/test-calendars", destination), {
    method: "GET",
    headers: { "x-test-secret": key },
    redirect: "error",
  });
  const result = await response.json();
  if (result.summary) console.log(result.summary);
  for (const test of result.tests || []) {
    if (!test.passed) console.error(test.name, test.errors);
  }
  if (!response.ok || result.allPassed !== true) throw new Error();
  console.log("Calendar integration tests passed");
} catch {
  console.error("Calendar request failed");
  process.exitCode = 1;
}
