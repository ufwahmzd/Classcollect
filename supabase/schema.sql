-- ClassCollect database schema for Supabase.
--
-- How to use: in your Supabase project open "SQL Editor", paste this whole
-- file and click "Run". It is safe to run again later (also on a database set
-- up with an older version of this file): it creates what is missing and
-- replaces the functions, triggers and policies.
--
-- Design
--   centers      one row per training center; `data` holds the center settings.
--   records      every other record (students, courses, payments, …), one row
--                each, as JSON in `data`. `collection` says what kind it is.
--   memberships  links a signed-in user (auth.users) to one center, as a staff
--                member, a student or an instructor.
--   subscription_requests  a center's InstaPay payments to ClassCollect for a
--                plan; platform_admins (who runs ClassCollect) approve them.
--   platform     ClassCollect's own settings: where centers send that money.
--   wa_*         the WhatsApp assistant: chats, bookings and settings (last section).
--   storage      course files live in the private "course-files" bucket:
--                <center>/m/<material>/<file>            material from the instructor
--                <center>/s/<material>/<student>/<file>  a student's answer
--
-- Security, enforced here rather than in the browser:
--   * Row level security: staff only ever touch their own center.
--   * Staff roles decide what each person may change (see cc_can_write).
--   * Every record is validated before it is saved (cc_records_check), and
--     fields that only the server may set can't be tampered with.
--   * Students have no direct table access at all: they get a trimmed copy of
--     their own data from cc_portal().
--   * Instructors have no table access either: cc_teacher() gives them their
--     courses and students (no money), and only they post course material.
--   * A student sees a course's material only after paying (cc_material_open).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables

create table if not exists public.centers (
  id uuid primary key default gen_random_uuid(),
  data jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.records (
  center_id uuid not null references public.centers (id) on delete cascade,
  collection text not null check (collection in (
    'staff', 'instructors', 'courses', 'groups', 'students', 'enrollments',
    'installments', 'payments', 'sessions', 'expenses', 'paymentRequests',
    'materials', 'submissions', 'shifts', 'reports', 'reminders')),
  id text not null check (length(id) between 1 and 64),
  data jsonb not null,
  -- Filled in by a trigger from `data`.
  student_id text,
  group_id text,
  updated_at timestamptz not null default now(),
  primary key (center_id, collection, id)
);

create index if not exists records_student_idx on public.records (center_id, student_id);
-- Staff screens download only what changed since they last looked (see
-- cc_records_deleted below and loadChanges in src/lib/cloud.ts).
create index if not exists records_updated_idx on public.records (center_id, updated_at);
-- Signing up looks for the invitation that matches the email.
create index if not exists records_invite_email_idx on public.records (collection, lower(trim(data ->> 'email')))
  where collection in ('staff', 'students', 'instructors');
create index if not exists records_group_idx on public.records (center_id, group_id);
-- A receipt number is never used twice inside a center.
create unique index if not exists records_receipt_no_idx
  on public.records (center_id, ((data ->> 'receiptNo')::int)) where collection = 'payments';

-- Tables created by an older version: allow the newer collections too.
alter table public.records drop constraint if exists records_collection_check;
alter table public.records add constraint records_collection_check check (collection in (
  'staff', 'instructors', 'courses', 'groups', 'students', 'enrollments',
  'installments', 'payments', 'sessions', 'expenses', 'paymentRequests',
  'materials', 'submissions', 'shifts', 'reports', 'reminders'));
-- One InstaPay transaction can only be reported once per center.
create unique index if not exists records_instapay_ref_idx
  on public.records (center_id, upper(data ->> 'reference'))
  where collection = 'paymentRequests' and data ->> 'status' <> 'rejected';

create table if not exists public.memberships (
  user_id uuid primary key references auth.users (id) on delete cascade,
  center_id uuid not null references public.centers (id) on delete cascade,
  kind text not null check (kind in ('staff', 'student', 'instructor')),
  record_id text not null, -- the staff, student or instructor record this account belongs to
  created_at timestamptz not null default now(),
  unique (center_id, kind, record_id)
);
alter table public.memberships drop constraint if exists memberships_kind_check;
alter table public.memberships add constraint memberships_kind_check check (kind in ('staff', 'student', 'instructor'));

-- Subscriptions. Centers pay ClassCollect for a plan by InstaPay, the same
-- way students pay their center: the owner sends the money and reports the
-- transaction reference, and a ClassCollect admin approves it once it has
-- arrived. Nobody reads these tables directly; the cc_billing / cc_platform
-- functions below are the only way in.

-- The people who run ClassCollect itself. Add one from the SQL Editor:
--   insert into public.platform_admins (email) values ('you@example.com');
-- They sign up (or in) with that email and get the ClassCollect admin page.
create table if not exists public.platform_admins (
  email text primary key check (email = lower(trim(email)) and length(email) <= 254)
);

-- ClassCollect's own settings, one row: the InstaPay account centers pay into.
create table if not exists public.platform (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'
);
insert into public.platform (id, data)
  values (1, '{"instapay":{"enabled":false,"address":"","accountName":"","phone":"","link":""}}')
  on conflict (id) do nothing;

create table if not exists public.subscription_requests (
  id text primary key,
  center_id uuid not null references public.centers (id) on delete cascade,
  plan text not null check (plan in ('starter', 'growth', 'pro')),
  months int not null check (months in (1, 3, 6, 12)),
  amount numeric not null check (amount > 0),
  reference text not null check (reference ~ '^[A-Z0-9-]{4,40}$'),
  sender_name text not null default '' check (length(sender_name) <= 100),
  paid_at date not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note text check (length(note) <= 300),
  -- The days this payment covers, set when it's approved.
  period_from date,
  period_to date,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table public.subscription_requests drop constraint if exists subscription_requests_plan_check;
alter table public.subscription_requests add constraint subscription_requests_plan_check check (plan in ('starter', 'growth', 'pro'));
-- One InstaPay transaction can only pay for one subscription.
create unique index if not exists subscription_requests_ref_idx
  on public.subscription_requests (upper(reference)) where status <> 'rejected';
create index if not exists subscription_requests_center_idx
  on public.subscription_requests (center_id, created_at desc);

-- ---------------------------------------------------------------- older versions
-- Version 1 let students read the tables directly; they now use cc_portal().

drop policy if exists "students read own records" on public.records;
drop policy if exists "staff manage own records" on public.records;
drop policy if exists "staff read own center" on public.centers;
drop function if exists public.cc_portal_instructors();
drop function if exists public.cc_student_groups();
drop function if exists public.cc_student_center();
drop function if exists public.cc_student_id();

-- ---------------------------------------------------------------- helpers
-- SECURITY DEFINER so the access rules can look up the caller's membership
-- without running into the rules of the memberships table itself.

create or replace function public.cc_staff_center() returns uuid
language sql stable security definer set search_path = '' as $$
  select center_id from public.memberships where user_id = auth.uid() and kind = 'staff'
$$;

-- The caller's staff role: owner, admin, accountant or receptionist.
create or replace function public.cc_role() returns text
language sql stable security definer set search_path = '' as $$
  select r.data ->> 'role' from public.memberships m
  join public.records r on r.center_id = m.center_id and r.collection = 'staff' and r.id = m.record_id
  where m.user_id = auth.uid() and m.kind = 'staff'
$$;

-- What each role may change. Everyone on the staff can read everything in
-- their center.
--   owner         everything, including the subscription plan and owners
--   admin         everything except the plan and owner accounts
--   accountant    payments, installments, expenses, instructor payouts
--   receptionist  students, enrollments, attendance; can record (not edit or
--                 delete) payments and the installments of a new enrollment
create or replace function public.cc_can_write(col text, op text) returns boolean
language sql stable security definer set search_path = '' as $$
  -- paymentRequests: the app saves with insert-or-update, so 'insert' must
  -- pass here; cc_records_check refuses a real new request from staff.
  select case public.cc_role()
    when 'owner' then col <> 'reports' or op = 'delete'
    when 'admin' then col <> 'reports' or op = 'delete'
    when 'accountant' then col in ('payments', 'installments', 'expenses', 'instructors')
      or (col = 'paymentRequests' and op in ('insert', 'update'))
      or (col = 'reminders' and op = 'insert')
    when 'receptionist' then col in ('students', 'enrollments', 'sessions')
      or (col in ('payments', 'installments') and op = 'insert')
      or (col = 'paymentRequests' and op in ('insert', 'update'))
      or (col = 'reminders' and op = 'insert')
    else false end
$$;

create or replace function public.cc_is_date(v text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if v is null or v !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
  perform v::date;
  return true;
exception when others then return false;
end $$;

create or replace function public.cc_is_time(v text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if v is null or v !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$' then return false; end if;
  perform v::timestamptz;
  return true;
exception when others then return false;
end $$;

create or replace function public.cc_is_email(v text) returns boolean
language sql immutable set search_path = '' as $$
  select v ~ '^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$' and length(v) <= 254
$$;

create or replace function public.cc_num(d jsonb, k text) returns numeric
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(d -> k) = 'number' then (d ->> k)::numeric end
$$;

create or replace function public.cc_text(d jsonb, k text, maxlen int) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(d -> k) = 'string' and length(d ->> k) <= maxlen
$$;

create or replace function public.cc_exists(cid uuid, col text, rid text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.records where center_id = cid and collection = col and id = rid)
$$;

-- A list of up to 10 files: { path, name, size, type }.
create or replace function public.cc_files_ok(f jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(f) = 'array' and jsonb_array_length(f) <= 10 and not exists (
    select 1 from jsonb_array_elements(f) x
    where not coalesce((jsonb_typeof(x) = 'object'
      and public.cc_text(x, 'path', 300) and public.cc_text(x, 'name', 200) and length(x ->> 'name') > 0
      and public.cc_text(x, 'type', 120) and public.cc_num(x, 'size') between 0 and 52428800), false))
$$;

-- Plans. The same numbers are in PLANS in src/lib/logic.ts.
create or replace function public.cc_plan_price(p text) returns numeric
language sql immutable set search_path = '' as $$
  select case p when 'starter' then 299 when 'growth' then 499 when 'pro' then 999 else 0 end::numeric
$$;

create or replace function public.cc_plan_limit(p text) returns int
language sql immutable set search_path = '' as $$
  select case p when 'starter' then 150 when 'growth' then 1000 when 'pro' then 5000 else 25 end
$$;

-- The plan a center is on today: a paid plan only counts up to and including
-- its paidUntil date; after that the center is back on Free.
create or replace function public.cc_effective_plan(d jsonb) returns text
language sql stable set search_path = '' as $$
  select case when d ->> 'plan' in ('starter', 'growth', 'pro') and public.cc_is_date(d ->> 'paidUntil')
              and (d ->> 'paidUntil')::date >= current_date
         then d ->> 'plan' else 'free' end
$$;

-- The plan of the signed-in staff member's own center (used by the record checks).
drop function if exists public.cc_center_plan(uuid);
create or replace function public.cc_my_plan() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select public.cc_effective_plan(c.data) from public.centers c where c.id = public.cc_staff_center()), 'free')
$$;

-- InstaPay account details, for a center (students pay it) or for
-- ClassCollect (centers pay it).
create or replace function public.cc_instapay_ok(x jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce((jsonb_typeof(x) = 'object' and jsonb_typeof(x -> 'enabled') = 'boolean'
      and public.cc_text(x, 'address', 100)
      and public.cc_text(x, 'accountName', 100)
      and public.cc_text(x, 'phone', 20)
      and public.cc_text(x, 'link', 300)
      and (x ->> 'link' = '' or x ->> 'link' ~ '^https://ipn\.eg/')
      and (x ->> 'enabled' = 'false' or length(trim(x ->> 'address')) > 0)), false)
$$;

-- Whether the signed-in user runs ClassCollect (see platform_admins).
create or replace function public.cc_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins a join auth.users u on lower(u.email) = a.email
                 where u.id = auth.uid() and u.email_confirmed_at is not null)
$$;

-- ---------------------------------------------------------------- record triggers

-- Validate every record and keep student_id / group_id in step with the JSON.
-- Errors start with CC_INVALID (bad data) or CC_FORBIDDEN (not allowed).
-- A Zoom meeting link for a group's online classes: empty, or an https link
-- on zoom.us / zoom.com (including company subdomains like acme.zoom.us).
create or replace function public.cc_zoom_url(u text) returns boolean
language sql immutable set search_path = '' as $$
  select u is null or u = '' or (length(u) <= 500 and u ~* '^https://([a-z0-9-]+\.)*zoom\.(us|com)(/[^[:space:]<>"]*)?$')
$$;

create or replace function public.cc_records_check() returns trigger
language plpgsql set search_path = '' as $$
declare
  d jsonb := new.data;
  by_user boolean := current_user = 'authenticated'; -- false inside cc_claim()
  amount numeric;
  paid numeric;
  price numeric;
  k text;
  -- The record as it is saved now, if it exists. The app saves with
  -- insert-or-update, which runs this trigger as an INSERT first even for a
  -- record that exists (and then again as an UPDATE), so "is this new?" is
  -- answered from the table, not from tg_op.
  prev jsonb;
begin
  if tg_op = 'UPDATE' then
    prev := old.data;
  else
    select r.data into prev from public.records r
      where r.center_id = new.center_id and r.collection = new.collection and r.id = new.id;
  end if;
  if jsonb_typeof(d) <> 'object' or d ->> 'id' is distinct from new.id then
    raise exception 'CC_INVALID: % record id', new.collection;
  end if;
  if pg_column_size(d) > 20000 then
    raise exception 'CC_INVALID: % record too large', new.collection;
  end if;
  if tg_op = 'UPDATE' and (new.center_id <> old.center_id or new.collection <> old.collection or new.id <> old.id) then
    raise exception 'CC_FORBIDDEN: records can''t be moved';
  end if;

  case new.collection
  when 'students' then
    if not coalesce((public.cc_text(d, 'name', 200) and length(trim(d ->> 'name')) > 0
        and public.cc_text(d, 'phone', 40) and public.cc_text(d, 'email', 254)
        and (d ->> 'email' = '' or public.cc_is_email(d ->> 'email'))
        and d ->> 'status' in ('active', 'inactive')
        and d ->> 'portal' in ('none', 'invited', 'active')
        and coalesce(public.cc_text(d, 'notes', 5000), true)), false) then
      raise exception 'CC_INVALID: student';
    end if;
    -- Only signing up turns portal access on.
    if by_user and d ->> 'portal' = 'active' and coalesce(prev ->> 'portal', '') <> 'active' then
      raise exception 'CC_FORBIDDEN: portal access is turned on by the student signing up';
    end if;
    if by_user and d ->> 'portal' = 'invited' and (d ->> 'email') = '' then
      raise exception 'CC_INVALID: an invited student needs an email';
    end if;
    -- Each plan has a limit on active students.
    if by_user and d ->> 'status' = 'active' and coalesce(prev ->> 'status', '') <> 'active'
       and (select count(*) from public.records r where r.center_id = new.center_id and r.collection = 'students'
            and r.id <> new.id and r.data ->> 'status' = 'active')
           >= public.cc_plan_limit(public.cc_my_plan()) then
      raise exception 'CC_LIMIT: active student limit reached';
    end if;
    new.data := d - 'portalPassword';

  when 'staff' then
    if not coalesce((public.cc_text(d, 'name', 200) and length(trim(d ->> 'name')) > 0
        and public.cc_is_email(d ->> 'email')
        and d ->> 'role' in ('owner', 'admin', 'accountant', 'receptionist')
        and d ->> 'status' in ('active', 'invited')), false) then
      raise exception 'CC_INVALID: staff';
    end if;
    if by_user then
      if d ->> 'status' = 'active' and coalesce(prev ->> 'status', '') <> 'active' then
        raise exception 'CC_FORBIDDEN: staff become active by signing up';
      end if;
      if tg_op = 'UPDATE' and old.data ->> 'status' = 'active' and lower(d ->> 'email') <> lower(old.data ->> 'email') then
        raise exception 'CC_FORBIDDEN: an active staff member''s email can''t be changed';
      end if;
      if (d ->> 'role' = 'owner' or (tg_op = 'UPDATE' and old.data ->> 'role' = 'owner'))
         and coalesce(public.cc_role(), '') <> 'owner' then
        raise exception 'CC_FORBIDDEN: only an owner can manage owners';
      end if;
      if tg_op = 'UPDATE' and old.data ->> 'role' = 'owner' and d ->> 'role' <> 'owner'
         and not exists (select 1 from public.records r where r.center_id = new.center_id and r.collection = 'staff'
                         and r.id <> new.id and r.data ->> 'role' = 'owner' and r.data ->> 'status' = 'active') then
        raise exception 'CC_FORBIDDEN: a center needs at least one owner';
      end if;
    end if;

  when 'instructors' then
    if not coalesce((public.cc_text(d, 'name', 200) and length(trim(d ->> 'name')) > 0
        and public.cc_text(d, 'phone', 40) and public.cc_text(d, 'email', 254)
        and d ->> 'commissionType' in ('fixed', 'percent')
        and public.cc_num(d, 'commissionValue') >= 0
        and (d ->> 'commissionType' = 'fixed' or public.cc_num(d, 'commissionValue') <= 100)
        and public.cc_num(d, 'paidOut') >= 0
        and coalesce(d ->> 'portal', 'none') in ('none', 'invited', 'active')
        and (d ->> 'email' = '' or public.cc_is_email(d ->> 'email'))), false) then
      raise exception 'CC_INVALID: instructor';
    end if;
    if by_user and d ->> 'portal' = 'active' and coalesce(prev ->> 'portal', 'none') <> 'active' then
      raise exception 'CC_FORBIDDEN: an instructor account is turned on by the instructor signing up';
    end if;
    if by_user and d ->> 'portal' = 'invited' and coalesce(d ->> 'email', '') = '' then
      raise exception 'CC_INVALID: an invited instructor needs an email';
    end if;
    if by_user and tg_op = 'UPDATE' and old.data ->> 'portal' = 'active' and d ->> 'portal' = 'active'
       and lower(d ->> 'email') <> lower(old.data ->> 'email') then
      raise exception 'CC_FORBIDDEN: an active instructor''s email can''t be changed';
    end if;
    new.data := d - 'portalPassword';

  when 'courses' then
    if not coalesce((public.cc_text(d, 'name', 200) and length(trim(d ->> 'name')) > 0
        and public.cc_text(d, 'description', 5000)
        and public.cc_num(d, 'price') between 0 and 10000000
        and public.cc_num(d, 'durationWeeks') between 0 and 520), false) then
      raise exception 'CC_INVALID: course';
    end if;

  when 'groups' then
    if not coalesce((public.cc_text(d, 'name', 200) and length(trim(d ->> 'name')) > 0
        and public.cc_exists(new.center_id, 'courses', d ->> 'courseId')
        and public.cc_text(d, 'room', 100)
        and public.cc_num(d, 'capacity') between 0 and 10000
        and public.cc_is_date(d ->> 'startDate') and public.cc_is_date(d ->> 'endDate')
        and jsonb_typeof(d -> 'schedule') = 'array' and jsonb_array_length(d -> 'schedule') <= 14
        and (d -> 'meetingUrl' is null or jsonb_typeof(d -> 'meetingUrl') = 'null'
             or (jsonb_typeof(d -> 'meetingUrl') = 'string' and public.cc_zoom_url(d ->> 'meetingUrl')))), false) then
      raise exception 'CC_INVALID: group';
    end if;

  when 'enrollments' then
    if not coalesce((public.cc_exists(new.center_id, 'students', d ->> 'studentId')
        and public.cc_exists(new.center_id, 'groups', d ->> 'groupId')
        and public.cc_num(d, 'agreedPrice') between 0 and 10000000
        and public.cc_is_date(d ->> 'enrolledAt')
        and d ->> 'status' in ('active', 'completed', 'withdrawn')), false) then
      raise exception 'CC_INVALID: enrollment';
    end if;

  when 'installments' then
    if not coalesce((public.cc_exists(new.center_id, 'enrollments', d ->> 'enrollmentId')
        and public.cc_num(d, 'amount') > 0 and public.cc_num(d, 'amount') <= 10000000
        and public.cc_is_date(d ->> 'dueDate')), false) then
      raise exception 'CC_INVALID: installment';
    end if;

  when 'payments' then
    amount := public.cc_num(d, 'amount');
    if not coalesce((public.cc_exists(new.center_id, 'enrollments', d ->> 'enrollmentId')
        and amount > 0 and amount <= 10000000
        and jsonb_typeof(d -> 'receiptNo') = 'number' and (d ->> 'receiptNo')::numeric = floor((d ->> 'receiptNo')::numeric)
        and (d ->> 'receiptNo')::numeric between 1 and 2000000000
        and public.cc_is_date(d ->> 'date')
        and d ->> 'method' in ('cash', 'card', 'transfer', 'wallet', 'instapay')
        and coalesce(public.cc_text(d, 'notes', 1000), true)), false) then
      raise exception 'CC_INVALID: payment';
    end if;
    if tg_op = 'UPDATE' and d -> 'receiptNo' <> old.data -> 'receiptNo' then
      raise exception 'CC_FORBIDDEN: a receipt number can''t be changed';
    end if;
    -- Never take more than the agreed price.
    select public.cc_num(e.data, 'agreedPrice') into price from public.records e
      where e.center_id = new.center_id and e.collection = 'enrollments' and e.id = d ->> 'enrollmentId';
    select coalesce(sum(public.cc_num(p.data, 'amount')), 0) into paid from public.records p
      where p.center_id = new.center_id and p.collection = 'payments'
        and p.data ->> 'enrollmentId' = d ->> 'enrollmentId' and p.id <> new.id;
    if coalesce(paid + amount > price + 0.005, true) then
      raise exception 'CC_INVALID: payment is more than the remaining balance';
    end if;

  when 'sessions' then
    if not coalesce((public.cc_exists(new.center_id, 'groups', d ->> 'groupId')
        and public.cc_is_date(d ->> 'date')
        and jsonb_typeof(d -> 'marks') = 'object'), false) then
      raise exception 'CC_INVALID: attendance';
    end if;
    for k in select jsonb_object_keys(d -> 'marks') loop
      if coalesce(d -> 'marks' ->> k not in ('present', 'late', 'absent'), true) then
        raise exception 'CC_INVALID: attendance mark';
      end if;
    end loop;

  when 'expenses' then
    if not coalesce((public.cc_num(d, 'amount') > 0 and public.cc_num(d, 'amount') <= 10000000
        and public.cc_is_date(d ->> 'date')
        and d ->> 'category' in ('rent', 'salaries', 'utilities', 'marketing', 'supplies', 'other')
        and public.cc_text(d, 'description', 1000)), false) then
      raise exception 'CC_INVALID: expense';
    end if;

  when 'reminders' then
    if not coalesce((public.cc_exists(new.center_id, 'students', d ->> 'studentId')
        and d ->> 'kind' in ('due', 'overdue', 'class')
        and public.cc_text(d, 'refId', 140) and public.cc_is_time(d ->> 'at')
        and public.cc_text(d, 'by', 200)), false) then
      raise exception 'CC_INVALID: reminder';
    end if;

  when 'materials' then
    -- Posted only through cc_save_material() by the course's instructor.
    if by_user then
      raise exception 'CC_FORBIDDEN: course material is posted by the instructor';
    end if;
    if not coalesce((public.cc_exists(new.center_id, 'courses', d ->> 'courseId')
        and (jsonb_typeof(d -> 'groupId') = 'null' or exists (select 1 from public.records g where g.center_id = new.center_id
             and g.collection = 'groups' and g.id = d ->> 'groupId' and g.data ->> 'courseId' = d ->> 'courseId'))
        and d ->> 'kind' in ('material', 'assignment', 'test')
        and public.cc_text(d, 'title', 200) and length(trim(d ->> 'title')) > 0
        and public.cc_text(d, 'body', 5000)
        and public.cc_text(d, 'link', 500) and (d ->> 'link' = '' or d ->> 'link' ~* '^https?://[^\s]+$')
        and public.cc_files_ok(d -> 'files')
        and public.cc_exists(new.center_id, 'instructors', d ->> 'instructorId')
        and (d ->> 'kind' = 'material' or ((not d ? 'dueDate' or jsonb_typeof(d -> 'dueDate') = 'null' or public.cc_is_date(d ->> 'dueDate'))
             and public.cc_num(d, 'maxScore') between 1 and 1000))), false) then
      raise exception 'CC_INVALID: course material';
    end if;

  when 'shifts' then
    -- Instructors clock in and out through cc_clock(); owners and admins can
    -- correct a shift (say, a forgotten clock-out).
    if not coalesce((public.cc_exists(new.center_id, 'instructors', d ->> 'instructorId')
        and public.cc_is_time(d ->> 'start')
        and (jsonb_typeof(d -> 'end') = 'null' or not d ? 'end'
             or (public.cc_is_time(d ->> 'end') and (d ->> 'end')::timestamptz >= (d ->> 'start')::timestamptz
                 and (d ->> 'end')::timestamptz - (d ->> 'start')::timestamptz <= interval '24 hours'))
        and coalesce(public.cc_text(d, 'note', 300), true)), false) then
      raise exception 'CC_INVALID: shift';
    end if;

  when 'reports' then
    -- Written only through cc_save_report() by the student's instructor.
    if by_user then
      raise exception 'CC_FORBIDDEN: reports are written by the instructor';
    end if;
    if not coalesce((public.cc_exists(new.center_id, 'students', d ->> 'studentId')
        and public.cc_exists(new.center_id, 'instructors', d ->> 'instructorId')
        and d ->> 'month' ~ '^\d{4}-(0[1-9]|1[0-2])$'
        and public.cc_text(d, 'comment', 4000)
        and jsonb_typeof(d -> 'published') = 'boolean'
        and jsonb_typeof(d -> 'summary') = 'object'), false) then
      raise exception 'CC_INVALID: report';
    end if;

  when 'submissions' then
    -- Handed in only through cc_submit_assignment(); graded through cc_grade_submission().
    if by_user then
      raise exception 'CC_FORBIDDEN: answers are handed in by the student';
    end if;
    if not coalesce((public.cc_exists(new.center_id, 'materials', d ->> 'materialId')
        and public.cc_exists(new.center_id, 'students', d ->> 'studentId')
        and public.cc_files_ok(d -> 'files')
        and public.cc_text(d, 'note', 2000)
        and (not d ? 'score' or public.cc_num(d, 'score') >= 0)
        and coalesce(public.cc_text(d, 'feedback', 2000), true)), false) then
      raise exception 'CC_INVALID: assignment answer';
    end if;

  when 'paymentRequests' then
    -- Created only by cc_submit_payment(); staff can only approve or reject.
    if not coalesce((public.cc_exists(new.center_id, 'students', d ->> 'studentId')
        and public.cc_exists(new.center_id, 'enrollments', d ->> 'enrollmentId')
        and public.cc_num(d, 'amount') > 0 and public.cc_num(d, 'amount') <= 10000000
        and public.cc_text(d, 'reference', 40) and length(d ->> 'reference') >= 4
        and public.cc_text(d, 'senderName', 100)
        and public.cc_is_date(d ->> 'paidAt')
        and d ->> 'status' in ('pending', 'approved', 'rejected')
        and coalesce(public.cc_text(d, 'note', 300), true)), false) then
      raise exception 'CC_INVALID: payment request';
    end if;
    if by_user then
      if tg_op = 'INSERT' then
        -- An insert-or-update of an existing request continues as an update,
        -- which runs this check again with the old row. Only refuse new ones.
        if not exists (select 1 from public.records r where r.center_id = new.center_id
            and r.collection = 'paymentRequests' and r.id = new.id) then
          raise exception 'CC_FORBIDDEN: students report InstaPay payments from the portal';
        end if;
        return new;
      end if;
      if old.data ->> 'status' <> 'pending' then
        raise exception 'CC_FORBIDDEN: this payment was already reviewed';
      end if;
      if (d - 'status' - 'reviewedAt' - 'paymentId' - 'note') <> (old.data - 'status' - 'reviewedAt' - 'paymentId' - 'note') then
        raise exception 'CC_FORBIDDEN: only the review can change a payment request';
      end if;
      if d ->> 'status' = 'approved' and not exists (
          select 1 from public.records p where p.center_id = new.center_id and p.collection = 'payments'
            and p.id = d ->> 'paymentId' and p.data ->> 'enrollmentId' = d ->> 'enrollmentId'
            and public.cc_num(p.data, 'amount') = public.cc_num(d, 'amount')) then
        raise exception 'CC_INVALID: approving needs the matching payment';
      end if;
    end if;
  end case;

  new.updated_at := now();
  new.student_id := case new.collection
    when 'students' then new.id
    when 'enrollments' then new.data ->> 'studentId'
    when 'installments' then (select e.student_id from public.records e where e.center_id = new.center_id
                              and e.collection = 'enrollments' and e.id = new.data ->> 'enrollmentId')
    when 'payments' then (select e.student_id from public.records e where e.center_id = new.center_id
                          and e.collection = 'enrollments' and e.id = new.data ->> 'enrollmentId')
    when 'paymentRequests' then new.data ->> 'studentId'
    when 'submissions' then new.data ->> 'studentId'
    when 'reports' then new.data ->> 'studentId'
    when 'reminders' then new.data ->> 'studentId'
    else null end;
  new.group_id := case new.collection
    when 'groups' then new.id
    when 'enrollments' then new.data ->> 'groupId'
    when 'sessions' then new.data ->> 'groupId'
    when 'materials' then new.data ->> 'groupId'
    else null end;
  return new;
end $$;

drop trigger if exists cc_records_fill on public.records;
drop function if exists public.cc_records_fill();
drop trigger if exists cc_records_check on public.records;
create trigger cc_records_check before insert or update on public.records
  for each row execute function public.cc_records_check();

-- Deleting: owners are protected, and a center always keeps an owner.
create or replace function public.cc_records_before_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and old.collection = 'staff' and old.data ->> 'role' = 'owner' then
    if coalesce(public.cc_role(), '') <> 'owner' then
      raise exception 'CC_FORBIDDEN: only an owner can remove an owner';
    end if;
    if not exists (select 1 from public.records r where r.center_id = old.center_id and r.collection = 'staff'
                   and r.id <> old.id and r.data ->> 'role' = 'owner' and r.data ->> 'status' = 'active') then
      raise exception 'CC_FORBIDDEN: a center needs at least one owner';
    end if;
  end if;
  return old;
end $$;

drop trigger if exists cc_records_before_delete on public.records;
create trigger cc_records_before_delete before delete on public.records
  for each row execute function public.cc_records_before_delete();

-- Removing a staff member, revoking a student's portal access or deleting the
-- student ends that person's access to the center straight away.
create or replace function public.cc_records_revoke() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.collection = 'students' and (tg_op = 'DELETE' or coalesce(new.data ->> 'portal', '') <> 'active') then
    delete from public.memberships where center_id = old.center_id and kind = 'student' and record_id = old.id;
  elsif old.collection = 'staff' and tg_op = 'DELETE' then
    delete from public.memberships where center_id = old.center_id and kind = 'staff' and record_id = old.id;
  elsif old.collection = 'instructors' and (tg_op = 'DELETE' or coalesce(new.data ->> 'portal', '') <> 'active') then
    delete from public.memberships where center_id = old.center_id and kind = 'instructor' and record_id = old.id;
  end if;
  return null;
end $$;

-- Deleted records, so staff screens that only download changes also learn
-- what was removed. Kept for 30 days; a screen that hasn't synced for longer
-- downloads everything again.
create table if not exists public.record_deletions (
  center_id uuid not null references public.centers (id) on delete cascade,
  collection text not null,
  id text not null,
  deleted_at timestamptz not null default now(),
  primary key (center_id, collection, id)
);
create index if not exists record_deletions_time_idx on public.record_deletions (center_id, deleted_at);
alter table public.record_deletions enable row level security;
revoke all on public.record_deletions from public, anon, authenticated;
grant select on public.record_deletions to authenticated;
drop policy if exists "staff read deletions" on public.record_deletions;
create policy "staff read deletions" on public.record_deletions for select to authenticated
  using (center_id = public.cc_staff_center());

create or replace function public.cc_records_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- Not when the whole center is being deleted.
    if exists (select 1 from public.centers c where c.id = old.center_id) then
      insert into public.record_deletions (center_id, collection, id) values (old.center_id, old.collection, old.id)
        on conflict (center_id, collection, id) do update set deleted_at = now();
      if random() < 0.01 then
        delete from public.record_deletions where center_id = old.center_id and deleted_at < now() - interval '30 days';
      end if;
    end if;
    return old;
  end if;
  -- Added again with the same id: it isn't deleted any more.
  delete from public.record_deletions where center_id = new.center_id and collection = new.collection and id = new.id;
  return new;
end $$;

drop trigger if exists cc_records_deleted on public.records;
create trigger cc_records_deleted after insert or delete on public.records
  for each row execute function public.cc_records_deleted();

drop trigger if exists cc_records_revoke on public.records;
create trigger cc_records_revoke after update or delete on public.records
  for each row execute function public.cc_records_revoke();

-- Center settings: only owners and admins edit them, the plan only changes
-- when ClassCollect approves a subscription payment, and the receipt counter
-- only ever goes up (so numbers are never reused).
create or replace function public.cc_centers_check() returns trigger
language plpgsql set search_path = '' as $$
declare
  d jsonb := new.data;
  role text := coalesce(public.cc_role(), '');
begin
  if not coalesce((public.cc_text(d, 'name', 200) and length(trim(d ->> 'name')) > 0
      and public.cc_text(d, 'address', 500) and public.cc_text(d, 'phone', 40)
      and d ->> 'plan' in ('free', 'starter', 'growth', 'pro')
      and d ->> 'defaultLang' in ('en', 'ar')
      and public.cc_text(d, 'receiptFooter', 500)
      and jsonb_typeof(d -> 'nextReceiptNo') = 'number'), false) then
    raise exception 'CC_INVALID: center settings';
  end if;
  if d ? 'instapay' and not public.cc_instapay_ok(d -> 'instapay') then
    raise exception 'CC_INVALID: InstaPay settings';
  end if;
  if d ? 'paidUntil' and not public.cc_is_date(d ->> 'paidUntil') then
    raise exception 'CC_INVALID: center settings';
  end if;
  if d ? 'materialsAccess' and coalesce(d ->> 'materialsAccess' not in ('paid', 'paid-up'), true) then
    raise exception 'CC_INVALID: material access setting';
  end if;
  if d ? 'reminderTemplates' and not coalesce((jsonb_typeof(d -> 'reminderTemplates') = 'object'
      and not exists (select 1 from jsonb_each(d -> 'reminderTemplates') e
                      where e.key not in ('due', 'overdue', 'class') or jsonb_typeof(e.value) <> 'string' or length(e.value #>> '{}') > 1000)), false) then
    raise exception 'CC_INVALID: reminder messages';
  end if;
  if d ? 'lastBackupAt' and not public.cc_is_time(d ->> 'lastBackupAt') then
    raise exception 'CC_INVALID: center settings';
  end if;
  if current_user = 'authenticated' then
    -- A screen opened before someone else recorded a payment holds an older
    -- counter. Keep the newer one rather than refusing the whole save; the
    -- counter never goes back.
    if public.cc_num(d, 'nextReceiptNo') is null then
      raise exception 'CC_INVALID: center settings';
    end if;
    if public.cc_num(d, 'nextReceiptNo') < public.cc_num(old.data, 'nextReceiptNo') then
      d := jsonb_set(d, '{nextReceiptNo}', old.data -> 'nextReceiptNo');
      new.data := d;
    end if;
    -- The plan and the date it's paid until come from approved subscription
    -- payments (cc_review_subscription), never from the center's own screens.
    -- A screen opened before an approval sends the old values: keep the new ones.
    d := (d - 'plan' - 'paidUntil') || jsonb_build_object('plan', old.data -> 'plan')
      || case when old.data ? 'paidUntil' then jsonb_build_object('paidUntil', old.data -> 'paidUntil') else '{}'::jsonb end;
    new.data := d;
    if role not in ('owner', 'admin') and (d - 'nextReceiptNo') <> (old.data - 'nextReceiptNo') then
      raise exception 'CC_FORBIDDEN: only owners and admins can change center settings';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists cc_centers_check on public.centers;
create trigger cc_centers_check before update on public.centers
  for each row execute function public.cc_centers_check();

-- Sign-up is open to someone creating a new center (they send center_name
-- with the sign-up), someone a center invited (their email is on an invited
-- staff member, student or instructor) and ClassCollect's own admins.
-- Anyone else is refused.
create or replace function public.cc_check_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_user_meta_data ->> 'center_name', '') <> '' then
    if length(new.raw_user_meta_data ->> 'center_name') > 200 or length(coalesce(new.raw_user_meta_data ->> 'full_name', '')) > 200 then
      raise exception 'CC_INVALID: name too long';
    end if;
    return new;
  end if;
  if exists (select 1 from public.platform_admins a where a.email = lower(trim(new.email))) then
    return new;
  end if;
  if exists (
    select 1 from public.records r
    where lower(trim(r.data ->> 'email')) = lower(trim(new.email))
      and ((r.collection = 'staff' and r.data ->> 'status' = 'invited')
        or (r.collection = 'students' and r.data ->> 'portal' = 'invited')
        or (r.collection = 'instructors' and r.data ->> 'portal' = 'invited'))
  ) then
    return new;
  end if;
  raise exception 'CC_NO_INVITATION';
end $$;

drop trigger if exists cc_check_signup on auth.users;
create trigger cc_check_signup before insert on auth.users
  for each row execute function public.cc_check_signup();

-- ---------------------------------------------------------------- functions the app calls

-- Called after every sign-in. Returns the caller's membership, creating it
-- the first time: a new center for someone who signed up with a center name,
-- otherwise the invitation that matches their (confirmed) email.
-- The database's clock, for staff screens that download only what changed.
create or replace function public.cc_now() returns timestamptz
language sql stable set search_path = '' as $$ select now() $$;
revoke all on function public.cc_now() from public, anon;
grant execute on function public.cc_now() to authenticated;

create or replace function public.cc_claim()
returns table (center_id uuid, kind text, record_id text)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  u auth.users;
  cid uuid;
  rid text;
begin
  if uid is null then return; end if;
  if not exists (select 1 from public.memberships m where m.user_id = uid) then
    select * into u from auth.users where id = uid;
    if u.email_confirmed_at is null then return; end if;

    -- 1. Owner of a new center.
    if coalesce(u.raw_user_meta_data ->> 'center_name', '') <> '' then
      insert into public.centers (data) values (jsonb_build_object(
        'name', left(u.raw_user_meta_data ->> 'center_name', 200),
        'address', '', 'phone', '', 'plan', 'free',
        'defaultLang', case when u.raw_user_meta_data ->> 'lang' = 'ar' then 'ar' else 'en' end,
        'receiptFooter', 'Thank you for learning with us.',
        'nextReceiptNo', 1)) returning id into cid;
      rid := 'stf_' || substr(md5(gen_random_uuid()::text), 1, 12);
      insert into public.records (center_id, collection, id, data) values (cid, 'staff', rid, jsonb_build_object(
        'id', rid, 'name', left(coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1)), 200),
        'email', u.email, 'role', 'owner', 'status', 'active'));
      insert into public.memberships (user_id, center_id, kind, record_id) values (uid, cid, 'staff', rid);
      -- Only ever create one center from the sign-up form.
      update auth.users set raw_user_meta_data = raw_user_meta_data - 'center_name' where id = uid;

    else
      -- 2. Invited staff member.
      select r.center_id, r.id into cid, rid from public.records r
      where r.collection = 'staff' and r.data ->> 'status' = 'invited'
        and lower(trim(r.data ->> 'email')) = lower(trim(u.email))
      order by r.updated_at desc limit 1;
      if found then
        update public.records set data = data || '{"status":"active"}'
          where records.center_id = cid and collection = 'staff' and id = rid;
        insert into public.memberships (user_id, center_id, kind, record_id) values (uid, cid, 'staff', rid);
      else
        -- 3. Invited student.
        select r.center_id, r.id into cid, rid from public.records r
        where r.collection = 'students' and r.data ->> 'portal' = 'invited'
          and lower(trim(r.data ->> 'email')) = lower(trim(u.email))
        order by r.updated_at desc limit 1;
        if found then
          insert into public.memberships (user_id, center_id, kind, record_id) values (uid, cid, 'student', rid);
          update public.records set data = data || '{"portal":"active"}'
            where records.center_id = cid and collection = 'students' and id = rid;
        else
          -- 4. Invited instructor.
          select r.center_id, r.id into cid, rid from public.records r
          where r.collection = 'instructors' and r.data ->> 'portal' = 'invited'
            and lower(trim(r.data ->> 'email')) = lower(trim(u.email))
          order by r.updated_at desc limit 1;
          if found then
            insert into public.memberships (user_id, center_id, kind, record_id) values (uid, cid, 'instructor', rid);
            update public.records set data = data || '{"portal":"active"}'
              where records.center_id = cid and collection = 'instructors' and id = rid;
          end if;
        end if;
      end if;
    end if;
  end if;

  return query select m.center_id, m.kind, m.record_id from public.memberships m where m.user_id = uid;
end $$;

-- Everything a signed-in student may see, trimmed to what the portal shows:
-- no staff notes, no instructor contact details or commissions, no other
-- students' attendance.
create or replace function public.cc_portal() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.memberships;
  groups_ text[];
  courses_ text[];
  instructors_ text[];
begin
  select * into m from public.memberships where user_id = auth.uid() and kind = 'student';
  if not found then return null; end if;

  select coalesce(array_agg(distinct r.group_id), '{}') into groups_ from public.records r
    where r.center_id = m.center_id and r.collection = 'enrollments' and r.student_id = m.record_id;
  select coalesce(array_agg(distinct r.data ->> 'courseId'), '{}'),
         coalesce(array_agg(distinct r.data ->> 'instructorId') filter (where r.data ->> 'instructorId' is not null), '{}')
    into courses_, instructors_ from public.records r
    where r.center_id = m.center_id and r.collection = 'groups' and r.id = any (groups_);
  select instructors_ || coalesce(array_agg(distinct r.data ->> 'instructorId') filter (where r.data ->> 'instructorId' is not null), '{}')
    into instructors_ from public.records r
    where r.center_id = m.center_id and r.collection = 'courses' and r.id = any (courses_);

  return jsonb_build_object(
    'center', (select jsonb_build_object('name', c.data -> 'name', 'address', c.data -> 'address', 'phone', c.data -> 'phone',
                 'defaultLang', c.data -> 'defaultLang', 'receiptFooter', c.data -> 'receiptFooter',
                 'materialsAccess', coalesce(c.data -> 'materialsAccess', '"paid"'))
               from public.centers c where c.id = m.center_id),
    -- Only the material of courses the student has paid for.
    'materials', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                  where r.center_id = m.center_id and r.collection = 'materials'
                    and public.cc_material_open(m.center_id, m.record_id, r.data)),
    'submissions', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                    where r.center_id = m.center_id and r.collection = 'submissions' and r.student_id = m.record_id),
    'students', (select coalesce(jsonb_agg(r.data - 'notes' - 'portalPassword'), '[]') from public.records r
                 where r.center_id = m.center_id and r.collection = 'students' and r.id = m.record_id),
    'enrollments', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                    where r.center_id = m.center_id and r.collection = 'enrollments' and r.student_id = m.record_id),
    'installments', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                     where r.center_id = m.center_id and r.collection = 'installments' and r.student_id = m.record_id),
    'payments', (select coalesce(jsonb_agg(r.data - 'notes'), '[]') from public.records r
                 where r.center_id = m.center_id and r.collection = 'payments' and r.student_id = m.record_id),
    -- Without the Zoom link: students get it only while their class is live and they may join.
    'groups', (select coalesce(jsonb_agg(r.data - 'meetingUrl'), '[]') from public.records r
               where r.center_id = m.center_id and r.collection = 'groups' and r.id = any (groups_)),
    'courses', (select coalesce(jsonb_agg(r.data - 'description'), '[]') from public.records r
                where r.center_id = m.center_id and r.collection = 'courses' and r.id = any (courses_)),
    'instructors', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.data -> 'name')), '[]') from public.records r
                    where r.center_id = m.center_id and r.collection = 'instructors' and r.id = any (instructors_)),
    'sessions', (select coalesce(jsonb_agg(jsonb_set(r.data, '{marks}',
                   case when r.data -> 'marks' ? m.record_id
                        then jsonb_build_object(m.record_id, r.data -> 'marks' -> m.record_id) else '{}'::jsonb end)), '[]')
                 from public.records r
                 where r.center_id = m.center_id and r.collection = 'sessions' and r.group_id = any (groups_)),
    'paymentRequests', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                        where r.center_id = m.center_id and r.collection = 'paymentRequests' and r.student_id = m.record_id),
    -- Monthly reports the instructor shared with the student.
    'reports', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                where r.center_id = m.center_id and r.collection = 'reports' and r.student_id = m.record_id
                  and r.data ->> 'published' = 'true'),
    'instapay', (select case when c.data -> 'instapay' ->> 'enabled' = 'true' then c.data -> 'instapay' end
                 from public.centers c where c.id = m.center_id)
  );
end $$;

-- A student reports an InstaPay transfer. Checks that the course is theirs,
-- the amount isn't more than they still owe (counting reports already
-- waiting), and the transaction reference hasn't been used before.
create or replace function public.cc_submit_payment(
  p_enrollment text, p_amount numeric, p_reference text, p_sender text, p_paid_at date)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships;
  e public.records;
  owed numeric;
  waiting numeric;
  ref text := upper(regexp_replace(coalesce(p_reference, ''), '\s', '', 'g'));
  rid text;
begin
  select * into m from public.memberships where user_id = auth.uid() and kind = 'student';
  if not found then raise exception 'CC_FORBIDDEN: not a student'; end if;
  if not exists (select 1 from public.centers c where c.id = m.center_id and c.data -> 'instapay' ->> 'enabled' = 'true') then
    raise exception 'CC_INVALID: InstaPay is not available';
  end if;
  select * into e from public.records r where r.center_id = m.center_id and r.collection = 'enrollments'
    and r.id = p_enrollment and r.student_id = m.record_id and r.data ->> 'status' <> 'withdrawn';
  if not found then raise exception 'CC_INVALID: course'; end if;
  if ref !~ '^[A-Z0-9-]{4,40}$' then raise exception 'CC_INVALID: reference'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'CC_INVALID: amount'; end if;
  if p_paid_at is null or p_paid_at > current_date + 1 or p_paid_at < current_date - 60 then
    raise exception 'CC_INVALID: date';
  end if;
  if (select count(*) from public.records r where r.center_id = m.center_id and r.collection = 'paymentRequests'
      and r.student_id = m.record_id and r.data ->> 'status' = 'pending') >= 5 then
    raise exception 'CC_INVALID: too many payments waiting';
  end if;
  if exists (select 1 from public.records r where r.center_id = m.center_id and r.collection = 'paymentRequests'
             and upper(r.data ->> 'reference') = ref and r.data ->> 'status' <> 'rejected') then
    raise exception 'CC_INVALID: reference already used';
  end if;

  select public.cc_num(e.data, 'agreedPrice') - coalesce(sum(public.cc_num(p.data, 'amount')), 0) into owed
    from public.records p where p.center_id = m.center_id and p.collection = 'payments' and p.data ->> 'enrollmentId' = e.id;
  select coalesce(sum(public.cc_num(r.data, 'amount')), 0) into waiting
    from public.records r where r.center_id = m.center_id and r.collection = 'paymentRequests'
      and r.data ->> 'enrollmentId' = e.id and r.data ->> 'status' = 'pending';
  if p_amount > owed - waiting + 0.005 then raise exception 'CC_INVALID: more than the remaining balance'; end if;

  rid := 'prq_' || substr(md5(gen_random_uuid()::text), 1, 12);
  insert into public.records (center_id, collection, id, data) values (m.center_id, 'paymentRequests', rid, jsonb_build_object(
    'id', rid, 'studentId', m.record_id, 'enrollmentId', e.id, 'amount', p_amount, 'reference', ref,
    'senderName', left(trim(coalesce(p_sender, '')), 100), 'paidAt', to_char(p_paid_at, 'YYYY-MM-DD'),
    'createdAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'status', 'pending'));
  return rid;
end $$;

-- ---------------------------------------------------------------- subscriptions

create or replace function public.cc_sub_json(s public.subscription_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', s.id, 'centerId', s.center_id, 'plan', s.plan, 'months', s.months, 'amount', s.amount,
    'reference', s.reference, 'senderName', s.sender_name, 'paidAt', to_char(s.paid_at, 'YYYY-MM-DD'),
    'status', s.status, 'note', s.note,
    'periodFrom', to_char(s.period_from, 'YYYY-MM-DD'), 'periodTo', to_char(s.period_to, 'YYYY-MM-DD'),
    'createdAt', to_char(s.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'reviewedAt', to_char(s.reviewed_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
$$;

-- For a center's owners and admins: where to pay ClassCollect, and the
-- center's subscription payments so far.
create or replace function public.cc_billing() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cid uuid := public.cc_staff_center();
begin
  if cid is null or coalesce(public.cc_role(), '') not in ('owner', 'admin') then return null; end if;
  return jsonb_build_object(
    'instapay', (select case when p.data -> 'instapay' ->> 'enabled' = 'true' then p.data -> 'instapay' end
                 from public.platform p where p.id = 1),
    'requests', (select coalesce(jsonb_agg(public.cc_sub_json(s) order by s.created_at desc), '[]')
                 from public.subscription_requests s where s.center_id = cid));
end $$;

-- An owner reports an InstaPay transfer to ClassCollect for a plan. The
-- amount is worked out here from the plan's price, not sent by the app.
create or replace function public.cc_request_subscription(
  p_plan text, p_months int, p_reference text, p_sender text, p_paid_at date)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  cid uuid := public.cc_staff_center();
  ref text := upper(regexp_replace(coalesce(p_reference, ''), '\s', '', 'g'));
  rid text;
begin
  if cid is null or coalesce(public.cc_role(), '') <> 'owner' then
    raise exception 'CC_FORBIDDEN: only an owner can pay for the subscription';
  end if;
  if not exists (select 1 from public.platform p where p.id = 1 and p.data -> 'instapay' ->> 'enabled' = 'true') then
    raise exception 'CC_INVALID: subscription payments are not available';
  end if;
  if p_plan is null or p_plan not in ('starter', 'growth', 'pro') or p_months is null or p_months not in (1, 3, 6, 12) then
    raise exception 'CC_INVALID: plan';
  end if;
  if ref !~ '^[A-Z0-9-]{4,40}$' then raise exception 'CC_INVALID: reference'; end if;
  if p_paid_at is null or p_paid_at > current_date + 1 or p_paid_at < current_date - 60 then
    raise exception 'CC_INVALID: date';
  end if;
  -- Lock the center so two reports at once can't both get through.
  perform 1 from public.centers c where c.id = cid for update;
  if exists (select 1 from public.subscription_requests s where s.center_id = cid and s.status = 'pending') then
    raise exception 'CC_INVALID: a subscription payment is already waiting';
  end if;
  if exists (select 1 from public.subscription_requests s where upper(s.reference) = ref and s.status <> 'rejected') then
    raise exception 'CC_INVALID: reference already used';
  end if;
  if (select count(*) from public.records r where r.center_id = cid and r.collection = 'students'
      and r.data ->> 'status' = 'active') > public.cc_plan_limit(p_plan) then
    raise exception 'CC_INVALID: too many active students for this plan';
  end if;

  rid := 'spr_' || substr(md5(gen_random_uuid()::text), 1, 12);
  insert into public.subscription_requests (id, center_id, plan, months, amount, reference, sender_name, paid_at)
  values (rid, cid, p_plan, p_months, public.cc_plan_price(p_plan) * p_months, ref,
          left(trim(coalesce(p_sender, '')), 100), p_paid_at);
  return rid;
end $$;

-- Everything a ClassCollect admin sees: the payment settings, every center
-- with its plan, and every subscription payment.
create or replace function public.cc_platform() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cc_is_admin() then raise exception 'CC_FORBIDDEN: ClassCollect admins only'; end if;
  return jsonb_build_object(
    'settings', (select p.data from public.platform p where p.id = 1),
    'centers', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', c.id, 'name', c.data -> 'name', 'phone', c.data -> 'phone',
        'plan', c.data -> 'plan', 'paidUntil', c.data -> 'paidUntil',
        'createdAt', to_char(c.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'whatsapp', public.cc_wa_admin_json(c.id),
        'activeStudents', (select count(*) from public.records r where r.center_id = c.id
                           and r.collection = 'students' and r.data ->> 'status' = 'active'),
        'owners', (select coalesce(jsonb_agg(jsonb_build_object('name', r.data -> 'name', 'email', r.data -> 'email')), '[]')
                   from public.records r where r.center_id = c.id and r.collection = 'staff'
                     and r.data ->> 'role' = 'owner' and r.data ->> 'status' = 'active')))
        order by c.created_at desc), '[]') from public.centers c),
    'requests', (select coalesce(jsonb_agg(public.cc_sub_json(s) || jsonb_build_object('centerName', c.data -> 'name')
                   order by s.created_at desc), '[]')
                 from public.subscription_requests s join public.centers c on c.id = s.center_id));
end $$;

-- A ClassCollect admin sets the InstaPay account centers pay into.
create or replace function public.cc_platform_save(p_instapay jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.cc_is_admin() then raise exception 'CC_FORBIDDEN: ClassCollect admins only'; end if;
  if not public.cc_instapay_ok(p_instapay) then raise exception 'CC_INVALID: InstaPay settings'; end if;
  update public.platform set data = jsonb_set(data, '{instapay}', jsonb_build_object(
    'enabled', p_instapay -> 'enabled', 'address', trim(p_instapay ->> 'address'),
    'accountName', trim(p_instapay ->> 'accountName'), 'phone', trim(p_instapay ->> 'phone'),
    'link', trim(p_instapay ->> 'link'))) where id = 1;
end $$;

-- A ClassCollect admin approves (the money arrived) or rejects a center's
-- subscription payment. Approving extends the plan: a renewal of the plan the
-- center is on starts the day after it runs out; anything else starts today.
create or replace function public.cc_review_subscription(p_id text, p_approve boolean, p_note text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.subscription_requests;
  d jsonb;
  start_ date;
  stop_ date;
begin
  if not public.cc_is_admin() then raise exception 'CC_FORBIDDEN: ClassCollect admins only'; end if;
  select * into s from public.subscription_requests where id = p_id for update;
  if not found then raise exception 'CC_INVALID: subscription payment'; end if;
  if s.status <> 'pending' then raise exception 'CC_INVALID: already reviewed'; end if;
  if not coalesce(p_approve, false) then
    update public.subscription_requests set status = 'rejected', reviewed_at = now(),
      note = nullif(left(trim(coalesce(p_note, '')), 300), '') where id = p_id;
    return;
  end if;
  select c.data into d from public.centers c where c.id = s.center_id for update;
  if public.cc_effective_plan(d) = s.plan then
    start_ := (d ->> 'paidUntil')::date + 1;
  else
    start_ := current_date;
  end if;
  stop_ := (start_ + make_interval(months => s.months))::date - 1;
  update public.centers set data = data || jsonb_build_object('plan', s.plan, 'paidUntil', to_char(stop_, 'YYYY-MM-DD'))
    where id = s.center_id;
  update public.subscription_requests set status = 'approved', reviewed_at = now(), note = null,
    period_from = start_, period_to = stop_ where id = p_id;
end $$;

-- A ClassCollect admin sets a center's plan by hand (a free trial, a
-- correction). Free has no end date; a paid plan needs one.
create or replace function public.cc_set_plan(p_center uuid, p_plan text, p_paid_until date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.cc_is_admin() then raise exception 'CC_FORBIDDEN: ClassCollect admins only'; end if;
  if p_plan is null or p_plan not in ('free', 'starter', 'growth', 'pro') then raise exception 'CC_INVALID: plan'; end if;
  if p_plan <> 'free' and (p_paid_until is null or p_paid_until > current_date + 3660) then
    raise exception 'CC_INVALID: date';
  end if;
  update public.centers set data = case when p_plan = 'free'
      then (data - 'paidUntil') || '{"plan":"free"}'::jsonb
      else data || jsonb_build_object('plan', p_plan, 'paidUntil', to_char(p_paid_until, 'YYYY-MM-DD')) end
    where id = p_center;
  if not found then raise exception 'CC_INVALID: center'; end if;
end $$;

-- ---------------------------------------------------------------- course material

-- Whether this student has paid enough to open a piece of course material
-- (same rule as materialAccess() in src/lib/logic.ts). They need an enrollment
-- that isn't withdrawn in a group the material is for, and:
--   center setting 'paid' (default): a payment made (or a free course) and no
--     installment overdue;
--   center setting 'paid-up': the course fully paid.
create or replace function public.cc_material_open(cid uuid, sid text, mat jsonb) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  e public.records;
  paid numeric;
  price numeric;
  mode text;
  today date := (now() at time zone 'Africa/Cairo')::date;
begin
  select coalesce(c.data ->> 'materialsAccess', 'paid') into mode from public.centers c where c.id = cid;
  for e in
    select r.* from public.records r
    join public.records g on g.center_id = r.center_id and g.collection = 'groups' and g.id = r.group_id
    where r.center_id = cid and r.collection = 'enrollments' and r.student_id = sid
      and r.data ->> 'status' <> 'withdrawn'
      and g.data ->> 'courseId' = mat ->> 'courseId'
      and (jsonb_typeof(mat -> 'groupId') = 'null' or g.id = mat ->> 'groupId')
  loop
    price := coalesce(public.cc_num(e.data, 'agreedPrice'), 0);
    select coalesce(sum(public.cc_num(p.data, 'amount')), 0) into paid from public.records p
      where p.center_id = cid and p.collection = 'payments' and p.data ->> 'enrollmentId' = e.id;
    if mode = 'paid-up' then
      if paid >= price - 0.005 then return true; end if;
    elsif (price <= 0 or paid > 0) and not exists (
        -- Payments settle installments in due-date order, so one is overdue
        -- when everything due up to a past date adds up to more than was paid.
        select 1 from public.records i
        where i.center_id = cid and i.collection = 'installments' and i.data ->> 'enrollmentId' = e.id
          and (i.data ->> 'dueDate')::date < today
          and (select sum(public.cc_num(j.data, 'amount')) from public.records j
               where j.center_id = cid and j.collection = 'installments' and j.data ->> 'enrollmentId' = e.id
                 and j.data ->> 'dueDate' <= i.data ->> 'dueDate') > paid + 0.005) then
      return true;
    end if;
  end loop;
  return false;
end $$;

-- The signed-in instructor: membership, or nothing.
create or replace function public.cc_me_instructor() returns public.memberships
language sql stable security definer set search_path = '' as $$
  select * from public.memberships where user_id = auth.uid() and kind = 'instructor'
$$;

-- Groups an instructor teaches: their own, plus groups with no instructor of
-- the courses they lead.
create or replace function public.cc_teacher_groups(cid uuid, iid text) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(g.id), '{}') from public.records g
  left join public.records c on c.center_id = g.center_id and c.collection = 'courses' and c.id = g.data ->> 'courseId'
  where g.center_id = cid and g.collection = 'groups'
    and (g.data ->> 'instructorId' = iid or (jsonb_typeof(g.data -> 'instructorId') = 'null' and c.data ->> 'instructorId' = iid))
$$;

-- Whether an instructor may manage a piece of material (or grade answers to it):
-- they lead the course, or it was posted for one of their groups.
create or replace function public.cc_teaches(cid uuid, iid text, mat jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select mat ->> 'instructorId' = iid
    or exists (select 1 from public.records c where c.center_id = cid and c.collection = 'courses'
               and c.id = mat ->> 'courseId' and c.data ->> 'instructorId' = iid)
    or (jsonb_typeof(mat -> 'groupId') <> 'null' and mat ->> 'groupId' = any (public.cc_teacher_groups(cid, iid)))
$$;

-- Everything an instructor's page shows: their courses and groups, the
-- names of their students (nothing about money), the material and the
-- answers handed in.
create or replace function public.cc_teacher() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  groups_ text[];
  courses_ text[];
begin
  if m.user_id is null then return null; end if;
  groups_ := public.cc_teacher_groups(m.center_id, m.record_id);
  select coalesce(array_agg(distinct x), '{}') into courses_ from (
    select r.data ->> 'courseId' x from public.records r where r.center_id = m.center_id and r.collection = 'groups' and r.id = any (groups_)
    union select r.id from public.records r where r.center_id = m.center_id and r.collection = 'courses' and r.data ->> 'instructorId' = m.record_id
  ) t;
  return jsonb_build_object(
    'center', (select jsonb_build_object('name', c.data -> 'name', 'address', c.data -> 'address', 'phone', c.data -> 'phone',
                 'defaultLang', c.data -> 'defaultLang') from public.centers c where c.id = m.center_id),
    'instructors', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.data -> 'name', 'email', r.data -> 'email', 'portal', r.data -> 'portal')), '[]')
                    from public.records r where r.center_id = m.center_id and r.collection = 'instructors' and r.id = m.record_id),
    'courses', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.data -> 'name', 'description', r.data -> 'description',
                  'durationWeeks', r.data -> 'durationWeeks', 'instructorId', r.data -> 'instructorId', 'price', 0)), '[]')
                from public.records r where r.center_id = m.center_id and r.collection = 'courses' and r.id = any (courses_)),
    'groups', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
               where r.center_id = m.center_id and r.collection = 'groups' and r.id = any (groups_)),
    'enrollments', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'studentId', r.data -> 'studentId', 'groupId', r.data -> 'groupId',
                      'status', r.data -> 'status', 'enrolledAt', r.data -> 'enrolledAt', 'agreedPrice', 0)), '[]')
                    from public.records r where r.center_id = m.center_id and r.collection = 'enrollments'
                      and r.group_id = any (groups_) and r.data ->> 'status' <> 'withdrawn'),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.data -> 'name', 'phone', '', 'email', '',
                   'status', s.data -> 'status', 'registeredAt', s.data -> 'registeredAt', 'notes', '', 'portal', 'none')), '[]')
                 from public.records s where s.center_id = m.center_id and s.collection = 'students' and s.id in (
                   select r.student_id from public.records r where r.center_id = m.center_id and r.collection = 'enrollments'
                     and r.group_id = any (groups_) and r.data ->> 'status' <> 'withdrawn')),
    'materials', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                  where r.center_id = m.center_id and r.collection = 'materials' and r.data ->> 'courseId' = any (courses_)
                    and public.cc_teaches(m.center_id, m.record_id, r.data)),
    'submissions', (select coalesce(jsonb_agg(s.data), '[]') from public.records s
                    join public.records r on r.center_id = s.center_id and r.collection = 'materials' and r.id = s.data ->> 'materialId'
                    where s.center_id = m.center_id and s.collection = 'submissions'
                      and public.cc_teaches(m.center_id, m.record_id, r.data)),
    -- Attendance of their groups, their own clock-ins and the reports they wrote.
    'sessions', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                 where r.center_id = m.center_id and r.collection = 'sessions' and r.group_id = any (groups_)),
    'shifts', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
               where r.center_id = m.center_id and r.collection = 'shifts' and r.data ->> 'instructorId' = m.record_id),
    'reports', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                where r.center_id = m.center_id and r.collection = 'reports' and r.data ->> 'instructorId' = m.record_id)
  );
end $$;

-- True when every file in the list was uploaded to the given folder.
create or replace function public.cc_files_in(f jsonb, folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from jsonb_array_elements(f) x
    where left(x ->> 'path', length(folder)) <> folder
       or x ->> 'path' like '%..%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'course-files' and o.name = x ->> 'path'))
$$;

-- An instructor posts or edits material or an assignment. Course-wide posts
-- need them to lead the course; otherwise it must be one of their groups.
create or replace function public.cc_save_material(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  old_ public.records;
  rid text := p ->> 'id';
  gid text := nullif(p ->> 'groupId', '');
  kind_ text := p ->> 'kind';
  now_ text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  d jsonb;
begin
  if m.user_id is null then raise exception 'CC_FORBIDDEN: only instructors post course material'; end if;
  if rid is null or rid !~ '^mat_[a-z0-9]{6,30}$' then raise exception 'CC_INVALID: material id'; end if;
  select * into old_ from public.records where center_id = m.center_id and collection = 'materials' and id = rid;
  if found then
    if old_.data ->> 'instructorId' <> m.record_id then raise exception 'CC_FORBIDDEN: you can only edit your own posts'; end if;
    kind_ := old_.data ->> 'kind'; -- material stays material, an assignment stays an assignment
  end if;
  if kind_ is null or kind_ not in ('material', 'assignment', 'test') then raise exception 'CC_INVALID: kind'; end if;
  if gid is null then
    if not exists (select 1 from public.records c where c.center_id = m.center_id and c.collection = 'courses'
                   and c.id = p ->> 'courseId' and c.data ->> 'instructorId' = m.record_id) then
      raise exception 'CC_FORBIDDEN: only the course''s instructor can post for the whole course';
    end if;
  elsif not (gid = any (public.cc_teacher_groups(m.center_id, m.record_id))) then
    raise exception 'CC_FORBIDDEN: you don''t teach this group';
  end if;
  if not public.cc_files_ok(p -> 'files') or not public.cc_files_in(p -> 'files', m.center_id::text || '/m/' || rid || '/') then
    raise exception 'CC_INVALID: files';
  end if;
  d := jsonb_build_object('id', rid, 'courseId', p ->> 'courseId', 'groupId', to_jsonb(gid), 'kind', kind_,
    'title', left(trim(coalesce(p ->> 'title', '')), 200), 'body', left(coalesce(p ->> 'body', ''), 5000),
    'link', trim(coalesce(p ->> 'link', '')), 'files', p -> 'files', 'instructorId', m.record_id,
    'createdAt', coalesce(old_.data ->> 'createdAt', now_), 'updatedAt', now_);
  if kind_ in ('assignment', 'test') then
    d := d || jsonb_build_object('dueDate', to_jsonb(nullif(p ->> 'dueDate', '')), 'maxScore', p -> 'maxScore');
  end if;
  insert into public.records (center_id, collection, id, data) values (m.center_id, 'materials', rid, d)
    on conflict (center_id, collection, id) do update set data = excluded.data;
  return rid;
end $$;

-- An instructor removes their own post and the answers handed in for it.
-- (The app deletes the files first, while the post still says who may.)
create or replace function public.cc_delete_material(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
begin
  if m.user_id is null or not exists (select 1 from public.records where center_id = m.center_id and collection = 'materials'
      and id = p_id and data ->> 'instructorId' = m.record_id) then
    raise exception 'CC_FORBIDDEN: you can only delete your own posts';
  end if;
  delete from public.records where center_id = m.center_id and collection = 'submissions' and data ->> 'materialId' = p_id;
  delete from public.records where center_id = m.center_id and collection = 'materials' and id = p_id;
end $$;

-- An instructor grades an answer (score from 0 to the assignment's maximum).
create or replace function public.cc_grade_submission(p_id text, p_score numeric, p_feedback text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  s public.records;
  mat public.records;
begin
  if m.user_id is null then raise exception 'CC_FORBIDDEN: only instructors grade'; end if;
  select * into s from public.records where center_id = m.center_id and collection = 'submissions' and id = p_id;
  if not found then raise exception 'CC_INVALID: answer not found'; end if;
  select * into mat from public.records where center_id = m.center_id and collection = 'materials' and id = s.data ->> 'materialId';
  if not public.cc_teaches(m.center_id, m.record_id, mat.data) then raise exception 'CC_FORBIDDEN: not your course'; end if;
  if p_score is not null and (p_score < 0 or p_score > public.cc_num(mat.data, 'maxScore') or p_score <> round(p_score, 2)) then
    raise exception 'CC_INVALID: score';
  end if;
  update public.records set data = (data - 'score' - 'feedback' - 'gradedAt')
      || case when p_score is null then '{}'::jsonb else jsonb_build_object('score', p_score) end
      || jsonb_build_object('feedback', left(coalesce(p_feedback, ''), 2000),
                            'gradedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    where center_id = m.center_id and collection = 'submissions' and id = p_id;
end $$;

-- A student hands in (or replaces) their answer to an assignment of a course
-- they've paid for. Once graded it can't be changed.
create or replace function public.cc_submit_assignment(p_material text, p_files jsonb, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships;
  mat public.records;
  rid text;
begin
  select * into m from public.memberships where user_id = auth.uid() and kind = 'student';
  if not found then raise exception 'CC_FORBIDDEN: only students hand in answers'; end if;
  select * into mat from public.records where center_id = m.center_id and collection = 'materials' and id = p_material;
  if not found or mat.data ->> 'kind' <> 'assignment' then raise exception 'CC_INVALID: assignment not found'; end if;
  if not public.cc_material_open(m.center_id, m.record_id, mat.data) then
    raise exception 'CC_FORBIDDEN: course material is locked until the course is paid';
  end if;
  rid := 'sub_' || substr(md5(p_material || '/' || m.record_id), 1, 16);
  if exists (select 1 from public.records where center_id = m.center_id and collection = 'submissions' and id = rid and data ? 'gradedAt') then
    raise exception 'CC_INVALID: already graded';
  end if;
  if not public.cc_files_ok(p_files)
     or not public.cc_files_in(p_files, m.center_id::text || '/s/' || p_material || '/' || m.record_id || '/') then
    raise exception 'CC_INVALID: files';
  end if;
  if jsonb_array_length(p_files) = 0 and length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'CC_INVALID: empty answer';
  end if;
  insert into public.records (center_id, collection, id, data) values (m.center_id, 'submissions', rid, jsonb_build_object(
    'id', rid, 'materialId', p_material, 'studentId', m.record_id, 'files', p_files, 'note', left(coalesce(p_note, ''), 2000),
    'submittedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
  on conflict (center_id, collection, id) do update set data = excluded.data;
  return rid;
end $$;

-- Only signed-in users may call the app's functions; internal helpers are
-- not callable through the API at all.
revoke all on function public.cc_claim() from public, anon;
revoke all on function public.cc_portal() from public, anon;
revoke all on function public.cc_check_signup() from public, anon, authenticated;
revoke all on function public.cc_records_revoke() from public, anon, authenticated;
grant execute on function public.cc_claim() to authenticated;
grant execute on function public.cc_portal() to authenticated;
revoke all on function public.cc_submit_payment(text, numeric, text, text, date) from public, anon;
grant execute on function public.cc_submit_payment(text, numeric, text, text, date) to authenticated;
revoke all on function public.cc_teacher() from public, anon;
revoke all on function public.cc_save_material(jsonb) from public, anon;
revoke all on function public.cc_delete_material(text) from public, anon;
revoke all on function public.cc_grade_submission(text, numeric, text) from public, anon;
revoke all on function public.cc_submit_assignment(text, jsonb, text) from public, anon;
grant execute on function public.cc_teacher() to authenticated;
grant execute on function public.cc_save_material(jsonb) to authenticated;
grant execute on function public.cc_delete_material(text) to authenticated;
grant execute on function public.cc_grade_submission(text, numeric, text) to authenticated;
grant execute on function public.cc_submit_assignment(text, jsonb, text) to authenticated;
revoke all on function public.cc_is_admin() from public, anon;
revoke all on function public.cc_billing() from public, anon;
revoke all on function public.cc_request_subscription(text, int, text, text, date) from public, anon;
revoke all on function public.cc_platform() from public, anon;
revoke all on function public.cc_platform_save(jsonb) from public, anon;
revoke all on function public.cc_review_subscription(text, boolean, text) from public, anon;
revoke all on function public.cc_set_plan(uuid, text, date) from public, anon;
grant execute on function public.cc_is_admin() to authenticated;
grant execute on function public.cc_billing() to authenticated;
grant execute on function public.cc_request_subscription(text, int, text, text, date) to authenticated;
grant execute on function public.cc_platform() to authenticated;
grant execute on function public.cc_platform_save(jsonb) to authenticated;
grant execute on function public.cc_review_subscription(text, boolean, text) to authenticated;
grant execute on function public.cc_set_plan(uuid, text, date) to authenticated;
-- Helpers: not callable through the API.
revoke all on function public.cc_my_plan() from public, anon;
grant execute on function public.cc_my_plan() to authenticated;
revoke all on function public.cc_sub_json(public.subscription_requests) from public, anon, authenticated;
revoke all on function public.cc_material_open(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.cc_me_instructor() from public, anon, authenticated;
revoke all on function public.cc_teacher_groups(uuid, text) from public, anon, authenticated;
revoke all on function public.cc_teaches(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.cc_files_in(jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- access rules

alter table public.centers enable row level security;
alter table public.records enable row level security;
alter table public.memberships enable row level security;
alter table public.platform_admins enable row level security;
alter table public.platform enable row level security;
alter table public.subscription_requests enable row level security;
-- No policies and no grants: only the functions above can use these.
revoke all on public.platform_admins, public.platform, public.subscription_requests from public, anon, authenticated;

revoke all on public.centers, public.records, public.memberships from anon;
revoke insert, delete, truncate, references, trigger on public.centers from authenticated;
revoke insert, update, delete, truncate, references, trigger on public.memberships from authenticated;
grant select, update on public.centers to authenticated;
grant select, insert, update, delete on public.records to authenticated;
grant select on public.memberships to authenticated;

drop policy if exists "staff read own center" on public.centers;
create policy "staff read own center" on public.centers for select to authenticated
  using (id = public.cc_staff_center());

drop policy if exists "staff update own center" on public.centers;
create policy "staff update own center" on public.centers for update to authenticated
  using (id = public.cc_staff_center()) with check (id = public.cc_staff_center());

drop policy if exists "staff read records" on public.records;
create policy "staff read records" on public.records for select to authenticated
  using (center_id = public.cc_staff_center());

drop policy if exists "staff add records" on public.records;
create policy "staff add records" on public.records for insert to authenticated
  with check (center_id = public.cc_staff_center() and public.cc_can_write(collection, 'insert'));

drop policy if exists "staff change records" on public.records;
create policy "staff change records" on public.records for update to authenticated
  using (center_id = public.cc_staff_center() and public.cc_can_write(collection, 'update'))
  with check (center_id = public.cc_staff_center());

drop policy if exists "staff delete records" on public.records;
create policy "staff delete records" on public.records for delete to authenticated
  using (center_id = public.cc_staff_center() and public.cc_can_write(collection, 'delete'));

drop policy if exists "read own membership" on public.memberships;
create policy "read own membership" on public.memberships for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------- course files
-- A private bucket: files are only reachable through short-lived signed links
-- that the rules below allow.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('course-files', 'course-files', false, 52428800, array[
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv', 'text/plain', 'image/png', 'image/jpeg', 'image/gif', 'image/webp',
  'audio/mpeg', 'audio/mp4', 'video/mp4', 'application/zip'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Who may read ('select'), add ('insert') or remove ('delete') a file.
--   <center>/m/<material>/<file>            staff read; owners and admins remove;
--                                           the material's instructor adds and
--                                           removes; paid-up students read
--   <center>/s/<material>/<student>/<file>  the student adds, reads and removes
--                                           until graded; staff and the
--                                           instructor read; the post's author
--                                           removes them with the post
create or replace function public.cc_file_access(p_name text, p_op text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
  cid uuid;
  m public.memberships;
  mat public.records;
  graded boolean;
begin
  if p_name !~ '^[0-9a-f-]{36}/(m/mat_[a-z0-9]{6,30}/[^/]+|s/mat_[a-z0-9]{6,30}/[A-Za-z0-9_]{1,64}/[^/]+)$' or p_name like '%..%' then
    return false;
  end if;
  cid := parts[1]::uuid;
  select * into m from public.memberships where user_id = auth.uid() and center_id = cid;
  if not found then return false; end if;
  select * into mat from public.records where center_id = cid and collection = 'materials' and id = parts[3];

  if m.kind = 'staff' then
    return p_op = 'select' or (p_op = 'delete' and coalesce(public.cc_role(), '') in ('owner', 'admin'));
  end if;

  if m.kind = 'instructor' then
    if parts[2] = 'm' then
      -- Before a new post is saved its files have no post yet: the folder is
      -- free to the instructor uploading them.
      if mat.id is null then return p_op in ('insert', 'select', 'delete'); end if;
      if p_op = 'select' then return public.cc_teaches(cid, m.record_id, mat.data); end if;
      return mat.data ->> 'instructorId' = m.record_id;
    end if;
    -- Answers: read by those who teach it; removed with the post by its author.
    if mat.id is null then return false; end if;
    if p_op = 'select' then return public.cc_teaches(cid, m.record_id, mat.data); end if;
    return p_op = 'delete' and mat.data ->> 'instructorId' = m.record_id;
  end if;

  -- Student
  if mat.id is null then return false; end if;
  if parts[2] = 'm' then
    return p_op = 'select' and public.cc_material_open(cid, m.record_id, mat.data);
  end if;
  if parts[4] <> m.record_id then return false; end if;
  if p_op = 'select' then return true; end if;
  select coalesce(bool_or(r.data ? 'gradedAt'), false) into graded from public.records r
    where r.center_id = cid and r.collection = 'submissions' and r.data ->> 'materialId' = mat.id and r.student_id = m.record_id;
  return not graded and mat.data ->> 'kind' = 'assignment' and public.cc_material_open(cid, m.record_id, mat.data);
end $$;

revoke all on function public.cc_file_access(text, text) from public, anon;
grant execute on function public.cc_file_access(text, text) to authenticated;

drop policy if exists "course files read" on storage.objects;
create policy "course files read" on storage.objects for select to authenticated
  using (bucket_id = 'course-files' and public.cc_file_access(name, 'select'));
drop policy if exists "course files add" on storage.objects;
create policy "course files add" on storage.objects for insert to authenticated
  with check (bucket_id = 'course-files' and public.cc_file_access(name, 'insert'));
drop policy if exists "course files remove" on storage.objects;
create policy "course files remove" on storage.objects for delete to authenticated
  using (bucket_id = 'course-files' and public.cc_file_access(name, 'delete'));
-- ---------------------------------------------------------------- QR attendance
-- An instructor opens a QR check-in for one of their groups. The QR shows a
-- 6-digit code that changes every 20 seconds; a student enrolled in the group
-- scans it (or types the code) and is marked present, or late once the
-- instructor's "late after" time has passed. Finishing marks everyone else
-- absent. Marks go into the group's normal attendance session for the day.

create table if not exists public.qr_sessions (
  id text primary key,
  center_id uuid not null references public.centers (id) on delete cascade,
  group_id text not null,
  date date not null,
  session_id text not null,
  secret text not null,
  instructor_id text not null,
  late_after int not null default 15 check (late_after between 0 and 240),
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists qr_sessions_open on public.qr_sessions (center_id, group_id) where closed_at is null;
-- Location check (optional): where the instructor was when they opened the QR,
-- and how close students must be. Students' own locations are never stored.
alter table public.qr_sessions add column if not exists lat double precision;
alter table public.qr_sessions add column if not exists lng double precision;
alter table public.qr_sessions add column if not exists radius int;
alter table public.qr_sessions add column if not exists far_tries int not null default 0;
alter table public.qr_sessions drop constraint if exists qr_sessions_location;
alter table public.qr_sessions add constraint qr_sessions_location check (
  (lat is null and lng is null and radius is null)
  or (lat between -90 and 90 and lng between -180 and 180 and radius between 20 and 1000));

-- Wrong codes, so guessing can be slowed down.
create table if not exists public.qr_attempts (
  user_id uuid not null,
  at timestamptz not null default now()
);
create index if not exists qr_attempts_user on public.qr_attempts (user_id, at);

alter table public.qr_sessions enable row level security;
alter table public.qr_attempts enable row level security;
revoke all on public.qr_sessions, public.qr_attempts from public, anon, authenticated;

-- How long a QR check-in stays open if the instructor never finishes it.
create or replace function public.cc_qr_open_until(q public.qr_sessions) returns timestamptz
language sql immutable set search_path = '' as $$ select q.opened_at + interval '3 hours' $$;

-- The 20-second window a moment falls in.
create or replace function public.cc_qr_window(t timestamptz) returns bigint
language sql immutable set search_path = '' as $$ select floor(extract(epoch from t) / 20)::bigint $$;

-- The 6-digit code for a QR check-in in a window.
create or replace function public.cc_qr_code(secret text, w bigint) returns text
language sql immutable set search_path = '' as $$
  select lpad(((('x' || lpad(substr(md5(secret || ':' || w), 1, 12), 16, '0'))::bit(64)::bigint) % 1000000)::text, 6, '0')
$$;

-- Distance in metres between two points (haversine).
create or replace function public.cc_qr_distance(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

-- What the instructor's QR screen shows: the current code, when it changes,
-- and who has checked in so far.
create or replace function public.cc_qr_json(q public.qr_sessions) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', q.id, 'groupId', q.group_id, 'date', q.date, 'sessionId', q.session_id, 'lateAfter', q.late_after,
    'radius', q.radius, 'farTries', q.far_tries,
    'openedAt', to_char(q.opened_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'closed', q.closed_at is not null or now() > public.cc_qr_open_until(q),
    'code', case when q.closed_at is null and now() <= public.cc_qr_open_until(q)
                 then public.cc_qr_code(q.secret, public.cc_qr_window(now())) end,
    'changesAt', (public.cc_qr_window(now()) + 1) * 20000,
    'now', floor(extract(epoch from now()) * 1000)::bigint,
    'marks', coalesce((select r.data -> 'marks' from public.records r
                       where r.center_id = q.center_id and r.collection = 'sessions' and r.id = q.session_id), '{}'::jsonb))
$$;

-- An instructor starts (or goes back to) the QR check-in for a group's class.
-- p_date is the class's date on the instructor's device: today, give or take
-- a day for time zones. With a location (where the instructor is) and a
-- radius in metres, students must be that close to check in.
drop function if exists public.cc_qr_open(text, date, int);
create or replace function public.cc_qr_open(p_group text, p_date date, p_late_after int,
  p_lat double precision default null, p_lng double precision default null, p_radius int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  q public.qr_sessions;
  sid text;
begin
  if m.user_id is null then raise exception 'CC_FORBIDDEN: only instructors take QR attendance'; end if;
  if not (p_group = any (public.cc_teacher_groups(m.center_id, m.record_id))) then
    raise exception 'CC_FORBIDDEN: you don''t teach this group';
  end if;
  if p_date is null or abs(p_date - current_date) > 1 then raise exception 'CC_INVALID: date'; end if;
  if p_late_after is null or p_late_after not between 0 and 240 then raise exception 'CC_INVALID: late after'; end if;
  if not coalesce((p_lat is null and p_lng is null and p_radius is null)
          or (p_lat between -90 and 90 and p_lng between -180 and 180 and p_radius between 20 and 1000), false) then
    raise exception 'CC_INVALID: location';
  end if;
  delete from public.qr_sessions where opened_at < now() - interval '2 days';
  delete from public.qr_attempts where at < now() - interval '1 day';

  select * into q from public.qr_sessions where center_id = m.center_id and group_id = p_group and date = p_date
    and closed_at is null and now() <= public.cc_qr_open_until(qr_sessions) order by opened_at desc limit 1;
  if found then return public.cc_qr_json(q); end if;

  -- Reuse the group's attendance for that day if staff already started it.
  select r.id into sid from public.records r where r.center_id = m.center_id and r.collection = 'sessions'
    and r.group_id = p_group and r.data ->> 'date' = p_date::text limit 1;
  if sid is null then
    sid := 'ses_' || substr(md5(gen_random_uuid()::text), 1, 12);
    insert into public.records (center_id, collection, id, data) values (m.center_id, 'sessions', sid,
      jsonb_build_object('id', sid, 'groupId', p_group, 'date', p_date::text, 'marks', '{}'::jsonb));
  end if;
  insert into public.qr_sessions (id, center_id, group_id, date, session_id, secret, instructor_id, late_after, lat, lng, radius)
    values ('qr_' || substr(md5(gen_random_uuid()::text), 1, 16), m.center_id, p_group, p_date, sid,
            md5(gen_random_uuid()::text || clock_timestamp()::text), m.record_id, p_late_after, p_lat, p_lng, p_radius)
    returning * into q;
  return public.cc_qr_json(q);
end $$;

-- The instructor's screen refreshes the code and the list with this.
create or replace function public.cc_qr_state(p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  q public.qr_sessions;
begin
  select * into q from public.qr_sessions where id = p_id and center_id = m.center_id;
  if m.user_id is null or not found or not (q.group_id = any (public.cc_teacher_groups(m.center_id, m.record_id))) then
    raise exception 'CC_FORBIDDEN: not your QR check-in';
  end if;
  return public.cc_qr_json(q);
end $$;

-- The instructor finishes: the QR stops working and, if asked, every enrolled
-- student who didn't check in is marked absent.
create or replace function public.cc_qr_close(p_id text, p_mark_absent boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  q public.qr_sessions;
  absent jsonb;
begin
  select * into q from public.qr_sessions where id = p_id and center_id = m.center_id for update;
  if m.user_id is null or not found or not (q.group_id = any (public.cc_teacher_groups(m.center_id, m.record_id))) then
    raise exception 'CC_FORBIDDEN: not your QR check-in';
  end if;
  update public.qr_sessions set closed_at = coalesce(closed_at, now()) where id = p_id returning * into q;
  if p_mark_absent then
    select coalesce(jsonb_object_agg(e.student_id, 'absent'), '{}'::jsonb) into absent from public.records e
      where e.center_id = q.center_id and e.collection = 'enrollments' and e.group_id = q.group_id
        and e.data ->> 'status' = 'active';
    update public.records set data = jsonb_set(data, '{marks}', absent || (data -> 'marks'))
      where center_id = q.center_id and collection = 'sessions' and id = q.session_id;
  end if;
  return public.cc_qr_json(q);
end $$;

-- A student checks in with the code from the QR, and their location when the
-- QR asks for one (p_acc: how precise it is, in metres). Answers {ok, mark,
-- already, groupId, date} or {ok: false, reason: wrong | slow_down | not_open
-- | need_location | rough_location | too_far, distance?}.
-- With a location check, a code stays good a little longer (80 s instead of
-- 40 s), since getting the phone's location can take a while.
drop function if exists public.cc_qr_checkin(text);
create or replace function public.cc_qr_checkin(p_code text, p_lat double precision default null,
  p_lng double precision default null, p_acc double precision default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships;
  q public.qr_sessions;
  code text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  w bigint := public.cc_qr_window(now());
  cur text;
  mark text;
  any_open boolean;
  dist double precision;
begin
  select * into m from public.memberships where user_id = auth.uid() and kind = 'student';
  if not found then raise exception 'CC_FORBIDDEN: only students check in'; end if;
  if (select count(*) from public.qr_attempts where user_id = auth.uid() and at > now() - interval '10 minutes') >= 8 then
    return jsonb_build_object('ok', false, 'reason', 'slow_down');
  end if;

  -- Open check-ins for groups the student is enrolled in.
  select exists (select 1 from public.qr_sessions s where s.center_id = m.center_id and s.closed_at is null
      and now() <= public.cc_qr_open_until(s)
      and exists (select 1 from public.records e where e.center_id = s.center_id and e.collection = 'enrollments'
                  and e.group_id = s.group_id and e.student_id = m.record_id and e.data ->> 'status' = 'active'))
    into any_open;
  if not any_open then return jsonb_build_object('ok', false, 'reason', 'not_open'); end if;

  select s.* into q from public.qr_sessions s where s.center_id = m.center_id and s.closed_at is null
    and now() <= public.cc_qr_open_until(s)
    and exists (select 1 from public.records e where e.center_id = s.center_id and e.collection = 'enrollments'
                and e.group_id = s.group_id and e.student_id = m.record_id and e.data ->> 'status' = 'active')
    and length(code) = 6
    and (code in (public.cc_qr_code(s.secret, w), public.cc_qr_code(s.secret, w - 1))
         or (s.radius is not null and p_lat is not null
             and code in (public.cc_qr_code(s.secret, w - 2), public.cc_qr_code(s.secret, w - 3))))
    limit 1;
  if not found then
    insert into public.qr_attempts (user_id) values (auth.uid());
    return jsonb_build_object('ok', false, 'reason', 'wrong');
  end if;

  select r.data -> 'marks' ->> m.record_id into cur from public.records r
    where r.center_id = q.center_id and r.collection = 'sessions' and r.id = q.session_id for update;
  if cur in ('present', 'late') then
    return jsonb_build_object('ok', true, 'already', true, 'mark', cur, 'groupId', q.group_id, 'date', q.date);
  end if;
  if q.radius is not null then
    if p_lat is null or p_lng is null or not coalesce(p_lat between -90 and 90 and p_lng between -180 and 180, false) then
      return jsonb_build_object('ok', false, 'reason', 'need_location');
    end if;
    if p_acc is null or p_acc < 0 or p_acc > 1000 then
      return jsonb_build_object('ok', false, 'reason', 'rough_location');
    end if;
    dist := public.cc_qr_distance(q.lat, q.lng, p_lat, p_lng);
    -- Allow for GPS error, but never more than the radius again.
    if dist > q.radius + least(p_acc, q.radius) then
      update public.qr_sessions set far_tries = far_tries + 1 where id = q.id;
      return jsonb_build_object('ok', false, 'reason', 'too_far', 'distance', round(dist));
    end if;
  end if;
  mark := case when now() > q.opened_at + make_interval(mins => q.late_after) and q.late_after > 0 then 'late' else 'present' end;
  update public.records set data = jsonb_set(data, array['marks', m.record_id], to_jsonb(mark))
    where center_id = q.center_id and collection = 'sessions' and id = q.session_id;
  return jsonb_build_object('ok', true, 'already', false, 'mark', mark, 'groupId', q.group_id, 'date', q.date);
end $$;

revoke all on function public.cc_qr_open_until(public.qr_sessions) from public, anon, authenticated;
revoke all on function public.cc_qr_window(timestamptz) from public, anon, authenticated;
revoke all on function public.cc_qr_code(text, bigint) from public, anon, authenticated;
revoke all on function public.cc_qr_json(public.qr_sessions) from public, anon, authenticated;
revoke all on function public.cc_qr_distance(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function public.cc_qr_open(text, date, int, double precision, double precision, int) from public, anon;
revoke all on function public.cc_qr_state(text) from public, anon;
revoke all on function public.cc_qr_close(text, boolean) from public, anon;
revoke all on function public.cc_qr_checkin(text, double precision, double precision, double precision) from public, anon;
grant execute on function public.cc_qr_open(text, date, int, double precision, double precision, int) to authenticated;
grant execute on function public.cc_qr_state(text) to authenticated;
grant execute on function public.cc_qr_close(text, boolean) to authenticated;
grant execute on function public.cc_qr_checkin(text, double precision, double precision, double precision) to authenticated;

-- ---------------------------------------------------------------- instructor tools
-- Clock in and out, test scores and monthly student reports.

-- An instructor clocks in (p_in) or out. The time is the server's, not the
-- device's. Clocking in twice, or out with no open shift, is refused.
create or replace function public.cc_clock(p_in boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  open_ public.records;
  now_ text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  rid text;
  d jsonb;
begin
  if m.user_id is null then raise exception 'CC_FORBIDDEN: only instructors clock in'; end if;
  select * into open_ from public.records where center_id = m.center_id and collection = 'shifts'
    and data ->> 'instructorId' = m.record_id and jsonb_typeof(data -> 'end') = 'null'
    order by data ->> 'start' desc limit 1 for update;
  if p_in then
    if found then
      -- A shift left open for more than 16 hours was forgotten: close it at 16 hours.
      if now() - (open_.data ->> 'start')::timestamptz > interval '16 hours' then
        update public.records set data = jsonb_set(data, '{end}', to_jsonb(to_char(((open_.data ->> 'start')::timestamptz + interval '16 hours')
            at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))) || jsonb_build_object('note', 'Closed automatically after 16 hours')
          where center_id = m.center_id and collection = 'shifts' and id = open_.id;
      else
        raise exception 'CC_INVALID: you are already clocked in';
      end if;
    end if;
    rid := 'sft_' || substr(md5(gen_random_uuid()::text), 1, 14);
    d := jsonb_build_object('id', rid, 'instructorId', m.record_id, 'start', now_, 'end', null);
    insert into public.records (center_id, collection, id, data) values (m.center_id, 'shifts', rid, d);
    return d;
  end if;
  if not found then raise exception 'CC_INVALID: you are not clocked in'; end if;
  if now() - (open_.data ->> 'start')::timestamptz > interval '24 hours' then
    raise exception 'CC_INVALID: this shift is too long; ask your center to correct it';
  end if;
  update public.records set data = jsonb_set(data, '{end}', to_jsonb(now_))
    where center_id = m.center_id and collection = 'shifts' and id = open_.id returning data into d;
  return d;
end $$;

-- An instructor enters scores for a test (p_scores: studentId -> score, or
-- null to clear). Only students of the test's group or course.
create or replace function public.cc_save_scores(p_material text, p_scores jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  mat public.records;
  k text;
  v jsonb;
  rid text;
  now_ text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
begin
  if m.user_id is null then raise exception 'CC_FORBIDDEN: only instructors enter scores'; end if;
  select * into mat from public.records where center_id = m.center_id and collection = 'materials' and id = p_material;
  if not found or mat.data ->> 'kind' <> 'test' then raise exception 'CC_INVALID: test not found'; end if;
  if not public.cc_teaches(m.center_id, m.record_id, mat.data) then raise exception 'CC_FORBIDDEN: not your course'; end if;
  if jsonb_typeof(p_scores) <> 'object' then raise exception 'CC_INVALID: scores'; end if;
  for k, v in select * from jsonb_each(p_scores) loop
    -- The student must be in the test's group, or in a group of its course.
    if not exists (select 1 from public.records e where e.center_id = m.center_id and e.collection = 'enrollments'
        and e.student_id = k and e.data ->> 'status' <> 'withdrawn'
        and (e.group_id = mat.data ->> 'groupId' or (jsonb_typeof(mat.data -> 'groupId') = 'null' and exists (
             select 1 from public.records g where g.center_id = e.center_id and g.collection = 'groups' and g.id = e.group_id
               and g.data ->> 'courseId' = mat.data ->> 'courseId')))) then
      raise exception 'CC_INVALID: % is not in this class', k;
    end if;
    rid := 'sub_' || substr(md5(p_material || '/' || k), 1, 16);
    if jsonb_typeof(v) = 'null' then
      delete from public.records where center_id = m.center_id and collection = 'submissions' and id = rid;
      continue;
    end if;
    if jsonb_typeof(v) <> 'number' or v::numeric < 0 or v::numeric > public.cc_num(mat.data, 'maxScore') or v::numeric <> round(v::numeric, 2) then
      raise exception 'CC_INVALID: score';
    end if;
    insert into public.records (center_id, collection, id, data) values (m.center_id, 'submissions', rid, jsonb_build_object(
      'id', rid, 'materialId', p_material, 'studentId', k, 'files', '[]'::jsonb, 'note', '',
      'submittedAt', now_, 'score', v, 'feedback', '', 'gradedAt', now_))
    on conflict (center_id, collection, id) do update set data = excluded.data;
  end loop;
end $$;

-- An instructor saves a student's monthly report: their comment, whether the
-- student can see it, and the figures they reviewed (summary).
create or replace function public.cc_save_report(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  sid text := p ->> 'studentId';
  month_ text := p ->> 'month';
  rid text;
  old_ public.records;
  now_ text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
begin
  if m.user_id is null then raise exception 'CC_FORBIDDEN: only instructors write reports'; end if;
  if not exists (select 1 from public.records e where e.center_id = m.center_id and e.collection = 'enrollments'
      and e.student_id = sid and e.group_id = any (public.cc_teacher_groups(m.center_id, m.record_id))) then
    raise exception 'CC_FORBIDDEN: not your student';
  end if;
  if month_ is null or month_ !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'CC_INVALID: month'; end if;
  if jsonb_typeof(p -> 'summary') <> 'object' or pg_column_size(p -> 'summary') > 12000 then raise exception 'CC_INVALID: summary'; end if;
  rid := 'rep_' || substr(md5(m.record_id || '/' || sid || '/' || month_), 1, 16);
  select * into old_ from public.records where center_id = m.center_id and collection = 'reports' and id = rid;
  insert into public.records (center_id, collection, id, data) values (m.center_id, 'reports', rid, jsonb_build_object(
    'id', rid, 'studentId', sid, 'instructorId', m.record_id, 'month', month_,
    'comment', left(coalesce(p ->> 'comment', ''), 4000), 'published', coalesce((p ->> 'published')::boolean, false),
    'summary', p -> 'summary', 'createdAt', coalesce(old_.data ->> 'createdAt', now_), 'updatedAt', now_))
  on conflict (center_id, collection, id) do update set data = excluded.data;
  return rid;
end $$;

revoke all on function public.cc_clock(boolean) from public, anon;
revoke all on function public.cc_save_scores(text, jsonb) from public, anon;
revoke all on function public.cc_save_report(jsonb) from public, anon;
grant execute on function public.cc_clock(boolean) to authenticated;
grant execute on function public.cc_save_scores(text, jsonb) to authenticated;
grant execute on function public.cc_save_report(jsonb) to authenticated;
grant execute on function public.cc_is_time(text) to authenticated;

-- ---------------------------------------------------------------- online classes
-- An instructor starts a live video class for one of their groups; enrolled
-- students who may open the course (the same paid rule as course material)
-- see "Join" in the portal. Joining marks them present, or late after 15
-- minutes. The class itself runs on Zoom, using the group's meeting link
-- (meetingUrl), which students are only given through cc_live_now/cc_live_join.
create table if not exists public.live_classes (
  id text primary key,
  center_id uuid not null references public.centers (id) on delete cascade,
  group_id text not null,
  date date not null,
  session_id text not null,
  room text not null,
  instructor_id text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists live_classes_open on public.live_classes (center_id, group_id) where ended_at is null;
alter table public.live_classes enable row level security;
-- No policies: only the functions below read or change it.

-- A class left running closes by itself after 4 hours.
create or replace function public.cc_live_on(l public.live_classes) returns boolean
language sql stable set search_path = '' as $$ select l.ended_at is null and now() <= l.started_at + interval '4 hours' $$;

create or replace function public.cc_live_json(l public.live_classes) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'groupId', l.group_id, 'date', l.date,
    'startedAt', to_char(l.started_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'on', public.cc_live_on(l),
    'joined', (select count(*) from public.records r, jsonb_each_text(r.data -> 'marks') x
               where r.center_id = l.center_id and r.collection = 'sessions' and r.id = l.session_id and x.value in ('present', 'late')))
$$;

-- The instructor starts (or goes back to) today's online class for a group.
create or replace function public.cc_live_start(p_group text, p_date date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  l public.live_classes;
  sid text;
begin
  if m.user_id is null then raise exception 'CC_FORBIDDEN: only instructors start online classes'; end if;
  if not (p_group = any (public.cc_teacher_groups(m.center_id, m.record_id))) then
    raise exception 'CC_FORBIDDEN: you don''t teach this group';
  end if;
  if p_date is null or abs(p_date - current_date) > 1 then raise exception 'CC_INVALID: date'; end if;
  if coalesce((select r.data ->> 'meetingUrl' from public.records r where r.center_id = m.center_id
               and r.collection = 'groups' and r.id = p_group), '') = '' then
    raise exception 'CC_NO_MEETING: add the group''s Zoom link first';
  end if;
  delete from public.live_classes where started_at < now() - interval '7 days';
  select * into l from public.live_classes x where x.center_id = m.center_id and x.group_id = p_group and public.cc_live_on(x)
    order by started_at desc limit 1;
  if found then return public.cc_live_json(l); end if;
  select r.id into sid from public.records r where r.center_id = m.center_id and r.collection = 'sessions'
    and r.group_id = p_group and r.data ->> 'date' = p_date::text limit 1;
  if sid is null then
    sid := 'ses_' || substr(md5(gen_random_uuid()::text), 1, 12);
    insert into public.records (center_id, collection, id, data) values (m.center_id, 'sessions', sid,
      jsonb_build_object('id', sid, 'groupId', p_group, 'date', p_date::text, 'marks', '{}'::jsonb));
  end if;
  insert into public.live_classes (id, center_id, group_id, date, session_id, room, instructor_id)
    values ('live_' || substr(md5(gen_random_uuid()::text), 1, 16), m.center_id, p_group, p_date, sid,
            'cc' || substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 24), m.record_id)
    returning * into l;
  return public.cc_live_json(l);
end $$;

-- The instructor ends the class; students can no longer join.
create or replace function public.cc_live_end(p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  l public.live_classes;
begin
  if m.user_id is null then raise exception 'CC_FORBIDDEN: only instructors end online classes'; end if;
  select * into l from public.live_classes where id = p_id and center_id = m.center_id;
  if not found or not (l.group_id = any (public.cc_teacher_groups(m.center_id, m.record_id))) then
    raise exception 'CC_FORBIDDEN: not your class';
  end if;
  update public.live_classes set ended_at = coalesce(ended_at, now()) where id = p_id returning * into l;
  return public.cc_live_json(l);
end $$;

-- Online classes running now for the signed-in instructor or student.
-- Students also see whether they may come in (open) under the course's paid rule.
create or replace function public.cc_live_now() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.memberships;
begin
  select * into m from public.memberships where user_id = auth.uid() and kind in ('instructor', 'student');
  if not found then return '[]'::jsonb; end if;
  if m.kind = 'instructor' then
    return coalesce((select jsonb_agg(public.cc_live_json(l) || jsonb_build_object('url', g.data ->> 'meetingUrl'))
      from public.live_classes l
      join public.records g on g.center_id = l.center_id and g.collection = 'groups' and g.id = l.group_id
      where l.center_id = m.center_id and public.cc_live_on(l)
        and l.group_id = any (public.cc_teacher_groups(m.center_id, m.record_id))), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(public.cc_live_json(l) || jsonb_build_object('open', x.open)
      || case when x.open then jsonb_build_object('url', g.data ->> 'meetingUrl') else '{}'::jsonb end)
    from public.live_classes l
    join public.records g on g.center_id = l.center_id and g.collection = 'groups' and g.id = l.group_id
    cross join lateral (select public.cc_material_open(m.center_id, m.record_id,
      jsonb_build_object('courseId', g.data ->> 'courseId', 'groupId', g.id)) as open) x
    where l.center_id = m.center_id and public.cc_live_on(l)
      and exists (select 1 from public.records e where e.center_id = l.center_id and e.collection = 'enrollments'
                  and e.group_id = l.group_id and e.student_id = m.record_id and e.data ->> 'status' = 'active')), '[]'::jsonb);
end $$;

-- Joining a live class: gives the group's Zoom link to its instructor, or to
-- a student in the group who may come in (paid rule, like course material).
-- A student joining is marked present (late after 15 minutes).
create or replace function public.cc_live_join(p_group text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships;
  l public.live_classes;
  g public.records;
  cur text;
  mark text;
begin
  select * into m from public.memberships where user_id = auth.uid() and kind in ('instructor', 'student');
  if not found then raise exception 'CC_FORBIDDEN: only instructors and students join online classes'; end if;
  select * into l from public.live_classes x where x.center_id = m.center_id and x.group_id = p_group and public.cc_live_on(x)
    order by started_at desc limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_live'); end if;
  select * into g from public.records where center_id = m.center_id and collection = 'groups' and id = p_group;

  if m.kind = 'instructor' then
    if not (p_group = any (public.cc_teacher_groups(m.center_id, m.record_id))) then
      raise exception 'CC_FORBIDDEN: you don''t teach this group';
    end if;
    return jsonb_build_object('ok', true, 'url', g.data ->> 'meetingUrl', 'mark', null, 'live', public.cc_live_json(l));
  end if;

  if not exists (select 1 from public.records e where e.center_id = m.center_id and e.collection = 'enrollments'
      and e.group_id = p_group and e.student_id = m.record_id and e.data ->> 'status' = 'active') then
    raise exception 'CC_FORBIDDEN: you aren''t in this group';
  end if;
  if not public.cc_material_open(m.center_id, m.record_id, jsonb_build_object('courseId', g.data ->> 'courseId', 'groupId', g.id)) then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  select r.data -> 'marks' ->> m.record_id into cur from public.records r
    where r.center_id = l.center_id and r.collection = 'sessions' and r.id = l.session_id for update;
  mark := case when cur in ('present', 'late') then cur
               when now() > l.started_at + interval '15 minutes' then 'late' else 'present' end;
  if cur is distinct from mark then
    update public.records set data = jsonb_set(data, array['marks', m.record_id], to_jsonb(mark))
      where center_id = l.center_id and collection = 'sessions' and id = l.session_id;
  end if;
  return jsonb_build_object('ok', true, 'url', g.data ->> 'meetingUrl', 'mark', mark, 'live', public.cc_live_json(l));
end $$;

-- An instructor saves (or clears) the Zoom link for a group they teach.
-- Staff set it from the group's settings like any other detail.
create or replace function public.cc_set_meeting_url(p_group text, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships := public.cc_me_instructor();
  u text := nullif(trim(coalesce(p_url, '')), '');
begin
  if m.user_id is null then raise exception 'CC_FORBIDDEN: only instructors'; end if;
  if not (p_group = any (public.cc_teacher_groups(m.center_id, m.record_id))) then
    raise exception 'CC_FORBIDDEN: you don''t teach this group';
  end if;
  if not public.cc_zoom_url(u) then raise exception 'CC_INVALID: zoom link'; end if;
  update public.records set data = case when u is null then data - 'meetingUrl' else jsonb_set(data, '{meetingUrl}', to_jsonb(u)) end
    where center_id = m.center_id and collection = 'groups' and id = p_group;
end $$;

revoke all on function public.cc_live_on(public.live_classes) from public, anon, authenticated;
revoke all on function public.cc_live_json(public.live_classes) from public, anon, authenticated;
revoke all on function public.cc_live_start(text, date) from public, anon;
revoke all on function public.cc_live_end(text) from public, anon;
revoke all on function public.cc_live_now() from public, anon;
revoke all on function public.cc_live_join(text) from public, anon;
grant execute on function public.cc_live_start(text, date) to authenticated;
grant execute on function public.cc_live_end(text) to authenticated;
grant execute on function public.cc_live_now() to authenticated;
grant execute on function public.cc_live_join(text) to authenticated;
revoke all on function public.cc_set_meeting_url(text, text) from public, anon;
grant execute on function public.cc_set_meeting_url(text, text) to authenticated;

-- ---------------------------------------------------------------- my account
-- The signed-in person changes their own details from Settings → My account:
-- staff their name, students and instructors their phone number. Their email
-- (how they sign in) and everything else stay with the center.

create or replace function public.cc_update_me(p_name text, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships;
  n text := trim(coalesce(p_name, ''));
  ph text := trim(coalesce(p_phone, ''));
begin
  select * into m from public.memberships where user_id = auth.uid();
  if m.user_id is null then raise exception 'CC_FORBIDDEN: no account'; end if;
  if m.kind = 'staff' then
    if length(n) = 0 or length(n) > 200 then raise exception 'CC_INVALID: name'; end if;
    update public.records set data = jsonb_set(data, '{name}', to_jsonb(n))
      where center_id = m.center_id and collection = 'staff' and id = m.record_id;
  else
    if length(ph) > 40 or ph !~ '^[0-9+() -]*$' then raise exception 'CC_INVALID: phone'; end if;
    update public.records set data = jsonb_set(data, '{phone}', to_jsonb(ph))
      where center_id = m.center_id and id = m.record_id
        and collection = case m.kind when 'student' then 'students' else 'instructors' end;
  end if;
end $$;

revoke all on function public.cc_update_me(text, text) from public, anon;
grant execute on function public.cc_update_me(text, text) to authenticated;

-- ---------------------------------------------------------------- WhatsApp assistant
-- A center's WhatsApp number can be answered by an assistant (see
-- supabase/functions/whatsapp and docs/whatsapp.md). Meta sends each message to
-- that function, which saves it here, asks Claude for a reply written only from
-- wa_settings.info, sends it and saves it too.
--
--   wa_settings  one row per connected center: its number, what the assistant
--                may say, and how many conversations a month it may answer.
--   wa_chats     one row per person who writes. mode 'bot' = the assistant
--                answers, 'staff' = a person has taken over.
--   wa_messages  every message in and out.
--   wa_leads     what reception has to do: a booking to confirm, or a chat the
--                assistant handed over.
--   wa_usage     what each month used and cost.
--
-- Nobody reads these tables directly. Staff go through the cc_wa_* functions
-- granted to authenticated; the ones granted to service_role are only for the
-- whatsapp function.

create table if not exists public.wa_settings (
  center_id uuid primary key references public.centers (id) on delete cascade,
  phone_id text unique check (phone_id ~ '^\d{5,30}$'), -- Meta's "Phone number ID"; null = not connected
  phone text not null default '' check (length(phone) <= 40), -- the number people see
  monthly_limit int not null default 250 check (monthly_limit between 0 and 100000),
  enabled boolean not null default false,
  info jsonb not null default '{"courses":"","place":"","rules":""}',
  alert_phone text not null default '' check (length(alert_phone) <= 40), -- reception's own WhatsApp
  created_at timestamptz not null default now()
);

create table if not exists public.wa_chats (
  id uuid primary key default gen_random_uuid(),
  center_id uuid not null references public.centers (id) on delete cascade,
  -- People with a WhatsApp username may arrive without a phone number: then
  -- user_ref, Meta's id for that person at this business, is all there is.
  phone text check (phone ~ '^\d{6,20}$'),
  user_ref text check (length(user_ref) <= 200),
  name text not null default '',
  mode text not null default 'bot' check (mode in ('bot', 'staff')),
  staff_at timestamptz,             -- when a person took over or last replied
  unread int not null default 0,
  last_at timestamptz not null default now(),
  last_in_at timestamptz,           -- WhatsApp allows free replies for 24 hours after this
  convo_at timestamptz,             -- when the conversation being counted started
  answered_id bigint not null default 0, -- newest incoming message already dealt with
  busy_until timestamptz,           -- a reply is being written: stops double replies
  created_at timestamptz not null default now(),
  check (phone is not null or user_ref is not null)
);
create unique index if not exists wa_chats_phone_idx on public.wa_chats (center_id, phone) where phone is not null;
create unique index if not exists wa_chats_user_idx on public.wa_chats (center_id, user_ref) where user_ref is not null;
create index if not exists wa_chats_last_idx on public.wa_chats (center_id, last_at desc);

create table if not exists public.wa_messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references public.wa_chats (id) on delete cascade,
  wa_id text unique,                -- Meta's id; also stops the same message counting twice
  author text not null check (author in ('student', 'bot', 'staff')),
  kind text not null default 'text',
  body text not null default '',
  media_id text,
  status text not null default '' check (status in ('', 'sent', 'delivered', 'read', 'failed')),
  error text,
  staff_id text,
  at timestamptz not null default now()
);
create index if not exists wa_messages_chat_idx on public.wa_messages (chat_id, id);

create table if not exists public.wa_leads (
  id uuid primary key default gen_random_uuid(),
  center_id uuid not null references public.centers (id) on delete cascade,
  chat_id uuid not null references public.wa_chats (id) on delete cascade,
  kind text not null check (kind in ('booking', 'staff')),
  name text not null default '',
  phone text not null default '',
  course text not null default '',
  slot text not null default '',
  note text not null default '',
  done boolean not null default false,
  done_by text,
  done_at timestamptz,
  notice_id text,                   -- the WhatsApp notice sent to reception
  notice text not null default '' check (notice in ('', 'sent', 'failed')),
  created_at timestamptz not null default now()
);
create index if not exists wa_leads_center_idx on public.wa_leads (center_id, created_at desc);
create index if not exists wa_leads_notice_idx on public.wa_leads (notice_id) where notice_id is not null;

create table if not exists public.wa_usage (
  center_id uuid not null references public.centers (id) on delete cascade,
  month date not null,
  conversations int not null default 0,
  replies int not null default 0,
  tokens_in bigint not null default 0,
  tokens_cached bigint not null default 0,
  tokens_out bigint not null default 0,
  cost_usd numeric not null default 0,
  primary key (center_id, month)
);

alter table public.wa_settings enable row level security;
alter table public.wa_chats enable row level security;
alter table public.wa_messages enable row level security;
alter table public.wa_leads enable row level security;
alter table public.wa_usage enable row level security;
revoke all on public.wa_settings, public.wa_chats, public.wa_messages, public.wa_leads, public.wa_usage from public, anon, authenticated;

create or replace function public.cc_wa_month() returns date
language sql stable set search_path = '' as $$
  select date_trunc('month', now() at time zone 'Africa/Cairo')::date
$$;

create or replace function public.cc_wa_iso(t timestamptz) returns text
language sql immutable set search_path = '' as $$
  select to_char(t at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
$$;

create or replace function public.cc_wa_lead_json(l public.wa_leads) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('id', l.id, 'chatId', l.chat_id, 'kind', l.kind, 'name', l.name,
    'phone', l.phone, 'course', l.course, 'slot', l.slot, 'note', l.note, 'done', l.done, 'doneBy', l.done_by,
    'notice', l.notice, 'at', public.cc_wa_iso(l.created_at)))
$$;

-- ---- for the whatsapp function only

-- Save an incoming message. Returns {chat, message} when the assistant should
-- answer it, or null: an unknown number, a repeat delivery, the assistant is
-- off, or a person has taken over. After 24 quiet hours from the staff the
-- assistant answers again.
create or replace function public.cc_wa_receive(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.wa_settings;
  c public.wa_chats;
  ph text := nullif(regexp_replace(coalesce(p ->> 'phone', ''), '\D', '', 'g'), '');
  ref text := nullif(p ->> 'userRef', '');
  mid bigint;
begin
  select * into s from public.wa_settings where phone_id = p ->> 'phoneId';
  if not found or (ph is null and ref is null) then return null; end if;
  -- One message at a time per person, so two first messages make one chat.
  perform pg_advisory_xact_lock(hashtextextended('wa:' || s.center_id::text, 0));
  if exists (select 1 from public.wa_messages where wa_id = p ->> 'waId') then return null; end if;

  select * into c from public.wa_chats where center_id = s.center_id and user_ref = ref for update;
  if not found then
    select * into c from public.wa_chats where center_id = s.center_id and phone = ph for update;
  end if;
  if c.id is null then
    insert into public.wa_chats (center_id, phone, user_ref, name)
      values (s.center_id, ph, ref, left(coalesce(p ->> 'name', ''), 100)) returning * into c;
  end if;
  insert into public.wa_messages (chat_id, wa_id, author, kind, body, media_id)
    values (c.id, p ->> 'waId', 'student', left(coalesce(p ->> 'kind', 'text'), 20),
            left(coalesce(p ->> 'body', ''), 4096), left(p ->> 'mediaId', 200))
    returning id into mid;
  update public.wa_chats x set
      name = coalesce(nullif(left(p ->> 'name', 100), ''), x.name),
      user_ref = coalesce(x.user_ref, ref),
      phone = case when x.phone is null and ph is not null and not exists
                (select 1 from public.wa_chats o where o.center_id = x.center_id and o.phone = ph) then ph else x.phone end,
      mode = case when x.mode = 'staff' and coalesce(x.staff_at, x.created_at) < now() - interval '24 hours' then 'bot' else x.mode end,
      unread = x.unread + 1, last_at = now(), last_in_at = now()
    where x.id = c.id returning * into c;
  if s.enabled and c.mode = 'bot' then return jsonb_build_object('chat', c.id, 'message', mid); end if;
  return null;
end $$;

-- Take a chat to answer it. Null when there is nothing to do: a newer message
-- arrived (its own call answers everything together), someone else is writing
-- the reply, or a person took over. action:
--   answer  write a reply from info and history
--   limit   the month's conversations are used up: tell the student a person will reply
--   cap     40 replies to one person in a day: something is wrong, hand it over
create or replace function public.cc_wa_claim(p_chat uuid, p_message bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.wa_chats;
  s public.wa_settings;
  newest bigint;
  used int;
  act text := 'answer';
begin
  select * into c from public.wa_chats where id = p_chat for update;
  if not found or c.mode <> 'bot' or c.busy_until > now() then return null; end if;
  select * into s from public.wa_settings where center_id = c.center_id for update;
  if not found or not s.enabled or s.phone_id is null then return null; end if;
  select max(id) into newest from public.wa_messages where chat_id = c.id and author = 'student';
  if newest is null or newest <= c.answered_id or newest <> p_message then return null; end if;

  if (select count(*) from public.wa_messages where chat_id = c.id and author = 'bot' and at > now() - interval '24 hours') >= 40 then
    act := 'cap';
  elsif c.convo_at is null or c.convo_at < now() - interval '24 hours' then
    -- A conversation is one person over 24 hours, counted when it starts.
    select u.conversations into used from public.wa_usage u where u.center_id = c.center_id and u.month = public.cc_wa_month();
    if coalesce(used, 0) >= s.monthly_limit then
      act := 'limit';
    else
      insert into public.wa_usage (center_id, month, conversations) values (c.center_id, public.cc_wa_month(), 1)
        on conflict (center_id, month) do update set conversations = public.wa_usage.conversations + 1;
      update public.wa_chats set convo_at = now() where id = c.id;
    end if;
  end if;
  update public.wa_chats set busy_until = now() + interval '2 minutes' where id = c.id;

  return jsonb_build_object('action', act, 'upTo', newest, 'phoneId', s.phone_id, 'phone', c.phone, 'userRef', c.user_ref,
    'lastWaId', (select wa_id from public.wa_messages where id = newest),
    'center', (select x.data ->> 'name' from public.centers x where x.id = c.center_id),
    'info', s.info, 'alertPhone', s.alert_phone,
    'bookings', (select count(*) from public.wa_leads l where l.chat_id = c.id and l.kind = 'booking' and not l.done),
    'waiting', exists (select 1 from public.wa_leads l where l.chat_id = c.id and l.kind = 'staff' and not l.done),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('author', h.author, 'kind', h.kind, 'body', h.body) order by h.id), '[]')
                from (select * from public.wa_messages where chat_id = c.id and status <> 'failed' and id <= newest
                      order by id desc limit 40) h));
end $$;

-- Save a message that was sent (or that couldn't be). A staff reply takes the
-- chat over from the assistant.
create or replace function public.cc_wa_log(p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  cid uuid := (p ->> 'chat')::uuid;
  mid bigint;
begin
  insert into public.wa_messages (chat_id, wa_id, author, body, status, error, staff_id)
    values (cid, nullif(p ->> 'waId', ''), p ->> 'author', left(p ->> 'body', 4096),
            case when p ->> 'error' is null then 'sent' else 'failed' end, left(p ->> 'error', 300), p ->> 'staffId')
    returning id into mid;
  update public.wa_chats set last_at = now() where id = cid;
  if p ->> 'author' = 'staff' and p ->> 'error' is null then
    update public.wa_chats set mode = 'staff', staff_at = now(), unread = 0, answered_id = mid where id = cid;
  end if;
  return mid;
end $$;

-- Something for reception to do. 'replace' corrects this chat's last open booking.
create or replace function public.cc_wa_add_lead(p_chat uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c public.wa_chats;
  lid uuid;
begin
  select * into c from public.wa_chats where id = p_chat;
  if not found then return null; end if;
  if p ->> 'kind' = 'staff' then
    update public.wa_chats set mode = 'staff', staff_at = now() where id = c.id;
    select id into lid from public.wa_leads where chat_id = c.id and kind = 'staff' and not done order by created_at desc limit 1;
  elsif coalesce((p ->> 'replace')::boolean, false) then
    select id into lid from public.wa_leads where chat_id = c.id and kind = 'booking' and not done order by created_at desc limit 1;
  end if;
  if lid is null then
    insert into public.wa_leads (center_id, chat_id, kind) values (c.center_id, c.id, p ->> 'kind') returning id into lid;
  end if;
  update public.wa_leads set
      name = left(coalesce(nullif(p ->> 'name', ''), c.name), 100),
      phone = left(coalesce(nullif(p ->> 'phone', ''), c.phone, ''), 40),
      course = left(coalesce(p ->> 'course', ''), 200), slot = left(coalesce(p ->> 'slot', ''), 200),
      note = left(coalesce(p ->> 'note', ''), 500)
    where id = lid;
  return lid;
end $$;

create or replace function public.cc_wa_notice(p_lead uuid, p_wa_id text, p_ok boolean) returns void
language sql security definer set search_path = '' as $$
  update public.wa_leads set notice_id = p_wa_id, notice = case when p_ok then 'sent' else 'failed' end where id = p_lead
$$;

-- The reply is done: count what it used and let the chat go. Returns the
-- newest message if more arrived meanwhile and the assistant should go on.
create or replace function public.cc_wa_release(p_chat uuid, p_up_to bigint, p_usage jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  c public.wa_chats;
  newest bigint;
begin
  update public.wa_chats set answered_id = greatest(answered_id, p_up_to), busy_until = null where id = p_chat returning * into c;
  if not found then return null; end if;
  if p_usage is not null then
    insert into public.wa_usage as u (center_id, month, replies, tokens_in, tokens_cached, tokens_out, cost_usd)
      values (c.center_id, public.cc_wa_month(), 1, (p_usage ->> 'in')::bigint, (p_usage ->> 'cached')::bigint,
              (p_usage ->> 'out')::bigint, (p_usage ->> 'cost')::numeric)
      on conflict (center_id, month) do update set replies = u.replies + 1, tokens_in = u.tokens_in + excluded.tokens_in,
        tokens_cached = u.tokens_cached + excluded.tokens_cached, tokens_out = u.tokens_out + excluded.tokens_out,
        cost_usd = u.cost_usd + excluded.cost_usd;
  end if;
  select max(id) into newest from public.wa_messages where chat_id = c.id and author = 'student';
  return case when c.mode = 'bot' and newest > c.answered_id then newest end;
end $$;

-- Delivery updates arrive in any order: never step back from read to sent.
create or replace function public.cc_wa_status(p_wa_id text, p_status text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  steps text[] := array['', 'sent', 'delivered', 'read', 'failed'];
begin
  if p_status = 'played' then p_status := 'read'; end if;
  if array_position(steps, p_status) is null then return; end if;
  update public.wa_messages set status = p_status, error = left(p_error, 300)
    where wa_id = p_wa_id and author <> 'student' and array_position(steps, status) < array_position(steps, p_status);
  if p_status = 'failed' then update public.wa_leads set notice = 'failed' where notice_id = p_wa_id; end if;
end $$;

-- ---- for the center's staff

-- The caller's center, if their role handles student chats.
create or replace function public.cc_wa_center() returns uuid
language sql stable security definer set search_path = '' as $$
  select case when public.cc_role() in ('owner', 'admin', 'receptionist') then public.cc_staff_center() end
$$;

-- Everything the WhatsApp page lists; null when the center has no assistant.
create or replace function public.cc_wa_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cid uuid := public.cc_wa_center();
  s public.wa_settings;
begin
  select * into s from public.wa_settings where center_id = cid;
  if not found then return null; end if;
  return jsonb_build_object(
    'settings', jsonb_build_object('connected', s.phone_id is not null, 'phone', s.phone, 'enabled', s.enabled,
      'info', s.info, 'alertPhone', s.alert_phone, 'limit', s.monthly_limit),
    'month', jsonb_build_object(
      'conversations', coalesce((select u.conversations from public.wa_usage u where u.center_id = cid and u.month = public.cc_wa_month()), 0),
      'bookings', (select count(*) from public.wa_leads l where l.center_id = cid and l.kind = 'booking'
                   and l.created_at at time zone 'Africa/Cairo' >= public.cc_wa_month()),
      'handed', (select count(*) from public.wa_leads l where l.center_id = cid and l.kind = 'staff'
                 and l.created_at at time zone 'Africa/Cairo' >= public.cc_wa_month())),
    'chats', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
        'mode', c.mode, 'unread', c.unread, 'at', public.cc_wa_iso(c.last_at), 'lastInAt', public.cc_wa_iso(c.last_in_at),
        'last', (select jsonb_build_object('author', m.author, 'kind', m.kind, 'body', left(m.body, 120), 'status', m.status)
                 from public.wa_messages m where m.chat_id = c.id order by m.id desc limit 1))) order by c.last_at desc), '[]')
      from (select * from public.wa_chats where center_id = cid order by last_at desc limit 200) c),
    'leads', (select coalesce(jsonb_agg(public.cc_wa_lead_json(l) order by l.created_at desc), '[]')
      from (select * from public.wa_leads where center_id = cid order by done, created_at desc limit 200) l));
end $$;

-- One chat's messages. Opening it marks it as read.
create or replace function public.cc_wa_chat(p_chat uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  cid uuid := public.cc_wa_center();
begin
  update public.wa_chats set unread = 0 where id = p_chat and center_id = cid;
  if not found then raise exception 'CC_FORBIDDEN: not your chat'; end if;
  return (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', m.id, 'author', m.author, 'kind', m.kind, 'body', m.body,
      'media', case when m.media_id is not null then true end, 'status', m.status, 'error', m.error,
      'by', (select r.data ->> 'name' from public.records r where r.center_id = cid and r.collection = 'staff' and r.id = m.staff_id),
      'at', public.cc_wa_iso(m.at))) order by m.id), '[]')
    from (select * from public.wa_messages where chat_id = p_chat order by id desc limit 300) m);
end $$;

-- Hand a chat to a person, or back to the assistant.
create or replace function public.cc_wa_set_mode(p_chat uuid, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_mode is null or p_mode not in ('bot', 'staff') then raise exception 'CC_INVALID: mode'; end if;
  -- Going back to the assistant, it answers from the next message on.
  update public.wa_chats c set mode = p_mode, staff_at = case when p_mode = 'staff' then now() end,
      answered_id = greatest(c.answered_id, coalesce((select max(id) from public.wa_messages where chat_id = c.id), 0))
    where c.id = p_chat and c.center_id = public.cc_wa_center();
  if not found then raise exception 'CC_FORBIDDEN: not your chat'; end if;
end $$;

create or replace function public.cc_wa_lead_done(p_lead uuid, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  cid uuid := public.cc_wa_center();
begin
  update public.wa_leads set done = coalesce(p_done, false), done_at = case when p_done then now() end,
      done_by = case when p_done then (select r.data ->> 'name' from public.memberships m join public.records r
        on r.center_id = m.center_id and r.collection = 'staff' and r.id = m.record_id where m.user_id = auth.uid()) end
    where id = p_lead and center_id = cid;
  if not found then raise exception 'CC_FORBIDDEN: not your booking'; end if;
end $$;

-- What the assistant may say, and whether it answers: owners and admins.
create or replace function public.cc_wa_save(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  i jsonb := p -> 'info';
begin
  if coalesce(public.cc_role() not in ('owner', 'admin'), true) then raise exception 'CC_FORBIDDEN: only owners and admins'; end if;
  if not coalesce(jsonb_typeof(i) = 'object' and public.cc_text(i, 'courses', 8000) and public.cc_text(i, 'place', 1000)
      and public.cc_text(i, 'rules', 3000) and jsonb_typeof(p -> 'enabled') = 'boolean' and public.cc_text(p, 'alertPhone', 40)
      and p ->> 'alertPhone' ~ '^[0-9+() -]*$', false) then
    raise exception 'CC_INVALID: assistant details';
  end if;
  if (p ->> 'enabled')::boolean and length(trim(i ->> 'courses')) = 0 then raise exception 'CC_INVALID: assistant courses'; end if;
  update public.wa_settings set enabled = (p ->> 'enabled')::boolean, alert_phone = trim(p ->> 'alertPhone'),
      info = jsonb_build_object('courses', trim(i ->> 'courses'), 'place', trim(i ->> 'place'), 'rules', trim(i ->> 'rules'))
    where center_id = public.cc_staff_center();
  if not found then raise exception 'CC_FORBIDDEN: no assistant'; end if;
end $$;

-- Delete a person's chat, messages and bookings, for example when they ask.
create or replace function public.cc_wa_delete_chat(p_chat uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.cc_role() not in ('owner', 'admin'), true) then raise exception 'CC_FORBIDDEN: only owners and admins'; end if;
  delete from public.wa_chats where id = p_chat and center_id = public.cc_staff_center();
  if not found then raise exception 'CC_FORBIDDEN: not your chat'; end if;
end $$;

-- The whatsapp function asks these with the staff member's own sign-in before
-- it sends their reply or fetches a photo or voice note.
create or replace function public.cc_wa_outgoing(p_chat uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('phoneId', s.phone_id, 'phone', c.phone, 'userRef', c.user_ref,
      'open', coalesce(c.last_in_at > now() - interval '24 hours', false),
      'staffId', (select m.record_id from public.memberships m where m.user_id = auth.uid()))
    from public.wa_chats c join public.wa_settings s on s.center_id = c.center_id
    where c.id = p_chat and c.center_id = public.cc_wa_center() and s.phone_id is not null
$$;

create or replace function public.cc_wa_media(p_message bigint) returns text
language sql stable security definer set search_path = '' as $$
  select m.media_id from public.wa_messages m join public.wa_chats c on c.id = m.chat_id
    where m.id = p_message and c.center_id = public.cc_wa_center()
$$;

-- ---- for ClassCollect admins

-- Connect a center's number (or disconnect it with an empty id). Chats stay.
create or replace function public.cc_wa_connect(p_center uuid, p_phone_id text, p_phone text, p_limit int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pid text := nullif(trim(coalesce(p_phone_id, '')), '');
begin
  if not public.cc_is_admin() then raise exception 'CC_FORBIDDEN: ClassCollect admins only'; end if;
  if pid !~ '^\d{5,30}$' then raise exception 'CC_INVALID: phone number id'; end if;
  if p_limit is null or p_limit not between 0 and 100000 then raise exception 'CC_INVALID: conversation limit'; end if;
  if exists (select 1 from public.wa_settings where phone_id = pid and center_id <> p_center) then
    raise exception 'CC_INVALID: number already connected';
  end if;
  insert into public.wa_settings (center_id, phone_id, phone, monthly_limit)
    values (p_center, pid, left(trim(coalesce(p_phone, '')), 40), p_limit)
    on conflict (center_id) do update set phone_id = excluded.phone_id, phone = excluded.phone, monthly_limit = excluded.monthly_limit;
end $$;

-- A center's number and this month's use, for the ClassCollect admin page.
create or replace function public.cc_wa_admin_json(p_center uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('phoneId', s.phone_id, 'phone', s.phone, 'limit', s.monthly_limit, 'enabled', s.enabled,
      'conversations', coalesce(u.conversations, 0), 'costUsd', coalesce(round(u.cost_usd, 4), 0)))
    from public.wa_settings s left join public.wa_usage u on u.center_id = s.center_id and u.month = public.cc_wa_month()
    where s.center_id = p_center
$$;

do $$
declare
  f text;
begin
  -- Only the whatsapp function (service role).
  foreach f in array array['cc_wa_receive(jsonb)', 'cc_wa_claim(uuid, bigint)', 'cc_wa_log(jsonb)', 'cc_wa_add_lead(uuid, jsonb)',
      'cc_wa_notice(uuid, text, boolean)', 'cc_wa_release(uuid, bigint, jsonb)', 'cc_wa_status(text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- Signed-in people; each one checks the role itself.
  foreach f in array array['cc_wa_state()', 'cc_wa_chat(uuid)', 'cc_wa_set_mode(uuid, text)', 'cc_wa_lead_done(uuid, boolean)',
      'cc_wa_save(jsonb)', 'cc_wa_delete_chat(uuid)', 'cc_wa_outgoing(uuid)', 'cc_wa_media(bigint)', 'cc_wa_connect(uuid, text, text, int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- Helpers the functions above call.
  foreach f in array array['cc_wa_month()', 'cc_wa_iso(timestamptz)', 'cc_wa_lead_json(public.wa_leads)', 'cc_wa_center()', 'cc_wa_admin_json(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
