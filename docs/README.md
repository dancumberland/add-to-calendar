# Add-to-Calendar Buttons Kit.com Plugin

This project is a content block plugin for the Kit.com platform. It allows Kit creators to easily embed customizable "Add to Calendar" buttons for Google Calendar, Apple Calendar, and Microsoft Outlook into their emails and landing pages.

The backend is built with Node.js and runs on Vercel as a serverless function with public render counters and weekly Slack reports.

---

## 🌟 Features

*   **Three Major Calendar Services:** Generates links for Google, Apple (.ics), and Outlook calendars.
*   **Highly Customizable Buttons:**
    *   **Colors:** Custom background and text colors using a color picker.
    *   **Sizing:** Small, medium, or large button sizes.
    *   **Styling:** Adjustable rounded corners for the buttons.
    *   **Alignment:** Left, center, or right alignment for the button group.
*   **Rich Event Details:**
    *   Event Title, Date, Start/End Times.
    *   15-minute increments for time selection.
    *   Full timezone support.
    *   Location/URL and a description field.
*   **Seamless Kit Integration:**
    *   Works in both Kit emails and landing pages.
    *   Provides a user-friendly placeholder in the editor when event details are missing.
*   **Reporting** counts anonymous renders, including previews and tests.
*   **Downloads** use stateless calendar links. Treat the event details in each link as shareable.

---

## 🛠️ Architecture & How It Works

The application follows a simple client-server model where the Kit.com editor is the client and a Vercel serverless function is the server.

1.  **User Configures:** A Kit user adds the "Add-to-Calendar Buttons" block to their content and fills out the event details (title, time, colors, etc.) in the sidebar.
2.  **Kit Sends Request:** The Kit editor sends a `POST` request to our Vercel function (`/api/calendar-block`) with the user's settings in the JSON body.
3.  **Backend Processes:** The serverless function:
    *   Parses the settings.
    *   Uses the `luxon` library to handle dates and timezones correctly.
    *   Generates the appropriate calendar URLs for Google and Outlook.
    *   Creates a stateless link for Apple Calendar.
    *   Generates the button HTML with inline CSS styles based on the user's customization settings.
4.  **Backend Responds:** The function returns a JSON object containing the generated HTML: `{ "code": 200, "html": "..." }`.
5.  **Kit Renders:** Kit receives the response and injects the HTML directly into the editor, where the user sees their customized buttons.

### Tech Stack

*   **Backend:** Node.js on Vercel Serverless Functions
*   **Dependencies:** `luxon` for date/time manipulation.
*   **Hosting:** Vercel

---

## 📁 File Structure

```
Kit_App_Build/
├── api/
│   ├── calendar-block/
│   │   └── index.js       # Core serverless function with usage tracking
│   ├── ics/
│   │   └── index.js       # Builds .ics from URL parameters
│   └── weekly-report/
│       └── index.js       # Weekly Slack report
├── scripts/
│   ├── preview-weekly-report.js # Read-only report preview
│   └── test-calendar-integrations.js
├── utils/
│   └── buildIcs.js        # Helper utility for .ics file generation (RFC 5545)
├── Support_Site/
│   ├── Notion_Privacy.md  # Privacy Policy
│   └── Notion_Support_Page.md # Support & FAQ
├── .env.example           # Environment variables template
├── vercel.json           # Vercel configuration with cron jobs
├── README.md             # This documentation
├── architecture.md       # High-level design document
└── package.json          # Dependencies and scripts
```

---

## 📚 Developer Resources

*   **Kit Developer Welcome:** [https://developers.kit.com/welcome](https://developers.kit.com/welcome)
*   **Using AI with Kit:** [https://developers.kit.com/kit-app-store/using-ai](https://developers.kit.com/kit-app-store/using-ai)
*   **Kit `llms.txt` for AI Context:** [https://developers.kit.com/llms.txt](https://developers.kit.com/llms.txt)

---

## 📊 Usage Analytics & Weekly Reports

The dashboard and weekly Slack report show public render counts. Anyone can render a block, so these figures include tests, previews and automated traffic. They cannot establish verified Kit usage or unique events. New counters contain no event details. See [storage and retention](architecture.md).

### Configuration and cutover

Use the variable names in `.env.example`. Store credentials in the appropriate secret managers.

1. Set a new independent `DASHBOARD_SECRET` with at least 32 random characters. Sign in at `/api/dashboard` over HTTPS. The server accepts the key by POST and issues a secure HTTP-only cookie for one hour. Rotating the key invalidates all sessions.
2. Rotate `WEEKLY_REPORT_SECRET` in Vercel and GitHub Actions together. Manual report previews require `x-report-secret` and integration checks require `x-test-secret`. The Vercel schedules use `CRON_SECRET` as a bearer token on GET. Backfills require the manual header. No credentials belong in URLs.
3. Retain `SLACK_WEBHOOK_URL`, Vercel KV settings and the CI deployment lookup token `VERCEL_TOKEN`. The old email route is retired. Revoke the previous email webhook at its provider because copies persist in history.
4. Leave optional logging disabled until the receiver requires authenticated HTTPS. Rotate `VPS_LOG_SECRET` at both ends and set `VPS_LOG_URL` to the final HTTPS endpoint without query parameters or redirects. Treat its contents as unverified diagnostics. Keep the old plaintext listener closed.
5. After an approved release, check the signed-in dashboard, a stateless download and the next scheduled reports. If needed, disable optional logging and restrict operational routes before reverting a deployment. Keep revoked credentials disabled. Restore the hardened handlers before reopening operations. Legacy counts remain read-only, so no database rollback is needed.

### Production alias and preview protection

Preserve public access to `https://kit-app-build.vercel.app`. Kit, mailed links and health checks depend on that exact host. Confirm the provider exempts it before changing protection. Never put a protection token in a Kit or calendar link.

The main workflow first checks Vercel metadata for a ready production build whose full revision matches `GITHUB_SHA`. The public alias must then acknowledge that revision on a parameter-free `/api/ics` request (expected HTTP 400). Only then does CI send the app credential. The test endpoint and every public HTTP fixture must confirm the same revision. Enable the production system variables `VERCEL_ENV` and `VERCEL_GIT_COMMIT_SHA`. Missing revision metadata, a sign-in page or a concurrent promotion fail the check.

Branches use offline fixtures. Keep production secrets out of preview environments. The scheduled report and scheduled integration failure path require production and cron authentication. Manual checks use only their app headers. If installing the separate VPS health script, change its existing cron invocation to include `--scheduled` in the same release. Without the flag it prints results locally only.

### Testing

Run `npm ci` and `npm test` with Node 22.15+ for local regression tests using simulated KV, HTTP and Slack. After deploying this version, `npm run test-calendars` and `npm run preview-weekly-report` contact production without sending Slack messages. Each command first confirms the public alias serves the full revision in `GITHUB_SHA` or the current local commit. Run it from the released revision. The integration checks still create anonymous render counts. The preview skips aggregation. Backfill is a separate explicit write.

---

## 🚀 Setup and Deployment

### Prerequisites

*   Node.js (v22.15 or later)
*   A free [Vercel](https://vercel.com) account and the Vercel CLI.

### Local Development

1.  **Install Dependencies:**
    ```bash
    npm install
    ```
2.  **Run the Development Server:**
    ```bash
    npx vercel dev
    ```
    This will start a local server, usually at `http://localhost:3000`.

### Deployment

To deploy the latest changes to production on Vercel, run:

```bash
npx vercel --prod
```

This single command handles the build process and deploys the function to the live URL associated with your Vercel project.

**Test calendar functionality**:
```bash
curl -X POST https://your-deployment-url.vercel.app/api/calendar-block \
  -H "Content-Type: application/json" \
  -d '{"settings": {"title": "Test Event", "date": "2025-01-20", "start_time": "10:00", "start_ampm": "AM", "end_time": "11:00", "end_ampm": "AM", "tz": "America/Los_Angeles"}}'
```

### Keeping Your Deployment Active

Vercel may put serverless functions to sleep after periods of inactivity. This project includes both manual and automated solutions to prevent this:

#### Automated Daily Traffic (Recommended)

An automated cron job runs daily at 2:00 PM to keep the deployment active:

- **Script Location**: `~/scripts/vercel-keepalive.sh`
- **Log File**: `~/scripts/vercel-keepalive.log`
- **Cron Schedule**: `0 14 * * *` (daily at 2 PM)

The automated system:
- Pings the main deployment URL (`https://kit-app-build.vercel.app`)
- Tests the API endpoint (`/api/calendar-block`)
- Logs all results with timestamps
- Runs automatically when your Mac is awake

**Monitor the logs:**
```bash
cat ~/scripts/vercel-keepalive.log
```

**View/edit the cron job:**
```bash
crontab -l  # View current jobs
crontab -e  # Edit schedule
```

#### Manual Traffic Boost

For immediate traffic generation or troubleshooting, use the Windsurf workflow:

```bash
/vercel-traffic-boost
```

This workflow will:
- Send traffic to your main deployment URL
- Ping your API endpoints  
- Send test POST requests to simulate real usage
- Generate multiple requests to show sustained activity
- Check deployment status

**Usage scenarios:**
- When you receive Vercel notices about deployment inactivity
- Before expected traffic to warm up your serverless functions
- To test that your deployment is responding correctly
- As a quick health check for your Kit.com plugin

---

## 🔧 Troubleshooting

### Common Issues

**Deployment Errors**
- Remove any invalid `functions` configuration from `vercel.json`
- Ensure all dependencies are listed in `package.json`
- Redeploy: `vercel --prod`

**Usage Tracking Not Working**
- Verify Vercel KV is enabled for your project
- Check function logs for tracking errors
- Test calendar creation manually to verify tracking code executes

**Button Alignment Issues in Emails**
- Buttons appear left-aligned in emails despite being set to "center" in Kit
- This was fixed in version deployed 08/31/2025 with email-compatible CSS
- Uses `text-align: center` instead of flexbox for better email client support

**Button Text Not Visible**
- Button background shows but text doesn't appear
- Fixed with enhanced CSS including `!important` declarations and WebKit fallbacks
- Resolved in version deployed 08/31/2025

**Outlook Calendar Links Broken**
- "Possible broken links" error when testing Outlook URLs
- Fixed by changing datetime format from ISO to UTC (matches Google Calendar format)  
- Resolved in version deployed 08/31/2025

**12-Week Trend Chart Not Updating**
- Weekly email reports showed incorrect dates (e.g., "Jun 2" instead of current 12-week span)
- Chart displayed weeks from several months ago instead of rolling 12-week window
- Fixed off-by-one error in date calculation (`weekOffset + 1` → `weekOffset`)
- Improved week labels to show week ending dates for clarity
- Resolved in version deployed 08/31/2025

### Monitoring & Logs

**View Vercel Function Logs**:
1. Go to Vercel dashboard → Your project → Functions tab
2. Click on function name to view execution logs
3. Check for errors in cron job execution or API calls

**Check Cron Job Status**:
- Cron jobs run automatically for reports on Fridays at 19:00 UTC and integration checks on Mondays at 12:00 UTC
- View execution in Vercel dashboard under Functions → Cron Jobs

### Data Recovery

If usage data appears lost:
- Daily data expires after 30 days (stored in Vercel KV)
- All-time totals are stored permanently
- Optional diagnostics have separate receiver retention.

---
