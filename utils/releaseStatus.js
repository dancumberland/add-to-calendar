import { fullRevision, PRODUCTION_ORIGIN, REVISION_HEADER } from "./revision.js";

const deployments = "https://api.vercel.com/v6/deployments?app=kit-app-build&target=production&limit=10";
export async function releaseStatus(sha, token, fetchResponse = fetch) {
  const response = await fetchResponse(deployments, {
    headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10000),
  });
  if (response.status === 401 || response.status === 403) return "unauthorized";
  if (!response.ok) return "waiting";
  const data = await response.json();
  const release = data.deployments.find(d => d.name === "kit-app-build" && d.target === "production" &&
    d.meta?.githubCommitSha === sha);
  if (["ERROR", "CANCELED"].includes(release?.state)) return "failed";
  if (release?.state !== "READY") return "waiting";

  return await aliasMatches(sha, fetchResponse) ? "ready" : "waiting";
}

export async function aliasMatches(sha, fetchResponse = fetch) {
  if (!fullRevision(sha)) return false;
  // A READY deployment can still be waiting for promotion. The empty download
  // request is read-only and returns 400. It sends no credential to the alias.
  const probe = await fetchResponse(`${PRODUCTION_ORIGIN}/api/ics`, {
    headers: { [REVISION_HEADER]: sha }, redirect: "error", signal: AbortSignal.timeout(10000),
  });
  return probe.status === 400 && probe.headers.get(REVISION_HEADER) === sha;
}
