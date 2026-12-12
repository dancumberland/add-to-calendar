import { fullRevision } from "./revision.js";

// Shared by CI and the manual runner. Missing evidence cannot count as a pass.
export function verifyIntegrationResults(result, expected) {
  if (!fullRevision(expected) || result?.revision !== expected || result.environment !== "production") {
    throw new Error("Calendar results do not match the production revision");
  }
  const { summary, tests, allPassed } = result ?? {};
  const { total, passed, failed, unitTests, httpTests } = summary ?? {};
  if (![total, passed, failed, unitTests, httpTests].every(Number.isSafeInteger) ||
      unitTests <= 0 || httpTests <= 0 || total !== unitTests + httpTests ||
      !Array.isArray(tests) || tests.length !== total) {
    throw new Error("Missing or inconsistent calendar test counts");
  }
  if (allPassed !== true || failed !== 0 || passed !== total) {
    throw new Error("Calendar integration suite did not pass");
  }
  let httpCount = 0;
  for (const test of tests) {
    if (typeof test?.name !== "string" || !test.name.trim() || test.passed !== true ||
        !Array.isArray(test.errors) || test.errors.length !== 0 ||
        (test.httpTest !== undefined && typeof test.httpTest !== "boolean")) {
      throw new Error("Missing, failed or malformed individual calendar test");
    }
    if (test.httpTest) httpCount++;
  }
  if (httpCount !== httpTests) throw new Error("Calendar test categories disagree with summary");
  return `Calendar tests passed: ${unitTests} unit, ${httpTests} HTTP, ${passed}/${total} total`;
}
