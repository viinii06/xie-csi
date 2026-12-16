import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EventForm } from "@/components/portal/event-form";
import { PortalNav } from "@/components/portal/portal-nav";
import { requireMember } from "@/lib/auth/member";
import { canManageEvents } from "@/lib/portal/events";

export const metadata: Metadata = {
  title: "New event · XIE-CSI portal",
  robots: { index: false, follow: false },
};

export default function NewEventPage() {
  return (
    <>
      <PortalNav current="/dashboard/events" />
      <main id="main" className="px-gutter pb-20 pt-7 md:pt-12">
        <div className="max-w-[44rem]">
          <Link href="/dashboard/events" className="link text-[0.9375rem] font-medium">
            ← All events
          </Link>
          <h1 className="mt-3 text-[2.25rem] font-semibold leading-none tracking-[-0.035em] md:text-[2.75rem]">New event</h1>
          <p className="mt-3 text-ink-soft">It starts as a draft. Publish it when the details are final.</p>
          <div className="mt-7">
            <Suspense fallback={<p className="text-ink-soft">Checking your access…</p>}>
              <NewEvent />
            </Suspense>
          </div>
        </div>
      </main>
    </>
  );
}

async function NewEvent() {
  const member = await requireMember();
  if (!canManageEvents(member)) {
    return (
      <div className="border border-ink bg-paper p-5 md:p-7">
        <p className="font-semibold">Only admins and the event management team can create events.</p>
      </div>
    );
  }
  return (
    <EventForm
      eventId={null}
      slugLocked={false}
      defaults={{
        title: "",
        slug: "",
        summary: "",
        description: "",
        venue: "",
        led_by: "",
        starts_on: "",
        ends_on: "",
        session_count: "",
        daily_start: "",
        daily_end: "",
        capacity: "",
        min_sessions_for_certificate: "",
        certify_walk_ins: false,
        registration_open: false,
        registration_closes_at: "",
        extra_questions: "",
        status: "draft",
      }}
    />
  );
}
