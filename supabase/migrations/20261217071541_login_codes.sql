-- Member sign-in codes are emailed by the app from the chapter's Gmail
-- (src/app/login/actions.ts), not by Supabase's built-in mailer. Supabase still makes
-- and checks the code; this table lets the app rate-limit sends and wrong guesses per
-- address and expire codes after 10 minutes. Only the server (service role) uses it,
-- through the three functions below.
--
-- Also: members must use a college address (…@xavier.ac.in or …@<sub>.xavier.ac.in,
-- e.g. @student.xavier.ac.in). NOT VALID keeps any older rows as they are, but every
-- new or changed row must comply; the login page refuses other addresses anyway.

create table private.login_attempts (
  id         bigint generated always as identity primary key,
  email      text not null check (email = lower(email)),
  kind       text not null check (kind in ('send', 'fail')),
  created_at timestamptz not null default now()
);

create index login_attempts_email_idx on private.login_attempts (email, kind, created_at desc);
alter table private.login_attempts enable row level security;
revoke all on private.login_attempts from public, anon, authenticated;

-- Call before emailing a code. Returns 0 and records the send when allowed, otherwise
-- the seconds to wait: one code a minute, five an hour, per address.
create function public.login_code_requested(p_email text)
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  addr text := lower(trim(p_email));
  last_sent timestamptz;
  oldest_in_hour timestamptz;
  sent_in_hour integer;
begin
  -- Serialise requests for one address so two quick clicks can't both pass.
  perform pg_advisory_xact_lock(hashtext('login:' || addr));
  delete from private.login_attempts where created_at < now() - interval '1 day';

  select max(created_at), min(created_at), count(*)
    into last_sent, oldest_in_hour, sent_in_hour
    from private.login_attempts
   where email = addr and kind = 'send' and created_at > now() - interval '1 hour';

  if last_sent > now() - interval '60 seconds' then
    return greatest(1, ceil(extract(epoch from last_sent + interval '60 seconds' - now())))::integer;
  end if;
  if sent_in_hour >= 5 then
    return greatest(1, ceil(extract(epoch from oldest_in_hour + interval '1 hour' - now())))::integer;
  end if;

  insert into private.login_attempts (email, kind) values (addr, 'send');
  return 0;
end;
$$;

-- Call before checking a code: 'ok', 'expired' (no code in the last 10 minutes) or
-- 'locked' (five wrong guesses since the latest code; a new code unlocks it).
create function public.login_code_status(p_email text)
returns text
language sql stable security definer set search_path = ''
as $$
  with latest as (
    select max(created_at) as sent_at
      from private.login_attempts
     where email = lower(trim(p_email)) and kind = 'send'
  )
  select case
    when l.sent_at is null or l.sent_at < now() - interval '10 minutes' then 'expired'
    when (select count(*) from private.login_attempts a
           where a.email = lower(trim(p_email)) and a.kind = 'fail' and a.created_at >= l.sent_at) >= 5 then 'locked'
    else 'ok'
  end
  from latest l
$$;

-- Call after checking a code: a wrong code counts towards the lock; a right one clears
-- the address's history so the next sign-in starts fresh.
create function public.login_code_result(p_email text, p_ok boolean)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if p_ok then
    delete from private.login_attempts where email = lower(trim(p_email));
  else
    insert into private.login_attempts (email, kind) values (lower(trim(p_email)), 'fail');
  end if;
end;
$$;

revoke all on function public.login_code_requested(text) from public, anon, authenticated;
revoke all on function public.login_code_status(text) from public, anon, authenticated;
revoke all on function public.login_code_result(text, boolean) from public, anon, authenticated;
grant execute on function public.login_code_requested(text) to service_role;
grant execute on function public.login_code_status(text) to service_role;
grant execute on function public.login_code_result(text, boolean) to service_role;

alter table public.members
  add constraint members_college_email
  check (email ~ '^[a-z0-9._%+-]+@([a-z0-9-]+\.)*xavier\.ac\.in$') not valid;
