// Keep checks on the stable public Kit origin. Preview/deployment URLs may
// require platform sign-in. No protection credential is accepted or forwarded.
export const PRODUCTION_ORIGIN = "https://kit-app-build.vercel.app";
export const REVISION_HEADER = "x-calendar-revision";

export function fullRevision(value) {
  return typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
}

// No public download or rendering request needs this header. A CI probe
// receives a receipt only when it already knows the exact production revision.
export function acknowledgeRevision(req, res) {
  const expected = req.headers?.[REVISION_HEADER];
  if (expected === undefined) return;
  res.setHeader("Cache-Control", "no-store");
  if (process.env.VERCEL_ENV === "production" && fullRevision(expected) &&
      expected === process.env.VERCEL_GIT_COMMIT_SHA) {
    res.setHeader(REVISION_HEADER, expected);
  }
}
