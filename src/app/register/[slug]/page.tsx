import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ArrowRight } from "@/components/icons";
import { PortalHeader } from "@/components/portal/portal-header";
import { RegistrationForm, type ExtraQuestion } from "@/components/register/registration-form";
import { registrationCopy as copy } from "@/content/registration";
import { isAuthConfigured } from "@/lib/supabase/config";
import { createSupabasePublicClient } from "@/lib/supabase/public";

export const metadata: Metadata = { title: "Event registration · XIE-CSI" };

// Public registration for any event in the database: /register/<event slug>.
export default function RegisterPage({ params }: PageProps<"/register/[slug]">) {
  return (
    <>
      <PortalHeader>
        <Link href="/" className="nudge-back link inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-medium">
          <ArrowRight className="arrow inline-block size-[0.9em] rotate-180" />
          Back to XIE-CSI
        </Link>
      </PortalHeader>
      <main id="main" className="px-gutter flex justify-center pb-20 pt-10 md:pt-16">
        <div className="w-full max-w-[34rem]">
          <Suspense fallback={<p className="text-ink-soft">Loading event…</p>}>
            <EventRegistration params={params} />
          </Suspense>
        </div>
      </main>
    </>
  );
}

type EventRow = {
  title: string;
  summary: string | null;
  venue: string | null;
  starts_on: string;
  ends_on: string;
  daily_start: string | null;
  daily_end: string | null;
  status: string;
  registration_open: boolean;
  registration_closes_at: string | null;
  extra_questions: ExtraQuestion[];
};

async function EventRegistration({ params }: { params: PageProps<"/register/[slug]">["params"] }) {
  const { slug } = await params;
  // Registration state changes from moment to moment: always read it per request.
  await connection();
  if (!isAuthConfigured) return <p className="text-ink-soft">{copy.notConfigured}</p>;

  const supabase = createSupabasePublicClient();
  const { data: event } = await supabase
    .from("events")
    .select("title, summary, venue, starts_on, ends_on, daily_start, daily_end, status, registration_open, registration_closes_at, extra_questions")
    .eq("slug", slug)
    .in("status", ["published", "completed"])
    .maybeSingle<EventRow>();
  if (!event) notFound();

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const open =
    event.status === "published" &&
    event.registration_open &&
    event.ends_on >= today &&
    (!event.registration_closes_at || new Date(event.registration_closes_at) > new Date());

  return (
    <>
      <p className="text-[0.875rem] font-semibold uppercase tracking-[0.08em] text-ink-soft">Register</p>
      <h1 className="mt-2 text-[2.25rem] font-semibold leading-none tracking-[-0.035em] md:text-[2.75rem]">{event.title}</h1>
      {event.summary && <p className="mt-4 max-w-[46ch] leading-snug text-ink-soft md:text-lg">{event.summary}</p>}
      <dl className="mt-5 grid gap-1 text-[0.9375rem]">
        <div className="flex gap-2">
          <dt className="w-16 shrink-0 text-ink-soft">When</dt>
          <dd className="font-semibold">{formatDates(event)}</dd>
        </div>
        {event.venue && (
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-ink-soft">Where</dt>
            <dd className="font-semibold">{event.venue}</dd>
          </div>
        )}
      </dl>

      {open ? (
        <RegistrationForm slug={slug} questions={Array.isArray(event.extra_questions) ? event.extra_questions : []} />
      ) : (
        <div className="mt-7 border border-ink bg-paper p-5 md:mt-8 md:p-7">
          <p className="font-semibold">{copy.closed}</p>
          <p className="mt-1 text-ink-soft">{copy.closedHint}</p>
        </div>
      )}
    </>
  );
}

function formatDates(e: Pick<EventRow, "starts_on" | "ends_on" | "daily_start" | "daily_end">) {
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
  const dates =
    e.starts_on === e.ends_on
      ? fmt(e.starts_on, { weekday: "short", day: "numeric", month: "long" })
      : `${fmt(e.starts_on, { day: "numeric", month: "short" })} – ${fmt(e.ends_on, { day: "numeric", month: "short" })}`;
  const time = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
  };
  return e.daily_start && e.daily_end ? `${dates}, ${time(e.daily_start)} – ${time(e.daily_end)}` : dates;
}
