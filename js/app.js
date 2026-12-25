/* ===== Tiện ích ===== */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = u => { u = String(u || "").trim(); if (!u) return ""; if (!/^https?:\/\//i.test(u)) u = "https://" + u; return /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : ""; };
const pad = n => String(n).padStart(2, "0");
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 864e5);
const fmt = n => Number(n || 0).toLocaleString("vi-VN");
const dmy = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "";
const PLAT = { tiktok: "TikTok", facebook: "Facebook", live: "Livestream" };
const STATUS = { pending: "Chờ duyệt", approved: "Đã duyệt", rejected: "Không đạt" };
const TOKEN_KEY = "pgkv_token";
const ERR = {
  LOGIN_FAILED: "Sai mã nhân viên hoặc mật khẩu.",
  NOT_REGISTERED: "Mã này chưa đăng ký. Bấm “Đăng ký bằng mã nhân viên” để đặt mật khẩu lần đầu.",
  LOCKED: "Nhập sai quá 5 lần. Vui lòng thử lại sau 15 phút.",
  MA_NV_NOT_FOUND: "Mã nhân viên không có trong danh sách đội ngũ. Liên hệ quản lý để được thêm vào.",
  ALREADY_REGISTERED: "Mã này đã đăng ký rồi. Hãy đăng nhập, hoặc nhờ quản lý đặt lại mật khẩu.",
  PASSWORD_SHORT: "Mật khẩu cần tối thiểu 6 ký tự.",
  WRONG_PASSWORD: "Mật khẩu hiện tại không đúng.",
  SESSION_EXPIRED: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
  FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
  BAD_LINK: "Link không hợp lệ. Dán đầy đủ link bắt đầu bằng https://",
  DUPLICATE_LINK: "Link này đã được nộp trước đó.",
  CANNOT_LOCK_SELF: "Không thể khoá chính tài khoản của bạn.",
  NETWORK: "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại."
};
const errText = e => ERR[e?.message] || e?.message || "Có lỗi xảy ra.";

const SYNC_ERR = {
  SHEET_UNREACHABLE: "Không đọc được Google Sheet. Kiểm tra Sheet đang chia sẻ “Bất kỳ ai có đường liên kết”.",
  SHEET_BAD_HEADER: "Google Sheet thiếu cột “MÃ NHÂN VIÊN” hoặc “PG” ở dòng đầu.",
  SHEET_EMPTY: "Google Sheet không có dòng PG nào có mã nhân viên.",
  NO_SHEET: "Chưa đặt link Google Sheet ở tab Cài đặt."
};
let token = null, me = null, settings = {}, myPosts = [], adm = null, tab = null;
const ui = { subDate: null, rankKey: "days", teamFilter: "all", teamQ: "", reviewStatus: "pending", reviewPg: "" };

function store(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function toast(m) { const t = $("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => t.hidden = true, 2600); }

const configured = () => window.CONFIG && /^https:\/\/.+\.supabase\.co/.test(CONFIG.SUPABASE_URL) && CONFIG.SUPABASE_ANON_KEY && !/YOUR-/.test(CONFIG.SUPABASE_ANON_KEY);

async function rpc(fn, args = {}) {
  let r;
  try {
    r = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: "Bearer " + CONFIG.SUPABASE_ANON_KEY },
      body: JSON.stringify(args)
    });
  } catch (e) { throw new Error("NETWORK"); }
  const txt = await r.text();
  const j = txt ? JSON.parse(txt) : null;
  if (!r.ok) {
    const m = j?.message || "HTTP " + r.status;
    if (m === "SESSION_EXPIRED") { logoutLocal(); }
    throw new Error(m);
  }
  return j;
}

/* ===== Lộ trình ===== */
function curDay() { const s = settings.start_date; return s ? diffDays(s, todayISO()) + 1 : null; }
function curDayClamped() { const d = curDay(); return d == null ? 1 : Math.min(30, Math.max(1, d)); }
function dayChipText() { const d = curDay(); return d == null ? "Chưa đặt ngày bắt đầu" : d < 1 ? `Bắt đầu sau ${1 - d} ngày` : d > 30 ? "Đã xong 30 ngày" : `Ngày ${d}/30`; }
const splitTags = h => String(h || "").split(/[#\s,]+/).filter(Boolean).map(t => "#" + t).join(" ");
function brandTag() { return splitTags(settings.hashtag); }
function tagsFor(d) { return [brandTag(), "#N" + pad(d)].filter(Boolean).join(" "); }
function detectPlatform(link) { return /facebook\.com|fb\.watch|fb\.com/i.test(link) ? "facebook" : /tiktok\.com/i.test(link) ? "tiktok" : null; }

function scriptCopyText(s) {
  return `📌 KỊCH BẢN NGÀY ${s.d}/30: ${s.t}\nĐịnh dạng: ${s.f}${s.obj ? `\nMục tiêu: ${s.obj}` : ""}\nMở đầu: ${s.h}\nNội dung:\n${s.b.map((x, i) => `${i + 1}. ${x}`).join("\n")}\nKêu gọi: ${s.c}\nGợi ý quay: ${s.g}${s.cap ? `\n\nCaption mẫu:\n${s.cap}` : ""}${s.ck?.length ? `\n\n✅ Kiểm tra trước khi đăng:\n${s.ck.map(x => `- ${x}`).join("\n")}` : ""}\n\nHashtag BẮT BUỘC: ${tagsFor(s.d)}\nHashtag gợi ý: ${s.tags || TAGS}\n➡️ Đăng xong vào web nộp link trước 21h.`;
}
function scriptExtras(s) {
  return `${s.cap ? `<details class="more"><summary>Caption mẫu</summary><p class="cap">${esc(s.cap)}</p></details>` : ""}${s.ck?.length ? `<details class="more"><summary>Kiểm tra trước khi đăng (${s.ck.length})</summary><ul>${s.ck.map(x => `<li>${esc(x)}</li>`).join("")}</ul></details>` : ""}`;
}
function copyText(txt, okMsg) {
  const fallback = () => { const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); toast(okMsg); } catch (e) { toast("Không sao chép được, hãy bôi đen để copy"); } ta.remove(); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(() => toast(okMsg)).catch(fallback); else fallback();
}

function scriptCard(s, cd, withCopy = true) {
  return `<article class="script${cd === s.d ? " now" : ""}">
    <div class="spread"><span class="dnum">NGÀY ${pad(s.d)}${cd === s.d ? " · HÔM NAY" : ""}</span><span class="pill ${s.f.startsWith("Livestream") ? "warn" : "ind"}">${esc(s.f)}</span></div>
    <h4>${esc(s.t)}</h4>${s.line ? `<span class="muted small">${esc(s.line)}</span>` : ""}
    <dl>${s.obj ? `<dt>Mục tiêu</dt><dd>${esc(s.obj)}</dd>` : ""}<dt>Mở đầu</dt><dd class="hook">${esc(s.h)}</dd><dt>Nội dung</dt><dd><ol>${s.b.map(x => `<li>${esc(x)}</li>`).join("")}</ol></dd><dt>Kêu gọi</dt><dd>${esc(s.c)}</dd><dt>Gợi ý</dt><dd>${esc(s.g)}</dd><dt>Hashtag</dt><dd class="tags"><b>${esc(tagsFor(s.d))}</b> ${esc(s.tags || TAGS)}</dd></dl>
    ${scriptExtras(s)}
    ${withCopy ? `<div><button class="btn sm" data-copy="${s.d}">Sao chép kịch bản</button></div>` : ""}</article>`;
}
function scriptsView() {
  const cd = curDay();
  return `<section class="view"><div><h2>Kịch bản nội dung 30 ngày</h2><p class="muted" style="margin:2px 0 0">30 bài theo lộ trình OPPO Shop-in-Shop. Thay phần trong [ngoặc vuông] và dấu … bằng thông tin thật của shop. Mọi bài phải có hashtag bắt buộc.</p></div>
    ${WEEKS.map(w => `<div class="view" style="gap:10px"><div class="weekhead"><span class="eyebrow">Giai đoạn ${w.n} · Ngày ${w.days[0]}–${w.days[1]}</span><h3>${esc(w.title)}</h3><span class="muted small">${esc(w.goal)}</span></div>
    <div class="scripts">${S.filter(s => s.d >= w.days[0] && s.d <= w.days[1]).map(s => scriptCard(s, cd)).join("")}</div></div>`).join("")}</section>`;
}
function bindCopy() { document.querySelectorAll("[data-copy]").forEach(b => b.onclick = () => copyText(scriptCopyText(S[+b.dataset.copy - 1]), "Đã sao chép kịch bản ngày " + b.dataset.copy)); }

function todayCard(extra = "") {
  const cd = curDay(), s = S[curDayClamped() - 1], live = cd != null && cd >= 1 && cd <= 30;
  return `<div class="panel today-card"><div class="spread"><div><span class="eyebrow">${live ? "Kịch bản hôm nay" : "Kịch bản"} · Ngày ${s.d}/30</span><h2 style="margin-top:4px">${esc(s.t)}</h2></div><button class="btn" data-copy="${s.d}">Sao chép kịch bản</button></div>
    <div class="grid2" style="margin-top:12px"><div><p style="margin:0 0 6px" class="hook">Mở đầu: ${esc(s.h)}</p><ol>${s.b.map(x => `<li>${esc(x)}</li>`).join("")}</ol></div>
    <div style="display:flex;flex-direction:column;gap:6px;font-size:13px"><div><span class="eyebrow">Định dạng</span><div>${esc(s.f)}</div></div><div><span class="eyebrow">Kêu gọi</span><div>${esc(s.c)}</div></div><div><span class="eyebrow">Gợi ý quay</span><div>${esc(s.g)}</div></div><div><span class="eyebrow">Hashtag bắt buộc</span><div class="tags" style="font-size:13px;color:var(--fg)"><b>${esc(tagsFor(s.d))}</b></div></div><div><span class="eyebrow">Hashtag gợi ý</span><div class="tags">${esc(s.tags || TAGS)}</div></div></div></div>
    <div style="margin-top:10px">${scriptExtras(s)}</div>${extra}</div>`;
}

/* ===== Xác thực ===== */
function showAuth(mode = "login") {
  $("appView").hidden = true; $("authView").hidden = false;
  $("loginForm").hidden = mode !== "login"; $("regForm").hidden = mode !== "register";
  $("setupNotice").hidden = configured();
}
document.querySelectorAll("[data-auth]").forEach(b => b.onclick = () => { showAuth(b.dataset.auth); $("lMsg").textContent = $("rMsg").textContent = ""; });

$("loginForm").onsubmit = async e => {
  e.preventDefault(); if (!configured()) return;
  $("lBtn").disabled = true; $("lMsg").textContent = "";
  try {
    const r = await rpc("pg_login", { p_ma: $("lMa").value, p_password: $("lPw").value });
    if (r.error) throw new Error(r.error);
    token = r.token; store(TOKEN_KEY, token); $("lPw").value = ""; await enter();
  } catch (err) { $("lMsg").textContent = errText(err); }
  $("lBtn").disabled = false;
};
$("regForm").onsubmit = async e => {
  e.preventDefault(); if (!configured()) return;
  $("rMsg").textContent = "";
  if ($("rPw").value !== $("rPw2").value) { $("rMsg").textContent = "Hai lần nhập mật khẩu không khớp."; return; }
  $("rBtn").disabled = true;
  try {
    const r = await rpc("pg_register", { p_ma: $("rMa").value, p_password: $("rPw").value });
    token = r.token; store(TOKEN_KEY, token); $("rPw").value = $("rPw2").value = ""; await enter(); toast("Đăng ký thành công");
  } catch (err) { $("rMsg").textContent = errText(err); }
  $("rBtn").disabled = false;
};
function logoutLocal() { token = null; me = null; adm = null; store(TOKEN_KEY, null); showAuth("login"); }
$("logoutBtn").onclick = async () => { try { await rpc("pg_logout", { p_token: token }); } catch (e) {} logoutLocal(); };

async function refresh() {
  const r = await rpc("pg_me", { p_token: token });
  me = r.me; settings = r.settings || {}; myPosts = r.posts || [];
  if (me.is_admin) {
    try { const r = await rpc("adm_sync", { p_token: token, p_force: false }); if (r?.error) toast(SYNC_ERR[r.error] || r.error); } catch (e) { if (e.message === "SESSION_EXPIRED") throw e; }
    const a = await rpc("adm_data", { p_token: token }); adm = a; settings = a.settings || settings;
  }
}
async function enter() {
  await refresh();
  $("authView").hidden = true; $("appView").hidden = false;
  $("hName").textContent = me.name;
  $("hSub").textContent = me.is_admin ? `Quản lý · ${me.ma_nv}` : `${me.ma_nv} · ${me.shop}`;
  const tabs = me.is_admin ? ADMIN_TABS : PG_TABS;
  const saved = load("pgkv_tab_" + (me.is_admin ? "a" : "p"));
  tab = tabs.some(t => t[0] === saved) ? saved : tabs[0][0];
  $("tabs").innerHTML = tabs.map((t, i) => (t[2] && t[2] !== (tabs[i - 1] || [])[2] ? `<span class="nav-group">${t[2]}</span>` : "") +
    `<button role="tab" data-tab="${t[0]}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[t[0]] || ""}</svg><span>${t[1]}</span></button>`).join("");
  $("tabs").querySelectorAll("button").forEach(b => b.onclick = () => { tab = b.dataset.tab; store("pgkv_tab_" + (me.is_admin ? "a" : "p"), tab); render(); window.scrollTo(0, 0); });
  render();
}
async function reload(msg) {
  try { await refresh(); render(); if (msg) toast(msg); } catch (e) { if (e.message !== "SESSION_EXPIRED") toast(errText(e)); }
}

/* ===== Render chung ===== */
// [mã tab, tên, nhóm hiển thị trên thanh menu]
const PG_TABS = [["home", "Hôm nay"], ["mine", "Bài của tôi"], ["scripts", "Kịch bản 30 ngày", "Nội dung"], ["account", "Tài khoản", "Cá nhân"]];
const ADMIN_TABS = [["overview", "Tổng quan"], ["top", "Top kênh"], ["review", "Duyệt bài", "Vận hành"], ["team", "Đội ngũ", "Vận hành"], ["scripts", "Kịch bản", "Nội dung"], ["settings", "Cài đặt", "Hệ thống"]];
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  top: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
  review: '<path d="M9 11l2 2 4-4"/><rect x="4" y="3" width="16" height="18" rx="2"/>',
  mine: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m10 9 5 3-5 3z"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  scripts: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'
};
function render() {
  $("dayChip").textContent = dayChipText();
  $("tabs").querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === tab));
  const v = VIEWS[tab];
  $("main").innerHTML = v.html();
  v.bind?.(); bindCopy();
}

/* ===== PG ===== */
function myProgress() {
  const ap = new Set(), pe = new Set();
  myPosts.forEach(p => { if (p.status === "approved") ap.add(p.day); else if (p.status === "pending") pe.add(p.day); });
  return { ap, pe };
}
function bigStrip(ap, pe) {
  const cd = curDay(); let h = "";
  for (let d = 1; d <= 30; d++) h += `<i class="${ap.has(d) ? "done" : pe.has(d) ? "pend" : cd != null && d < cd ? "miss" : ""}${cd === d ? " today" : ""}" title="Ngày ${d}">${d}</i>`;
  return `<div class="strip big">${h}</div>`;
}
const VIEWS = {};
VIEWS.home = {
  html() {
    const { ap, pe } = myProgress(), cd = curDayClamped();
    return `<section class="view">
      ${todayCard()}
      <div class="panel"><h3 style="margin-bottom:4px">Nộp bài đăng</h3><p class="muted small" style="margin:0 0 12px">Dán link bài TikTok / Facebook / livestream. Bài phải có hashtag <b>${esc(tagsFor(cd))}</b>.</p>
        <form id="subForm" class="form">
          <label class="f full">Link bài<input type="url" id="sLink" placeholder="https://www.tiktok.com/@…/video/…" required inputmode="url"></label>
          <label class="f">Ngày lộ trình<select id="sDay">${S.map(s => `<option value="${s.d}"${s.d === cd ? " selected" : ""}>Ngày ${s.d}: ${esc(s.t)}</option>`).join("")}</select></label>
          <label class="f">Nền tảng<select id="sPlat"><option value="tiktok">TikTok</option><option value="facebook">Facebook</option><option value="live">Livestream</option></select></label>
          <label class="f">Ngày đăng<input type="date" id="sDate" value="${todayISO()}" required></label>
          <label class="f full">Ghi chú<input id="sNote" maxlength="500" placeholder="VD: khách inbox hỏi giá"></label>
          <div class="full row"><button class="btn primary" type="submit" id="sBtn">Nộp bài</button><span class="msg" id="sMsg"></span></div>
        </form></div>
      <div class="panel"><div class="spread"><h3>Tiến độ 30 ngày của tôi</h3><span class="muted small num">${ap.size} đã duyệt · ${pe.size} chờ duyệt</span></div>
        <div style="margin-top:12px">${bigStrip(ap, pe)}</div>
        <div class="row small muted" style="margin-top:10px;gap:14px"><span><span class="pill approved">■</span> Đã duyệt</span><span><span class="pill pending">■</span> Chờ duyệt</span><span><span class="pill rejected">■</span> Chưa nộp</span></div></div>
    </section>`;
  },
  bind() {
    $("sLink").oninput = () => { const p = detectPlatform($("sLink").value); if (p && $("sPlat").value !== "live") $("sPlat").value = p; };
    $("subForm").onsubmit = async e => {
      e.preventDefault(); $("sBtn").disabled = true; $("sMsg").className = "msg"; $("sMsg").textContent = "Đang gửi…";
      try {
        await rpc("pg_submit", { p_token: token, p_day: +$("sDay").value, p_platform: $("sPlat").value, p_link: $("sLink").value.trim(), p_date: $("sDate").value, p_views: 0, p_orders: 0, p_note: $("sNote").value.trim() });
        await reload("Đã nộp bài ngày " + $("sDay").value);
      } catch (err) { $("sMsg").className = "msg err"; $("sMsg").textContent = errText(err); $("sBtn").disabled = false; }
    };
  }
};
VIEWS.mine = {
  html() {
    if (!myPosts.length) return `<section class="view"><h2>Bài của tôi</h2><div class="panel empty">Bạn chưa nộp bài nào. Vào tab “Hôm nay” để nộp bài đầu tiên.</div></section>`;
    return `<section class="view"><div><h2>Bài của tôi</h2><p class="muted small" style="margin:2px 0 0">Lượt xem do quản lý cập nhật. Bài đã duyệt không xoá được.</p></div><div class="card-list">
    ${myPosts.map(p => { const u = safeUrl(p.link); return `<div class="post"><div class="spread"><b>Ngày ${p.day} · ${esc(PLAT[p.platform])}</b><span class="pill ${p.status}">${STATUS[p.status]}</span></div>
      ${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(p.link)}</a>` : esc(p.link)}
      <div class="meta"><span>Đăng ${esc(dmy(p.post_date))}</span>${p.note ? `<span>${esc(p.note)}</span>` : ""}${p.review_note ? `<span style="color:var(--bad)">Quản lý: ${esc(p.review_note)}</span>` : ""}</div>
      <div class="meta"><span>Lượt xem: <b>${p.views_checked_at ? fmt(p.views) : "chưa cập nhật"}</b>${p.views_checked_at ? ` (cập nhật ${esc(dmy(p.views_checked_at.slice(0, 10)))})` : ""}</span></div>
      ${p.status !== "approved" ? `<div><button class="btn sm danger" data-del="${p.id}">Xoá bài</button></div>` : ""}</div>`; }).join("")}</div></section>`;
  },
  bind() {
    bindTwoStep("[data-del]", async b => { await rpc("pg_delete_post", { p_token: token, p_id: +b.dataset.del }); await reload("Đã xoá bài"); });
  }
};
VIEWS.scripts = { html: scriptsView };
VIEWS.account = {
  html() {
    return `<section class="view"><h2>Tài khoản</h2>
    <div class="panel"><dl style="display:grid;grid-template-columns:120px 1fr;gap:8px;margin:0">
      <dt class="muted">Mã nhân viên</dt><dd style="margin:0"><b>${esc(me.ma_nv)}</b></dd><dt class="muted">Họ tên</dt><dd style="margin:0">${esc(me.name)}</dd>
      <dt class="muted">Shop</dt><dd style="margin:0">${esc(me.shop)} <span class="pill ${me.type === "KA" ? "ka" : "ind"}">${esc(me.type)}</span></dd><dt class="muted">Kênh</dt><dd style="margin:0">${esc(me.channel)}</dd></dl>
      <p class="muted small" style="margin:12px 0 0">Thông tin sai? Báo quản lý để sửa trong danh sách đội ngũ.</p></div>
    <div class="panel"><h3 style="margin-bottom:12px">Đổi mật khẩu</h3><form id="pwForm" class="form">
      <label class="f">Mật khẩu hiện tại<input type="password" id="pOld" autocomplete="current-password" required></label>
      <label class="f">Mật khẩu mới<input type="password" id="pNew" autocomplete="new-password" minlength="6" required></label>
      <div class="row"><button class="btn primary" type="submit">Đổi mật khẩu</button><span class="msg" id="pMsg"></span></div></form></div></section>`;
  },
  bind() {
    $("pwForm").onsubmit = async e => { e.preventDefault();
      try { await rpc("pg_change_password", { p_token: token, p_old: $("pOld").value, p_new: $("pNew").value }); $("pOld").value = $("pNew").value = ""; $("pMsg").className = "msg ok"; $("pMsg").textContent = "Đã đổi mật khẩu."; }
      catch (err) { $("pMsg").className = "msg err"; $("pMsg").textContent = errText(err); } };
  }
};

function bindTwoStep(sel, action) {
  document.querySelectorAll(sel).forEach(b => b.onclick = async () => {
    if (b.dataset.armed !== "1") { const t = b.textContent; b.dataset.armed = "1"; b.textContent = "Bấm lần nữa"; setTimeout(() => { if (b.isConnected) { b.dataset.armed = ""; b.textContent = t; } }, 3000); return; }
    b.disabled = true; try { await action(b); } catch (e) { toast(errText(e)); b.disabled = false; }
  });
}

/* ===== QUẢN LÝ ===== */
const pgList = () => adm.employees.filter(e => !e.is_admin);
const livePgs = () => pgList().filter(e => e.active && e.in_sheet);
function adminStats() {
  const by = {}; pgList().forEach(e => by[e.key] = { ap: new Set(), pe: new Set(), views: 0, count: 0, last: null });
  adm.posts.forEach(p => { const s = by[p.ma_nv]; if (!s) return; if (p.status === "rejected") return; s.count++; s.views += +p.views || 0; (p.status === "approved" ? s.ap : s.pe).add(p.day); if (!s.last || p.post_date > s.last) s.last = p.post_date; });
  return by;
}
const empName = () => Object.fromEntries(adm.employees.map(e => [e.key, e]));

/* Gộp theo kênh TikTok: nhiều PG chung 1 kênh tính là 1 kênh; video nộp trùng (cùng link, hoặc nằm trong DUP_POST_IDS) chỉ tính 1 lần.
   DUP_POST_IDS: id bài nộp lại một video đã có (link rút gọn khác nhau nhưng mở ra cùng video), xác minh khi cập nhật lượt xem 21/12/2026. */
const DUP_POST_IDS = new Set([75, 76, 77, 145, 158, 165, 182, 256, 259, 286, 287, 288, 292, 379, 380, 391, 392, 393, 394, 395, 434, 435, 439, 442, 389, 447, 449, 453, 485]);
const normType = t => String(t || "").trim().toUpperCase() === "KA" ? "KA" : "IND";
function channelKey(e) { const m = String(e.tiktok || "").match(/@([\w.]+)/); return m ? "@" + m[1].toLowerCase() : "n:" + String(e.channel || e.shop || e.key).trim().toLowerCase(); }
function channelStats() {
  const ch = {}, of = {};
  livePgs().forEach(e => { const k = channelKey(e); of[e.key] = k; (ch[k] ||= { key: k, name: (e.channel || e.shop || e.name).trim(), shop: (e.shop || "").trim(), type: normType(e.type), tiktok: safeUrl(e.tiktok), pgs: [], views: 0, videos: 0, dup: 0, best: null, seen: new Set() }).pgs.push(e.name); });
  adm.posts.filter(p => p.status !== "rejected").sort((a, b) => a.id - b.id).forEach(p => {
    const c = ch[of[p.ma_nv]]; if (!c) return;
    const v = +p.views || 0, lk = String(p.link || "").split(/[?#\s]/)[0].toLowerCase();
    if (DUP_POST_IDS.has(p.id) || c.seen.has(lk)) { c.dup++; return; }
    c.seen.add(lk); c.videos++; c.views += v; if (!c.best || v > (+c.best.views || 0)) c.best = p;
  });
  return Object.values(ch).sort((a, b) => b.views - a.views || b.videos - a.videos);
}
function viewsCheckedAt() { const d = adm.posts.map(p => p.views_checked_at || "").sort().pop(); return d ? dmy(d.slice(0, 10)) + "/" + d.slice(0, 4) : ""; }
const MEDAL = ["🥇", "🥈", "🥉"];
function hbars(list, max, type) {
  return `<div class="hbars">${list.map((c, i) => `<div class="hbar" title="${esc(c.name)}: ${fmt(c.views)} lượt xem · ${c.videos} video">
    <span class="rank">${pad(i + 1)}</span><span class="hb-name ellip"><b>${esc(c.name)}</b> <span class="muted small">${esc(c.pgs.join(", "))}</span></span>
    <span class="hb-track"><span class="hb-fill ${type === "KA" ? "ka" : "ind"}" style="width:${max ? Math.max(c.views ? 1.5 : 0, c.views / max * 100) : 0}%"></span></span>
    <span class="num hb-val">${fmt(c.views)}</span></div>`).join("") || `<div class="empty">Chưa có kênh.</div>`}</div>`;
}

VIEWS.overview = {
  html() {
    const st = adminStats(), pgs = livePgs(), t = todayISO();
    const chs = channelStats(), totalViews = chs.reduce((a, c) => a + c.views, 0), totalVideos = chs.reduce((a, c) => a + c.videos, 0);
    const valid = adm.posts.filter(p => p.status !== "rejected");
    const todayPg = new Set(valid.filter(p => p.post_date === t).map(p => p.ma_nv));
    const pending = adm.posts.filter(p => p.status === "pending").length;
    const active = pgs.filter(p => st[p.key].count).length, reg = pgs.filter(p => p.registered).length;
    const cd = curDay(), passed = cd == null ? 0 : Math.min(30, Math.max(0, cd));
    let doneTxt = "–", doneSub = settings.start_date ? "lộ trình chưa bắt đầu" : "chưa đặt ngày bắt đầu";
    if (passed && pgs.length) { let done = 0; pgs.forEach(p => st[p.key].ap.forEach(d => { if (d <= passed) done++; })); doneTxt = Math.round(done / (passed * pgs.length) * 100) + "%"; doneSub = `${done}/${passed * pgs.length} lượt ngày đã duyệt`; }
    // IND vs KA
    const grp = ["IND", "KA"].map(k => { const cs = chs.filter(c => c.type === k), list = pgs.filter(p => normType(p.type) === k); const v = cs.reduce((a, c) => a + c.views, 0), n = cs.reduce((a, c) => a + c.videos, 0); return { k, cs, list, v, n, act: list.filter(p => st[p.key].count).length, avg: n ? Math.round(v / n) : 0 }; });
    const share = totalViews ? Math.round(grp[0].v / totalViews * 100) : 0;
    // chart 14 ngày
    const days = [...Array(14)].map((_, i) => addDays(t, i - 13)), counts = days.map(d => valid.filter(p => p.post_date === d).length);
    const max = Math.max(4, ...counts), W = 560, H = 180, pl = 28, pb = 22, pt = 14, bw = (W - pl - 8) / 14, step = Math.ceil(max / 4), top = step * 4;
    let g = ""; for (let i = 0; i <= 4; i++) { const y = pt + (H - pt - pb) * (1 - i / 4); g += `<line x1="${pl}" x2="${W - 4}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-dasharray="${i ? "2 3" : ""}"/><text x="${pl - 6}" y="${y + 3}" text-anchor="end">${step * i}</text>`; }
    counts.forEach((c, i) => { const h = (H - pt - pb) * c / top, x = pl + i * bw + bw * .2, y = H - pb - h, isT = i === 13; g += `<g class="bar-hit"><rect x="${pl + i * bw}" y="${pt}" width="${bw}" height="${H - pt - pb}" fill="transparent"/><rect x="${x}" y="${y}" width="${bw * .6}" height="${h}" rx="4" fill="${isT ? "var(--accent)" : "var(--chart-bar)"}"/><title>${dmy(days[i])}: ${c} bài</title></g>`; if (i % 2 === 1 || isT) g += `<text x="${x + bw * .3}" y="${H - 6}" text-anchor="middle">${dmy(days[i])}</text>`; if (c) g += `<text x="${x + bw * .3}" y="${y - 4}" text-anchor="middle" class="val">${c}</text>`; });
    // nhắc + xếp hạng
    const two = addDays(t, -1);
    const rem = pgs.filter(p => !(st[p.key].last && st[p.key].last >= two)).sort((a, b) => (st[a.key].last || "").localeCompare(st[b.key].last || ""));
    this._rem = rem;
    const ranked = pgs.map(p => ({ p, v: ui.rankKey === "days" ? st[p.key].ap.size : st[p.key].views })).sort((a, b) => b.v - a.v).slice(0, 10);
    this._rank = ranked; const rmax = Math.max(1, ...ranked.map(r => r.v));
    const chk = viewsCheckedAt();
    return `<section class="view">
      <div class="hero">
        <div><span class="eyebrow">Tổng lượt xem toàn đội${chk ? ` · cập nhật ${chk}` : ""}</span><div class="hero-num num">${fmt(totalViews)}</div><span class="muted small">từ ${fmt(totalVideos)} video, không tính video nộp trùng</span></div>
        <div class="split" aria-label="Tỉ lệ lượt xem IND và KA"><div class="split-bar"><span class="ind" style="width:${share}%"></span><span class="ka" style="width:${100 - share}%"></span></div>
          <div class="spread small"><span><i class="dot ind"></i>IND <b class="num">${fmt(grp[0].v)}</b> (${share}%)</span><span><i class="dot ka"></i>KA <b class="num">${fmt(grp[1].v)}</b> (${100 - share}%)</span></div></div>
      </div>
      <div class="tiles">
        <div class="tile"><span class="eyebrow">Video đã nộp</span><b class="num">${fmt(valid.length)}</b><span class="sub">${pending ? `<span class="pill warn">${pending} chờ duyệt</span>` : "không có bài chờ duyệt"}</span></div>
        <div class="tile"><span class="eyebrow">PG đã có bài</span><b class="num">${active}/${pgs.length}</b><span class="sub">${reg}/${pgs.length} đã đăng ký tài khoản</span></div>
        <div class="tile"><span class="eyebrow">Nộp bài hôm nay</span><b class="num">${todayPg.size}/${pgs.length}</b><span class="sub">${dmy(t)} · ${dayChipText()}</span></div>
        <div class="tile"><span class="eyebrow">Hoàn thành lộ trình</span><b class="num">${doneTxt}</b><span class="sub">${doneSub}</span></div>
      </div>
      <div class="grid2">
        <div class="panel"><div class="spread"><h3>Top 3 kênh theo lượt xem</h3><button class="btn sm" data-goto="top">Xem bảng Top kênh →</button></div>
          <div class="mini-top">${grp.map(x => `<div><div class="row" style="gap:6px"><span class="pill ${x.k === "KA" ? "ka" : "ind"}">${x.k}</span><span class="muted small">${x.cs.length} kênh · TB ${fmt(x.avg)} lượt/video</span></div>
            <ol class="mini-list">${x.cs.slice(0, 3).map((c, i) => `<li><span>${MEDAL[i]}</span><span class="grow ellip"><b>${esc(c.name)}</b></span><span class="num"><b>${fmt(c.views)}</b></span></li>`).join("") || `<li class="muted">Chưa có dữ liệu</li>`}</ol></div>`).join("")}</div></div>
        <div class="panel"><div class="spread"><h3>Số bài nộp 14 ngày gần nhất</h3><span class="muted small">không tính bài bị từ chối</span></div><div class="chart" style="margin-top:12px"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Số bài nộp 14 ngày">${g}</svg></div></div>
      </div>
      <div class="grid2">${["IND", "KA"].map(k => remindPanel(k, rem.filter(p => normType(p.type) === k), st)).join("")}</div>
      <div class="panel"><div class="spread"><h3>Bảng xếp hạng PG</h3><div class="row"><div class="seg" id="rankSeg"><button aria-pressed="${ui.rankKey === "days"}" data-k="days">Ngày đã duyệt</button><button aria-pressed="${ui.rankKey === "views"}" data-k="views">Lượt xem</button></div><button class="btn sm" id="copyRank">Sao chép gửi Zalo</button></div></div>
          <div class="list" style="margin-top:8px">${ranked.map((r, i) => `<div><span class="rank">${i < 3 ? MEDAL[i] : pad(i + 1)}</span><span class="grow"><span class="ellip" style="display:block"><b>${esc(r.p.name)}</b> <span class="pill ${normType(r.p.type) === "KA" ? "ka" : "ind"}">${normType(r.p.type)}</span> <span class="muted small">${esc(r.p.shop)}</span></span><span class="meter"><span class="${normType(r.p.type) === "KA" ? "ka" : "ind"}" style="width:${r.v / rmax * 100}%"></span></span></span><span class="num" style="font-weight:600;min-width:64px;text-align:right">${ui.rankKey === "days" ? r.v + "/30" : fmt(r.v)}</span></div>`).join("") || `<div class="empty">Chưa có dữ liệu.</div>`}</div></div>
      <div class="grid2">${submittedPanel()}${zeroPanel()}</div>
      <details class="panel fold"><summary><h3 style="display:inline">Kịch bản hôm nay</h3> <span class="muted small">bấm để xem</span></summary><div style="margin-top:12px">${todayCard()}</div></details>
      </section>`;
  },
  bind() {
    document.querySelectorAll("#rankSeg button").forEach(b => b.onclick = () => { ui.rankKey = b.dataset.k; render(); });
    const site = location.origin + location.pathname;
    document.querySelectorAll("[data-remind]").forEach(b => b.onclick = () => { const k = b.dataset.remind, list = this._rem.filter(p => normType(p.type) === k);
      copyText(`⏰ NHẮC NỘP BÀI KÊNH ${k} — ${dayChipText()}\nCác bạn sau chưa nộp bài 2 ngày gần nhất:\n${list.map((p, i) => `${i + 1}. ${p.name} (${p.shop})`).join("\n")}\n👉 Đăng bài theo kịch bản rồi nộp link tại: ${site}`, `Đã sao chép tin nhắc ${k}`); });
    bindSubmitted(); bindGoto();
    $("copyRank").onclick = () => copyText(`🏆 BẢNG XẾP HẠNG ${ui.rankKey === "days" ? "SỐ NGÀY ĐÃ DUYỆT" : "LƯỢT XEM"} — ${dayChipText()}\n${this._rank.map((r, i) => `${i + 1}. ${r.p.name} (${r.p.shop}): ${ui.rankKey === "days" ? r.v + "/30 ngày" : fmt(r.v) + " lượt xem"}`).join("\n")}\nCố lên cả đội! 💪`, "Đã sao chép bảng xếp hạng");
  }
};
function remindPanel(k, list, st) {
  const cls = k === "KA" ? "ka" : "ind";
  return `<div class="panel"><div class="spread"><h3>Cần nhắc <span class="pill ${cls}">${k}</span> <span class="pill bad">${list.length}</span></h3><button class="btn sm" data-remind="${k}"${list.length ? "" : " disabled"}>Sao chép tin nhắc ${k}</button></div>
    <p class="muted small" style="margin:4px 0 8px">PG kênh ${k} chưa nộp bài trong 2 ngày gần nhất</p>
    <div class="list">${list.length ? list.slice(0, 12).map(p => `<div><span class="grow ellip"><b>${esc(p.name)}</b> <span class="muted">· ${esc(p.shop)}</span></span><span class="pill ${st[p.key].last ? "warn" : "bad"}">${st[p.key].last ? "Lần cuối " + dmy(st[p.key].last) : "Chưa nộp"}</span></div>`).join("") + (list.length > 12 ? `<div class="muted small">và ${list.length - 12} PG khác (có trong tin nhắn sao chép)</div>` : "") : `<div class="empty">Cả kênh ${k} đều đã nộp bài gần đây.</div>`}</div></div>`;
}
function bindGoto() { document.querySelectorAll("[data-goto]").forEach(b => b.onclick = () => { tab = b.dataset.goto; store("pgkv_tab_a", tab); render(); window.scrollTo(0, 0); }); }

/* Top kênh IND / KA theo lượt xem */
VIEWS.top = {
  html() {
    const chs = channelStats(), chk = viewsCheckedAt();
    const dup = chs.reduce((a, c) => a + c.dup, 0);
    const block = k => {
      const cs = chs.filter(c => c.type === k), top = cs.slice(0, 3), max = cs[0]?.views || 0, v = cs.reduce((a, c) => a + c.views, 0);
      const order = top.length === 3 ? [top[1], top[0], top[2]] : top;
      return `<div class="panel top-block ${k === "KA" ? "is-ka" : "is-ind"}">
        <div class="spread"><div><span class="pill ${k === "KA" ? "ka" : "ind"}">${k}</span> <h2 style="display:inline;margin-left:6px">Top 3 kênh ${k}</h2><div class="muted small" style="margin-top:4px">${cs.length} kênh · tổng ${fmt(v)} lượt xem</div></div></div>
        <div class="podium">${order.map(c => { const i = top.indexOf(c), b = c.best, bu = b && safeUrl(b.link); return `<div class="pod p${i + 1}">
          <div class="medal">${MEDAL[i]}</div><div class="pod-name">${esc(c.name)}</div><div class="muted small ellip2">${esc(c.pgs.join(" · "))}</div>
          <div class="pod-num num">${fmt(c.views)}</div><div class="muted small">lượt xem</div>
          <div class="pod-meta small"><span><b class="num">${c.videos}</b> video</span><span>TB <b class="num">${fmt(c.videos ? Math.round(c.views / c.videos) : 0)}</b>/video</span></div>
          <div class="links" style="justify-content:center">${c.tiktok ? `<a href="${esc(c.tiktok)}" target="_blank" rel="noopener">Kênh</a>` : ""}${bu ? `<a href="${esc(bu)}" target="_blank" rel="noopener">Video top ${fmt(b.views)}</a>` : ""}</div>
        </div>`; }).join("") || `<div class="empty">Chưa có dữ liệu.</div>`}</div>
        <h3 style="margin-top:8px">Xếp hạng tất cả kênh ${k}</h3>${hbars(cs, max, k)}</div>`;
    };
    this._chs = chs;
    return `<section class="view">
      <div class="spread"><div><h2>Top kênh theo lượt xem</h2><p class="muted small" style="margin:2px 0 0">Gộp theo kênh TikTok (nhiều PG chung 1 kênh tính là 1 kênh). Video nộp trùng chỉ tính 1 lần${dup ? ` (đã gộp ${dup} bài trùng)` : ""}. Không tính bài bị từ chối.${chk ? ` Lượt xem cập nhật ${chk}.` : ""}</p></div>
        <button class="btn primary" id="copyTop">Sao chép Top 3 gửi Zalo</button></div>
      <div class="top-grid">${block("IND")}${block("KA")}</div></section>`;
  },
  bind() {
    $("copyTop").onclick = () => {
      const part = k => { const cs = this._chs.filter(c => c.type === k).slice(0, 3); return `🏆 TOP 3 KÊNH ${k}\n${cs.map((c, i) => `${MEDAL[i]} ${c.name} – ${fmt(c.views)} lượt xem (${c.videos} video)\n    PG: ${c.pgs.join(", ")}`).join("\n")}`; };
      const chk = viewsCheckedAt();
      copyText(`📊 TOP KÊNH THEO LƯỢT XEM${chk ? ` (cập nhật ${chk})` : ""}\n\n${part("IND")}\n\n${part("KA")}\n\nChúc mừng các kênh dẫn đầu! Cả đội cố lên 💪`, "Đã sao chép Top 3");
    };
  }
};

/* Danh sách PG đã nộp bài trong một ngày, kèm link, để gửi Zalo */
function submittedList(date) {
  const E = empName(), by = {};
  adm.posts.filter(p => p.post_date === date && p.status !== "rejected").forEach(p => (by[p.ma_nv] ||= []).push(p));
  return Object.entries(by).map(([k, ps]) => ({ e: E[k] || { name: k, shop: "" }, ps: ps.sort((a, b) => a.id - b.id) }))
    .sort((a, b) => a.e.name.localeCompare(b.e.name, "vi"));
}
function submittedPanel() {
  const d = ui.subDate || todayISO(), list = submittedList(d), n = list.reduce((a, x) => a + x.ps.length, 0);
  return `<div class="panel"><div class="spread"><h3>PG đã nộp bài <span class="pill ok">${list.length} PG · ${n} bài</span></h3>
    <div class="row"><input type="date" id="subDate" value="${esc(d)}" style="width:auto"><button class="btn sm" id="copySub"${list.length ? "" : " disabled"}>Sao chép danh sách kèm link</button></div></div>
    <div class="list" style="margin-top:8px">${list.length ? list.map((x, i) => `<div><span class="rank">${pad(i + 1)}</span><span class="grow"><b>${esc(x.e.name)}</b> <span class="muted">· ${esc(x.e.shop)}</span>
      <span class="links" style="margin-top:4px">${x.ps.map(p => { const u = safeUrl(p.link); return u ? `<a href="${esc(u)}" target="_blank" rel="noopener">Ngày ${p.day} · ${esc(PLAT[p.platform])}</a>` : ""; }).join("")}</span></span>
      <span class="pill ${x.ps.every(p => p.status === "approved") ? "approved" : "pending"}">${x.ps.length} bài</span></div>`).join("") : `<div class="empty">Chưa có PG nào nộp bài ngày ${esc(dmy(d))}.</div>`}</div></div>`;
}
function zeroList() {
  const has = new Set(adm.posts.filter(p => p.status !== "rejected").map(p => p.ma_nv));
  return livePgs().filter(e => !has.has(e.key)).sort((a, b) => a.name.localeCompare(b.name, "vi"));
}
function zeroPanel() {
  const list = zeroList();
  return `<div class="panel"><div class="spread"><h3>Chưa nộp bài nào <span class="pill bad">${list.length}</span></h3><button class="btn sm" id="copyZero"${list.length ? "" : " disabled"}>Sao chép danh sách</button></div>
    <p class="muted small" style="margin:4px 0 8px">PG có số video đã nộp bằng 0 (tính từ đầu chương trình)</p>
    <div class="list">${list.length ? list.map((e, i) => `<div><span class="rank">${pad(i + 1)}</span><span class="grow ellip"><b>${esc(e.name)}</b> <span class="muted">· ${esc(e.shop)}</span></span>${e.registered ? `<span class="pill bad">0 video</span>` : `<span class="pill warn">Chưa đăng ký</span>`}</div>`).join("") : `<div class="empty">Tất cả PG đều đã nộp ít nhất 1 bài.</div>`}</div></div>`;
}
function bindSubmitted() {
  $("copyZero").onclick = () => {
    const list = zeroList(), site = location.origin + location.pathname;
    copyText(`⚠️ DANH SÁCH CHƯA NỘP VIDEO NÀO (tính đến ${dmy(todayISO())})\n${list.map((e, i) => `${i + 1}. ${e.name}${e.shop ? ` (${e.shop})` : ""}${e.registered ? "" : " – chưa đăng ký tài khoản"}`).join("\n")}\n\n👉 Các bạn đăng video theo kịch bản và nộp link tại: ${site}`, `Đã sao chép ${list.length} PG`);
  };
  $("subDate").onchange = () => { ui.subDate = $("subDate").value || null; render(); };
  $("copySub").onclick = () => {
    const d = ui.subDate || todayISO(), list = submittedList(d), n = list.reduce((a, x) => a + x.ps.length, 0);
    const cd = settings.start_date ? diffDays(settings.start_date, d) + 1 : null;
    const head = `📋 DANH SÁCH NỘP BÀI ${dmy(d)}${cd && cd >= 1 && cd <= 30 ? ` (Ngày ${cd}/30)` : ""}`;
    const body = list.map((x, i) => `${i + 1}. ${x.e.name}${x.e.shop ? ` (${x.e.shop})` : ""}${x.ps.length > 1 ? ` – ${x.ps.length} bài` : ""}\n${x.ps.map(p => `   ${p.link}`).join("\n")}`).join("\n");
    copyText(`${head}\n${body}\n\nTổng: ${list.length} PG · ${n} bài. Cảm ơn các bạn! 💪`, `Đã sao chép ${list.length} PG`);
  };
}

VIEWS.review = {
  html() {
    const E = empName();
    const list = adm.posts.filter(p => (ui.reviewStatus === "all" || p.status === ui.reviewStatus) && (!ui.reviewPg || p.ma_nv === ui.reviewPg));
    const cnt = k => adm.posts.filter(p => p.status === k).length;
    return `<section class="view"><div><h2>Duyệt bài</h2><p class="muted small" style="margin:2px 0 0">Mở link, kiểm tra bài đúng kịch bản và có hashtag <b>${esc(brandTag() || "(chưa đặt)")}</b> + mã ngày, rồi bấm Duyệt hoặc Không đạt.</p></div>
      <div class="filters"><div class="seg" id="stSeg">${[["pending", `Chờ duyệt (${cnt("pending")})`], ["approved", `Đã duyệt (${cnt("approved")})`], ["rejected", `Không đạt (${cnt("rejected")})`], ["all", "Tất cả"]].map(([k, l]) => `<button aria-pressed="${ui.reviewStatus === k}" data-k="${k}">${l}</button>`).join("")}</div>
        <select id="rvPg"><option value="">Tất cả PG</option>${pgList().map(e => `<option value="${esc(e.key)}"${ui.reviewPg === e.key ? " selected" : ""}>${esc(e.name)}</option>`).join("")}</select>
        <button class="btn sm" id="csvBtn">Tải CSV</button></div>
      <div class="tablebox"><table><thead><tr><th>Ngày đăng</th><th>PG</th><th>Ngày LT</th><th>Nền tảng</th><th>Link</th><th class="num">Xem</th><th>Ghi chú PG</th><th>Có hashtag</th><th>Nhận xét</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${list.length ? list.slice(0, 400).map(p => { const u = safeUrl(p.link), e = E[p.ma_nv]; return `<tr>
        <td class="num" style="white-space:nowrap">${esc(dmy(p.post_date))}</td><td class="name">${esc(e?.name || p.ma_nv)}<div class="muted small" style="font-weight:400">${esc(e?.shop || "")}</div></td><td class="num">${p.day}</td><td>${esc(PLAT[p.platform])}</td>
        <td>${u ? `<div class="links"><a href="${esc(u)}" target="_blank" rel="noopener">Mở bài</a></div>` : ""}</td><td class="num" style="white-space:nowrap"><input type="number" min="0" value="${+p.views || 0}" data-vw="${p.id}" style="width:84px;font-size:13px;padding:5px 6px" aria-label="Lượt xem"><div class="muted small">${p.views_checked_at ? "cập nhật " + esc(dmy(p.views_checked_at.slice(0, 10))) : "chưa cập nhật"}</div></td><td class="small" style="max-width:180px">${esc(p.note)}</td>
        <td><input type="checkbox" data-hh="${p.id}"${p.has_hashtag ? " checked" : ""} style="width:18px;height:18px" aria-label="Có hashtag"></td>
        <td><input data-rn="${p.id}" value="${esc(p.review_note)}" placeholder="Lý do nếu không đạt" style="min-width:160px;font-size:13px;padding:5px 8px"></td>
        <td><span class="pill ${p.status}">${STATUS[p.status]}</span></td>
        <td style="white-space:nowrap"><button class="btn sm" data-rv="${p.id}" data-st="approved">Duyệt</button> <button class="btn sm danger" data-rv="${p.id}" data-st="rejected">Không đạt</button> <button class="btn sm" data-adel="${p.id}">Xoá</button></td></tr>`; }).join("") : `<tr><td colspan="11" class="empty">Không có bài nào ở mục này.</td></tr>`}
      </tbody></table></div></section>`;
  },
  bind() {
    document.querySelectorAll("#stSeg button").forEach(b => b.onclick = () => { ui.reviewStatus = b.dataset.k; render(); });
    $("rvPg").onchange = () => { ui.reviewPg = $("rvPg").value; render(); };
    document.querySelectorAll("[data-rv]").forEach(b => b.onclick = async () => {
      const id = b.dataset.rv; b.disabled = true;
      try { await rpc("adm_review", { p_token: token, p_id: +id, p_status: b.dataset.st, p_has_hashtag: document.querySelector(`[data-hh="${id}"]`).checked, p_note: document.querySelector(`[data-rn="${id}"]`).value.trim() }); await reload(b.dataset.st === "approved" ? "Đã duyệt" : "Đã đánh dấu không đạt"); }
      catch (e) { toast(errText(e)); b.disabled = false; }
    });
    document.querySelectorAll("[data-vw]").forEach(inp => inp.onchange = async () => {
      try { await rpc("adm_set_views", { p_token: token, p_id: +inp.dataset.vw, p_views: Math.max(0, +inp.value || 0) }); await reload("Đã lưu lượt xem"); }
      catch (e) { toast(errText(e)); }
    });
    bindTwoStep("[data-adel]", async b => { await rpc("adm_delete_post", { p_token: token, p_id: +b.dataset.adel }); await reload("Đã xoá bài"); });
    $("csvBtn").onclick = () => {
      const E = empName(), q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const rows = [["Ngày đăng", "Mã NV", "PG", "Shop", "Kênh", "Ngày LT", "Nền tảng", "Link", "Lượt xem", "Ghi chú", "Có hashtag", "Trạng thái", "Nhận xét"]]
        .concat(adm.posts.map(p => { const e = E[p.ma_nv] || {}; return [p.post_date, e.ma_nv, e.name, e.shop, e.type, p.day, PLAT[p.platform], p.link, p.views, p.note, p.has_hashtag ? "Có" : p.has_hashtag === false ? "Không" : "", STATUS[p.status], p.review_note]; }));
      const blob = new Blob(["\ufeff" + rows.map(r => r.map(q).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `bai-dang-pg-${todayISO()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }
};

VIEWS.team = {
  html() {
    const st = adminStats(), cd = curDay(), q = ui.teamQ.toLowerCase();
    const list = pgList().filter(p => (ui.teamFilter === "all" || p.type === ui.teamFilter) && (!q || `${p.name} ${p.shop} ${p.channel} ${p.ma_nv}`.toLowerCase().includes(q)));
    return `<section class="view">
      <div><h2>Đội ngũ PG</h2><p class="muted small" style="margin:2px 0 0">Dải 30 ô: xanh = đã duyệt, vàng = chờ duyệt, đỏ = ngày đã qua mà chưa nộp.</p></div>
      <div class="filters"><input id="tQ" type="search" placeholder="Tìm tên, mã NV, shop…" value="${esc(ui.teamQ)}"><div class="seg" id="tSeg">${["all", "IND", "KA"].map(k => `<button aria-pressed="${ui.teamFilter === k}" data-k="${k}">${k === "all" ? "Tất cả" : k}</button>`).join("")}</div></div>
      <div class="tablebox"><table><thead><tr><th>Mã NV</th><th>PG</th><th>Shop / Kênh</th><th>Loại</th><th>Tài khoản</th><th>MXH</th><th>Tiến độ 30 ngày</th><th class="num">Video đã nộp</th><th class="num">Ngày đã duyệt</th><th class="num">Lượt xem</th><th>Ghi chú</th><th></th></tr></thead><tbody>
      ${list.length ? list.map(p => { const s = st[p.key]; let strip = ""; for (let d = 1; d <= 30; d++) strip += `<i class="${s.ap.has(d) ? "done" : s.pe.has(d) ? "pend" : cd != null && d < cd ? "miss" : ""}${cd === d ? " today" : ""}" title="Ngày ${d}"></i>`; const tt = safeUrl(p.tiktok), fb = safeUrl(p.facebook);
        return `<tr><td class="num" style="font-family:var(--f-mono);font-size:12px">${esc(p.ma_nv)}</td><td class="name">${esc(p.name)}</td><td><div>${esc(p.shop)}</div><div class="muted small">${esc(p.channel)}</div></td><td><span class="pill ${p.type === "KA" ? "ka" : "ind"}">${esc(p.type)}</span></td>
        <td>${!p.in_sheet ? `<span class="pill off">Không còn trong Sheet</span>` : !p.active ? `<span class="pill off">Đã khoá</span>` : p.registered ? `<span class="pill ok">Đã đăng ký</span>` : `<span class="pill warn">Chưa đăng ký</span>`}</td>
        <td><div class="links">${tt ? `<a href="${esc(tt)}" target="_blank" rel="noopener">TikTok</a>` : ""}${fb ? `<a href="${esc(fb)}" target="_blank" rel="noopener">Fanpage</a>` : ""}</div></td>
        <td><div class="strip">${strip}</div></td><td class="num">${s.count}</td><td class="num">${s.ap.size}</td><td class="num">${fmt(s.views)}</td><td class="small" style="max-width:180px">${esc(p.note)}</td>
        <td style="white-space:nowrap">${p.registered ? `<button class="btn sm" data-reset="${esc(p.key)}">Đặt lại MK</button> ` : ""}<button class="btn sm${p.active ? " danger" : ""}" data-act="${esc(p.key)}" data-on="${p.active ? "0" : "1"}">${p.active ? "Khoá" : "Mở khoá"}</button></td></tr>`; }).join("") : `<tr><td colspan="12" class="empty">${pgList().length ? "Không tìm thấy PG phù hợp." : "Chưa có PG nào. Bấm “Đồng bộ ngay” ở khung bên dưới để lấy danh sách từ Google Sheet."}</td></tr>`}
      </tbody></table></div>
      <div class="panel"><div class="spread"><h3>Danh sách lấy từ Google Sheet</h3><button class="btn primary" id="syncBtn">Đồng bộ ngay</button></div>
        <p class="muted small" style="margin:6px 0 0">Thêm, sửa, xoá PG trực tiếp trên Google Sheet. Web tự cập nhật mỗi khi quản lý mở trang, và khi PG mới đăng ký. Người bị xoá khỏi Sheet sẽ không đăng nhập được.</p>
        <div class="row small" style="margin-top:10px;gap:16px">${sheetLink()}<span class="muted">Lần đồng bộ gần nhất: <b>${esc(syncText())}</b></span></div><p class="msg" id="syncMsg"></p></div>
    </section>`;
  },
  bind() {
    $("tQ").oninput = () => { ui.teamQ = $("tQ").value; const pos = $("tQ").selectionStart; render(); $("tQ").focus(); $("tQ").setSelectionRange(pos, pos); };
    document.querySelectorAll("#tSeg button").forEach(b => b.onclick = () => { ui.teamFilter = b.dataset.k; render(); });
    bindTwoStep("[data-reset]", async b => { await rpc("adm_reset_password", { p_token: token, p_ma: b.dataset.reset }); await reload("Đã đặt lại. PG vào web bấm “Đăng ký” để tạo mật khẩu mới."); });
    document.querySelectorAll("[data-act]").forEach(b => b.onclick = async () => { b.disabled = true; try { await rpc("adm_set_active", { p_token: token, p_ma: b.dataset.act, p_active: b.dataset.on === "1" }); await reload(b.dataset.on === "1" ? "Đã mở khoá" : "Đã khoá tài khoản"); } catch (e) { toast(errText(e)); b.disabled = false; } });
    $("syncBtn").onclick = async () => {
      $("syncBtn").disabled = true; $("syncMsg").className = "msg"; $("syncMsg").textContent = "Đang đọc Google Sheet…";
      try { const r = await rpc("adm_sync", { p_token: token, p_force: true });
        if (r.error) { $("syncMsg").className = "msg err"; $("syncMsg").textContent = SYNC_ERR[r.error] || r.error; $("syncBtn").disabled = false; }
        else await reload(`Đã đồng bộ ${r.count} PG từ Google Sheet`);
      } catch (e) { $("syncMsg").className = "msg err"; $("syncMsg").textContent = errText(e); $("syncBtn").disabled = false; }
    };
  }
};

function sheetUrl() { return settings.sheet_id ? `https://docs.google.com/spreadsheets/d/${settings.sheet_id}/edit` : ""; }
function sheetLink() { const u = sheetUrl(); return u ? `<span class="links"><a href="${esc(u)}" target="_blank" rel="noopener">Mở Google Sheet</a></span>` : `<span class="pill warn">Chưa đặt link Sheet</span>`; }
function syncText() {
  if (!settings.last_sync) return "chưa đồng bộ";
  const d = new Date(settings.last_sync), r = settings.last_sync_result || "";
  const when = d.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
  return r.startsWith("OK:") ? `${when} · ${r.slice(3)} PG` : `${when} · lỗi: ${SYNC_ERR[r] || r}`;
}

VIEWS.settings = {
  html() {
    return `<section class="view"><h2>Cài đặt chương trình</h2>
      <div class="panel"><form id="setForm" class="form">
        <label class="f">Ngày bắt đầu lộ trình<input type="date" id="stDate" value="${esc(settings.start_date || "")}"><span class="hint">Ngày 1 của kịch bản. Hôm nay đang là: ${esc(dayChipText())}</span></label>
        <label class="f full">Link Google Sheet danh sách PG<input id="stSheet" value="${esc(sheetUrl())}" placeholder="https://docs.google.com/spreadsheets/d/…"><span class="hint">Sheet phải chia sẻ “Bất kỳ ai có đường liên kết đều xem được”. Dòng đầu cần có cột MÃ NHÂN VIÊN và PG.</span></label>
        <label class="f">Hashtag độc quyền<input id="stTag" value="${esc(settings.hashtag || "")}" placeholder="#TenHashtag"><span class="hint">Mỗi bài sẽ kèm hashtag này và mã ngày, ví dụ ${esc((brandTag() || "#TenHashtag") + " #N05")}</span></label>
        <div class="full row"><button class="btn primary" type="submit">Lưu cài đặt</button><span class="msg" id="stMsg"></span></div></form></div>
      <div class="panel"><h3>Link gửi PG</h3><p class="muted small" style="margin:4px 0 10px">PG mở link này trên điện thoại, bấm “Đăng ký bằng mã nhân viên” ở lần đầu.</p>
        <div class="row"><input readonly value="${esc(location.origin + location.pathname)}" id="siteUrl" style="max-width:420px"><button class="btn" id="copyUrl">Sao chép</button></div></div></section>`;
  },
  bind() {
    $("setForm").onsubmit = async e => { e.preventDefault();
      const tag = splitTags($("stTag").value);
      try { await rpc("adm_settings", { p_token: token, p_start: $("stDate").value || null, p_hashtag: tag, p_sheet_id: $("stSheet").value.trim() }); await reload("Đã lưu cài đặt"); }
      catch (err) { $("stMsg").className = "msg err"; $("stMsg").textContent = errText(err); } };
    $("copyUrl").onclick = () => copyText($("siteUrl").value, "Đã sao chép link");
  }
};

/* ===== Khởi động ===== */
(async () => {
  token = load(TOKEN_KEY);
  if (!configured()) { showAuth("login"); return; }
  if (!token) { showAuth("login"); return; }
  try { await enter(); } catch (e) { if (e.message !== "SESSION_EXPIRED") { showAuth("login"); $("lMsg").textContent = errText(e); } }
})();
