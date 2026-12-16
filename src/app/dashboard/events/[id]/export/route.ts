import { getActiveMember } from "@/lib/auth/member";
import { canSeeParticipants, type ExtraQuestion } from "@/lib/portal/events";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Registrations for one event as a CSV file. Reads through the member's own session,
// so Row Level Security decides which rows come back.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Quote every cell, and stop spreadsheet apps from running a cell as a formula.
const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(_req: Request, ctx: RouteContext<"/dashboard/events/[id]/export">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const { member } = await getActiveMember();
  if (!member) return new Response("Sign in first.", { status: 401 });
  if (!canSeeParticipants(member)) return new Response("Your role can't download participant details.", { status: 403 });

  const supabase = await createSupabaseServerClient();
  const { data: event } = await supabase.from("events").select("slug, extra_questions").eq("id", id).maybeSingle();
  if (!event) return new Response("Not found", { status: 404 });
  const questions = (Array.isArray(event.extra_questions) ? event.extra_questions : []) as ExtraQuestion[];

  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("registrations")
      .select("full_name, email, phone, college, department, year_of_study, roll_no, is_csi_member, source, registered_at, answers")
      .eq("event_id", id)
      .order("registered_at")
      .range(from, from + 999);
    if (error) return new Response("Couldn't read registrations.", { status: 500 });
    rows.push(...data);
    if (data.length < 1000) break;
  }

  const header = ["Name", "Email", "Phone", "College", "Department", "Year", "Roll no.", "CSI member", "Source", "Registered (IST)", ...questions.map((q) => q.label)];
  const lines = rows.map((r) => {
    const answers = (r.answers ?? {}) as Record<string, string>;
    return [
      r.full_name,
      r.email,
      r.phone,
      r.college,
      r.department,
      r.year_of_study,
      r.roll_no,
      r.is_csi_member ? "Yes" : "No",
      r.source,
      new Date(String(r.registered_at)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      ...questions.map((q) => answers[q.id]),
    ]
      .map(cell)
      .join(",");
  });

  // BOM so Excel reads names in other scripts correctly.
  const body = "﻿" + [header.map(cell).join(","), ...lines].join("\r\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${event.slug}-registrations.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
