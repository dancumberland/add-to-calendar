# Architecture Overview – Kit “Add to Calendar” App

> A living blueprint of how the pieces fit together.  Feel free to append notes as we build.

---

## Goal
Let any **Kit** creator drop fully-styled “Add to Google / Apple / Microsoft Calendar” buttons into an email or landing page.  Recipients click and instantly add the event—with the creator-chosen title, date/time, link, etc.

## Core Components

| # | Component | Purpose |
|---|-----------|---------|
| 1 | **Kit Content-Block Plugin** | Presents a form in the Kit editor so the creator can fill event details.  Triggers backend call and embeds returned HTML. |
| 2 | **Backend (Vercel serverless functions)** | Builds the calendar links & ICS file, then returns the HTML snippet Kit will render. |
| 3 | **ICS Delivery** | Same Vercel function (or static file) serves the `.ics` file used by Apple & Outlook. |
| 4 | **Hosting / Deployment** | Vercel automatically deploys the functions when we push or run `vercel --prod`. |

### 2.1 Backend Endpoints

| Route | Method | What it does |
|-------|--------|-------------|
| `/api/calendar-block` | GET, POST | Returns Kit JSON with calendar buttons. |
| `/api/ics` | GET | Generates a calendar download from the event parameters. |
| `/api/ics/[id]` | Any | Returns 410 for expired legacy IDs without accessing KV. |
| `/api/dashboard` | GET, POST | Signed session, login and logout. |
| `/api/test-calendars` | GET | Authenticated regression runner. |
| `/api/weekly-report` | GET, POST | Authenticated aggregation and Slack report. |

### 2.2 Plugin Settings Schema (shown to creators)
```json
[
  { "id": "title",       "type": "text",      "label": "Event title",  "required": true },
  { "id": "date",        "type": "date",      "label": "Date",         "required": true },
  { "id": "start_time",  "type": "time",      "label": "Start time",   "required": true },
  { "id": "end_time",    "type": "time",      "label": "End time" },
  { "id": "timezone",    "type": "timezone",  "label": "Time zone",     "default": "America/Los_Angeles" },
  { "id": "location",    "type": "text",      "label": "Location / Link" },
  { "id": "description", "type": "textarea",  "label": "Description" }
]
```

## Data Flow (🎈 ELI5 version)
1. **Drag the block in** – Creator opens Kit editor and picks *Calendar Buttons*.
2. **Fill the form** – They type title, choose the date & time.
3. **Kit calls us** – Kit sends those details to `/api/calendar-block`.
4. **We cook the goodies** – Our function mixes the data, bakes an `.ics` cookie, and wraps three colorful buttons in HTML.
5. **Kit shows buttons** – Kit pastes that HTML into the email.
6. **Reader clicks** – Google opens instantly OR their device downloads the `.ics` file (Apple/Outlook).  Everyone’s happy.

## Public render reporting

`trackPublicRender()` increments only numeric counts under `public:renders:`. Daily counts expire after 30 days. The total and first and last UTC dates have no expiry. No public request sends a Slack alert. If configured, the HTTPS receiver gets bounded diagnostics marked unverified. Automated integration checks run separately under authenticated operations.

The weekly job snapshots the previous full week into `public:renders:weekly:YYYY-MM-DD` with a 365-day expiry. Existing `usage:` records remain read-only. A prior closed weekly snapshot takes precedence for its original week. For a week spanning cutover, the new snapshot includes the retained older daily counts exactly once. The all-time count combines both periods. All counts represent unverified activity.

The dashboard and Slack report share `getWeeklyTrendPage()`. Slack shows eight completed weeks. The dashboard uses native HTML meters and forms with scripts disabled. [Configuration and cutover](README.md#configuration-and-cutover) covers credentials and rollback.

`/api/dashboard` supports 8-, 12-, 24-, and 52-week chart ranges. Pages move backward and forward by the selected range, and use completed UTC Monday-Sunday weeks to match the weekly report. The newest page excludes the in-progress week; older-page gaps are left blank when their weekly aggregate has expired rather than being shown as zero. The chart's summary cards always compare the two newest completed weeks.

Weekly aggregate keys have an exact 31,536,000-second TTL from their write time; daily detail keys expire after 2,592,000 seconds. A weekly key may be written several days after its Sunday week-end, when aggregation runs. The dashboard can page back to the all-time first-event week, but expired aggregates cannot be reconstructed; those chart buckets are reported as unavailable.
