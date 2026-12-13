-- ClassCollect database schema for Supabase.
--
-- How to use: in your Supabase project open "SQL Editor", paste this whole
-- file and click "Run". It is safe to run again later: it only creates what is
-- missing and replaces the functions and policies.
--
-- Design
--   centers      one row per training center; `data` holds the center settings.
--   records      every other record (students, courses, payments, …), one row
--                each, as JSON in `data`. `collection` says what kind it is.
--   memberships  links a signed-in user (auth.users) to one center, either as a
--                staff member or as a student.
-- Row level security makes sure staff only ever see their own center, and a
-- student only sees their own records plus the center's courses and groups.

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
    'installments', 'payments', 'sessions', 'expenses')),
  id text not null,
  data jsonb not null,
  -- Filled in by a trigger, used by the student portal's access rules.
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

create table if not exists public.memberships (
  user_id uuid primary key references auth.users (id) on delete cascade,
  center_id uuid not null references public.centers (id) on delete cascade,
  kind text not null check (kind in ('staff', 'student')),
  record_id text not null, -- the staff or student record this account belongs to
  created_at timestamptz not null default now(),
  unique (center_id, kind, record_id)
);

-- ---------------------------------------------------------------- helpers
-- SECURITY DEFINER so the access rules can look up the caller's membership
-- without running into the rules of the memberships table itself.

create or replace function public.cc_staff_center() returns uuid
language sql stable security definer set search_path = '' as $$
  select center_id from public.memberships where user_id = auth.uid() and kind = 'staff'
$$;

create or replace function public.cc_student_center() returns uuid
language sql stable security definer set search_path = '' as $$
  select center_id from public.memberships where user_id = auth.uid() and kind = 'student'
$$;

create or replace function public.cc_student_id() returns text
language sql stable security definer set search_path = '' as $$
  select record_id from public.memberships where user_id = auth.uid() and kind = 'student'
$$;

-- Groups the signed-in student is enrolled in.
create or replace function public.cc_student_groups() returns setof text
language sql stable security definer set search_path = '' as $$
  select r.group_id from public.records r
  join public.memberships m on m.user_id = auth.uid() and m.kind = 'student'
  where r.center_id = m.center_id and r.collection = 'enrollments' and r.student_id = m.record_id
$$;

-- ---------------------------------------------------------------- triggers

-- Keep student_id / group_id in step with the JSON, so the client can't fake them.
create or replace function public.cc_records_fill() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.student_id := case new.collection
    when 'students' then new.id
    when 'enrollments' then new.data ->> 'studentId'
    when 'installments' then (select e.student_id from public.records e where e.center_id = new.center_id
                              and e.collection = 'enrollments' and e.id = new.data ->> 'enrollmentId')
    when 'payments' then (select e.student_id from public.records e where e.center_id = new.center_id
                          and e.collection = 'enrollments' and e.id = new.data ->> 'enrollmentId')
    else null end;
  new.group_id := case new.collection
    when 'groups' then new.id
    when 'enrollments' then new.data ->> 'groupId'
    when 'sessions' then new.data ->> 'groupId'
    else null end;
  return new;
end $$;

drop trigger if exists cc_records_fill on public.records;
create trigger cc_records_fill before insert or update on public.records
  for each row execute function public.cc_records_fill();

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

-- Sign-up is open to two kinds of people: someone creating a new center
-- (they send center_name with the sign-up), and someone a center invited
-- (their email is on an invited staff member or student). Anyone else is refused.
create or replace function public.cc_check_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_user_meta_data ->> 'center_name', '') <> '' then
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

    -- 1. Owner of a new center.
    if coalesce(u.raw_user_meta_data ->> 'center_name', '') <> '' then
      insert into public.centers (data) values (jsonb_build_object(
        'name', u.raw_user_meta_data ->> 'center_name',
        'address', '', 'phone', '', 'plan', 'free',
        'defaultLang', coalesce(nullif(u.raw_user_meta_data ->> 'lang', ''), 'en'),
        'receiptFooter', 'Thank you for learning with us.',
        'nextReceiptNo', 1)) returning id into cid;
      rid := 'stf_' || substr(md5(gen_random_uuid()::text), 1, 12);
      insert into public.records (center_id, collection, id, data) values (cid, 'staff', rid, jsonb_build_object(
        'id', rid, 'name', coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1)),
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

-- Instructor names for the student portal (students may not read the full
-- instructor records, which hold phone numbers and commissions).
create or replace function public.cc_portal_instructors()
returns table (id text, name text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.data ->> 'name' from public.records r
  where r.center_id = public.cc_student_center() and r.collection = 'instructors'
$$;

revoke all on function public.cc_claim() from public, anon;
revoke all on function public.cc_portal_instructors() from public, anon;
grant execute on function public.cc_claim() to authenticated;
grant execute on function public.cc_portal_instructors() to authenticated;

-- ---------------------------------------------------------------- access rules

alter table public.centers enable row level security;
alter table public.records enable row level security;
alter table public.memberships enable row level security;

revoke all on public.centers, public.records, public.memberships from anon;
grant select, update on public.centers to authenticated;
grant select, insert, update, delete on public.records to authenticated;
grant select on public.memberships to authenticated;

drop policy if exists "staff read own center" on public.centers;
create policy "staff read own center" on public.centers for select to authenticated
  using (id = public.cc_staff_center() or id = public.cc_student_center());

drop policy if exists "staff update own center" on public.centers;
create policy "staff update own center" on public.centers for update to authenticated
  using (id = public.cc_staff_center()) with check (id = public.cc_staff_center());

drop policy if exists "staff manage own records" on public.records;
create policy "staff manage own records" on public.records for all to authenticated
  using (center_id = public.cc_staff_center()) with check (center_id = public.cc_staff_center());

drop policy if exists "students read own records" on public.records;
create policy "students read own records" on public.records for select to authenticated
  using (
    center_id = public.cc_student_center() and (
      collection in ('courses', 'groups')
      or (collection = 'students' and id = public.cc_student_id())
      or (collection in ('enrollments', 'installments', 'payments') and student_id = public.cc_student_id())
      or (collection = 'sessions' and group_id in (select public.cc_student_groups()))
    )
  );

drop policy if exists "read own membership" on public.memberships;
create policy "read own membership" on public.memberships for select to authenticated
  using (user_id = auth.uid());
