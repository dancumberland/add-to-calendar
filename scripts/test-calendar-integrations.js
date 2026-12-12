#!/usr/bin/env node
import "dotenv/config";
import { verifyIntegrationResults } from "../utils/integrationResults.js";
import { manualRequest } from "./manual-request.js";

try {
  const { result, revision } = await manualRequest("/api/test-calendars");
  console.log(verifyIntegrationResults(result, revision));
} catch {
  console.error("Calendar check failed. Verify the production revision and test credentials.");
  process.exitCode = 1;
}
