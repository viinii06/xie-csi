import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EventForm } from "@/components/portal/event-form";
import { PortalNav } from "@/components/portal/portal-nav";
import { requireMember } from "@/lib/auth/member";
import {
  canDeleteEvents,
  canManageEvents,
  canSeeParticipants,
  eventColumns,
  formatEventDates,
  isoToIstLocal,
  isRegistrationLive,
  questionsToText,
  statusLabels,
  type EventRecord,
} from "@/lib/portal/events";
import { siteUrl } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { deleteEvent, quickUpdate } from "../actions";

export const metadata: Metadata = {
  title: "Event · XIE-CSI portal",
  robots: { index: false, follow: false },
};

export default function EventPage({ params, searchParams }: PageProps<"/dashboard/events/[id]">) {
  return (
    <>
      <PortalNav current="/dashboard/events" />
      <main id="main" className="px-gutter pb-20 pt-7 md:pt-12">
        <div className="max-w-[64rem]">
          <Link href="/dashboard/events" className="link text-[0.9375rem] font-medium">
            ← All events
          </Link>
          <Suspense fallback={<p className="mt-6 text-ink-soft">Loading event…</p>}>
            <EventDetail params={params} searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
    </>
  );
}

type Registration = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  college: string | null;
  department: string | null;
  year_of_study: string | null;
  roll_no: string | null;
  source: "online" | "walk_in" | "imported";
  registered_at: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST_LIMIT = 500;

async function EventDetail({
  params,
  searchParams,
}: {
  params: PageProps<"/dashboard/events/[id]">["params"];
  searchParams: PageProps<"/dashboard/events/[id]">["searchParams"];
}) {
  const member = await requireMember();
  const [{ id }, { created }] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("events").select(eventColumns).eq("id", id).maybeSingle();
  if (!data) notFound();
  const event = data as EventRecord;

  const seesPeople = canSeeParticipants(member);
  const [{ data: statsRows }, regs] = await Promise.all([
    supabase.rpc("event_stats"),
    seesPeople
      ? supabase
          .from("registrations")
          .select("id, full_name, email, phone, college, department, year_of_study, roll_no, source, registered_at", { count: "exact" })
          .eq("event_id", id)
          .order("registered_at", { ascending: false })
          .limit(LIST_LIMIT)
      : Promise.resolve(null),
  ]);
  const stats = (statsRows as { event_id: string; registered: number; walk_ins: number; attended: number; certificates: number }[] | null)?.find(
    (s) => s.event_id === id,
  );
  const registrations = (regs?.data ?? []) as Registration[];
  const total = regs?.count ?? stats?.registered ?? 0;

  const manage = canManageEvents(member);
  const live = isRegistrationLive(event);
  const publicLink = `${siteUrl}/register/${event.slug}`;
  const quick = quickUpdate.bind(null, event.id);
  const canDelete = canDeleteEvents(member) && event.status === "draft" && (stats ? stats.registered + stats.walk_ins === 0 : false);

  return (
    <>
      {created && (
        <p role="status" className="mt-5 border-l-2 border-ink pl-3">
          Event created as a draft. Publish it when the details are final.
        </p>
      )}

      <header className="mt-4">
        <p className="text-[0.875rem] font-semibold uppercase tracking-[0.08em] text-ink-soft">
          {statusLabels[event.status]}
          {live ? " · Registration open" : event.status === "published" ? " · Registration closed" : ""}
        </p>
        <h1 className="mt-2 text-[2.25rem] font-semibold leading-none tracking-[-0.035em] md:text-[2.75rem]">{event.title}</h1>
        <p className="mt-3 text-ink-soft">
          {formatEventDates(event)}
          {event.venue ? ` · ${event.venue}` : ""}
        </p>
        {event.status === "published" && (
          <p className="mt-3 text-[0.9375rem]">
            Listed on the{" "}
            <a href="/#events" className="link font-medium" target="_blank" rel="noreferrer">
              homepage
            </a>{" "}
            until its last session ends.
          </p>
        )}
        {event.status !== "draft" && (
          <p className="mt-1 text-[0.9375rem]">
            Registration page:{" "}
            <a href={`/register/${event.slug}`} className="link break-all font-medium" target="_blank" rel="noreferrer">
              {publicLink}
            </a>
          </p>
        )}
      </header>

      {manage && (
        <form action={quick} className="mt-6 flex flex-wrap gap-3">
          {event.status === "draft" && (
            <>
              <QuickButton action="open" primary>
                Publish and open registration
              </QuickButton>
              <QuickButton action="publish">Publish, registration closed</QuickButton>
            </>
          )}
          {event.status === "published" && (
            <>
              {event.registration_open ? (
                <QuickButton action="close">Close registration</QuickButton>
              ) : (
                <QuickButton action="open" primary>
                  Open registration
                </QuickButton>
              )}
              <QuickButton action="complete">Mark completed</QuickButton>
              <QuickButton action="cancel">Cancel event</QuickButton>
              {total === 0 && <QuickButton action="unpublish">Back to draft</QuickButton>}
            </>
          )}
          {(event.status === "completed" || event.status === "cancelled") && <QuickButton action="publish">Publish again</QuickButton>}
        </form>
      )}
      {manage && event.status === "published" && event.registration_open && !live && (
        <p className="mt-3 text-[0.9375rem] text-ink-soft">
          Registration is switched on but the form is closed: the closing time or the last day has passed.
        </p>
      )}

      <dl className="mt-8 grid grid-cols-2 border border-ink bg-paper sm:grid-cols-4">
        <Stat label="Registered" value={stats?.registered} extra={event.capacity ? `of ${event.capacity} seats` : undefined} />
        <Stat label="Walk-ins" value={stats?.walk_ins} />
        <Stat label="Attended" value={stats?.attended} />
        <Stat label="Certificates" value={stats?.certificates} />
      </dl>

      <section aria-labelledby="people-title" className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="people-title" className="text-[1.5rem] font-semibold tracking-[-0.02em]">
            Registrations
          </h2>
          {seesPeople && total > 0 && (
            <a href={`/dashboard/events/${event.id}/export`} className="inline-flex min-h-11 items-center border border-ink/25 px-4 font-medium hover:border-ink">
              Download CSV
            </a>
          )}
        </div>
        {!seesPeople ? (
          <p className="mt-3 text-ink-soft">Participant details are visible to admins, overseers, treasurers, event management, documentation and technical.</p>
        ) : registrations.length === 0 ? (
          <p className="mt-3 text-ink-soft">Nobody has registered yet.</p>
        ) : (
          <>
            <div className="mt-4 overflow-x-auto border border-ink bg-paper">
              <table className="w-full min-w-[48rem] border-collapse text-left text-[0.9375rem]">
                <thead className="border-b border-ink">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">Name</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Email</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Phone</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Department, year</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Registered</th>
                  </tr>
                </thead>
                <tbody>
                  {registrations.map((r) => (
                    <tr key={r.id} className="border-b border-rule last:border-b-0 align-top">
                      <td className="px-4 py-3 font-medium">
                        {r.full_name}
                        {r.source === "walk_in" && <span className="ml-2 text-[0.8125rem] font-normal text-ink-soft">walk-in</span>}
                      </td>
                      <td className="break-all px-4 py-3">{r.email}</td>
                      <td className="whitespace-nowrap px-4 py-3">{r.phone ?? "–"}</td>
                      <td className="px-4 py-3">{[r.department, r.year_of_study].filter(Boolean).join(", ") || "–"}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-ink-soft">
                        {new Date(r.registered_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {total > registrations.length && (
              <p className="mt-2 text-[0.875rem] text-ink-soft">
                Showing the latest {registrations.length} of {total}. Download the CSV for everyone.
              </p>
            )}
          </>
        )}
      </section>

      {manage && (
        <section aria-labelledby="edit-title" className="mt-12 max-w-[44rem]">
          <h2 id="edit-title" className="mb-4 text-[1.5rem] font-semibold tracking-[-0.02em]">
            Edit details
          </h2>
          <EventForm
            eventId={event.id}
            slugLocked={event.status !== "draft"}
            defaults={{
              title: event.title,
              slug: event.slug,
              summary: event.summary ?? "",
              description: event.description ?? "",
              venue: event.venue ?? "",
              led_by: event.led_by ?? "",
              starts_on: event.starts_on,
              ends_on: event.ends_on,
              session_count: String(event.session_count),
              daily_start: event.daily_start?.slice(0, 5) ?? "",
              daily_end: event.daily_end?.slice(0, 5) ?? "",
              capacity: event.capacity ? String(event.capacity) : "",
              min_sessions_for_certificate: event.min_sessions_for_certificate ? String(event.min_sessions_for_certificate) : "",
              certify_walk_ins: event.certify_walk_ins,
              registration_open: event.registration_open,
              registration_closes_at: event.registration_closes_at ? isoToIstLocal(event.registration_closes_at) : "",
              extra_questions: questionsToText(Array.isArray(event.extra_questions) ? event.extra_questions : []),
              status: event.status,
            }}
          />
        </section>
      )}

      {canDelete && (
        <form action={deleteEvent.bind(null, event.id)} className="mt-10 border-t border-rule pt-6">
          <p className="text-[0.9375rem] text-ink-soft">This draft has no registrations, so it can be deleted.</p>
          <button type="submit" className="field-error mt-3 inline-flex min-h-11 items-center border border-current px-4 font-medium">
            Delete draft
          </button>
        </form>
      )}
    </>
  );
}

function QuickButton({ action, primary, children }: { action: string; primary?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="submit"
      name="action"
      value={action}
      className={
        primary
          ? "btn-primary inline-flex min-h-11 items-center bg-ink px-4 font-semibold text-paper"
          : "inline-flex min-h-11 items-center border border-ink/25 px-4 font-medium hover:border-ink"
      }
    >
      {children}
    </button>
  );
}

function Stat({ label, value, extra }: { label: string; value: number | undefined; extra?: string }) {
  return (
    <div className="border-rule p-4 [&:not(:last-child)]:border-r max-sm:[&:nth-child(2)]:border-r-0 max-sm:[&:nth-child(-n+2)]:border-b">
      <dt className="text-[0.875rem] text-ink-soft">{label}</dt>
      <dd className="mt-1 text-[1.75rem] font-semibold tabular-nums leading-none">
        {value ?? "–"}
        {extra && <span className="ml-1 text-[0.875rem] font-normal text-ink-soft">{extra}</span>}
      </dd>
    </div>
  );
}
