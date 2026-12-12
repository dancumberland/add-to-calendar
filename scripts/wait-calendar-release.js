import { setTimeout as pause } from "node:timers/promises";
import { configured } from "../utils/auth.js";
import { releaseStatus } from "../utils/releaseStatus.js";
import { fullRevision } from "../utils/revision.js";

const sha = process.env.GITHUB_SHA;
const token = process.env.VERCEL_TOKEN;
if (!fullRevision(sha) || !configured(token)) throw new Error("Missing release credentials or revision");

for (let attempt = 1; attempt <= 18; attempt++) {
  const result = await releaseStatus(sha, token).catch(() => "waiting");
  if (result === "ready") {
    console.log("Production alias confirmed for this commit");
    break;
  }
  if (result !== "waiting") throw new Error(`Production deployment ${result}`);
  if (attempt === 18) throw new Error("Production alias did not confirm this commit");
  await pause(10000);
}
