import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PortalNav } from "@/components/portal/portal-nav";
import { requireMember } from "@/lib/auth/member";
import { canManageEvents, formatEventDates, isRegistrationLive, statusLabels, type EventRecord } from "@/lib/portal/events";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Events · XIE-CSI portal",
  robots: { index: false, follow: false },
};

export default function EventsPage({ searchParams }: PageProps<"/dashboard/events">) {
  return (
    <>
      <PortalNav current="/dashboard/events" />
      <main id="main" className="px-gutter pb-20 pt-7 md:pt-12">
        <div className="max-w-[64rem]">
          <Suspense fallback={<p className="text-ink-soft">Loading events…</p>}>
            <EventList searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
    </>
  );
}

type ListedEvent = Pick<
  EventRecord,
  "id" | "slug" | "title" | "starts_on" | "ends_on" | "daily_start" | "daily_end" | "status" | "registration_open" | "registration_closes_at" | "capacity"
>;
type Stats = { event_id: string; registered: number; walk_ins: number; attended: number; certificates: number };

async function EventList({ searchParams }: { searchParams: PageProps<"/dashboard/events">["searchParams"] }) {
  const member = await requireMember();
  const { deleted } = await searchParams;
  const supabase = await createSupabaseServerClient();

  const [eventsRes, statsRes] = await Promise.all([
    supabase
      .from("events")
      .select("id, slug, title, starts_on, ends_on, daily_start, daily_end, status, registration_open, registration_closes_at, capacity")
      .order("starts_on", { ascending: false }),
    supabase.rpc("event_stats"),
  ]);
  const events = eventsRes.data as ListedEvent[] | null;
  const statsById = new Map(((statsRes.data ?? []) as Stats[]).map((s) => [s.event_id, s]));
  const manage = canManageEvents(member);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[2.25rem] font-semibold leading-none tracking-[-0.035em] md:text-[2.75rem]">Events</h1>
          <p className="mt-3 text-ink-soft">
            {manage ? "Drafts are visible only to the committee until you publish them." : "Only admins and event management can change events."}
          </p>
        </div>
        {manage && (
          <Link href="/dashboard/events/new" className="btn-primary inline-flex min-h-12 items-center bg-ink px-5 font-semibold text-paper">
            New event
          </Link>
        )}
      </div>

      {deleted && (
        <p role="status" className="mt-6 border-l-2 border-ink pl-3">
          Event deleted.
        </p>
      )}

      {!events?.length ? (
        <div className="mt-8 border border-ink bg-paper p-5 md:p-7">
          <p className="font-semibold">No events yet.</p>
          {manage && <p className="mt-1 text-ink-soft">Create the first one with New event.</p>}
        </div>
      ) : (
        <div className="mt-8 overflow-x-auto border border-ink bg-paper">
          <table className="w-full min-w-[40rem] border-collapse text-left text-[0.9375rem]">
            <thead className="border-b border-ink">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Event</th>
                <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Registered</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Attended</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Certificates</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => {
                const s = statsById.get(e.id);
                const live = isRegistrationLive(e);
                return (
                  <tr key={e.id} className="border-b border-rule last:border-b-0">
                    <td className="px-4 py-3">
                      <Link href={`/dashboard/events/${e.id}`} className="link font-semibold">
                        {e.title}
                      </Link>
                      <div className="text-[0.875rem] text-ink-soft">{formatEventDates(e)}</div>
                    </td>
                    <td className="px-4 py-3">
                      {statusLabels[e.status]}
                      {live && <div className="text-[0.875rem] font-semibold text-accent">Registration open</div>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {s ? s.registered : "–"}
                      {e.capacity ? <span className="text-ink-soft"> / {e.capacity}</span> : null}
                      {s?.walk_ins ? <div className="text-[0.875rem] text-ink-soft">+{s.walk_ins} walk-in</div> : null}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{s ? s.attended : "–"}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{s ? s.certificates : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
