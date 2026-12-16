-- XIE-CSI member portal: who can do what, events, registrations, attendance,
-- certificates, team files (with approval) and finance.
--
-- Access model (members.access + members.team):
--   admin     President, Joint President, Vice President, Convener, Co-ordinator.
--             Everything, and the only people who approve files.
--   overseer  Secretary, Joint Secretary, General Advisor, Secretary Advisor.
--             View everything.
--   treasurer Faculty Treasurer, Student Treasurer, Joint Student Treasurer.
--             View everything; the only people who write finance.
--   head      Team heads and assistant heads: act for their team, manage its files.
--   member    Team members: act for their team.
--   advisor   Other advisors: view their own team's work only, never change it.
--
-- Every rule below is enforced by Row Level Security, so it holds whichever
-- client talks to the database.

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create type public.csi_team as enum (
  'core', 'treasury', 'technical', 'event_management',
  'documentation', 'publicity', 'graphics', 'members'
);

create type public.csi_access as enum (
  'admin', 'overseer', 'treasurer', 'head', 'member', 'advisor'
);

alter table public.members
  add column full_name  text,
  add column title      text,
  add column team       public.csi_team   not null default 'members',
  add column access     public.csi_access not null default 'member',
  add column updated_at timestamptz       not null default now(),
  add constraint members_email_lowercase check (email = lower(email));

alter table public.members drop column role;

create index members_team_idx on public.members (team);

-- Helpers used by the policies. SECURITY DEFINER so they can read members
-- without recursing through its own RLS; every one is scoped to auth.uid().

create function private.my_access()
returns public.csi_access
language sql stable security definer set search_path = ''
as $$
  select m.access from public.members m
  where m.user_id = (select auth.uid()) and m.status = 'active'
$$;

create function private.my_team()
returns public.csi_team
language sql stable security definer set search_path = ''
as $$
  select m.team from public.members m
  where m.user_id = (select auth.uid()) and m.status = 'active'
$$;

-- Any active committee member.
create function private.is_member()
returns boolean
language sql stable security definer set search_path = ''
as $$ select private.my_access() is not null $$;

create function private.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.my_access() = 'admin', false) $$;

create function private.is_treasurer()
returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.my_access() = 'treasurer', false) $$;

-- Admins, overseers and treasurers see everything.
create function private.sees_everything()
returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.my_access() in ('admin', 'overseer', 'treasurer'), false) $$;

-- On the team, advisors included: may view the team's work.
create function private.in_team(t public.csi_team)
returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.my_team() = t, false) $$;

-- Works on the team (head or member, not advisor): may act for it.
create function private.works_in(t public.csi_team)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.my_team() = t and private.my_access() in ('head', 'member'), false)
$$;

create function private.is_head_of(t public.csi_team)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.my_team() = t and private.my_access() = 'head', false)
$$;

-- ---------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------

create table public.events (
  id                           uuid primary key default gen_random_uuid(),
  slug                         text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title                        text not null check (char_length(title) between 3 and 120),
  summary                      text,
  description                  text,
  venue                        text,
  led_by                       text,
  starts_on                    date not null,
  ends_on                      date not null,
  -- Number of sessions (days) attendance is taken for.
  session_count                integer not null default 1 check (session_count between 1 and 60),
  daily_start                  time,
  daily_end                    time,
  capacity                     integer check (capacity > 0),
  -- Sessions someone must attend for a certificate; null means every session.
  min_sessions_for_certificate integer,
  -- Whether people who walked in without registering can get a certificate.
  certify_walk_ins             boolean not null default false,
  registration_open            boolean not null default false,
  registration_closes_at       timestamptz,
  -- Extra form questions for this event: [{ "id": "...", "label": "...", "required": true }]
  extra_questions              jsonb not null default '[]' check (jsonb_typeof(extra_questions) = 'array'),
  status                       text not null default 'draft'
                                 check (status in ('draft', 'published', 'completed', 'cancelled')),
  created_by                   uuid default auth.uid() references public.members (user_id) on delete set null,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (min_sessions_for_certificate between 1 and session_count)
);

create index events_starts_on_idx on public.events (starts_on desc);
create index events_created_by_idx on public.events (created_by);

-- Members (any team) an admin or event manager adds to help at one event's door.
create table public.event_volunteers (
  event_id   uuid not null references public.events (id) on delete cascade,
  user_id    uuid not null references public.members (user_id) on delete cascade,
  added_by   uuid default auth.uid() references public.members (user_id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index event_volunteers_user_idx on public.event_volunteers (user_id);
create index event_volunteers_added_by_idx on public.event_volunteers (added_by);

create function private.is_event_volunteer(e uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_member() and exists (
    select 1 from public.event_volunteers v
    where v.event_id = e and v.user_id = (select auth.uid())
  )
$$;

-- Who sees participants' personal details (names, emails, phones) for an event.
create function private.can_see_participants(e uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.sees_everything()
      or private.in_team('event_management')
      or private.in_team('documentation')
      or private.in_team('technical')
      or private.is_event_volunteer(e)
$$;

-- Who marks attendance and adds walk-ins.
create function private.can_mark_attendance(e uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_admin()
      or private.works_in('event_management')
      or private.works_in('documentation')
      or private.is_event_volunteer(e)
$$;

-- ---------------------------------------------------------------------------
-- Registrations
-- ---------------------------------------------------------------------------

create table public.registrations (
  id                   uuid primary key default gen_random_uuid(),
  event_id             uuid not null references public.events (id) on delete cascade,
  full_name            text not null check (char_length(btrim(full_name)) between 2 and 120),
  email                text not null check (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  phone                text check (phone ~ '^[0-9+() -]{7,20}$'),
  college              text,
  department           text,
  year_of_study        text,
  roll_no              text,
  is_csi_member        boolean not null default false,
  -- Answers to the event's extra_questions, keyed by question id.
  answers              jsonb not null default '{}' check (jsonb_typeof(answers) = 'object'),
  -- online: the website form; walk_in: added at the door; imported: from an old form.
  source               text not null default 'online' check (source in ('online', 'walk_in', 'imported')),
  confirmation_sent_at timestamptz,
  created_by           uuid default auth.uid() references public.members (user_id) on delete set null,
  registered_at        timestamptz not null default now(),
  unique (event_id, email),
  unique (id, event_id)
);

create index registrations_created_by_idx on public.registrations (created_by);

-- ---------------------------------------------------------------------------
-- Attendance: one row per participant per session
-- ---------------------------------------------------------------------------

create table public.attendance (
  id              bigint generated always as identity primary key,
  event_id        uuid not null,
  registration_id uuid not null,
  session_no      integer not null check (session_no >= 1),
  checked_in_at   timestamptz not null default now(),
  marked_by       uuid default auth.uid() references public.members (user_id) on delete set null,
  foreign key (registration_id, event_id)
    references public.registrations (id, event_id) on delete cascade,
  unique (registration_id, session_no)
);

create index attendance_event_session_idx on public.attendance (event_id, session_no);
create index attendance_marked_by_idx on public.attendance (marked_by);

create function private.check_attendance_session()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  sessions integer;
begin
  select e.session_count into sessions from public.events e where e.id = new.event_id;
  if new.session_no > sessions then
    raise exception 'This event has only % session(s).', sessions;
  end if;
  return new;
end;
$$;

create trigger attendance_session_in_range
  before insert or update on public.attendance
  for each row execute function private.check_attendance_session();

-- ---------------------------------------------------------------------------
-- Team files (documents, graphics, certificate templates, publicity, resources)
-- ---------------------------------------------------------------------------

create table public.files (
  id           uuid primary key default gen_random_uuid(),
  team         public.csi_team not null,
  category     text not null check (category in (
                 'document', 'report', 'graphic', 'certificate_template',
                 'publicity', 'resource', 'other')),
  event_id     uuid references public.events (id) on delete set null,
  title        text not null check (char_length(title) between 2 and 150),
  description  text,
  -- Object path in the team-files bucket, always under the team's folder.
  storage_path text not null unique,
  mime_type    text,
  size_bytes   bigint check (size_bytes >= 0),
  status       text not null default 'pending'
                 check (status in ('pending', 'approved', 'rejected', 'archived')),
  review_note  text,
  reviewed_by  uuid references public.members (user_id) on delete set null,
  reviewed_at  timestamptz,
  uploaded_by  uuid default auth.uid() references public.members (user_id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (storage_path like team::text || '/%')
);

create index files_team_status_idx on public.files (team, status);
create index files_event_idx on public.files (event_id);
create index files_uploaded_by_idx on public.files (uploaded_by);
create index files_reviewed_by_idx on public.files (reviewed_by);

-- Which kinds of file each team uploads.
create function private.category_allowed(t public.csi_team, c text)
returns boolean
language sql immutable set search_path = ''
as $$
  select case t
    when 'documentation'    then c in ('document', 'report', 'other')
    when 'graphics'         then c in ('graphic', 'certificate_template', 'other')
    when 'publicity'        then c in ('publicity', 'other')
    when 'technical'        then c in ('resource', 'document', 'other')
    when 'event_management' then c in ('document', 'report', 'other')
    else c in ('document', 'other')
  end
$$;

-- Only admins change a file's status, and the reviewer is recorded. Editing a
-- rejected file sends it back for review. Approved files are locked (the
-- update policy already keeps non-admins out of them).
create function private.guard_file_update()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_admin() then
    if new.status is distinct from old.status
       or new.reviewed_by is distinct from old.reviewed_by
       or new.reviewed_at is distinct from old.reviewed_at
       or new.review_note is distinct from old.review_note
       or new.team is distinct from old.team
       or new.storage_path is distinct from old.storage_path
       or new.uploaded_by is distinct from old.uploaded_by then
      raise exception 'Only admins can review files or move them between teams.';
    end if;
    if not private.category_allowed(new.team, new.category) then
      raise exception 'That category is not available for this team.';
    end if;
    if old.status = 'rejected' then
      new.status := 'pending';
    end if;
  elsif new.status is distinct from old.status then
    new.reviewed_by := (select auth.uid());
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;

create trigger files_guard
  before update on public.files
  for each row execute function private.guard_file_update();

-- ---------------------------------------------------------------------------
-- Certificates
-- ---------------------------------------------------------------------------

create table public.certificates (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null,
  registration_id  uuid not null unique,
  certificate_no   text not null unique,
  template_file_id uuid references public.files (id) on delete set null,
  -- Generated PDF in the certificates bucket, once made.
  storage_path     text unique,
  issued_by        uuid default auth.uid() references public.members (user_id) on delete set null,
  issued_at        timestamptz not null default now(),
  emailed_at       timestamptz,
  revoked_at       timestamptz,
  revoke_reason    text,
  foreign key (registration_id, event_id)
    references public.registrations (id, event_id) on delete cascade
);

create index certificates_event_idx on public.certificates (event_id);
create index certificates_template_idx on public.certificates (template_file_id);
create index certificates_issued_by_idx on public.certificates (issued_by);

-- Registered vs attended, per participant. eligible = registered in advance
-- (or a walk-in at an event that certifies walk-ins) and attended enough sessions.
create view public.certificate_eligibility
with (security_invoker = true)
as
select
  r.id        as registration_id,
  r.event_id,
  r.full_name,
  r.email,
  r.source,
  count(a.id)::integer as sessions_attended,
  coalesce(e.min_sessions_for_certificate, e.session_count) as sessions_required,
  (count(a.id) >= coalesce(e.min_sessions_for_certificate, e.session_count)
    and (r.source <> 'walk_in' or e.certify_walk_ins)) as eligible,
  c.certificate_no,
  c.issued_at
from public.registrations r
join public.events e on e.id = r.event_id
left join public.attendance a on a.registration_id = r.id
left join public.certificates c on c.registration_id = r.id and c.revoked_at is null
group by r.id, e.id, c.id;

-- Creates certificate records for everyone eligible at an event who has none yet.
-- Numbers look like XIECSI-2026-DSA-WORKSHOP-0001. Returns how many were issued.
create function public.issue_certificates(p_event_id uuid)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  ev       public.events;
  template uuid;
  issued   integer;
  taken    integer;
begin
  if not (private.is_admin() or private.works_in('documentation')) then
    raise exception 'Only admins and the documentation team can issue certificates.';
  end if;

  perform pg_advisory_xact_lock(hashtext('certificates:' || p_event_id::text));

  select * into ev from public.events where id = p_event_id;
  if not found then
    raise exception 'Event not found.';
  end if;

  -- The newest approved template for this event, else the newest general one.
  select f.id into template
  from public.files f
  where f.category = 'certificate_template' and f.status = 'approved'
    and (f.event_id = p_event_id or f.event_id is null)
  order by (f.event_id is not null) desc, f.reviewed_at desc nulls last
  limit 1;

  select count(*) into taken from public.certificates where event_id = p_event_id;

  insert into public.certificates (event_id, registration_id, certificate_no, template_file_id)
  select
    p_event_id,
    ce.registration_id,
    format('XIECSI-%s-%s-%s', to_char(ev.starts_on, 'YYYY'), upper(ev.slug),
           lpad((taken + row_number() over (order by ce.full_name, ce.registration_id))::text, 4, '0')),
    template
  from public.certificate_eligibility ce
  where ce.event_id = p_event_id
    and ce.eligible
    and not exists (select 1 from public.certificates c where c.registration_id = ce.registration_id);

  get diagnostics issued = row_count;
  return issued;
end;
$$;

-- Public check that a certificate number is genuine.
create function public.verify_certificate(p_certificate_no text)
returns table (full_name text, event_title text, event_starts_on date, issued_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select r.full_name, e.title, e.starts_on, c.issued_at
  from public.certificates c
  join public.registrations r on r.id = c.registration_id
  join public.events e on e.id = c.event_id
  where c.certificate_no = upper(btrim(p_certificate_no))
    and c.revoked_at is null
$$;

-- ---------------------------------------------------------------------------
-- Public registration
-- ---------------------------------------------------------------------------

-- The website's registration form calls this (no account needed). It checks
-- the event is open and not full, and returns what the confirmation email needs.
-- Errors are short codes the app turns into messages:
--   event_not_found, registration_closed, event_full, invalid_details
create function public.register_for_event(
  p_event_slug    text,
  p_full_name     text,
  p_email         text,
  p_phone         text default null,
  p_college       text default null,
  p_department    text default null,
  p_year_of_study text default null,
  p_roll_no       text default null,
  p_is_csi_member boolean default false,
  p_answers       jsonb default '{}'
)
returns table (
  registration_id    uuid,
  already_registered boolean,
  full_name          text,
  email              text,
  event_title        text,
  event_starts_on    date,
  event_ends_on      date,
  event_daily_start  time,
  event_daily_end    time,
  event_venue        text
)
language plpgsql security definer set search_path = ''
as $$
declare
  ev        public.events;
  clean     text := lower(btrim(p_email));
  existing  uuid;
  new_id    uuid;
  taken     integer;
begin
  select * into ev from public.events where slug = btrim(p_event_slug) for update;
  if not found or ev.status not in ('published', 'completed') then
    raise exception 'event_not_found';
  end if;
  if ev.status <> 'published' or not ev.registration_open
     or (ev.registration_closes_at is not null and ev.registration_closes_at < now())
     or ev.ends_on < (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'registration_closed';
  end if;

  select r.id into existing from public.registrations r where r.event_id = ev.id and r.email = clean;
  if existing is not null then
    return query select existing, true, null::text, clean, ev.title, ev.starts_on, ev.ends_on,
                        ev.daily_start, ev.daily_end, ev.venue;
    return;
  end if;

  if ev.capacity is not null then
    select count(*) into taken from public.registrations r where r.event_id = ev.id;
    if taken >= ev.capacity then
      raise exception 'event_full';
    end if;
  end if;

  begin
    insert into public.registrations (
      event_id, full_name, email, phone, college, department, year_of_study,
      roll_no, is_csi_member, answers, source, created_by
    ) values (
      ev.id, btrim(p_full_name), clean, nullif(btrim(p_phone), ''), nullif(btrim(p_college), ''),
      nullif(btrim(p_department), ''), nullif(btrim(p_year_of_study), ''), nullif(btrim(p_roll_no), ''),
      coalesce(p_is_csi_member, false), coalesce(p_answers, '{}'), 'online', null
    )
    returning id into new_id;
  exception when check_violation or not_null_violation then
    raise exception 'invalid_details';
  end;

  return query select new_id, false, btrim(p_full_name), clean, ev.title, ev.starts_on, ev.ends_on,
                      ev.daily_start, ev.daily_end, ev.venue;
end;
$$;

-- Registration and attendance counts for every committee member, publicity
-- included, without exposing anyone's personal details.
create function public.event_stats()
returns table (event_id uuid, title text, status text, capacity integer,
               registered integer, walk_ins integer, attended integer, certificates integer)
language sql stable security definer set search_path = ''
as $$
  select e.id, e.title, e.status, e.capacity,
    (select count(*) from public.registrations r where r.event_id = e.id and r.source <> 'walk_in')::integer,
    (select count(*) from public.registrations r where r.event_id = e.id and r.source = 'walk_in')::integer,
    (select count(distinct a.registration_id) from public.attendance a where a.event_id = e.id)::integer,
    (select count(*) from public.certificates c where c.event_id = e.id and c.revoked_at is null)::integer
  from public.events e
  where private.is_member()
  order by e.starts_on desc
$$;

-- ---------------------------------------------------------------------------
-- Finance
-- ---------------------------------------------------------------------------

create table public.finance_entries (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid references public.events (id) on delete set null,
  kind         text not null check (kind in ('income', 'expense')),
  amount       numeric(12, 2) not null check (amount > 0),
  category     text not null,
  description  text,
  -- Paid to (expense) or received from (income).
  party        text,
  occurred_on  date not null default current_date,
  payment_mode text check (payment_mode in ('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'other')),
  reference_no text,
  -- Receipt in the receipts bucket.
  receipt_path text,
  recorded_by  uuid default auth.uid() references public.members (user_id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index finance_entries_event_idx on public.finance_entries (event_id);
create index finance_entries_occurred_idx on public.finance_entries (occurred_on desc);
create index finance_entries_recorded_by_idx on public.finance_entries (recorded_by);

-- ---------------------------------------------------------------------------
-- Activity log: who changed what
-- ---------------------------------------------------------------------------

create table public.activity_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid,
  table_name text not null,
  row_id     text,
  action     text not null,
  old_data   jsonb,
  new_data   jsonb
);

create index activity_log_at_idx on public.activity_log (at desc);
create index activity_log_row_idx on public.activity_log (table_name, row_id);

create function private.log_activity()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
begin
  insert into public.activity_log (actor, table_name, row_id, action, old_data, new_data)
  values (
    (select auth.uid()), tg_table_name,
    coalesce(new_row, old_row) ->> coalesce(tg_argv[0], 'id'),
    lower(tg_op), old_row, new_row
  );
  return null;
end;
$$;

create trigger log_members after insert or update or delete on public.members
  for each row execute function private.log_activity('user_id');
create trigger log_events after insert or update or delete on public.events
  for each row execute function private.log_activity();
create trigger log_registrations after update or delete on public.registrations
  for each row execute function private.log_activity();
create trigger log_attendance after insert or delete on public.attendance
  for each row execute function private.log_activity();
create trigger log_files after insert or update or delete on public.files
  for each row execute function private.log_activity();
create trigger log_certificates after insert or update or delete on public.certificates
  for each row execute function private.log_activity();
create trigger log_finance after insert or update or delete on public.finance_entries
  for each row execute function private.log_activity();

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------

create function private.touch_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger touch_members before update on public.members
  for each row execute function private.touch_updated_at();
create trigger touch_events before update on public.events
  for each row execute function private.touch_updated_at();
create trigger touch_files before update on public.files
  for each row execute function private.touch_updated_at();
create trigger touch_finance before update on public.finance_entries
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Grants and Row Level Security
-- ---------------------------------------------------------------------------

revoke all on function
  private.my_access(), private.my_team(), private.is_member(), private.is_admin(),
  private.is_treasurer(), private.sees_everything(), private.in_team(public.csi_team),
  private.works_in(public.csi_team), private.is_head_of(public.csi_team),
  private.is_event_volunteer(uuid), private.can_see_participants(uuid),
  private.can_mark_attendance(uuid), private.category_allowed(public.csi_team, text)
from public, anon;
grant execute on function
  private.my_access(), private.my_team(), private.is_member(), private.is_admin(),
  private.is_treasurer(), private.sees_everything(), private.in_team(public.csi_team),
  private.works_in(public.csi_team), private.is_head_of(public.csi_team),
  private.is_event_volunteer(uuid), private.can_see_participants(uuid),
  private.can_mark_attendance(uuid), private.category_allowed(public.csi_team, text)
to authenticated;
revoke all on function
  private.check_attendance_session(), private.guard_file_update(),
  private.log_activity(), private.touch_updated_at()
from public, anon, authenticated;

revoke all on function public.issue_certificates(uuid) from public, anon;
grant execute on function public.issue_certificates(uuid) to authenticated;
revoke all on function public.event_stats() from public, anon;
grant execute on function public.event_stats() to authenticated;
revoke all on function public.register_for_event(text, text, text, text, text, text, text, text, boolean, jsonb) from public;
grant execute on function public.register_for_event(text, text, text, text, text, text, text, text, boolean, jsonb) to anon, authenticated;
revoke all on function public.verify_certificate(text) from public;
grant execute on function public.verify_certificate(text) to anon, authenticated;

revoke all on public.members, public.events, public.event_volunteers, public.registrations,
  public.attendance, public.files, public.certificates, public.certificate_eligibility,
  public.finance_entries, public.activity_log
from anon, authenticated;

grant select on public.events to anon;
grant select, update on public.members to authenticated;
grant select, insert, update, delete on public.events, public.event_volunteers,
  public.registrations, public.attendance, public.files, public.certificates,
  public.finance_entries
to authenticated;
grant select on public.certificate_eligibility, public.activity_log to authenticated;

alter table public.events           enable row level security;
alter table public.event_volunteers enable row level security;
alter table public.registrations    enable row level security;
alter table public.attendance       enable row level security;
alter table public.files            enable row level security;
alter table public.certificates     enable row level security;
alter table public.finance_entries  enable row level security;
alter table public.activity_log     enable row level security;

-- members: the whole committee sees the roster; admins change roles and status.
-- New members are added with scripts/invite-member.mjs (service role).
drop policy if exists "Members can read their own row" on public.members;
create policy "Members read own row and the roster" on public.members
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_member()));
create policy "Admins update members" on public.members
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- events: published events are public; the committee sees drafts too.
create policy "Anyone reads published events" on public.events
  for select to anon
  using (status in ('published', 'completed'));
create policy "Committee reads events" on public.events
  for select to authenticated
  using (status in ('published', 'completed') or (select private.is_member()));
create policy "Admins and event management create events" on public.events
  for insert to authenticated
  with check ((select private.is_admin()) or (select private.works_in('event_management')));
create policy "Admins and event management edit events" on public.events
  for update to authenticated
  using ((select private.is_admin()) or (select private.works_in('event_management')))
  with check ((select private.is_admin()) or (select private.works_in('event_management')));
create policy "Admins delete events" on public.events
  for delete to authenticated
  using ((select private.is_admin()));

-- event_volunteers
create policy "Committee reads volunteers" on public.event_volunteers
  for select to authenticated
  using ((select private.is_member()));
create policy "Admins and event management add volunteers" on public.event_volunteers
  for insert to authenticated
  with check ((select private.is_admin()) or (select private.works_in('event_management')));
create policy "Admins and event management remove volunteers" on public.event_volunteers
  for delete to authenticated
  using ((select private.is_admin()) or (select private.works_in('event_management')));

-- registrations: online sign-ups come through register_for_event().
create policy "Participant details for allowed teams" on public.registrations
  for select to authenticated
  using (private.can_see_participants(event_id));
create policy "Door staff add walk-ins" on public.registrations
  for insert to authenticated
  with check (
    private.can_mark_attendance(event_id)
    and (source = 'walk_in' or (select private.is_admin()))
  );
create policy "Admins, event management and documentation correct registrations" on public.registrations
  for update to authenticated
  using ((select private.is_admin()) or (select private.works_in('event_management'))
         or (select private.works_in('documentation')))
  with check ((select private.is_admin()) or (select private.works_in('event_management'))
              or (select private.works_in('documentation')));
create policy "Admins and event management remove registrations" on public.registrations
  for delete to authenticated
  using ((select private.is_admin()) or (select private.works_in('event_management')));

-- attendance
create policy "Attendance for allowed teams" on public.attendance
  for select to authenticated
  using (private.can_see_participants(event_id));
create policy "Door staff mark attendance" on public.attendance
  for insert to authenticated
  with check (private.can_mark_attendance(event_id));
create policy "Door staff undo attendance" on public.attendance
  for delete to authenticated
  using (private.can_mark_attendance(event_id));

-- files
create policy "Files visible to their team and overseers" on public.files
  for select to authenticated
  using (
    (select private.sees_everything())
    or private.in_team(team)
    or (status = 'approved' and category = 'certificate_template' and (select private.in_team('documentation')))
    or (status = 'approved' and category = 'graphic' and (select private.in_team('publicity')))
  );
create policy "Teams upload their own files" on public.files
  for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and status = 'pending'
    and ((select private.is_admin())
         or (private.works_in(team) and private.category_allowed(team, category)))
  );
create policy "Uploader or head edits files under review" on public.files
  for update to authenticated
  using (
    (select private.is_admin())
    or (status in ('pending', 'rejected')
        and (uploaded_by = (select auth.uid()) or private.is_head_of(team)))
  )
  with check (
    (select private.is_admin())
    or uploaded_by = (select auth.uid()) or private.is_head_of(team)
  );
create policy "Uploader or head deletes files under review" on public.files
  for delete to authenticated
  using (
    (select private.is_admin())
    or (status in ('pending', 'rejected')
        and (uploaded_by = (select auth.uid()) or private.is_head_of(team)))
  );

-- certificates
create policy "Certificates for allowed teams" on public.certificates
  for select to authenticated
  using (private.can_see_participants(event_id));
create policy "Admins and documentation issue certificates" on public.certificates
  for insert to authenticated
  with check ((select private.is_admin()) or (select private.works_in('documentation')));
create policy "Admins and documentation update certificates" on public.certificates
  for update to authenticated
  using ((select private.is_admin()) or (select private.works_in('documentation')))
  with check ((select private.is_admin()) or (select private.works_in('documentation')));
create policy "Admins delete certificates" on public.certificates
  for delete to authenticated
  using ((select private.is_admin()));

-- finance: everyone who sees everything, plus the treasury advisor, can read;
-- only treasurers write.
create policy "Finance readers" on public.finance_entries
  for select to authenticated
  using ((select private.sees_everything()) or (select private.in_team('treasury')));
create policy "Treasurers record finance" on public.finance_entries
  for insert to authenticated
  with check ((select private.is_treasurer()));
create policy "Treasurers edit finance" on public.finance_entries
  for update to authenticated
  using ((select private.is_treasurer()))
  with check ((select private.is_treasurer()));
create policy "Treasurers delete finance" on public.finance_entries
  for delete to authenticated
  using ((select private.is_treasurer()));

-- activity_log: read-only, for those who see everything. Written by triggers.
create policy "Overseers read the activity log" on public.activity_log
  for select to authenticated
  using ((select private.sees_everything()));

-- ---------------------------------------------------------------------------
-- Storage (all private)
-- ---------------------------------------------------------------------------
-- team-files:   <team>/<file id>/<name>, access follows the files table.
-- certificates: <event id>/<certificate no>.pdf, access follows certificates.
-- receipts:     <finance entry id>/<name>, finance readers and treasurers.

insert into storage.buckets (id, name, public, file_size_limit)
values
  ('team-files',   'team-files',   false, 52428800),
  ('certificates', 'certificates', false, 10485760),
  ('receipts',     'receipts',     false, 10485760)
on conflict (id) do nothing;

create policy "team-files: read what the files table allows" on storage.objects
  for select to authenticated
  using (bucket_id = 'team-files'
         and exists (select 1 from public.files f where f.storage_path = objects.name));
create policy "team-files: upload for your own pending file" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'team-files'
              and exists (select 1 from public.files f
                          where f.storage_path = objects.name
                            and f.uploaded_by = (select auth.uid())
                            and f.status = 'pending'));
create policy "team-files: delete files still under review" on storage.objects
  for delete to authenticated
  using (bucket_id = 'team-files'
         and exists (select 1 from public.files f
                     where f.storage_path = objects.name
                       and ((select private.is_admin())
                            or (f.status in ('pending', 'rejected')
                                and (f.uploaded_by = (select auth.uid()) or private.is_head_of(f.team))))));

create policy "certificates: read issued certificates" on storage.objects
  for select to authenticated
  using (bucket_id = 'certificates'
         and exists (select 1 from public.certificates c where c.storage_path = objects.name));
create policy "certificates: admins and documentation upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'certificates'
              and ((select private.is_admin()) or (select private.works_in('documentation'))));

create policy "receipts: finance readers" on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts'
         and ((select private.sees_everything()) or (select private.in_team('treasury'))));
create policy "receipts: treasurers upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'receipts' and (select private.is_treasurer()));
create policy "receipts: treasurers delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'receipts' and (select private.is_treasurer()));

-- ---------------------------------------------------------------------------
-- Seed: the event currently listed on the website.
-- ---------------------------------------------------------------------------

insert into public.events (
  slug, title, summary, venue, led_by, starts_on, ends_on, session_count,
  daily_start, daily_end, capacity, registration_open, status
) values (
  'dsa-workshop', 'DSA Workshop',
  'Five morning sessions on data structures and algorithms.',
  'IPL Lab', 'Saad Ansari', '2026-11-23', '2026-11-27', 5,
  '10:00', '12:00', 45, false, 'completed'
);
