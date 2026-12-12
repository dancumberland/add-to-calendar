import { fullRevision, PRODUCTION_ORIGIN, REVISION_HEADER } from "../../utils/revision.js";
// /api/test-calendars/index.js
// Automated testing endpoint for calendar integrations
// Validates that all calendar URLs are generated correctly

import { hasCronAuth, httpsEndpoint, matches } from "../../utils/auth.js";
import { buildIcs } from "../../utils/buildIcs.js";
import { DateTime } from "luxon";
// Shared parser — single source of truth (no more hand-copied subset that drifts).
import { mapTimezoneToIANA, recoverClickedDate } from "../../utils/kitDate.js";

// Test cases covering different scenarios.
// Exported so the suite can be run as pure unit tests locally (no server needed).
export const TEST_CASES = [
  {
    name: "Basic event - Pacific timezone (browser sends midnight Pacific as UTC)",
    // User in Pacific selects Feb 15. Browser sends midnight Pacific as UTC:
    // Feb 15 00:00 Pacific (PST = UTC-8) = Feb 15 08:00 UTC
    settings: {
      title: "Test Event",
      date: "2025-02-15T08:00:00.000Z", // This is Feb 15 midnight in Pacific!
      start_time: "10:00",
      start_ampm: "AM",
      end_time: "11:00",
      end_ampm: "AM",
      tz: "America/Los_Angeles",
      location: "Zoom Meeting",
      description: "Test meeting description"
    },
    expected: {
      googleDateStart: "20250215T180000Z", // 10 AM Pacific = 6 PM UTC
      outlookDateStart: "2025-02-15T18:00:00Z"
    }
  },
  {
    name: "PM event - Eastern timezone (browser sends midnight Eastern as UTC)",
    // User in Eastern selects Mar 20. Browser sends midnight Eastern as UTC:
    // Mar 20 00:00 Eastern (EDT = UTC-4, DST active in March) = Mar 20 04:00 UTC
    settings: {
      title: "Afternoon Call",
      date: "2025-03-20T04:00:00.000Z", // This is Mar 20 midnight in Eastern during DST!
      start_time: "02:30",
      start_ampm: "PM",
      end_time: "03:30",
      end_ampm: "PM",
      tz: "America/New_York",
      location: "Conference Room",
      description: "Team meeting"
    },
    expected: {
      googleDateStart: "20250320T183000Z", // 2:30 PM Eastern = 6:30 PM UTC
      outlookDateStart: "2025-03-20T18:30:00Z"
    }
  },
  {
    name: "Edge case - Midnight event",
    settings: {
      title: "New Year Event",
      date: "2025-01-01T00:00:00.000Z",
      start_time: "12:00",
      start_ampm: "AM",
      end_time: "01:00",
      end_ampm: "AM",
      tz: "UTC",
      location: "Online",
      description: "Midnight celebration"
    },
    expected: {
      googleDateStart: "20250101T000000Z",
      outlookDateStart: "2025-01-01T00:00:00Z"
    }
  },
  {
    name: "Brisbane timezone (ahead of UTC) - simulates browser in GMT+10",
    // User in Brisbane selects Feb 5. Their browser sends midnight Brisbane as UTC:
    // Feb 5 00:00 Brisbane (GMT+10) = Feb 4 14:00 UTC
    settings: {
      title: "Brisbane Event",
      date: "2026-02-04T14:00:00.000Z", // This is Feb 5 midnight in Brisbane!
      start_time: "08:00",
      start_ampm: "AM",
      end_time: "09:00",
      end_ampm: "AM",
      tz: "Australia/Brisbane",
      location: "Brisbane Office",
      description: "Test event for Brisbane timezone"
    },
    expected: {
      // Feb 5 08:00 Brisbane (GMT+10) = Feb 4 22:00 UTC
      googleDateStart: "20260204T220000Z",
      outlookDateStart: "2026-02-04T22:00:00Z"
    }
  },
  {
    name: "Sydney timezone (with DST) - simulates browser in GMT+11",
    // User in Sydney during DST selects Feb 5. Their browser sends midnight Sydney as UTC:
    // Feb 5 00:00 Sydney (GMT+11 during DST) = Feb 4 13:00 UTC
    settings: {
      title: "Sydney Event",
      date: "2026-02-04T13:00:00.000Z", // This is Feb 5 midnight in Sydney during DST!
      start_time: "08:00",
      start_ampm: "AM",
      end_time: "09:00",
      end_ampm: "AM",
      tz: "Australia/Sydney",
      location: "Sydney Office",
      description: "Test event for Sydney timezone during DST"
    },
    expected: {
      // Feb 5 08:00 Sydney (GMT+11 during DST) = Feb 4 21:00 UTC
      googleDateStart: "20260204T210000Z",
      outlookDateStart: "2026-02-04T21:00:00Z"
    }
  },
  {
    name: "India timezone (half-hour offset GMT+5:30) - 1.47 billion users",
    // User in India selects Feb 5. Browser sends midnight IST as UTC:
    // Feb 5 00:00 India (GMT+5:30) = Feb 4 18:30 UTC
    settings: {
      title: "Mumbai Event",
      date: "2026-02-04T18:30:00.000Z", // This is Feb 5 midnight in India!
      start_time: "10:00",
      start_ampm: "AM",
      end_time: "11:00",
      end_ampm: "AM",
      tz: "Asia/Kolkata",
      location: "Mumbai Office",
      description: "Test event for India half-hour timezone"
    },
    expected: {
      // Feb 5 10:00 India (GMT+5:30) = Feb 5 04:30 UTC
      googleDateStart: "20260205T043000Z",
      outlookDateStart: "2026-02-05T04:30:00Z"
    }
  },
  {
    name: "Nepal timezone (45-minute offset GMT+5:45)",
    // User in Nepal selects Feb 5. Browser sends midnight NPT as UTC:
    // Feb 5 00:00 Nepal (GMT+5:45) = Feb 4 18:15 UTC
    settings: {
      title: "Kathmandu Event",
      date: "2026-02-04T18:15:00.000Z", // This is Feb 5 midnight in Nepal!
      start_time: "09:00",
      start_ampm: "AM",
      end_time: "10:00",
      end_ampm: "AM",
      tz: "Asia/Kathmandu",
      location: "Kathmandu",
      description: "Test event for Nepal 45-minute timezone"
    },
    expected: {
      // Feb 5 09:00 Nepal (GMT+5:45) = Feb 5 03:15 UTC
      googleDateStart: "20260205T031500Z",
      outlookDateStart: "2026-02-05T03:15:00Z"
    }
  },
  {
    name: "Phoenix Arizona (no DST, stays GMT-7)",
    // Arizona doesn't observe DST - stays MST year-round
    settings: {
      title: "Phoenix Event",
      date: "2026-07-15T07:00:00.000Z", // July - when most of US is on DST, Arizona is not
      start_time: "09:00",
      start_ampm: "AM",
      end_time: "10:00",
      end_ampm: "AM",
      tz: "America/Phoenix",
      location: "Phoenix, AZ",
      description: "Test event for Arizona no-DST"
    },
    expected: {
      // Jul 15 09:00 Phoenix (GMT-7, no DST) = Jul 15 16:00 UTC
      googleDateStart: "20260715T160000Z",
      outlookDateStart: "2026-07-15T16:00:00Z"
    }
  },
  {
    name: "Adelaide timezone (half-hour offset with DST, GMT+9:30/+10:30)",
    // User in Adelaide during summer (DST) selects Feb 5
    // Feb 5 00:00 Adelaide (GMT+10:30 during DST) = Feb 4 13:30 UTC
    settings: {
      title: "Adelaide Event",
      date: "2026-02-04T13:30:00.000Z", // This is Feb 5 midnight in Adelaide during DST!
      start_time: "10:00",
      start_ampm: "AM",
      end_time: "11:00",
      end_ampm: "AM",
      tz: "Australia/Adelaide",
      location: "Adelaide, SA",
      description: "Test event for Adelaide half-hour timezone with DST"
    },
    expected: {
      // Feb 5 10:00 Adelaide (GMT+10:30 during DST) = Feb 4 23:30 UTC
      googleDateStart: "20260204T233000Z",
      outlookDateStart: "2026-02-04T23:30:00Z"
    }
  },
  {
    name: "Dubai/UAE timezone (GMT+4) - Rails sends 'Abu Dhabi' not 'Dubai'",
    // User in UAE selects Feb 10. Browser sends midnight Dubai as UTC:
    // Feb 10 00:00 Dubai (GMT+4) = Feb 9 20:00 UTC
    settings: {
      title: "Dubai Event",
      date: "2026-02-09T20:00:00.000Z", // This is Feb 10 midnight in Dubai!
      start_time: "7:00",
      start_ampm: "PM",
      end_time: "8:00",
      end_ampm: "PM",
      tz: "Abu Dhabi",  // Rails ActiveSupport name (what Kit actually sends)
      location: "Dubai, UAE",
      description: "Test event for UAE timezone - the Debbie bug"
    },
    expected: {
      // Feb 10 7:00 PM Dubai (GMT+4) = Feb 10 3:00 PM UTC
      googleDateStart: "20260210T150000Z",
      outlookDateStart: "2026-02-10T15:00:00Z"
    }
  },
  {
    name: "Dubai/UAE timezone with offset suffix format",
    // Same event but with the older Kit format that includes GMT offset
    settings: {
      title: "Dubai Event Alt Format",
      date: "2026-02-09T20:00:00.000Z",
      start_time: "7:00",
      start_ampm: "PM",
      end_time: "8:00",
      end_ampm: "PM",
      tz: "Abu Dhabi (GMT+04:00)",  // Alternate format with offset
      location: "Dubai, UAE",
      description: "Test event for UAE timezone with offset format"
    },
    expected: {
      googleDateStart: "20260210T150000Z",
      outlookDateStart: "2026-02-10T15:00:00Z"
    }
  },
  {
    name: "Single-digit hour format (2:00 PM, not 02:00 PM)",
    // Tests that single-digit hours parse correctly
    settings: {
      title: "Afternoon Event",
      date: "2026-03-15T07:00:00.000Z", // Mar 15 midnight Denver
      start_time: "2:00",
      start_ampm: "PM",
      end_time: "3:00",
      end_ampm: "PM",
      tz: "America/Denver",
      location: "Denver, CO",
      description: "Test single-digit hour parsing"
    },
    expected: {
      // Mar 15 2:00 PM Denver (MDT = UTC-6 in March) = Mar 15 8:00 PM UTC
      googleDateStart: "20260315T200000Z",
      outlookDateStart: "2026-03-15T20:00:00Z"
    }
  },
  {
    name: "Kirstin bug: US Eastern user with midnight-UTC date (Mode B)",
    // Kit sends "2026-03-18T00:00:00.000Z" — midnight UTC, NOT midnight Eastern.
    // Without the fix, this converts to March 17 8pm Eastern → wrong date.
    settings: {
      title: "Kirstin's Event",
      date: "2026-03-18T00:00:00.000Z", // Midnight UTC — date IS March 18
      start_time: "10:00",
      start_ampm: "AM",
      end_time: "11:00",
      end_ampm: "AM",
      tz: "Eastern Time (US & Canada)",
      location: "Online",
      description: "Regression test for off-by-one date bug for US users"
    },
    expected: {
      // Mar 18 10:00 AM Eastern (EDT, UTC-4) = Mar 18 14:00 UTC
      googleDateStart: "20260318T140000Z",
      outlookDateStart: "2026-03-18T14:00:00Z"
    }
  },
  {
    name: "Date-only string (no time component) — Mode B",
    // Kit sends just "2026-03-18" with no T or time component at all.
    settings: {
      title: "Date-Only Event",
      date: "2026-03-18", // Plain date, no time
      start_time: "9:00",
      start_ampm: "AM",
      end_time: "10:00",
      end_ampm: "AM",
      tz: "Pacific Time (US & Canada)",
      location: "Seattle",
      description: "Test plain date string handling"
    },
    expected: {
      // Mar 18 9:00 AM Pacific (PDT, UTC-7) = Mar 18 16:00 UTC
      googleDateStart: "20260318T160000Z",
      outlookDateStart: "2026-03-18T16:00:00Z"
    }
  },
  {
    name: "Central Time midnight-UTC — same bug as Kirstin",
    // Another US timezone to verify the fix works broadly
    settings: {
      title: "Central Time Event",
      date: "2026-03-18T00:00:00.000Z",
      start_time: "2:00",
      start_ampm: "PM",
      end_time: "3:00",
      end_ampm: "PM",
      tz: "Central Time (US & Canada)",
      location: "Chicago",
      description: "Verify fix for Central Time users"
    },
    expected: {
      // Mar 18 2:00 PM Central (CDT, UTC-5) = Mar 18 19:00 UTC
      googleDateStart: "20260318T190000Z",
      outlookDateStart: "2026-03-18T19:00:00Z"
    }
  },
  {
    name: "Browser TZ ≠ Account TZ: Central browser, Pacific account (Kirstin bug v2)",
    // Kirstin is in Central Time but manages a client's Kit account set to Pacific.
    // Kit sends midnight Central as UTC: 2026-03-18T05:00:00.000Z (CDT = UTC-5)
    // Without the max() fix, this converts to Pacific → Mar 17 10pm → wrong date.
    // With max(utcDate, tzDate) = max(Mar 18, Mar 17) = Mar 18 ✓
    settings: {
      title: "Cross-TZ Event",
      date: "2026-03-18T05:00:00.000Z",
      start_time: "10:00",
      start_ampm: "AM",
      end_time: "11:00",
      end_ampm: "AM",
      tz: "America/Los_Angeles",
      location: "Online",
      description: "Regression test for browser TZ ≠ account TZ"
    },
    expected: {
      // Mar 18 10:00 AM Pacific (PDT, UTC-7) = Mar 18 17:00 UTC
      googleDateStart: "20260318T170000Z",
      outlookDateStart: "2026-03-18T17:00:00Z"
    }
  },
  // ===== V2 FORMAT TESTS (Kit April 2026+) =====
  // New format: start (ISO local datetime), duration (minutes), timezone (IANA)
  {
    name: "V2: Basic event — Central timezone, 60-minute duration",
    settings: {
      title: "V2 Test Event",
      start: "2026-04-10T10:00:00",
      duration: "60",
      timezone: "America/Chicago",
    },
    expected: {
      // Apr 10 10:00 AM Central (CDT, UTC-5) = Apr 10 15:00 UTC
      googleDateStart: "20260410T150000Z",
      outlookDateStart: "2026-04-10T15:00:00Z"
    }
  },
  {
    name: "V2: PM event — Eastern timezone, 90-minute duration",
    settings: {
      title: "V2 PM Event",
      start: "2026-04-10T14:30:00",
      duration: "90",
      timezone: "America/New_York",
    },
    expected: {
      // Apr 10 2:30 PM Eastern (EDT, UTC-4) = Apr 10 18:30 UTC
      googleDateStart: "20260410T183000Z",
      outlookDateStart: "2026-04-10T18:30:00Z"
    }
  },
  {
    name: "V2: UTC+ timezone — Sydney",
    settings: {
      title: "V2 Sydney Event",
      start: "2026-04-10T09:00:00",
      duration: "60",
      timezone: "Australia/Sydney",
    },
    expected: {
      // Apr 10 is in AEST (UTC+10, no DST in April). 09:00 AEST = Apr 9 23:00 UTC
      googleDateStart: "20260409T230000Z",
      outlookDateStart: "2026-04-09T23:00:00Z"
    }
  },
  {
    name: "V2: Half-hour offset — India",
    settings: {
      title: "V2 India Event",
      start: "2026-04-10T15:00:00",
      duration: "45",
      timezone: "Asia/Kolkata",
    },
    expected: {
      // Apr 10 3:00 PM IST (UTC+5:30) = Apr 10 09:30 UTC
      googleDateStart: "20260410T093000Z",
      outlookDateStart: "2026-04-10T09:30:00Z"
    }
  },
  {
    name: "V2: Arizona (no DST) in summer",
    settings: {
      title: "V2 Phoenix Event",
      start: "2026-07-15T09:00:00",
      duration: "60",
      timezone: "America/Phoenix",
    },
    expected: {
      // Jul 15 09:00 Phoenix (GMT-7, no DST) = Jul 15 16:00 UTC
      googleDateStart: "20260715T160000Z",
      outlookDateStart: "2026-07-15T16:00:00Z"
    }
  },
  // ===== BROWSER EAST OF EVENT TZ (the Helsinki→London class, June 2026) =====
  // Kit encodes midnight in the creator's BROWSER tz as UTC. When the browser is EAST
  // of UTC and the event tz is WEST of the browser, the old max(utcDate, tzDate) logic
  // landed a day early. recoverClickedDate() rounds to the nearest UTC midnight instead.
  {
    name: "Helsinki browser → London event (THE reported bug) — shows July 14, not 13",
    // Helsinki (EEST, UTC+3 in July) midnight Jul 14 = Jul 13 21:00 UTC. Event tz London.
    settings: {
      title: "London Event",
      date: "2026-07-13T21:00:00.000Z",
      start_time: "10:00", start_ampm: "AM", end_time: "11:00", end_ampm: "AM",
      tz: "London",
      location: "London, UK",
      description: "Regression: browser east of event tz",
    },
    expected: {
      // Jul 14 10:00 London (BST, UTC+1) = Jul 14 09:00 UTC
      googleDateStart: "20260714T090000Z",
      outlookDateStart: "2026-07-14T09:00:00Z",
    },
  },
  {
    name: "Helsinki browser → Helsinki event (control — the 'switch to Helsinki fixes it' case)",
    settings: {
      title: "Helsinki Event",
      date: "2026-07-13T21:00:00.000Z",
      start_time: "10:00", start_ampm: "AM", end_time: "11:00", end_ampm: "AM",
      tz: "Helsinki",
      location: "Helsinki, FI",
      description: "Control: browser tz == event tz",
    },
    expected: {
      // Jul 14 10:00 Helsinki (EEST, UTC+3) = Jul 14 07:00 UTC
      googleDateStart: "20260714T070000Z",
      outlookDateStart: "2026-07-14T07:00:00Z",
    },
  },
  {
    name: "Dubai browser → London event — date holds at July 14",
    // Dubai (UTC+4) midnight Jul 14 = Jul 13 20:00 UTC. Event tz London.
    settings: {
      title: "London from Dubai",
      date: "2026-07-13T20:00:00.000Z",
      start_time: "10:00", start_ampm: "AM", end_time: "11:00", end_ampm: "AM",
      tz: "London",
      location: "London, UK",
      description: "Browser east of event tz (Gulf → UK)",
    },
    expected: {
      googleDateStart: "20260714T090000Z",
      outlookDateStart: "2026-07-14T09:00:00Z",
    },
  },
  {
    name: "Sydney browser → Tokyo event — date holds at Jan 20",
    // Sydney (AEDT, UTC+11 in Jan) midnight Jan 20 = Jan 19 13:00 UTC. Event tz Tokyo.
    settings: {
      title: "Tokyo from Sydney",
      date: "2026-01-19T13:00:00.000Z",
      start_time: "10:00", start_ampm: "AM", end_time: "11:00", end_ampm: "AM",
      tz: "Tokyo",
      location: "Tokyo, JP",
      description: "Browser east of event tz (AU → JP)",
    },
    expected: {
      // Jan 20 10:00 Tokyo (UTC+9, no DST) = Jan 20 01:00 UTC
      googleDateStart: "20260120T010000Z",
      outlookDateStart: "2026-01-20T01:00:00Z",
    },
  },
  {
    name: "India browser (half-hour) → London event — date holds at July 14",
    // India (UTC+5:30) midnight Jul 14 = Jul 13 18:30 UTC. Event tz London.
    settings: {
      title: "London from Mumbai",
      date: "2026-07-13T18:30:00.000Z",
      start_time: "10:00", start_ampm: "AM", end_time: "11:00", end_ampm: "AM",
      tz: "London",
      location: "London, UK",
      description: "Half-hour browser offset, east of event tz",
    },
    expected: {
      googleDateStart: "20260714T090000Z",
      outlookDateStart: "2026-07-14T09:00:00Z",
    },
  },
  {
    name: "US Pacific browser → London event (browser WEST — must NOT regress)",
    // Pacific (PDT, UTC-7) midnight Jul 14 = Jul 14 07:00 UTC. Event tz London.
    settings: {
      title: "London from California",
      date: "2026-07-14T07:00:00.000Z",
      start_time: "10:00", start_ampm: "AM", end_time: "11:00", end_ampm: "AM",
      tz: "London",
      location: "London, UK",
      description: "Browser west of UTC — old logic already correct, keep it",
    },
    expected: {
      googleDateStart: "20260714T090000Z",
      outlookDateStart: "2026-07-14T09:00:00Z",
    },
  },
  {
    name: "Brisbane browser → Eastern event — corrects the spec's old 'Mode C' (April 15, not 14)",
    // Brisbane (UTC+10) midnight Apr 15 = Apr 14 14:00 UTC. Event tz Eastern.
    // The creator clicked the 15th and wants the 15th.
    settings: {
      title: "Eastern from Brisbane",
      date: "2026-04-14T14:00:00.000Z",
      start_time: "10:00", start_ampm: "AM", end_time: "11:00", end_ampm: "AM",
      tz: "Eastern Time (US & Canada)",
      location: "Online",
      description: "Browser far east of event tz",
    },
    expected: {
      // Apr 15 10:00 Eastern (EDT, UTC-4) = Apr 15 14:00 UTC
      googleDateStart: "20260415T140000Z",
      outlookDateStart: "2026-04-15T14:00:00Z",
    },
  },
  // ===== COMBINED / WINDOWS-STYLE LABEL ("London, Dublin (GMT+00:00)") =====
  // If Kit sends a grouped label instead of a bare Rails name, resolveTimezone extracts
  // the first known city → Europe/London (DST-aware), NOT a fixed UTC+0 offset.
  {
    name: "Combined label 'London, Dublin (GMT+00:00)' — WINTER (GMT, no DST)",
    // Helsinki (EET, UTC+2 in winter) midnight Jan 14 = Jan 13 22:00 UTC.
    settings: {
      title: "London winter",
      date: "2026-01-13T22:00:00.000Z",
      start_time: "10:00", start_ampm: "AM", end_time: "11:00", end_ampm: "AM",
      tz: "London, Dublin (GMT+00:00)",
      location: "London, UK",
      description: "Combined label resolves to Europe/London",
    },
    expected: {
      // Jan 14 10:00 London (GMT, UTC+0) = Jan 14 10:00 UTC
      googleDateStart: "20260114T100000Z",
      outlookDateStart: "2026-01-14T10:00:00Z",
    },
  },
  {
    name: "Combined label 'London, Dublin (GMT+00:00)' — SUMMER (BST, DST) proves DST-aware",
    // Helsinki (EEST, UTC+3 in July) midnight Jul 14 = Jul 13 21:00 UTC.
    // A fixed UTC+0 fallback would give 10:00Z (wrong); Europe/London gives 09:00Z.
    settings: {
      title: "London summer",
      date: "2026-07-13T21:00:00.000Z",
      start_time: "10:00", start_ampm: "AM", end_time: "11:00", end_ampm: "AM",
      tz: "London, Dublin (GMT+00:00)",
      location: "London, UK",
      description: "Combined label honors British Summer Time",
    },
    expected: {
      // Jul 14 10:00 London (BST, UTC+1) = Jul 14 09:00 UTC
      googleDateStart: "20260714T090000Z",
      outlookDateStart: "2026-07-14T09:00:00Z",
    },
  },
];

// mapTimezoneToIANA + recoverClickedDate are imported from utils/kitDate.js (top of file)
// so this suite exercises the REAL production parser, not a copy.

// ---------------------------------------------------------------------------
// HTTP TEST CASES — actually hit the live endpoints over the network.
// These catch bugs that unit tests miss (e.g., the double-decodeURIComponent
// bug that broke Apple Calendar for % characters in descriptions).
// ---------------------------------------------------------------------------
const HTTP_TEST_CASES = [
  {
    name: "ICS endpoint — basic request",
    params: { title: "Test Event", start: "2026-04-10T14:00:00.000Z", end: "2026-04-10T15:00:00.000Z" },
    expect: { status: 200, hasVcalendar: true },
  },
  {
    name: "ICS endpoint — description with % sign (regression: double-decode bug)",
    params: {
      title: "Health Check",
      start: "2026-04-10T14:00:00.000Z",
      end: "2026-04-10T15:00:00.000Z",
      description: "Save 20% off — limited time!",
    },
    expect: { status: 200, hasVcalendar: true },
  },
  {
    name: "ICS endpoint — special chars in title (&, ', \")",
    params: {
      title: "Q&A Session: \"Dan's\" talk",
      start: "2026-04-10T14:00:00.000Z",
      end: "2026-04-10T15:00:00.000Z",
    },
    expect: { status: 200, hasVcalendar: true },
  },
  {
    name: "ICS endpoint — missing required params returns 400",
    params: { title: "Test Event" }, // missing start and end
    expect: { status: 400, hasVcalendar: false },
  },
  {
    name: "Full pipeline: calendar-block POST → parse HTML → fetch ICS URL",
    fullPipeline: true,
    settings: {
      title: "Full Pipeline Test",
      date: "2026-04-15T00:00:00.000Z",
      start_time: "10:00",
      start_ampm: "AM",
      end_time: "11:00",
      end_ampm: "AM",
      tz: "Eastern Time (US & Canada)",
      location: "Online",
      description: "Testing 100% of the pipeline",
    },
    expect: { icsStatus: 200, hasVcalendar: true },
  },
  {
    name: "Full pipeline V2: calendar-block POST (v2 format) → parse HTML → fetch ICS URL",
    fullPipeline: true,
    settings: {
      title: "V2 Pipeline Test",
      start: "2026-04-15T10:00:00",
      duration: "60",
      timezone: "America/New_York",
      location: "Online",
      description: "Testing v2 format pipeline",
    },
    expect: { icsStatus: 200, hasVcalendar: true },
  },
];

async function runHttpTest(test, revision) {
  // A promotion can race this suite. Every response (even an expected 400)
  // must acknowledge this same release, without forwarding app credentials.
  const baseUrl = PRODUCTION_ORIGIN;
  async function check(url, options = {}) {
    if (new URL(url).origin !== baseUrl) throw new Error("Unexpected test origin");
    const response = await fetch(url, {
      ...options, redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { ...options.headers, [REVISION_HEADER]: revision },
    });
    if (response.headers.get(REVISION_HEADER) !== revision) throw new Error("Release changed during check");
    return response;
  }

  const result = { name: test.name, passed: true, errors: [], details: {}, httpTest: true };

  try {
    if (test.fullPipeline) {
      // ---- Full pipeline: generate HTML, extract ICS URL, fetch it ----
      const blockResp = await check(`${baseUrl}/api/calendar-block`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: test.settings }),
      });
      const blockData = await blockResp.json();

      if (blockData.code === 500) {
        result.passed = false;
        result.errors.push(`calendar-block returned error: ${blockData.errors?.[0] || "unknown"}`);
        return result;
      }

      const html = blockData.html || "";
      const icsMatch = html.match(/href="(https?:\/\/[^"]+\/api\/ics[^"]+)"/);
      if (!icsMatch) {
        result.passed = false;
        result.errors.push("ICS URL not found in calendar-block HTML response");
        return result;
      }

      const icsUrl = icsMatch[1];
      result.details.icsUrl = icsUrl;

      const icsResp = await check(icsUrl);
      result.details.icsStatus = icsResp.status;

      if (icsResp.status !== 200) {
        result.passed = false;
        result.errors.push(`ICS fetch returned HTTP ${icsResp.status} (expected 200)`);
        return result;
      }

      const icsBody = await icsResp.text();
      if (!icsBody.includes("BEGIN:VCALENDAR") || !icsBody.includes("END:VCALENDAR")) {
        result.passed = false;
        result.errors.push("ICS response body missing BEGIN/END:VCALENDAR");
      }
      if (!icsBody.includes("BEGIN:VEVENT")) {
        result.passed = false;
        result.errors.push("ICS response body missing BEGIN:VEVENT");
      }
      result.details.icsValid = result.passed;

    } else {
      // ---- Direct ICS endpoint test ----
      const params = new URLSearchParams(test.params);
      const url = `${baseUrl}/api/ics?${params}`;
      result.details.url = url;

      const resp = await check(url);
      result.details.status = resp.status;

      if (resp.status !== test.expect.status) {
        result.passed = false;
        result.errors.push(`Expected HTTP ${test.expect.status}, got ${resp.status}`);
        return result;
      }

      if (test.expect.hasVcalendar) {
        const body = await resp.text();
        if (!body.includes("BEGIN:VCALENDAR")) {
          result.passed = false;
          result.errors.push("Response body missing BEGIN:VCALENDAR");
        }
      }
    }
  } catch (e) {
    result.passed = false;
    result.errors.push(`Fetch exception: ${e.message}`);
  }

  return result;
}

export function runTest(testCase) {
  const { name, settings, expected } = testCase;
  const results = { name, passed: true, errors: [], details: {} };

  try {
    // Detect v2 format (start/duration/timezone) vs v1 (date/start_time/etc.)
    const isV2 = !!(settings.start && settings.duration && settings.timezone);

    let startDateTime, ianaTimezone;

    if (isV2) {
      // V2: clean ISO local datetime + IANA timezone
      ianaTimezone = settings.timezone;
      startDateTime = DateTime.fromISO(settings.start, { zone: ianaTimezone });
    } else {
      // V1: legacy date parsing — delegates to the shared parser (single source of truth).
      ianaTimezone = mapTimezoneToIANA(settings.tz);
      const { date: datePart } = recoverClickedDate(settings.date, ianaTimezone);
      const fullStartString = `${datePart} ${settings.start_time} ${settings.start_ampm}`;
      startDateTime = DateTime.fromFormat(fullStartString, 'yyyy-MM-dd h:mm a', { zone: ianaTimezone });
    }

    if (!startDateTime.isValid) {
      results.passed = false;
      results.errors.push(`Invalid start datetime: ${startDateTime.invalidReason}`);
      return results;
    }

    // Test Google format
    const googleFormat = startDateTime.toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'");
    results.details.googleFormat = googleFormat;
    if (expected.googleDateStart && googleFormat !== expected.googleDateStart) {
      results.passed = false;
      results.errors.push(`Google format mismatch: expected ${expected.googleDateStart}, got ${googleFormat}`);
    }

    // Test Outlook format (ISO 8601)
    const outlookFormat = startDateTime.toUTC().toISO({ suppressMilliseconds: true });
    results.details.outlookFormat = outlookFormat;
    if (expected.outlookDateStart && outlookFormat !== expected.outlookDateStart) {
      results.passed = false;
      results.errors.push(`Outlook format mismatch: expected ${expected.outlookDateStart}, got ${outlookFormat}`);
    }

    // Test URL generation
    const googleUrl = new URL("https://calendar.google.com/calendar/render");
    googleUrl.searchParams.set("action", "TEMPLATE");
    googleUrl.searchParams.set("text", settings.title);
    googleUrl.searchParams.set("dates", `${googleFormat}/${googleFormat}`);
    results.details.googleUrl = googleUrl.toString();

    if (!results.details.googleUrl.includes("calendar.google.com")) {
      results.passed = false;
      results.errors.push("Google URL malformed");
    }

    const outlookUrl = new URL("https://outlook.live.com/calendar/deeplink/compose");
    outlookUrl.searchParams.set("startdt", outlookFormat);
    outlookUrl.searchParams.set("subject", settings.title);
    results.details.outlookUrl = outlookUrl.toString();

    if (!results.details.outlookUrl.includes("outlook.live.com")) {
      results.passed = false;
      results.errors.push("Outlook URL malformed");
    }

    const office365Url = new URL("https://outlook.office.com/calendar/deeplink/compose");
    office365Url.searchParams.set("startdt", outlookFormat);
    office365Url.searchParams.set("subject", settings.title);
    results.details.office365Url = office365Url.toString();

    if (!results.details.office365Url.includes("outlook.office.com")) {
      results.passed = false;
      results.errors.push("Office 365 URL malformed");
    }

    // Test ICS generation
    const icsText = buildIcs({
      title: settings.title,
      description: settings.description,
      location: settings.location,
      start: startDateTime.toJSDate(),
      end: startDateTime.plus({ hours: 1 }).toJSDate(),
    });

    if (!icsText.includes("BEGIN:VCALENDAR") || !icsText.includes("END:VCALENDAR")) {
      results.passed = false;
      results.errors.push("ICS format invalid");
    }
    results.details.icsValid = true;

  } catch (error) {
    results.passed = false;
    results.errors.push(`Exception: ${error.message}`);
  }

  return results;
}

async function sendFailureAlert(results) {
  const webhookUrl = httpsEndpoint(process.env.SLACK_WEBHOOK_URL);
  if (!webhookUrl) {
    console.error("SLACK_WEBHOOK_URL not set — cannot send test failure alert");
    return;
  }

  const failedTests = results.tests.filter(t => !t.passed);
  const lines = failedTests.map(t =>
    `• *${t.name}*\n  ${t.errors.join("\n  ")}`
  ).join("\n");

  const payload = {
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: "🚨 Kit Calendar — Test Failures Detected", emoji: true },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${failedTests.length} of ${results.summary.total} tests failed* (${results.duration})\n\n${lines}`,
        },
      },
      {
        type: "context",
        elements: [
          { type: "mrkdwn", text: `Env: ${results.environment} · ${results.timestamp}` },
          { type: "mrkdwn", text: `<https://kit-app-build.vercel.app/api/dashboard|View Dashboard>` },
        ],
      },
    ],
  };

  const resp = await fetch(webhookUrl, {
    redirect: "error",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    throw new Error(`Slack webhook returned ${resp.status}`);
  }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const manual = matches(req.headers?.["x-test-secret"], process.env.WEEKLY_REPORT_SECRET);
  const scheduled = !manual && hasCronAuth(req);
  if (!manual && !scheduled) return res.status(401).json({ error: "Unauthorized" });
  const revision = process.env.VERCEL_GIT_COMMIT_SHA;
  if (process.env.VERCEL_ENV !== "production" || !fullRevision(revision)) {
    return res.status(503).json({ error: "Production revision unavailable" });
  }
  const expected = req.headers?.[REVISION_HEADER];
  if (expected !== undefined && expected !== revision) {
    return res.status(409).json({ error: "Production revision changed" });
  }

  const startTime = Date.now();
  const results = {
    timestamp: new Date().toISOString(),
    environment: process.env.VERCEL_ENV,
    revision,
    tests: [],
    summary: { total: 0, passed: 0, failed: 0, unitTests: 0, httpTests: 0 }
  };

  // Run unit tests (date parsing logic — inline, no HTTP)
  for (const testCase of TEST_CASES) {
    const result = runTest(testCase);
    results.tests.push(result);
    results.summary.total++;
    results.summary.unitTests++;
    if (result.passed) results.summary.passed++;
    else results.summary.failed++;
  }

  // Run HTTP tests (hit real endpoints over the network)
  const httpResults = await Promise.all(HTTP_TEST_CASES.map(t => runHttpTest(t, revision)));
  for (const result of httpResults) {
    results.tests.push(result);
    results.summary.total++;
    results.summary.httpTests++;
    if (result.passed) results.summary.passed++;
    else results.summary.failed++;
  }

  results.duration = `${Date.now() - startTime}ms`;
  results.allPassed = results.summary.failed === 0;

  // Log results
  console.log("Calendar Integration Test Results:", results.summary);

  // Manual and CI checks are silent, including on failure.
  if (scheduled && !results.allPassed) {
    await sendFailureAlert(results).catch(e =>
      console.error("Failed to send test failure alert:", e.message)
    );
  }

  // Return results
  res.setHeader("Content-Type", "application/json");
  return res.status(results.allPassed ? 200 : 500).json(results);
}
