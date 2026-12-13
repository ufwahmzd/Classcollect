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
--   memberships  links a signed-in user (auth.users) to one center, either as a
--                staff member or as a student.
--
-- Security, enforced here rather than in the browser:
--   * Row level security: staff only ever touch their own center.
--   * Staff roles decide what each person may change (see cc_can_write).
--   * Every record is validated before it is saved (cc_records_check), and
--     fields that only the server may set can't be tampered with.
--   * Students have no direct table access at all: they get a trimmed copy of
--     their own data from cc_portal().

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
    'installments', 'payments', 'sessions', 'expenses', 'paymentRequests')),
  id text not null check (length(id) between 1 and 64),
  data jsonb not null,
  -- Filled in by a trigger from `data`.
  student_id text,
  group_id text,
  updated_at timestamptz not null default now(),
  primary key (center_id, collection, id)
);

create index if not exists records_student_idx on public.records (center_id, student_id);
create index if not exists records_group_idx on public.records (center_id, group_id);
-- A receipt number is never used twice inside a center.
create unique index if not exists records_receipt_no_idx
  on public.records (center_id, ((data ->> 'receiptNo')::int)) where collection = 'payments';

-- Tables created by an older version: allow the newer collections too.
alter table public.records drop constraint if exists records_collection_check;
alter table public.records add constraint records_collection_check check (collection in (
  'staff', 'instructors', 'courses', 'groups', 'students', 'enrollments',
  'installments', 'payments', 'sessions', 'expenses', 'paymentRequests'));
-- One InstaPay transaction can only be reported once per center.
create unique index if not exists records_instapay_ref_idx
  on public.records (center_id, upper(data ->> 'reference'))
  where collection = 'paymentRequests' and data ->> 'status' <> 'rejected';

create table if not exists public.memberships (
  user_id uuid primary key references auth.users (id) on delete cascade,
  center_id uuid not null references public.centers (id) on delete cascade,
  kind text not null check (kind in ('staff', 'student')),
  record_id text not null, -- the staff or student record this account belongs to
  created_at timestamptz not null default now(),
  unique (center_id, kind, record_id)
);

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
    when 'owner' then true
    when 'admin' then true
    when 'accountant' then col in ('payments', 'installments', 'expenses', 'instructors')
      or (col = 'paymentRequests' and op in ('insert', 'update'))
    when 'receptionist' then col in ('students', 'enrollments', 'sessions')
      or (col in ('payments', 'installments') and op = 'insert')
      or (col = 'paymentRequests' and op in ('insert', 'update'))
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

-- ---------------------------------------------------------------- record triggers

-- Validate every record and keep student_id / group_id in step with the JSON.
-- Errors start with CC_INVALID (bad data) or CC_FORBIDDEN (not allowed).
create or replace function public.cc_records_check() returns trigger
language plpgsql set search_path = '' as $$
declare
  d jsonb := new.data;
  by_user boolean := current_user = 'authenticated'; -- false inside cc_claim()
  amount numeric;
  paid numeric;
  price numeric;
  k text;
begin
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
    if by_user and d ->> 'portal' = 'active' and (tg_op = 'INSERT' or old.data ->> 'portal' <> 'active') then
      raise exception 'CC_FORBIDDEN: portal access is turned on by the student signing up';
    end if;
    if by_user and d ->> 'portal' = 'invited' and (d ->> 'email') = '' then
      raise exception 'CC_INVALID: an invited student needs an email';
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
      if d ->> 'status' = 'active' and (tg_op = 'INSERT' or old.data ->> 'status' <> 'active') then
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
        and public.cc_num(d, 'paidOut') >= 0), false) then
      raise exception 'CC_INVALID: instructor';
    end if;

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
        and jsonb_typeof(d -> 'schedule') = 'array' and jsonb_array_length(d -> 'schedule') <= 14), false) then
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
    else null end;
  new.group_id := case new.collection
    when 'groups' then new.id
    when 'enrollments' then new.data ->> 'groupId'
    when 'sessions' then new.data ->> 'groupId'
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
  end if;
  return null;
end $$;

drop trigger if exists cc_records_revoke on public.records;
create trigger cc_records_revoke after update or delete on public.records
  for each row execute function public.cc_records_revoke();

-- Center settings: only owners and admins edit them, only owners change the
-- plan, and the receipt counter only ever goes up (so numbers are never reused).
create or replace function public.cc_centers_check() returns trigger
language plpgsql set search_path = '' as $$
declare
  d jsonb := new.data;
  role text := coalesce(public.cc_role(), '');
begin
  if not coalesce((public.cc_text(d, 'name', 200) and length(trim(d ->> 'name')) > 0
      and public.cc_text(d, 'address', 500) and public.cc_text(d, 'phone', 40)
      and d ->> 'plan' in ('free', 'starter', 'growth')
      and d ->> 'defaultLang' in ('en', 'ar')
      and public.cc_text(d, 'receiptFooter', 500)
      and jsonb_typeof(d -> 'nextReceiptNo') = 'number'), false) then
    raise exception 'CC_INVALID: center settings';
  end if;
  if d ? 'instapay' and not coalesce((jsonb_typeof(d -> 'instapay' -> 'enabled') = 'boolean'
      and public.cc_text(d -> 'instapay', 'address', 100)
      and public.cc_text(d -> 'instapay', 'accountName', 100)
      and public.cc_text(d -> 'instapay', 'phone', 20)
      and public.cc_text(d -> 'instapay', 'link', 300)
      and (d -> 'instapay' ->> 'link' = '' or d -> 'instapay' ->> 'link' ~ '^https://ipn\.eg/')
      and (d -> 'instapay' ->> 'enabled' = 'false' or length(trim(d -> 'instapay' ->> 'address')) > 0)), false) then
    raise exception 'CC_INVALID: InstaPay settings';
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
    if d ->> 'plan' <> old.data ->> 'plan' and role <> 'owner' then
      raise exception 'CC_FORBIDDEN: only an owner can change the plan';
    end if;
    if role not in ('owner', 'admin') and (d - 'nextReceiptNo') <> (old.data - 'nextReceiptNo') then
      raise exception 'CC_FORBIDDEN: only owners and admins can change center settings';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists cc_centers_check on public.centers;
create trigger cc_centers_check before update on public.centers
  for each row execute function public.cc_centers_check();

-- Sign-up is open to two kinds of people: someone creating a new center
-- (they send center_name with the sign-up), and someone a center invited
-- (their email is on an invited staff member or student). Anyone else is refused.
create or replace function public.cc_check_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_user_meta_data ->> 'center_name', '') <> '' then
    if length(new.raw_user_meta_data ->> 'center_name') > 200 or length(coalesce(new.raw_user_meta_data ->> 'full_name', '')) > 200 then
      raise exception 'CC_INVALID: name too long';
    end if;
    return new;
  end if;
  if exists (
    select 1 from public.records r
    where lower(trim(r.data ->> 'email')) = lower(trim(new.email))
      and ((r.collection = 'staff' and r.data ->> 'status' = 'invited')
        or (r.collection = 'students' and r.data ->> 'portal' = 'invited'))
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
                 'defaultLang', c.data -> 'defaultLang', 'receiptFooter', c.data -> 'receiptFooter')
               from public.centers c where c.id = m.center_id),
    'students', (select coalesce(jsonb_agg(r.data - 'notes' - 'portalPassword'), '[]') from public.records r
                 where r.center_id = m.center_id and r.collection = 'students' and r.id = m.record_id),
    'enrollments', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                    where r.center_id = m.center_id and r.collection = 'enrollments' and r.student_id = m.record_id),
    'installments', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
                     where r.center_id = m.center_id and r.collection = 'installments' and r.student_id = m.record_id),
    'payments', (select coalesce(jsonb_agg(r.data - 'notes'), '[]') from public.records r
                 where r.center_id = m.center_id and r.collection = 'payments' and r.student_id = m.record_id),
    'groups', (select coalesce(jsonb_agg(r.data), '[]') from public.records r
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

-- ---------------------------------------------------------------- access rules

alter table public.centers enable row level security;
alter table public.records enable row level security;
alter table public.memberships enable row level security;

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
