-- =====================================================================
-- TRUYỀN THÔNG PG IND·KA — cơ sở dữ liệu Supabase
-- Chạy toàn bộ file này một lần trong Supabase > SQL Editor > New query.
-- Trước khi chạy: sửa mã nhân viên QUẢN LÝ ở cuối file thành mã của bạn.
-- Chạy lại nhiều lần vẫn an toàn (không xoá dữ liệu cũ).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- Danh sách nhân sự được phép đăng ký (whitelist). ma_nv lưu chữ thường.
create table if not exists employees (
  ma_nv          text primary key,
  ma_nv_display  text not null,
  name           text not null,
  shop           text not null default '',
  channel        text not null default '',
  type           text not null default 'IND' check (type in ('IND','KA')),
  tiktok         text not null default '',
  facebook       text not null default '',
  note           text not null default '',
  is_admin       boolean not null default false,
  active         boolean not null default true,
  password_hash  text,
  registered_at  timestamptz,
  fail_count     int not null default 0,
  last_fail      timestamptz,
  created_at     timestamptz not null default now()
);

create table if not exists sessions (
  token       uuid primary key default gen_random_uuid(),
  ma_nv       text not null references employees(ma_nv) on delete cascade on update cascade,
  expires_at  timestamptz not null default now() + interval '30 days'
);

create table if not exists posts (
  id           bigint generated always as identity primary key,
  ma_nv        text not null references employees(ma_nv) on delete cascade on update cascade,
  day          int  not null check (day between 1 and 30),
  platform     text not null check (platform in ('tiktok','facebook','live')),
  link         text not null,
  link_key     text not null unique,
  post_date    date not null default current_date,
  views        int  not null default 0 check (views >= 0),
  orders       int  not null default 0 check (orders >= 0),
  note         text not null default '',
  has_hashtag  boolean,
  status       text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note  text not null default '',
  created_at   timestamptz not null default now()
);
create index if not exists posts_ma_nv_idx on posts(ma_nv);

create table if not exists settings (
  id          int primary key default 1 check (id = 1),
  start_date  date,
  hashtag     text not null default ''
);
insert into settings(id) values (1) on conflict do nothing;

-- Khoá truy cập trực tiếp vào bảng: mọi thao tác đi qua các hàm bên dưới.
alter table employees enable row level security;
alter table sessions  enable row level security;
alter table posts     enable row level security;
alter table settings  enable row level security;
revoke all on employees, sessions, posts, settings from anon, authenticated;

-- ---------------------------------------------------------------------
-- Hàm nội bộ
-- ---------------------------------------------------------------------
create or replace function _who(p_token uuid) returns employees
language plpgsql security definer set search_path = public, extensions as $$
declare e employees;
begin
  select emp.* into e from sessions s join employees emp on emp.ma_nv = s.ma_nv
   where s.token = p_token and s.expires_at > now() and emp.active;
  if not found then raise exception 'SESSION_EXPIRED'; end if;
  return e;
end $$;

create or replace function _admin(p_token uuid) returns employees
language plpgsql security definer set search_path = public, extensions as $$
declare e employees;
begin
  e := _who(p_token);
  if not e.is_admin then raise exception 'FORBIDDEN'; end if;
  return e;
end $$;

create or replace function _emp_json(e employees) returns json
language sql immutable set search_path = public as $$
  select json_build_object('ma_nv', e.ma_nv_display, 'key', e.ma_nv, 'name', e.name, 'shop', e.shop,
    'channel', e.channel, 'type', e.type, 'tiktok', e.tiktok, 'facebook', e.facebook, 'note', e.note,
    'is_admin', e.is_admin, 'active', e.active, 'registered', e.password_hash is not null)
$$;

create or replace function _link_key(p_link text) returns text
language sql immutable as $$
  select rtrim(split_part(split_part(lower(regexp_replace(trim(p_link), '^https?://(www\.|m\.)?', '')), '?', 1), '#', 1), '/')
$$;

revoke execute on function _who(uuid), _admin(uuid), _emp_json(employees), _link_key(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Đăng ký / đăng nhập
-- ---------------------------------------------------------------------
create or replace function pg_register(p_ma text, p_password text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare k text := lower(trim(p_ma)); e employees; t uuid;
begin
  if length(coalesce(p_password, '')) < 6 then raise exception 'PASSWORD_SHORT'; end if;
  select * into e from employees where ma_nv = k and active;
  if not found then raise exception 'MA_NV_NOT_FOUND'; end if;
  if e.password_hash is not null then raise exception 'ALREADY_REGISTERED'; end if;
  update employees set password_hash = crypt(p_password, gen_salt('bf')), registered_at = now(), fail_count = 0
   where ma_nv = k;
  insert into sessions(ma_nv) values (k) returning token into t;
  return json_build_object('token', t);
end $$;

create or replace function pg_login(p_ma text, p_password text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare k text := lower(trim(p_ma)); e employees; t uuid;
begin
  select * into e from employees where ma_nv = k and active;
  if not found then return json_build_object('error', 'LOGIN_FAILED'); end if;
  if e.password_hash is null then return json_build_object('error', 'NOT_REGISTERED'); end if;
  if e.fail_count >= 5 and e.last_fail > now() - interval '15 minutes' then
    return json_build_object('error', 'LOCKED');
  end if;
  if e.password_hash <> crypt(coalesce(p_password, ''), e.password_hash) then
    update employees set fail_count = case when last_fail > now() - interval '15 minutes' then fail_count + 1 else 1 end,
                         last_fail = now() where ma_nv = k;
    return json_build_object('error', 'LOGIN_FAILED');
  end if;
  update employees set fail_count = 0 where ma_nv = k;
  delete from sessions where expires_at < now();
  insert into sessions(ma_nv) values (k) returning token into t;
  return json_build_object('token', t);
end $$;

create or replace function pg_logout(p_token uuid) returns void
language sql security definer set search_path = public as $$
  delete from sessions where token = p_token
$$;

create or replace function pg_change_password(p_token uuid, p_old text, p_new text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare e employees;
begin
  e := _who(p_token);
  if length(coalesce(p_new, '')) < 6 then raise exception 'PASSWORD_SHORT'; end if;
  if e.password_hash <> crypt(coalesce(p_old, ''), e.password_hash) then raise exception 'WRONG_PASSWORD'; end if;
  update employees set password_hash = crypt(p_new, gen_salt('bf')) where ma_nv = e.ma_nv;
end $$;

-- ---------------------------------------------------------------------
-- Dành cho PG
-- ---------------------------------------------------------------------
create or replace function pg_me(p_token uuid) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare e employees; s settings;
begin
  e := _who(p_token);
  select * into s from settings where id = 1;
  return json_build_object('me', _emp_json(e),
    'settings', json_build_object('start_date', s.start_date, 'hashtag', s.hashtag),
    'posts', coalesce((select json_agg(p order by p.post_date desc, p.id desc)
                         from (select id, day, platform, link, post_date, views, orders, note, has_hashtag, status, review_note
                                 from posts where ma_nv = e.ma_nv) p), '[]'::json));
end $$;

create or replace function pg_submit(p_token uuid, p_day int, p_platform text, p_link text, p_date date,
                                     p_views int, p_orders int, p_note text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare e employees;
begin
  e := _who(p_token);
  if p_link !~* '^https?://[^ ]+\.[^ ]+' then raise exception 'BAD_LINK'; end if;
  insert into posts(ma_nv, day, platform, link, link_key, post_date, views, orders, note)
  values (e.ma_nv, p_day, p_platform, trim(p_link), _link_key(p_link), coalesce(p_date, current_date),
          greatest(coalesce(p_views, 0), 0), greatest(coalesce(p_orders, 0), 0), left(coalesce(p_note, ''), 500));
exception when unique_violation then raise exception 'DUPLICATE_LINK';
end $$;

create or replace function pg_update_post(p_token uuid, p_id bigint, p_views int, p_orders int) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare e employees;
begin
  e := _who(p_token);
  update posts set views = greatest(coalesce(p_views, 0), 0), orders = greatest(coalesce(p_orders, 0), 0)
   where id = p_id and ma_nv = e.ma_nv;
end $$;

create or replace function pg_delete_post(p_token uuid, p_id bigint) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare e employees;
begin
  e := _who(p_token);
  delete from posts where id = p_id and ma_nv = e.ma_nv and status <> 'approved';
end $$;

-- ---------------------------------------------------------------------
-- Dành cho quản lý
-- ---------------------------------------------------------------------
create or replace function adm_data(p_token uuid) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s settings;
begin
  perform _admin(p_token);
  select * into s from settings where id = 1;
  return json_build_object(
    'settings', json_build_object('start_date', s.start_date, 'hashtag', s.hashtag),
    'employees', coalesce((select json_agg(_emp_json(e) order by e.is_admin, e.type, e.name) from employees e), '[]'::json),
    'posts', coalesce((select json_agg(p order by p.post_date desc, p.id desc)
                         from (select id, ma_nv, day, platform, link, post_date, views, orders, note, has_hashtag,
                                      status, review_note, created_at from posts) p), '[]'::json));
end $$;

create or replace function adm_review(p_token uuid, p_id bigint, p_status text, p_has_hashtag boolean, p_note text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin(p_token);
  update posts set status = p_status, has_hashtag = p_has_hashtag, review_note = left(coalesce(p_note, ''), 300)
   where id = p_id;
end $$;

create or replace function adm_delete_post(p_token uuid, p_id bigint) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin(p_token);
  delete from posts where id = p_id;
end $$;

create or replace function adm_settings(p_token uuid, p_start date, p_hashtag text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin(p_token);
  update settings set start_date = p_start, hashtag = trim(coalesce(p_hashtag, '')) where id = 1;
end $$;

-- rows: [{ma_nv, name, shop, channel, type, tiktok, facebook, note}]
create or replace function adm_upsert_employees(p_token uuid, p_rows json) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare r json; n int := 0; k text;
begin
  perform _admin(p_token);
  for r in select * from json_array_elements(p_rows) loop
    k := lower(trim(r->>'ma_nv'));
    continue when k is null or k = '' or coalesce(trim(r->>'name'), '') = '';
    insert into employees(ma_nv, ma_nv_display, name, shop, channel, type, tiktok, facebook, note)
    values (k, trim(r->>'ma_nv'), trim(r->>'name'), coalesce(trim(r->>'shop'), ''), coalesce(trim(r->>'channel'), ''),
            case when upper(trim(r->>'type')) = 'KA' then 'KA' else 'IND' end,
            coalesce(trim(r->>'tiktok'), ''), coalesce(trim(r->>'facebook'), ''), coalesce(trim(r->>'note'), ''))
    on conflict (ma_nv) do update set ma_nv_display = excluded.ma_nv_display, name = excluded.name, shop = excluded.shop,
      channel = excluded.channel, type = excluded.type, tiktok = excluded.tiktok, facebook = excluded.facebook,
      note = excluded.note;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function adm_reset_password(p_token uuid, p_ma text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin(p_token);
  update employees set password_hash = null, registered_at = null, fail_count = 0 where ma_nv = lower(trim(p_ma));
  delete from sessions where ma_nv = lower(trim(p_ma));
end $$;

create or replace function adm_set_active(p_token uuid, p_ma text, p_active boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare a employees;
begin
  a := _admin(p_token);
  if lower(trim(p_ma)) = a.ma_nv then raise exception 'CANNOT_LOCK_SELF'; end if;
  update employees set active = p_active where ma_nv = lower(trim(p_ma));
  if not p_active then delete from sessions where ma_nv = lower(trim(p_ma)); end if;
end $$;

grant execute on function
  pg_register(text, text), pg_login(text, text), pg_logout(uuid), pg_change_password(uuid, text, text),
  pg_me(uuid), pg_submit(uuid, int, text, text, date, int, int, text), pg_update_post(uuid, bigint, int, int),
  pg_delete_post(uuid, bigint), adm_data(uuid), adm_review(uuid, bigint, text, boolean, text),
  adm_delete_post(uuid, bigint), adm_settings(uuid, date, text), adm_upsert_employees(uuid, json),
  adm_reset_password(uuid, text), adm_set_active(uuid, text, boolean)
to anon;

-- ---------------------------------------------------------------------
-- TÀI KHOẢN QUẢN LÝ ĐẦU TIÊN — đổi 'QL001' và tên thành của bạn.
-- Sau khi chạy, vào web bấm "Đăng ký lần đầu" với mã này để đặt mật khẩu.
-- ---------------------------------------------------------------------
insert into employees(ma_nv, ma_nv_display, name, is_admin)
values (lower('QL001'), 'QL001', 'Quản lý truyền thông', true)
on conflict (ma_nv) do update set is_admin = true;
