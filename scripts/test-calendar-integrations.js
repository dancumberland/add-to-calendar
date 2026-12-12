#!/usr/bin/env node
import "dotenv/config";
import { verifyIntegrationResults } from "../utils/integrationResults.js";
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
  if (!response.ok) throw new Error();
  console.log(verifyIntegrationResults(await response.json()));
} catch {
  console.error("Calendar integration request or result verification failed");
  process.exitCode = 1;
}
