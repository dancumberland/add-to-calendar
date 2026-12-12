#!/usr/bin/env node
import "dotenv/config";
import { manualRequest } from "./manual-request.js";

try {
  const { result } = await manualRequest("/api/weekly-report");
  if (result.success !== true || result.preview !== true) throw new Error();
  console.log("Weekly report preview", result.stats);
} catch {
  console.error("Preview unavailable. Verify the production revision and report credentials.");
  process.exitCode = 1;
}
