import test from "node:test";
import assert from "node:assert/strict";
import { releaseStatus } from "../utils/releaseStatus.js";
import { acknowledgeRevision, PRODUCTION_ORIGIN, REVISION_HEADER } from "../utils/revision.js";

const sha = "a".repeat(40);
const stale = sha.slice(0, -1) + "b";
const release = {
  name: "kit-app-build", target: "production", meta: { githubCommitSha: sha },
  state: "READY", url: "protected-deployment.invalid",
};

async function simulate(deployment, receipt = sha, code = 400) {
  const urls = [];
  const status = await releaseStatus(sha, "fixture", async (url, options) => {
    urls.push(url);
    assert.equal(options.redirect, "error");
    if (urls.length === 1) {
      assert.equal(new URL(url).origin, "https://api.vercel.com");
      assert.equal(options.headers.Authorization, "Bearer fixture");
      return Response.json({ deployments: [deployment] });
    }
    assert.equal(url, PRODUCTION_ORIGIN + "/api/ics");
    assert.deepEqual(options.headers, { [REVISION_HEADER]: sha });
    return new Response(null, { status: code, headers: { [REVISION_HEADER]: receipt } });
  });
  return { status, requests: urls.length };
}

test("only this project's ready production release can reach the public alias check", async () => {
  for (const patch of [{ name: "different" }, { target: "preview" }, { state: "BUILDING" },
    { meta: { githubCommitSha: stale } }, { meta: { githubCommitSha: sha.slice(0, 12) } }]) {
    assert.deepEqual(await simulate({ ...release, ...patch }), { status: "waiting", requests: 1 });
  }
  assert.deepEqual(await simulate({ ...release, state: "ERROR" }), { status: "failed", requests: 1 });
});

test("READY still waits for promotion, rejects a sign-in page and uses no bypass secret", async () => {
  assert.equal((await simulate(release, stale)).status, "waiting");
  assert.equal((await simulate(release, "", 200)).status, "waiting");
  assert.equal((await simulate(release, "", 401)).status, "waiting");
  assert.deepEqual(await simulate(release), { status: "ready", requests: 2 });
});

test("ordinary public requests disclose no deployment revision", () => {
  process.env.VERCEL_ENV = "production";
  process.env.VERCEL_GIT_COMMIT_SHA = sha;
  const headers = {};
  const response = { setHeader(name, value) { headers[name] = value; } };
  acknowledgeRevision({ headers: {} }, response);
  assert.deepEqual(headers, {});
  acknowledgeRevision({ headers: { [REVISION_HEADER]: stale } }, response);
  assert.equal(headers[REVISION_HEADER], undefined);
  acknowledgeRevision({ headers: { [REVISION_HEADER]: sha } }, response);
  assert.equal(headers[REVISION_HEADER], sha);
  assert.equal(headers["Cache-Control"], "no-store");
});
