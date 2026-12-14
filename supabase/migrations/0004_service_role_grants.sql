-- This project does not grant table access to service_role by default, so the
-- server-side secret key (scripts/invite-member.mjs, marking confirmation emails
-- as sent, future automations) could not read or write the portal tables.
-- service_role bypasses Row Level Security; it is used only on the server.

grant select, insert, update, delete on
  public.members, public.events, public.event_volunteers, public.registrations,
  public.attendance, public.files, public.certificates, public.finance_entries,
  public.activity_log
to service_role;

grant select on public.certificate_eligibility to service_role;

grant usage, select on all sequences in schema public to service_role;

grant execute on function
  public.issue_certificates(uuid), public.event_stats(),
  public.register_for_event(text, text, text, text, text, text, text, text, boolean, jsonb),
  public.verify_certificate(text)
to service_role;
