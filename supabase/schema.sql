-- =====================================================================
-- TRUYỀN THÔNG PG IND·KA — cơ sở dữ liệu Supabase
-- Chạy toàn bộ file này một lần trong Supabase > SQL Editor > New query.
-- Trước khi chạy: sửa mã nhân viên QUẢN LÝ ở cuối file thành mã của bạn.
-- Chạy lại nhiều lần vẫn an toàn (không xoá dữ liệu cũ).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists http with schema extensions;  -- để đọc danh sách PG từ Google Sheet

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
-- in_sheet: còn tên trong Google Sheet. Người bị xoá khỏi Sheet không đăng nhập được (trừ quản lý).
alter table employees add column if not exists in_sheet boolean not null default true;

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
-- Lượt xem do quản lý cập nhật (PG không tự điền); views_checked_at = lần cập nhật gần nhất.
alter table posts add column if not exists views_checked_at timestamptz;

create table if not exists settings (
  id          int primary key default 1 check (id = 1),
  start_date  date,
  hashtag     text not null default ''
);
alter table settings add column if not exists sheet_id text not null default '';
alter table settings add column if not exists last_sync timestamptz;
alter table settings add column if not exists last_sync_result text not null default '';
insert into settings(id, sheet_id) values (1, '1PDmebpSK0oRPZEQZvm06DhqUfc8y2vu35zJ775QGxVY') on conflict do nothing;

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
   where s.token = p_token and s.expires_at > now() and emp.active and (emp.in_sheet or emp.is_admin);
  if not found then raise exception 'SESSION_EXPIRED'; end if;
  return e;
end $$;

-- Tách CSV thành từng dòng (mảng ô), hỗ trợ ô có dấu ngoặc kép, dấu phẩy, xuống dòng.
create or replace function _parse_csv(p text) returns setof text[]
language plpgsql immutable as $$
declare c text[] := regexp_split_to_array(coalesce(p, ''), ''); n int := coalesce(array_length(c, 1), 0);
        i int := 1; field text := ''; rec text[] := '{}'; inq boolean := false;
begin
  while i <= n loop
    if inq then
      if c[i] = '"' then
        if i < n and c[i + 1] = '"' then field := field || '"'; i := i + 1; else inq := false; end if;
      else field := field || c[i]; end if;
    elsif c[i] = '"' then inq := true;
    elsif c[i] = ',' then rec := rec || field; field := '';
    elsif c[i] = E'\n' then rec := rec || field; return next rec; rec := '{}'; field := '';
    elsif c[i] <> E'\r' then field := field || c[i];
    end if;
    i := i + 1;
  end loop;
  if field <> '' or cardinality(rec) > 0 then rec := rec || field; return next rec; end if;
end $$;

-- Đọc Google Sheet (chia sẻ "Bất kỳ ai có đường liên kết") và cập nhật danh sách PG.
-- Cột nhận theo tiêu đề: MÃ NHÂN VIÊN, PG/Họ tên, Tên Shop, Tên Kênh, Kênh KA/IND, Link TikTok, Link Fanpage, Ghi chú
-- (không có tiêu đề Ghi chú thì lấy cột ngay sau Link Fanpage). Ô mã có "a / b" sẽ tách thành 2 tài khoản.
create or replace function _sync_sheet(p_force boolean) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s settings; resp extensions.http_response; loc text; r text[]; hdr text[]; h text; i int; n int := 0;
        ci_ma int; ci_name int; ci_shop int; ci_ch int; ci_type int; ci_tt int; ci_fb int; ci_note int;
        codes text[]; names text[]; k text; j int; keys text[] := '{}'; first boolean := true;
        g_name text; g_shop text; g_ch text; g_type text; g_tt text; g_fb text; g_note text;
begin
  select * into s from settings where id = 1;
  if coalesce(s.sheet_id, '') = '' then return json_build_object('error', 'NO_SHEET'); end if;
  if not p_force and s.last_sync > now() - interval '30 seconds' then return json_build_object('skipped', true); end if;
  update settings set last_sync = now() where id = 1;

  resp := http_get('https://docs.google.com/spreadsheets/d/' || s.sheet_id || '/export?format=csv');
  if resp.status in (301, 302, 303, 307, 308) then
    select hh.value into loc from unnest(resp.headers) hh where lower(hh.field) = 'location' limit 1;
    if loc is not null then resp := http_get(loc); end if;
  end if;
  if resp.status <> 200 or coalesce(resp.content_type, '') not like 'text/csv%' then
    update settings set last_sync_result = 'SHEET_UNREACHABLE' where id = 1;
    return json_build_object('error', 'SHEET_UNREACHABLE');
  end if;

  for r in select * from _parse_csv(resp.content) loop
    if first then
      first := false; hdr := r;
      for i in 1 .. coalesce(cardinality(hdr), 0) loop
        h := trim(hdr[i]);
        if h ~* '\mka\M' and h ~* '\mind\M' then ci_type := coalesce(ci_type, i);
        elsif h ~* 'ti[k]?tok' then ci_tt := coalesce(ci_tt, i);
        elsif h ~* 'fanpage|facebook' then ci_fb := coalesce(ci_fb, i);
        elsif h ~* '^m[ãÃaA]( |$)|nh[âÂaA]n vi[êÊeE]n' then ci_ma := coalesce(ci_ma, i);
        elsif h ~* 'shop' then ci_shop := coalesce(ci_shop, i);
        elsif h ~* 'k[êÊeE]nh' then ci_ch := coalesce(ci_ch, i);
        elsif upper(h) = 'PG' or h ~* 'h[ọỌoO] (v[àÀaA] )?t[êÊeE]n|t[êÊeE]n pg' then ci_name := coalesce(ci_name, i);
        elsif h ~* 'ghi ch' then ci_note := coalesce(ci_note, i);
        end if;
      end loop;
      if ci_note is null and ci_fb is not null and coalesce(trim(hdr[ci_fb + 1]), '') = '' then ci_note := ci_fb + 1; end if;
      if ci_ma is null or ci_name is null then
        update settings set last_sync_result = 'SHEET_BAD_HEADER' where id = 1;
        return json_build_object('error', 'SHEET_BAD_HEADER');
      end if;
      continue;
    end if;

    g_name := trim(coalesce(r[ci_name], ''));
    continue when trim(coalesce(r[ci_ma], '')) = '' or g_name = '';
    g_shop := trim(coalesce(r[ci_shop], '')); g_ch := trim(coalesce(r[ci_ch], ''));
    g_type := case when upper(trim(coalesce(r[ci_type], ''))) = 'KA' then 'KA' else 'IND' end;
    g_tt := trim(coalesce(r[ci_tt], '')); g_fb := trim(coalesce(r[ci_fb], '')); g_note := trim(coalesce(r[ci_note], ''));
    codes := regexp_split_to_array(trim(r[ci_ma]), '\s*[/,;&]\s*');
    names := regexp_split_to_array(g_name, '\s+-\s+');
    if cardinality(names) <> cardinality(codes) then names := array_fill(g_name, array[cardinality(codes)]); end if;
    for j in 1 .. cardinality(codes) loop
      continue when codes[j] = '';
      k := lower(codes[j]);
      continue when k = any(keys);
      keys := keys || k;
      insert into employees(ma_nv, ma_nv_display, name, shop, channel, type, tiktok, facebook, note, in_sheet)
      values (k, codes[j], names[j], g_shop, g_ch, g_type, g_tt, g_fb, g_note, true)
      on conflict (ma_nv) do update set ma_nv_display = excluded.ma_nv_display, name = excluded.name,
        shop = excluded.shop, channel = excluded.channel, type = excluded.type, tiktok = excluded.tiktok,
        facebook = excluded.facebook, note = excluded.note, in_sheet = true;
      n := n + 1;
    end loop;
  end loop;

  if n = 0 then
    update settings set last_sync_result = 'SHEET_EMPTY' where id = 1;
    return json_build_object('error', 'SHEET_EMPTY');
  end if;
  update employees set in_sheet = false where not is_admin and not (ma_nv = any(keys));
  update settings set last_sync_result = 'OK:' || n where id = 1;
  return json_build_object('ok', true, 'count', n);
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
    'is_admin', e.is_admin, 'active', e.active, 'in_sheet', e.in_sheet, 'registered', e.password_hash is not null)
$$;

create or replace function _link_key(p_link text) returns text
language sql immutable as $$
  select rtrim(split_part(split_part(lower(regexp_replace(trim(p_link), '^https?://(www\.|m\.)?', '')), '?', 1), '#', 1), '/')
$$;

revoke execute on function _who(uuid), _admin(uuid), _emp_json(employees), _link_key(text), _parse_csv(text), _sync_sheet(boolean)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Đăng ký / đăng nhập
-- ---------------------------------------------------------------------
create or replace function pg_register(p_ma text, p_password text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare k text := lower(trim(p_ma)); e employees; t uuid;
begin
  if length(coalesce(p_password, '')) < 6 then raise exception 'PASSWORD_SHORT'; end if;
  select * into e from employees where ma_nv = k and active and (in_sheet or is_admin);
  if not found then
    -- Mã chưa có: đọc lại Google Sheet (tối đa 1 lần / 30 giây) rồi tìm lại.
    begin perform _sync_sheet(false); exception when others then null; end;
    select * into e from employees where ma_nv = k and active and (in_sheet or is_admin);
    if not found then raise exception 'MA_NV_NOT_FOUND'; end if;
  end if;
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
  select * into e from employees where ma_nv = k and active and (in_sheet or is_admin);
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
                         from (select id, day, platform, link, post_date, views, views_checked_at, orders, note, has_hashtag,
                                      status, review_note from posts where ma_nv = e.ma_nv) p), '[]'::json));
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
          0, greatest(coalesce(p_orders, 0), 0), left(coalesce(p_note, ''), 500));
exception when unique_violation then raise exception 'DUPLICATE_LINK';
end $$;

create or replace function pg_update_post(p_token uuid, p_id bigint, p_views int, p_orders int) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare e employees;
begin
  e := _who(p_token);
  -- PG chỉ cập nhật số đơn; lượt xem do quản lý cập nhật.
  update posts set orders = greatest(coalesce(p_orders, 0), 0) where id = p_id and ma_nv = e.ma_nv;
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
    'settings', json_build_object('start_date', s.start_date, 'hashtag', s.hashtag, 'sheet_id', s.sheet_id,
                                  'last_sync', s.last_sync, 'last_sync_result', s.last_sync_result),
    'employees', coalesce((select json_agg(_emp_json(e) order by e.is_admin, e.type, e.name) from employees e), '[]'::json),
    'posts', coalesce((select json_agg(p order by p.post_date desc, p.id desc)
                         from (select id, ma_nv, day, platform, link, post_date, views, views_checked_at, orders, note,
                                      has_hashtag, status, review_note, created_at from posts) p), '[]'::json));
end $$;

create or replace function adm_review(p_token uuid, p_id bigint, p_status text, p_has_hashtag boolean, p_note text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin(p_token);
  update posts set status = p_status, has_hashtag = p_has_hashtag, review_note = left(coalesce(p_note, ''), 300)
   where id = p_id;
end $$;

create or replace function adm_set_views(p_token uuid, p_id bigint, p_views int) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin(p_token);
  update posts set views = greatest(coalesce(p_views, 0), 0), views_checked_at = now() where id = p_id;
end $$;

create or replace function adm_delete_post(p_token uuid, p_id bigint) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin(p_token);
  delete from posts where id = p_id;
end $$;

drop function if exists adm_settings(uuid, date, text);
create or replace function adm_settings(p_token uuid, p_start date, p_hashtag text, p_sheet_id text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin(p_token);
  update settings set start_date = p_start, hashtag = trim(coalesce(p_hashtag, '')),
                      sheet_id = coalesce(substring(p_sheet_id from '/d/([A-Za-z0-9_-]+)'), trim(coalesce(p_sheet_id, '')))
   where id = 1;
end $$;

-- Đồng bộ danh sách PG từ Google Sheet. p_force = false: bỏ qua nếu vừa đồng bộ trong 30 giây.
create or replace function adm_sync(p_token uuid, p_force boolean) returns json
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _admin(p_token);
  return _sync_sheet(p_force);
exception when others then
  if sqlerrm in ('SESSION_EXPIRED', 'FORBIDDEN') then raise; end if;
  update settings set last_sync_result = 'SHEET_UNREACHABLE' where id = 1;
  return json_build_object('error', 'SHEET_UNREACHABLE', 'detail', sqlerrm);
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
  adm_delete_post(uuid, bigint), adm_set_views(uuid, bigint, int), adm_settings(uuid, date, text, text), adm_sync(uuid, boolean),
  adm_upsert_employees(uuid, json),
  adm_reset_password(uuid, text), adm_set_active(uuid, text, boolean)
to anon;

-- ---------------------------------------------------------------------
-- TÀI KHOẢN QUẢN LÝ: đăng nhập bằng mã QUANLY (chỉ xem và duyệt, không nộp bài).
-- Lần đầu vào web bấm "Đăng ký bằng mã nhân viên", nhập QUANLY để đặt mật khẩu.
-- ---------------------------------------------------------------------
insert into employees(ma_nv, ma_nv_display, name, is_admin)
values ('quanly', 'QUANLY', 'Nguyễn Việt Khánh', true)
on conflict (ma_nv) do update set is_admin = true, name = excluded.name;
