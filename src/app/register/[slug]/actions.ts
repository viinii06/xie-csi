"use server";

import { registrationCopy as copy } from "@/content/registration";
import { isMailConfigured, sendRegistrationEmail } from "@/lib/mail";
import { createSupabaseAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { isAuthConfigured } from "@/lib/supabase/config";
import { createSupabasePublicClient } from "@/lib/supabase/public";

export type FieldName = "full_name" | "email" | "phone" | "college" | "department" | "year_of_study" | "roll_no";

export type RegistrationState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: Partial<Record<FieldName, string>>; values: Record<string, string> }
  | { status: "registered"; email: string; emailSent: boolean }
  | { status: "already"; email: string };

type ExtraQuestion = { id: string; label: string; required?: boolean };

const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const looksLikePhone = (v: string) => /^[0-9+() -]{7,20}$/.test(v) && v.replace(/\D/g, "").length >= 10;

// The public registration form posts here. Registration itself (open/closed,
// capacity, duplicates) is decided by register_for_event() in the database; this
// action validates the fields, calls it, then emails the confirmation.
export async function registerForEvent(
  slug: string,
  _prev: RegistrationState,
  formData: FormData,
): Promise<RegistrationState> {
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  const values: Record<string, string> = {};
  for (const [k, v] of formData) if (typeof v === "string" && !k.startsWith("$")) values[k] = v;

  // Honeypot: people never see or fill this field; simple bots do.
  if (get("website")) return { status: "registered", email: get("email").toLowerCase(), emailSent: true };

  if (!isAuthConfigured) return { status: "error", message: copy.notConfigured, values };

  const input = {
    full_name: get("full_name").replace(/\s+/g, " "),
    email: get("email").toLowerCase(),
    phone: get("phone"),
    college: get("college"),
    department: get("department"),
    year_of_study: get("year_of_study"),
    roll_no: get("roll_no"),
    is_csi_member: formData.get("is_csi_member") === "on",
  };

  const fields: Partial<Record<FieldName, string>> = {};
  if (input.full_name.length < 2 || input.full_name.length > 120) fields.full_name = copy.errors.fullName;
  if (!looksLikeEmail(input.email)) fields.email = copy.errors.email;
  if (!looksLikePhone(input.phone)) fields.phone = copy.errors.phone;
  if (!input.college) fields.college = copy.errors.college;
  if (!input.department) fields.department = copy.errors.department;
  if (!input.year_of_study) fields.year_of_study = copy.errors.year;
  if (Object.keys(fields).length) return { status: "error", message: copy.errors.fixFields, fields, values };

  const supabase = createSupabasePublicClient();

  // Answers to this event's extra questions, keyed by question id.
  const { data: event } = await supabase
    .from("events")
    .select("extra_questions, session_count")
    .eq("slug", slug)
    .maybeSingle();
  const questions = (event?.extra_questions ?? []) as ExtraQuestion[];
  const answers: Record<string, string> = {};
  for (const q of questions) {
    const answer = get(`q_${q.id}`).slice(0, 1000);
    if (q.required && !answer) return { status: "error", message: copy.errors.answerRequired(q.label), values };
    if (answer) answers[q.id] = answer;
  }

  const { data, error } = await supabase
    .rpc("register_for_event", {
      p_event_slug: slug,
      p_full_name: input.full_name,
      p_email: input.email,
      p_phone: input.phone,
      p_college: input.college,
      p_department: input.department,
      p_year_of_study: input.year_of_study,
      p_roll_no: input.roll_no || null,
      p_is_csi_member: input.is_csi_member,
      p_answers: answers,
    })
    .single<{
      registration_id: string;
      already_registered: boolean;
      event_title: string;
      event_starts_on: string;
      event_ends_on: string;
      event_daily_start: string | null;
      event_daily_end: string | null;
      event_venue: string | null;
    }>();

  if (error || !data) {
    const code = error?.message ?? "";
    if (code in copy.rpcErrors) return { status: "error", message: copy.rpcErrors[code as keyof typeof copy.rpcErrors], values };
    console.error("register_for_event failed", error?.code, error?.message);
    return { status: "error", message: copy.errors.failed, values };
  }

  // Already registered: say so, but don't email again, so the form can't be used
  // to send repeated mail to someone else's address.
  if (data.already_registered) return { status: "already", email: input.email };

  const emailSent = await sendConfirmation(data.registration_id, {
    to: input.email,
    fullName: input.full_name,
    details: [
      { label: "Name", value: input.full_name },
      { label: "Email", value: input.email },
      { label: "Phone", value: input.phone },
      { label: "College", value: input.college },
      { label: "Department", value: input.department },
      { label: "Year", value: input.year_of_study },
      ...(input.roll_no ? [{ label: "Roll no.", value: input.roll_no }] : []),
      { label: "CSI member", value: input.is_csi_member ? "Yes" : "No" },
      ...questions.filter((q) => answers[q.id]).map((q) => ({ label: q.label, value: answers[q.id] })),
    ],
    event: {
      slug,
      title: data.event_title,
      startsOn: data.event_starts_on,
      endsOn: data.event_ends_on,
      sessionCount: event?.session_count ?? 1,
      dailyStart: data.event_daily_start,
      dailyEnd: data.event_daily_end,
      venue: data.event_venue,
    },
  });

  return { status: "registered", email: input.email, emailSent };
}

// The registration already stands; a failed email is reported, never fatal.
async function sendConfirmation(registrationId: string, email: Parameters<typeof sendRegistrationEmail>[0]) {
  if (!isMailConfigured) {
    console.warn("Registration saved, but GMAIL_USER / GMAIL_APP_PASSWORD are not set: no confirmation sent.");
    return false;
  }
  try {
    await sendRegistrationEmail(email);
  } catch (err) {
    console.error("Confirmation email failed", err instanceof Error ? err.message : err);
    return false;
  }
  if (isAdminConfigured) {
    const { error } = await createSupabaseAdminClient()
      .from("registrations")
      .update({ confirmation_sent_at: new Date().toISOString() })
      .eq("id", registrationId);
    if (error) console.error("Could not record confirmation_sent_at", error.message);
  }
  return true;
}
