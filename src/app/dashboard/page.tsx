import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AnnouncementsEmpty, AnnouncementsHeading } from "@/components/portal/announcements";
import { PortalNav } from "@/components/portal/portal-nav";
import { requireMember } from "@/lib/auth/member";
import { canManageEvents } from "@/lib/portal/events";

export const metadata: Metadata = {
  title: "Member Dashboard · XIE-CSI",
  robots: { index: false, follow: false },
};

export default function DashboardPage() {
  return (
    <>
      <PortalNav current="/dashboard" />
      <main id="main" className="px-gutter pb-20 pt-7 md:pt-12">
        <div className="max-w-[56rem]">
          {/* Everything member-specific waits on the server-side membership check. */}
          <Suspense fallback={<p className="text-ink-soft">Checking your membership…</p>}>
            <MemberDashboard />
          </Suspense>
        </div>
      </main>
    </>
  );
}

async function MemberDashboard() {
  const member = await requireMember();
  // Announcements aren't connected to a data source yet, so members see the empty state.
  return (
    <>
      <section aria-labelledby="events-title" className="mb-10 border border-ink bg-paper p-5 md:p-7">
        <h2 id="events-title" className="text-[1.375rem] font-semibold tracking-[-0.02em]">
          Events
        </h2>
        <p className="mt-1 text-ink-soft">
          {canManageEvents(member)
            ? "Create events, open registration and see who signed up."
            : "See upcoming events and how many people registered."}
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/dashboard/events" className="btn-primary inline-flex min-h-11 items-center bg-ink px-4 font-semibold text-paper">
            Open events
          </Link>
          {canManageEvents(member) && (
            <Link href="/dashboard/events/new" className="inline-flex min-h-11 items-center border border-ink/25 px-4 font-medium hover:border-ink">
              New event
            </Link>
          )}
        </div>
      </section>
      <section aria-labelledby="ann-title">
        <AnnouncementsHeading meta="No updates yet" />
        <AnnouncementsEmpty />
      </section>
      <p className="mt-10 text-[0.875rem] text-ink-soft">
        Signed in as <span className="font-medium text-ink">{member.email}</span>
      </p>
    </>
  );
}
