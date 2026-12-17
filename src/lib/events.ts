import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isRegistrationLive, type EventStatus as RecordStatus } from "@/lib/portal/events";
import { isAuthConfigured } from "@/lib/supabase/config";
import { createSupabasePublicClient } from "@/lib/supabase/public";

// Public event data for the homepage and calendar files, read from public.events.
// The portal is the only place events are edited: publish one there and it appears
// here; it drops off on its own once its last session ends. Row Level Security lets
// the anon client see published and completed events only.

/** Tag on every cached read of public event data. Portal writes expire it. */
export const EVENTS_TAG = "events";

const IST_OFFSET_MIN = 5 * 60 + 30;
const TZ = "Asia/Kolkata";

/** UTC instant for a wall-clock date and time in Asia/Kolkata. */
export function istToUtc(date: string, time: string, addDays = 0) {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d + addDays, hh, mm) - IST_OFFSET_MIN * 60_000);
}

/** Today's date in IST as YYYY-MM-DD. */
const istToday = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });

export type PublicEvent = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  venue: string | null;
  led_by: string | null;
  starts_on: string;
  ends_on: string;
  session_count: number;
  daily_start: string | null;
  daily_end: string | null;
  capacity: number | null;
  registration_open: boolean;
  registration_closes_at: string | null;
  status: RecordStatus;
  updated_at: string;
};

const publicColumns =
  "id, slug, title, summary, venue, led_by, starts_on, ends_on, session_count, daily_start, daily_end, capacity, registration_open, registration_closes_at, status, updated_at";

export type EventStatus = "upcoming" | "running";
export type Registration = "open" | "closed" | "soon";

export type ScheduledEvent = {
  slug: string;
  title: string;
  summary: string | null;
  venue: string | null;
  ledBy: string | null;
  capacity: number | null;
  status: EventStatus;
  registration: Registration;
  /** "23–27 November 2026" */
  dateLabel: string;
  /** Compact form used in the hero's "Next up" line: "23–27 Nov". */
  shortDateLabel: string;
  /** "Monday to Friday", "Saturday", "5 sessions" */
  dayLabel: string;
  /** "10 AM – 12 PM", or null when the event has no fixed hours. */
  timeLabel: string | null;
  multiDay: boolean;
  /** "Starts Mon, 23 Nov" or "On now" */
  startsLabel: string;
};

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * Published events that haven't ended yet, soonest first. Cached and shared by every
 * visitor; re-read every few minutes so "On now" and closing registrations stay
 * accurate, and immediately when the portal changes an event.
 */
export async function getScheduledEvents(): Promise<ScheduledEvent[]> {
  "use cache";
  cacheTag(EVENTS_TAG);
  cacheLife("minutes");

  if (!isAuthConfigured) return [];

  const { data, error } = await createSupabasePublicClient()
    .from("events")
    .select(publicColumns)
    .eq("status", "published")
    .gte("ends_on", istToday())
    .order("starts_on", { ascending: true })
    .order("daily_start", { ascending: true, nullsFirst: true })
    .limit(12);

  if (error) {
    // Never take the homepage down over this section: it shows "no events" instead.
    console.error("getScheduledEvents failed", error);
    return [];
  }

  const now = new Date();
  return (data as PublicEvent[]).flatMap((e) => {
    const view = toScheduled(e, now);
    return view ? [view] : [];
  });
}

/** One public event by slug (published or completed), for its calendar file. */
export async function getPublicEvent(slug: string): Promise<PublicEvent | null> {
  "use cache";
  cacheTag(EVENTS_TAG);
  cacheLife("hours");

  if (!isAuthConfigured || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null;

  const { data, error } = await createSupabasePublicClient()
    .from("events")
    .select(publicColumns)
    .eq("slug", slug)
    .in("status", ["published", "completed"])
    .maybeSingle<PublicEvent>();

  if (error) console.error("getPublicEvent failed", error);
  return data ?? null;
}

// ---------------------------------------------------------------------------
// Presentation
// ---------------------------------------------------------------------------

/** Start and end of the whole event as instants. Without fixed hours, whole IST days. */
export function eventWindow(e: Pick<PublicEvent, "starts_on" | "ends_on" | "daily_start" | "daily_end">) {
  return {
    startsAt: istToUtc(e.starts_on, e.daily_start ?? "00:00"),
    endsAt: e.daily_end ? istToUtc(e.ends_on, e.daily_end) : istToUtc(e.ends_on, "00:00", 1),
  };
}

function toScheduled(e: PublicEvent, now: Date): ScheduledEvent | null {
  const { startsAt, endsAt } = eventWindow(e);
  if (now >= endsAt) return null;
  const status: EventStatus = now >= startsAt ? "running" : "upcoming";

  const closedByDate = e.registration_closes_at !== null && Date.parse(e.registration_closes_at) <= now.getTime();
  const registration: Registration = isRegistrationLive(e)
    ? "open"
    : e.registration_open || closedByDate
      ? "closed"
      : "soon";

  const days = dayCount(e.starts_on, e.ends_on);
  const startWeekday = fmt(e.starts_on, { weekday: "short", day: "numeric", month: "short" });

  return {
    slug: e.slug,
    title: e.title,
    summary: e.summary,
    venue: e.venue,
    ledBy: e.led_by,
    capacity: e.capacity,
    status,
    registration,
    dateLabel: dateRange(e.starts_on, e.ends_on, "long", true),
    shortDateLabel: dateRange(e.starts_on, e.ends_on, "short", false),
    dayLabel: dayLabel(e.starts_on, e.ends_on, e.session_count),
    timeLabel: e.daily_start && e.daily_end ? `${clock(e.daily_start)} – ${clock(e.daily_end)}` : null,
    multiDay: days > 1,
    startsLabel: status === "running" ? "On now" : `Starts ${startWeekday}`,
  };
}

// Dates are calendar days in IST; formatting them as UTC midnight keeps the day fixed.
const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });

const dayCount = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** "23–27 November 2026", "30 November – 4 December 2026", "23 Nov" … */
function dateRange(from: string, to: string, month: "long" | "short", withYear: boolean) {
  const year = withYear ? { year: "numeric" as const } : {};
  if (from === to) return fmt(from, { day: "numeric", month, ...year });
  const [fy, fm] = from.split("-");
  const [ty, tm] = to.split("-");
  const end = fmt(to, { day: "numeric", month, ...year });
  if (fy === ty && fm === tm) return `${Number(from.slice(8))}–${end}`;
  if (fy === ty) return `${fmt(from, { day: "numeric", month })} – ${end}`;
  return `${fmt(from, { day: "numeric", month, ...year })} – ${end}`;
}

function dayLabel(from: string, to: string, sessions: number) {
  const days = dayCount(from, to);
  const weekday = (d: string) => fmt(d, { weekday: "long" });
  if (days === 1) return weekday(from);
  if (days <= 7 && sessions === days) return `${weekday(from)} to ${weekday(to)}`;
  return `${sessions} ${sessions === 1 ? "session" : "sessions"}`;
}

/** "10:00:00" -> "10 AM", "14:30" -> "2:30 PM" */
function clock(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}
