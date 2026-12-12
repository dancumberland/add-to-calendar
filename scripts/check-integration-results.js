import { readFileSync } from "node:fs";
import { verifyIntegrationResults } from "../utils/integrationResults.js";

try {
  console.log(verifyIntegrationResults(JSON.parse(readFileSync(0, "utf8")), process.env.GITHUB_SHA));
} catch (error) {
  // Never echo a response body or parser excerpt into the CI log.
  console.error(error instanceof SyntaxError ? "Invalid calendar test JSON" : error.message);
  process.exitCode = 1;
}
