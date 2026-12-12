#!/usr/bin/env node
import "dotenv/config";
import { configured, httpsEndpoint } from "../utils/auth.js";

const destination = httpsEndpoint(process.env.REPORT_URL || "https://kit-app-build.vercel.app");
const key = process.env.WEEKLY_REPORT_SECRET;
if (!destination || !configured(key)) {
  throw new Error("Configure an HTTPS REPORT_URL and WEEKLY_REPORT_SECRET");
}
try {
  const response = await fetch(new URL("/api/weekly-report", destination), {
    method: "POST",
    headers: { "x-report-secret": key },
    redirect: "error",
  });
  const result = await response.json();
  if (!response.ok || result.success !== true) throw new Error();
  console.log("Weekly Slack report sent", result.stats);
} catch {
  console.error("Calendar request failed");
  process.exitCode = 1;
}
