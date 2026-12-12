// utils/buildIcs.js
// Very small helper to create an .ics calendar file string (RFC 5545).
// Only supports a basic single-event use-case which is enough for our Add-to-Calendar buttons.

import { v4 as uuidv4 } from 'uuid';
import { DateTime } from 'luxon';

/**
 * Build a UTC timestamp (YYYYMMDDTHHmmssZ) from a Luxon DateTime.
 */
function formatUtc(dt) {
  return dt.toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'");
}

// RFC 5545 sections 3.1 and 3.3.11. Escape TEXT before folding its
// complete content line. A continuation space consumes one UTF-8 octet.
function escapeText(value) {
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
    .replace(/[\\;,]/g, "\\$&")
    .replace(/\r\n?|\n/g, "\\n");
}

function foldLine(line) {
  let output = "";
  let length = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char, "utf8");
    if (length + size > 75) {
      output += "\r\n ";
      length = 1;
    }
    output += char;
    length += size;
  }
  return output;
}

/**
 * Returns raw .ics text.
 * @param {Object} params
 * @param {string} params.title
 * @param {string} params.description
 * @param {string} params.location
 * @param {Date} params.start
 * @param {Date} params.end
 */
export function buildIcs({ title, description = '', location = '', start, end }) {
  const uid = uuidv4();
  const dtstamp = formatUtc(DateTime.utc());
  const dtStart = formatUtc(DateTime.fromJSDate(start));
  const dtEnd = formatUtc(DateTime.fromJSDate(end));

  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kit AddToCalendar//EN",
    "BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${dtstamp}`,
    `DTSTART:${dtStart}`, `DTEND:${dtEnd}`,
    `SUMMARY:${escapeText(title)}`,
    `DESCRIPTION:${escapeText(description)}`,
    `LOCATION:${escapeText(location)}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(foldLine).join("\r\n");
}
