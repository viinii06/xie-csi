"use server";

import { refresh, updateTag } from "next/cache";
import { EVENTS_TAG } from "@/lib/events";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth/member";
import {
  canDeleteEvents,
  canManageEvents,
  daysBetween,
  istLocalToIso,
  slugify,
  textToQuestions,
  type EventStatus,
  type ExtraQuestion,
} from "@/lib/portal/events";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Every write goes through the member's own session, so Row Level Security has the
// final say on who may create, edit or delete. The checks here give clear messages.

export type EventFormState =
  | { status: "idle" }
  | { status: "saved"; at: number }
  | { status: "error"; message: string; fields?: Record<string, string>; values: Record<string, string> };

const STATUSES: EventStatus[] = ["draft", "published", "completed", "cancelled"];
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** Creates an event (no id) or saves changes to one. */
export async function saveEvent(eventId: string | null, _prev: EventFormState, formData: FormData): Promise<EventFormState> {
  const member = await requireMember();
  const values: Record<string, string> = {};
  for (const [k, v] of formData) if (typeof v === "string" && !k.startsWith("$")) values[k] = v;
  const get = (k: string) => (values[k] ?? "").trim();
  const fail = (message: string, fields?: Record<string, string>): EventFormState => ({ status: "error", message, fields, values });

  if (!canManageEvents(member)) return fail("Only admins and the event management team can change events.");

  const supabase = await createSupabaseServerClient();
  let current: { slug: string; status: EventStatus; extra_questions: ExtraQuestion[] } | null = null;
  if (eventId) {
    const { data } = await supabase.from("events").select("slug, status, extra_questions").eq("id", eventId).maybeSingle();
    if (!data) return fail("This event no longer exists.");
    current = data;
  }

  const title = get("title").replace(/\s+/g, " ");
  const slug = slugify(get("slug") || title);
  const startsOn = get("starts_on");
  const endsOn = get("ends_on") || startsOn;
  const dailyStart = get("daily_start");
  const dailyEnd = get("daily_end");
  const status = (get("status") || current?.status || "draft") as EventStatus;

  const fields: Record<string, string> = {};
  if (title.length < 3 || title.length > 120) fields.title = "Use 3 to 120 characters.";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fields.slug = "Use lowercase letters, numbers and dashes.";
  if (current && current.status !== "draft" && slug !== current.slug)
    fields.slug = "The link can't change once the event is published: shared links would break.";
  if (!isDate(startsOn)) fields.starts_on = "Pick the first day.";
  if (!isDate(endsOn)) fields.ends_on = "Pick the last day.";
  else if (isDate(startsOn) && endsOn < startsOn) fields.ends_on = "The last day can't be before the first.";
  if (dailyStart && !isTime(dailyStart)) fields.daily_start = "Use a time like 10:00.";
  if (dailyEnd && !isTime(dailyEnd)) fields.daily_end = "Use a time like 12:00.";
  if (Boolean(dailyStart) !== Boolean(dailyEnd)) fields[dailyStart ? "daily_end" : "daily_start"] = "Give both start and end times, or neither.";
  else if (dailyStart && dailyEnd && dailyEnd <= dailyStart) fields.daily_end = "The end time must be after the start.";
  if (!STATUSES.includes(status)) fields.status = "Choose a status.";

  const defaultSessions = isDate(startsOn) && isDate(endsOn) && endsOn >= startsOn ? daysBetween(startsOn, endsOn) : 1;
  const sessions = get("session_count") ? Number(get("session_count")) : defaultSessions;
  if (!Number.isInteger(sessions) || sessions < 1 || sessions > 60) fields.session_count = "Use a whole number from 1 to 60.";

  const capacity = get("capacity") ? Number(get("capacity")) : null;
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1)) fields.capacity = "Use a whole number, or leave it empty for no limit.";

  const minSessions = get("min_sessions_for_certificate") ? Number(get("min_sessions_for_certificate")) : null;
  if (minSessions !== null && (!Number.isInteger(minSessions) || minSessions < 1 || minSessions > sessions))
    fields.min_sessions_for_certificate = `Use a number from 1 to ${Number.isInteger(sessions) ? sessions : "the session count"}, or leave it empty for every session.`;

  const closesAt = get("registration_closes_at") ? istLocalToIso(get("registration_closes_at")) : null;
  if (get("registration_closes_at") && !closesAt) fields.registration_closes_at = "Pick a date and time.";

  if (Object.keys(fields).length) return fail("Fix the highlighted fields.", fields);

  const row = {
    title,
    slug,
    summary: get("summary") || null,
    description: get("description") || null,
    venue: get("venue") || null,
    led_by: get("led_by") || null,
    starts_on: startsOn,
    ends_on: endsOn,
    session_count: sessions,
    daily_start: dailyStart || null,
    daily_end: dailyEnd || null,
    capacity,
    min_sessions_for_certificate: minSessions,
    certify_walk_ins: values.certify_walk_ins === "on",
    registration_open: values.registration_open === "on",
    registration_closes_at: closesAt,
    extra_questions: textToQuestions(get("extra_questions"), current?.extra_questions ?? []),
    status,
  };

  const result = eventId
    ? await supabase.from("events").update(row).eq("id", eventId).select("id").maybeSingle()
    : await supabase.from("events").insert(row).select("id").single();

  if (result.error) {
    if (result.error.code === "23505") return fail("Another event already uses this link.", { slug: "Choose a different link." });
    if (result.error.code === "42501") return fail("You don't have permission to change events.");
    console.error("saveEvent failed", result.error);
    return fail("The event couldn't be saved. Try again.");
  }
  if (!result.data) return fail("You don't have permission to change this event.");

  // The homepage and calendar files cache public event data: show this change now.
  updateTag(EVENTS_TAG);

  if (!eventId) redirect(`/dashboard/events/${result.data.id}?created=1`);
  refresh();
  return { status: "saved", at: Date.now() };
}

/** Quick actions on the event page: publish, open or close registration, complete, cancel. */
export async function quickUpdate(eventId: string, formData: FormData) {
  const member = await requireMember();
  if (!canManageEvents(member)) return;
  const action = String(formData.get("action") ?? "");
  const patch: Partial<{ status: EventStatus; registration_open: boolean }> | null =
    action === "publish" ? { status: "published" }
    : action === "unpublish" ? { status: "draft", registration_open: false }
    : action === "open" ? { status: "published", registration_open: true }
    : action === "close" ? { registration_open: false }
    : action === "complete" ? { status: "completed", registration_open: false }
    : action === "cancel" ? { status: "cancelled", registration_open: false }
    : null;
  if (!patch) return;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("events").update(patch).eq("id", eventId);
  if (error) console.error("quickUpdate failed", error);
  else updateTag(EVENTS_TAG);
  refresh();
}

/** Admins only, and only drafts nobody has registered for: deleting cascades to registrations. */
export async function deleteEvent(eventId: string) {
  const member = await requireMember();
  if (!canDeleteEvents(member)) return;

  const supabase = await createSupabaseServerClient();
  const { data: event } = await supabase.from("events").select("status").eq("id", eventId).maybeSingle();
  if (!event || event.status !== "draft") return;
  const { count } = await supabase.from("registrations").select("id", { count: "exact", head: true }).eq("event_id", eventId);
  if (count) return;

  const { error } = await supabase.from("events").delete().eq("id", eventId);
  if (error) {
    console.error("deleteEvent failed", error);
    return;
  }
  redirect("/dashboard/events?deleted=1");
}
