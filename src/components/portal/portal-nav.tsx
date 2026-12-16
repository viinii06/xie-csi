import Link from "next/link";
import { signOut } from "@/app/dashboard/actions";
import { PortalHeader, portalButton } from "./portal-header";

const links = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/dashboard/events", label: "Events" },
] as const;

// Header for signed-in portal screens: section links and Sign out.
export function PortalNav({ current }: { current: (typeof links)[number]["href"] }) {
  return (
    <PortalHeader>
      <nav aria-label="Portal" className="flex items-center gap-1 md:gap-3">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={l.href === current ? "page" : undefined}
            className="nav-link inline-flex h-11 items-center px-2.5 text-[0.9375rem] font-medium aria-[current=page]:font-semibold aria-[current=page]:underline aria-[current=page]:underline-offset-[6px]"
          >
            {l.label}
          </Link>
        ))}
      </nav>
      <form action={signOut}>
        <button type="submit" className={portalButton}>
          Sign out
        </button>
      </form>
    </PortalHeader>
  );
}
