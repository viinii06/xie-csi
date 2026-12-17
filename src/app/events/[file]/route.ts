import { eventWindow, getPublicEvent, istToUtc } from "@/lib/events";
import { siteUrl } from "@/lib/supabase/config";

// Serves /events/<slug>.ics so people can add a published event to their calendar.
// Event data comes from the database (public.events), the same source as the homepage.

export async function GET(_req: Request, ctx: RouteContext<"/events/[file]">) {
  const { file } = await ctx.params;
  const slug = file.endsWith(".ics") ? file.slice(0, -4) : "";
  const event = slug ? await getPublicEvent(slug) : null;
  if (!event) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

  const days = Math.round((Date.parse(event.ends_on) - Date.parse(event.starts_on)) / 86_400_000) + 1;
  const { startsAt } = eventWindow(event);

  // Fixed hours repeat daily; without them the event is one all-day block.
  const timing =
    event.daily_start && event.daily_end
      ? [
          `DTSTART:${utc(startsAt)}`,
          `DTEND:${utc(istToUtc(event.starts_on, event.daily_end))}`,
          ...(days > 1 ? [`RRULE:FREQ=DAILY;COUNT=${days}`] : []),
        ]
      : [`DTSTART;VALUE=DATE:${compactDate(event.starts_on)}`, `DTEND;VALUE=DATE:${compactDate(nextDay(event.ends_on))}`];

  const description = [event.summary, event.led_by && `Led by ${event.led_by}.`].filter(Boolean).join(" ");
  const location = [event.venue, "Xavier Institute of Engineering", "Mumbai"].filter(Boolean).join(", ");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//XIE-CSI//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.id}@xie-csi`,
    `DTSTAMP:${utc(new Date(event.updated_at))}`,
    `LAST-MODIFIED:${utc(new Date(event.updated_at))}`,
    ...timing,
    `SUMMARY:${text(`${event.title} (XIE-CSI)`)}`,
    `LOCATION:${text(location)}`,
    ...(description ? [`DESCRIPTION:${text(description)}`] : []),
    `URL:${siteUrl}/#events`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}.ics"`,
      "Cache-Control": "public, max-age=300",
    },
  });
}

// UTC timestamps (…Z) need no VTIMEZONE block, so every calendar app shows the right IST time.
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const compactDate = (d: string) => d.replaceAll("-", "");
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** RFC 5545 TEXT escaping. */
const text = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** RFC 5545 line folding: at most 75 octets a line, continuation lines start with a space. */
function fold(line: string) {
  const bytes = new TextEncoder();
  if (bytes.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = bytes.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (size + n > limit) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join("\r\n ");
}
