import type { Member } from "@/lib/auth/member";

// Shared by the portal's event screens. Who may do what is enforced by Row Level
// Security in the database; these checks only decide which controls to show.

export type EventStatus = "draft" | "published" | "completed" | "cancelled";
export type ExtraQuestion = { id: string; label: string; required?: boolean };

export type EventRecord = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  venue: string | null;
  led_by: string | null;
  starts_on: string;
  ends_on: string;
  session_count: number;
  daily_start: string | null;
  daily_end: string | null;
  capacity: number | null;
  min_sessions_for_certificate: number | null;
  certify_walk_ins: boolean;
  registration_open: boolean;
  registration_closes_at: string | null;
  extra_questions: ExtraQuestion[];
  status: EventStatus;
};

export const eventColumns =
  "id, slug, title, summary, description, venue, led_by, starts_on, ends_on, session_count, daily_start, daily_end, capacity, min_sessions_for_certificate, certify_walk_ins, registration_open, registration_closes_at, extra_questions, status";

export const statusLabels: Record<EventStatus, string> = {
  draft: "Draft",
  published: "Published",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** Admins and working members of event management create and edit events. */
export const canManageEvents = (m: Member) =>
  m.access === "admin" || (m.team === "event_management" && (m.access === "head" || m.access === "member"));

/** Only admins delete events (and only drafts with no registrations, see deleteEvent). */
export const canDeleteEvents = (m: Member) => m.access === "admin";

/** Mirrors private.can_see_participants(), without the per-event volunteer case. */
export const canSeeParticipants = (m: Member) =>
  m.access === "admin" ||
  m.access === "overseer" ||
  m.access === "treasurer" ||
  m.team === "event_management" ||
  m.team === "documentation" ||
  m.team === "technical";

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");

/** Days from start to end, both included. */
export function daysBetween(startsOn: string, endsOn: string) {
  return Math.round((Date.parse(endsOn) - Date.parse(startsOn)) / 86_400_000) + 1;
}

// Extra questions are edited as plain lines: one question per line, a trailing *
// makes it required. Existing ids are kept by label so stored answers still match.
export function questionsToText(questions: ExtraQuestion[]) {
  return questions.map((q) => `${q.label}${q.required ? " *" : ""}`).join("\n");
}

export function textToQuestions(text: string, previous: ExtraQuestion[]): ExtraQuestion[] {
  const byLabel = new Map(previous.map((q) => [q.label.toLowerCase(), q.id]));
  const used = new Set<string>();
  const out: ExtraQuestion[] = [];
  for (const raw of text.split("\n")) {
    let label = raw.trim();
    if (!label) continue;
    const required = label.endsWith("*");
    if (required) label = label.slice(0, -1).trim();
    if (!label) continue;
    label = label.slice(0, 200);
    let id = byLabel.get(label.toLowerCase()) ?? (slugify(label).slice(0, 40) || "question");
    for (let n = 2; used.has(id); n++) id = `${id.replace(/-\d+$/, "")}-${n}`;
    used.add(id);
    out.push(required ? { id, label, required: true } : { id, label });
  }
  return out;
}

/** "2026-12-20T18:00" typed in IST -> ISO instant. */
export const istLocalToIso = (value: string) => {
  const ms = Date.parse(`${value.slice(0, 16)}:00Z`);
  return Number.isNaN(ms) ? null : new Date(ms - 330 * 60_000).toISOString();
};

/** ISO instant -> "2026-12-20T18:00" in IST, for a datetime-local input. */
export const isoToIstLocal = (iso: string) =>
  new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 16);

export function formatEventDates(e: Pick<EventRecord, "starts_on" | "ends_on" | "daily_start" | "daily_end">) {
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
  const dates =
    e.starts_on === e.ends_on
      ? fmt(e.starts_on, { weekday: "short", day: "numeric", month: "long", year: "numeric" })
      : `${fmt(e.starts_on, { day: "numeric", month: "short" })} – ${fmt(e.ends_on, { day: "numeric", month: "short", year: "numeric" })}`;
  const time = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
  };
  return e.daily_start && e.daily_end ? `${dates}, ${time(e.daily_start)} – ${time(e.daily_end)}` : dates;
}

/** Whether the public form accepts registrations right now (same rule as register_for_event). */
export function isRegistrationLive(e: Pick<EventRecord, "status" | "registration_open" | "registration_closes_at" | "ends_on">) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return (
    e.status === "published" &&
    e.registration_open &&
    e.ends_on >= today &&
    (!e.registration_closes_at || Date.parse(e.registration_closes_at) > Date.now())
  );
}
