-- Fixes from the Supabase advisors after 0002.

-- Cover the composite foreign keys to registrations (id, event_id).
create index attendance_registration_event_idx on public.attendance (registration_id, event_id);
create index certificates_registration_event_idx on public.certificates (registration_id, event_id);

-- Supabase's auto-enable-RLS event trigger function needs no API access.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- Intentionally callable through the API (flagged by the advisors, by design):
--   register_for_event  anon + authenticated: the public registration form.
--   verify_certificate  anon + authenticated: public certificate check.
--   event_stats         authenticated: counts only, returns nothing to non-members.
