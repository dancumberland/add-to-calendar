// The retired writer used a 24-hour TTL. All issued IDs have expired.
// Keep these old links separate from the stateless /api/ics downloads.
export default function handler(req, res) {
  return res.status(410).send("This calendar link has expired.");
}
