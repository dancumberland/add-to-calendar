import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/check-integration-results.js", import.meta.url));
function run(input) {
  const result = spawnSync(process.execPath, [script], {
    input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf8",
    env: { GITHUB_SHA: "a".repeat(40) },
  });
  assert.ifError(result.error);
  return result;
}

const valid = {
  revision: "a".repeat(40), environment: "production",
  summary: { total: 2, passed: 2, failed: 0, unitTests: 1, httpTests: 1 },
  allPassed: true,
  tests: [
    { name: "Date", passed: true, errors: [] },
    { name: "Download", passed: true, errors: [], httpTest: true },
  ],
};

test("CI accepts a complete successful response with both kinds of tests", () => {
  const result = run(valid);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /1 unit, 1 HTTP, 2\/2 total/);
});

test("CI rejects missing, malformed, empty, failed and inconsistent responses", () => {
  const summary = patch => ({ ...valid, summary: { ...valid.summary, ...patch } });
  const fixtures = {
    empty: "",
    prefixOnly: { ...valid, revision: "a".repeat(12) },
    staleDeployment: { ...valid, revision: "a".repeat(39) + "b" },
    preview: { ...valid, environment: "preview" },
    malformed: "PRIVATE-FIXTURE",
    flat: { total: 2, passed: 2, failed: 0 },
    missingSummary: { ...valid, summary: undefined },
    missingStatus: { ...valid, allPassed: undefined },
    missingTests: { ...valid, tests: undefined },
    zero: { ...valid, summary: { total: 0, passed: 0, failed: 0, unitTests: 0, httpTests: 0 }, tests: [], allPassed: true },
    noHttp: summary({ unitTests: 2, httpTests: 0 }),
    noUnits: summary({ unitTests: 0, httpTests: 2 }),
    malformedCount: summary({ total: "2" }),
    partial: summary({ total: 3, passed: 3, unitTests: 2 }),
    failed: { ...summary({ failed: 1, passed: 1 }), allPassed: false },
    wrongFlag: { ...valid, allPassed: false },
    wrongCount: summary({ failed: 1 }),
    wrongCategory: { ...valid, tests: [valid.tests[0], valid.tests[0]] },
    failedDetail: { ...valid, tests: [{ ...valid.tests[0], passed: false }, valid.tests[1]] },
    badDetail: { ...valid, tests: [null, valid.tests[1]] },
    errors: { ...valid, tests: [{ ...valid.tests[0], errors: ["PRIVATE-FIXTURE"] }, valid.tests[1]] },
  };
  for (const [name, fixture] of Object.entries(fixtures)) {
    const result = run(fixture);
    assert.equal(result.status, 1, name);
    assert.equal(result.stdout, "", name);
    assert.doesNotMatch(result.stderr, /PRIVATE-FIXTURE/, name);
  }
});
