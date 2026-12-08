import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc, deleteDoc, collection, query, where, documentId, onSnapshot } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const fapp = initializeApp(firebaseConfig);
const auth = getAuth(fapp);
const db = initializeFirestore(fapp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

/* ---------- 유틸 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const h = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const firstOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const endOfMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0);
const uid = () => Math.random().toString(36).slice(2, 9);
const won = (n) => Number(n || 0).toLocaleString("ko-KR") + "원";
const isWide = () => matchMedia("(min-width:900px)").matches;
const DOW = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const QNAME = { g: "좋음", y: "보통", r: "나쁨", k: "아픔" };
const TNAME = ["미완", "완료", "미룸"];
const TMARK = ["", "✓", "→"];
const DEF_CATS = ["식비", "카페", "교통", "생활", "쇼핑", "구독", "문화", "의료", "친목", "기타", "용돈"];
const PAYS = ["카드", "현금", "이체"];
const PALS = { pen: ["#2b2a27", "#3f6fb0", "#c4524a", "#4f8f60"], fine: ["#2b2a27", "#3f6fb0", "#c4524a", "#4f8f60"], hl: ["#f1dc7e", "#f2bccf", "#bddba9", "#aecde6"] };
const HLAB = [6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; // 06시~24시
const deepMerge = (a, b) => {
  for (const k in b) {
    if (b[k] && typeof b[k] === "object" && !Array.isArray(b[k])) a[k] = deepMerge(a[k] && typeof a[k] === "object" ? a[k] : {}, b[k]);
    else a[k] = b[k];
  }
  return a;
};

/* ---------- 상태 ---------- */
const S = {
  ready: false, user: null, tab: "plan", view: isWide() ? "week" : "day",
  date: new Date(), month: firstOfMonth(new Date()),
  days: {}, ink: {}, weeks: {}, money: [], habits: [], cats: DEF_CATS, review: {}, year: new Date().getFullYear(),
  inkMode: "pen", tool: "pen", col: { pen: "#2b2a27", fine: "#2b2a27", hl: "#f1dc7e" }, lastInk: null, drawing: false, need: false,
};
const ref = (...p) => doc(db, "users", S.user.uid, ...p);

/* ---------- 저장 (잠깐 모았다가 한 번에) ---------- */
const pend = {}, tm = {};
function flush(k) {
  const v = pend[k]; if (!v) return;
  delete pend[k]; clearTimeout(tm[k]);
  const path = k.split("/");
  const p = path[0] === "ink"
    ? setDoc(ref("ink", path[1]), { strokes: JSON.stringify(S.ink[path[1]] || []), updated: Date.now() })
    : setDoc(ref(...path), v, { merge: true });
  p.catch((e) => console.error("save", k, e));
}
const flushAll = () => Object.keys(pend).forEach(flush);
function save(path, store, key, patch, delay = 500) {
  deepMerge(store[key] || (store[key] = {}), patch);
  const k = path.join("/");
  pend[k] = deepMerge(typeof pend[k] === "object" ? pend[k] : {}, patch);
  clearTimeout(tm[k]); tm[k] = setTimeout(() => flush(k), delay);
}
function saveInk(date, delay = 700) {
  const k = "ink/" + date; pend[k] = true;
  clearTimeout(tm[k]); tm[k] = setTimeout(() => flush(k), delay);
}
addEventListener("pagehide", flushAll);
document.addEventListener("visibilitychange", () => { if (document.hidden) flushAll(); });

/* ---------- 실시간 구독 ---------- */
const subs = {};
function watch(key, q, fn) { subs[key]?.(); subs[key] = onSnapshot(q, fn, (e) => console.error("watch", key, e)); }
const unwatchAll = () => { Object.keys(subs).forEach((k) => { subs[k]?.(); delete subs[k]; }); };
let rtimer;
const isEditing = () => { const a = document.activeElement; return a && a.closest && a.closest("#main") && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };
function softRender() {
  clearTimeout(rtimer);
  rtimer = setTimeout(() => { if (S.drawing || isEditing()) { S.need = true; return; } render(); }, 60);
}
document.addEventListener("focusout", () => setTimeout(() => { if (S.need && !isEditing() && !S.drawing) { S.need = false; render(); } }, 250));
const soft = (snap) => { if (!snap.metadata.hasPendingWrites) softRender(); };

function watchDocs(key, col, a, b, store, isInk) {
  const q = query(collection(db, "users", S.user.uid, col), where(documentId(), ">=", a), where(documentId(), "<=", b));
  watch(key, q, (snap) => {
    snap.docChanges().forEach((ch) => {
      const id = ch.doc.id;
      if (pend[col + "/" + id]) return;
      if (ch.type === "removed") { delete store[id]; return; }
      const d = ch.doc.data();
      if (isInk) { try { store[id] = JSON.parse(d.strokes || "[]"); } catch { store[id] = []; } } else store[id] = d;
    });
    soft(snap);
  });
}
function startWatch() {
  const u = S.user.uid;
  watch("habits", doc(db, "users", u, "meta", "habits"), (s) => { S.habits = s.data()?.list || []; soft(s); });
  watch("cats", doc(db, "users", u, "meta", "mcats"), (s) => { S.cats = s.data()?.list || DEF_CATS; soft(s); });
  rewatch();
}
function rewatch() {
  if (!S.user) return;
  const wk = monday(S.date);
  let a = ymd(wk), b = ymd(addDays(wk, 6));
  if (S.tab === "habit") { a = ymd(S.month); b = ymd(endOfMonth(S.month)); }
  watchDocs("days", "days", a, b, S.days, false);
  if (S.tab === "plan") watchDocs("ink", "ink", a, b, S.ink, true); else { subs.ink?.(); delete subs.ink; }
  const wkey = ymd(wk);
  watch("week", ref("weeks", wkey), (s) => { if (!pend["weeks/" + wkey]) S.weeks[wkey] = s.data() || {}; soft(s); });
  if (S.tab === "money") {
    const ym = `${S.month.getFullYear()}-${pad(S.month.getMonth() + 1)}`;
    const q = query(collection(db, "users", S.user.uid, "money"), where("date", ">=", ym + "-01"), where("date", "<=", ym + "-31"));
    watch("money", q, (snap) => { S.money = snap.docs.map((d) => ({ id: d.id, ...d.data() })); soft(snap); });
  } else { subs.money?.(); delete subs.money; }
  if (S.tab === "review") { const y = String(S.year); watch("review", ref("review", y), (s) => { if (!pend["review/" + y]) S.review[y] = s.data() || {}; soft(s); }); } else { subs.review?.(); delete subs.review; }
}

/* ---------- 화면 조각 ---------- */
function loginHTML(err) {
  if (!S.ready) return `<div class="login"><p>불러오는 중…</p></div>`;
  return `<div class="login"><h1>Diary Book</h1><p>구글 계정으로 로그인하면<br>폰과 탭의 기록이 같이 보여요.</p><button class="go" id="login">Google로 로그인</button><div class="err" id="err">${esc(err || "")}</div></div>`;
}
function headerHTML() {
  const t = (k, n) => `<button data-tab="${k}" class="${S.tab === k ? "on" : ""}">${n}</button>`;
  return `<header class="top"><div class="brand"><span class="dot ${navigator.onLine ? "" : "off"}" title="${navigator.onLine ? "연결됨" : "오프라인 — 연결되면 자동으로 맞춰져요"}"></span>Diary Book</div><nav class="tabs">${t("plan", "플래너")}${t("habit", "해빗")}${t("money", "가계부")}${t("review", "리뷰")}</nav><button class="ghost" data-act="logout">로그아웃</button></header>`;
}
const getTodos = (scope, key) => (scope === "day" ? S.days[key]?.todos : S.weeks[key]?.todos) || [];
function setTodos(scope, key, arr) {
  if (scope === "day") save(["days", key], S.days, key, { todos: arr });
  else save(["weeks", key], S.weeks, key, { todos: arr });
}
function todoInner(scope, key) {
  const items = getTodos(scope, key);
  return `<div class="todos" data-scope="${scope}" data-key="${key}">${items.map((t) => `<div class="td s${t.s}" data-id="${t.id}"><button class="cb" data-act="tcycle" aria-label="${TNAME[t.s]} (누르면 바뀌어요)" title="${TNAME[t.s]}">${TMARK[t.s]}</button><input class="tin" data-in="ttext" value="${esc(t.t)}" aria-label="할 일"><button class="x" data-act="tdel" aria-label="삭제">×</button></div>`).join("")}<input class="tadd" data-in="tadd" placeholder="+ 추가"></div>`;
}
function habitsInner(D) {
  if (!S.habits.length) return `<button class="mini" data-act="habits">+ 습관 추가</button>`;
  return S.habits.map((x) => x.type === "color"
    ? `<div class="hbc"><span class="nm2">${esc(x.name)}</span><span class="qs3">${["r", "y", "g", "k"].map((k) => `<button class="qb sm ${k}${D.habits?.[x.id] === k ? " on" : ""}" data-hq="${k}" data-habit="${x.id}" aria-label="${esc(x.name)} ${QNAME[k]}" title="${QNAME[k]}"></button>`).join("")}</span></div>`
    : `<button class="hb ${D.habits?.[x.id] ? "on" : ""}" data-habit="${x.id}"><i></i>${esc(x.name)}</button>`).join("");
}
function dayCard(date, full) {
  const d = parse(date), D = S.days[date] || {}, sl = D.sleep || {};
  const today = date === ymd(new Date());
  return `<section class="day${full ? " full" : ""}${today ? " today" : ""}" data-date="${date}">
<button class="dh" data-act="${full ? "noop" : "openday"}">${DOW[(d.getDay() + 6) % 7]} ${d.getDate()}</button>
<div class="box sleep"><div class="bt">수면</div><div class="row"><label>취침<input type="time" data-sf="sleep.bed" value="${esc(sl.bed || "")}"></label><label>기상<input type="time" data-sf="sleep.wake" value="${esc(sl.wake || "")}"></label></div><div class="qs">${["r", "y", "g"].map((k) => `<button class="qb ${k}${sl.q === k ? " on" : ""}" data-q="${k}" aria-label="수면의 질 ${QNAME[k]}" title="${QNAME[k]}"></button>`).join("")}</div></div>
<div class="box"><div class="bt">해빗<button class="mini" data-act="habits">관리</button></div>${habitsInner(D)}</div>
<div class="box"><div class="bt">to do<span class="lg">□ 미완 · ✓ 완료 · → 미룸</span></div>${todoInner("day", date)}</div>
<div class="tt${S.tool === "text" ? " typing" : ""}"><div class="hrs">${HLAB.map((n) => `<span>${n}</span>`).join("")}</div><canvas class="hl" data-hl="${date}"></canvas><canvas data-ink="${date}"></canvas>${(D.tt || []).map((x) => `<textarea class="tx" data-tx="${x.id}" rows="1" style="left:${((x.x / LW) * 100).toFixed(2)}%;top:${((x.y / LH) * 100).toFixed(2)}%;width:${(98 - (x.x / LW) * 100).toFixed(2)}%" aria-label="타임테이블 글자">${esc(x.t)}</textarea>`).join("")}</div>
<div class="box retro"><div class="bt">하루 회고</div><textarea data-sf="retro" placeholder="오늘 하루는 어땠나요?">${esc(D.retro || "")}</textarea></div>
</section>`;
}
function miniCal() {
  const y = S.date.getFullYear(), m = S.date.getMonth();
  const first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, n = endOfMonth(first).getDate();
  const wk = ymd(monday(S.date)), td = ymd(new Date());
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let i = 1; i <= n; i++) cells.push(new Date(y, m, i));
  while (cells.length % 7) cells.push(null);
  let rows = "";
  for (let r = 0; r < cells.length; r += 7) {
    const wr = cells.slice(r, r + 7);
    const cur = wr.some((c) => c && ymd(monday(c)) === wk);
    rows += `<tr class="${cur ? "cur" : ""}">${wr.map((c) => c ? `<td class="${ymd(c) === td ? "td" : ""}"><button data-cal="${ymd(c)}">${c.getDate()}</button></td>` : "<td></td>").join("")}</tr>`;
  }
  return `<div class="cal"><div class="hd"><b>${m + 1}</b><span>${MONTHS[m]} <em>${y}</em></span><span class="arrows"><button data-act="calprev" aria-label="이전 달">‹</button><button data-act="calnext" aria-label="다음 달">›</button></span></div><table><thead><tr>${["M", "T", "W", "T", "F", "S", "S"].map((x) => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
function planNav(wide) {
  const wk = monday(S.date);
  const f = (d) => `${d.getMonth() + 1}.${d.getDate()}`;
  const label = S.view === "week" ? `${f(wk)} – ${f(addDays(wk, 6))}` : `${S.date.getFullYear()}.${f(S.date)}`;
  const m = (k, n) => `<button data-mode="${k}" class="${S.inkMode === k ? "on" : ""}">${n}</button>`;
  const t = (k, n) => `<button data-tool="${k}" class="${S.tool === k ? "on" : ""}">${n}</button>`;
  return `<div class="nav"><button data-act="prev" aria-label="이전">‹</button><span class="ttl">${label}</span><button data-act="next" aria-label="다음">›</button><button data-act="today">오늘</button><input type="date" data-in="jump" value="${ymd(S.date)}" aria-label="날짜 이동">${wide ? `<button data-act="view">${S.view === "week" ? "하루씩 보기" : "한 주 보기"}</button>` : ""}<span class="sp"></span><div class="inkbar">필기 ${m("pen", "S펜만")}${m("all", "손가락도")}<i></i>${t("pen", "펜")}${t("fine", "가는펜")}${t("hl", "형광펜")}${t("eraser", "지우개")}${t("text", "글자")}${PALS[S.tool] ? `<i></i>${PALS[S.tool].map((c) => `<button class="sw${S.col[S.tool] === c ? " on" : ""}" data-col="${c}" style="background:${c}" aria-label="색 ${c}"></button>`).join("")}` : ""}<i></i><button data-act="undo">되돌리기</button><button data-act="clearink">이 날 지우기</button><span id="pdbg" class="muted" aria-hidden="true"></span></div></div>`;
}
function planHTML() {
  const wide = isWide();
  if (!wide) S.view = "day";
  const wk = monday(S.date), wkey = ymd(wk);
  const side = wide ? `<aside class="side">${miniCal()}<div class="box"><div class="bt">이번 주 to do</div>${todoInner("week", wkey)}</div></aside>` : "";
  const main = S.view === "week"
    ? `<div class="week">${[0, 1, 2, 3, 4, 5, 6].map((i) => dayCard(ymd(addDays(wk, i)), false)).join("")}</div>`
    : `<div class="dayview">${wide ? "" : `<details class="box weekbox"><summary>이번 주 to do</summary>${todoInner("week", wkey)}</details>`}${dayCard(ymd(S.date), true)}</div>`;
  return `<div class="planwrap${wide ? " wide" : ""}">${side}<div class="planmain">${planNav(wide)}${main}</div></div>`;
}
function habitHTML() {
  const m = S.month, n = endOfMonth(m).getDate();
  const days = [...Array(n)].map((_, i) => new Date(m.getFullYear(), m.getMonth(), i + 1));
  const head = days.map((d) => `<th class="${d.getDay() === 6 ? "sat" : d.getDay() === 0 ? "sun" : ""}">${d.getDate()}</th>`).join("");
  const rows = S.habits.map((x) => {
    let c = 0;
    const col = x.type === "color";
    const tds = days.map((d) => { const k = ymd(d), v = S.days[k]?.habits?.[x.id], on = !!v; if (on) c++; return `<td><button class="hc ${col ? (v ? "c" + v : "") : on ? "on" : ""}" data-hd="${k}" data-habit="${x.id}" aria-label="${esc(x.name)} ${d.getDate()}일"></button></td>`; }).join("");
    return `<tr><td class="nm">${esc(x.name)}</td>${tds}<td class="pc">${col ? `기록 ${c}/${n}` : `${c}/${n} · ${Math.round((c / n) * 100)}%`}</td></tr>`;
  }).join("");
  return `<div class="nav"><button data-act="hprev" aria-label="이전 달">‹</button><span class="ttl">${m.getFullYear()}.${m.getMonth() + 1}</span><button data-act="hnext" aria-label="다음 달">›</button><span class="sp"></span><button data-act="habits">습관 관리</button></div>${S.habits.length ? `<div class="hgrid"><table><thead><tr><th class="nm">습관</th>${head}<th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="muted">아직 습관이 없어요. 위의 습관 관리에서 추가해 보세요.</p>`}`;
}
function moneyHTML() {
  const ym = `${S.month.getFullYear()}-${pad(S.month.getMonth() + 1)}`;
  const L = S.money.filter((x) => x.date?.startsWith(ym));
  const sum = (a) => a.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const inc = sum(L.filter((x) => x.type === "수입")), exp = sum(L.filter((x) => x.type === "지출"));
  const cm = {}, pm = {};
  L.filter((x) => x.type === "지출").forEach((x) => { const c = x.cat || "미분류"; cm[c] = (cm[c] || 0) + x.amount; if (x.pay) pm[x.pay] = (pm[x.pay] || 0) + x.amount; });
  const cats = Object.entries(cm).sort((a, b) => b[1] - a[1]), mx = Math.max(1, ...cats.map((c) => c[1]));
  const sorted = [...L].sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0));
  let last = "", list = "";
  for (const x of sorted) {
    if (x.date !== last) { last = x.date; const d = parse(x.date); list += `<div class="mday">${d.getMonth() + 1}.${d.getDate()} ${DOW[(d.getDay() + 6) % 7]}</div>`; }
    list += `<button class="mit" data-mid="${x.id}"><span class="mt">${esc(x.title || "(내용 없음)")}</span><span class="mc">${esc([x.cat, x.pay].filter(Boolean).join(" · "))}</span><span class="ma ${x.type === "수입" ? "pos" : ""}">${x.type === "수입" ? "+" : "−"}${won(x.amount)}</span></button>`;
  }
  const bars = cats.map(([c, v]) => {
    const its = L.filter((x) => x.type === "지출" && (x.cat || "미분류") === c).sort((a, b) => b.date.localeCompare(a.date));
    return `<div class="mcg"><button class="nbar" data-mcat aria-expanded="false"><span class="nbl">${esc(c)}</span><span class="nbt"><i style="width:${(v / mx) * 100}%"></i></span><span class="nbn">${won(v)}</span></button><div class="mclist" hidden><div class="mcn">${its.length}건</div>${its.map((x) => { const d = parse(x.date); return `<button class="mit" data-mid="${x.id}"><span class="mt">${d.getMonth() + 1}.${d.getDate()} ${esc(x.title || "(내용 없음)")}</span><span class="mc">${esc(x.pay || "")}</span><span class="ma">−${won(x.amount)}</span></button>`; }).join("")}</div></div>`;
  }).join("") || `<span class="muted">지출이 없어요.</span>`;
  const pays = Object.entries(pm).sort((a, b) => b[1] - a[1]).map(([p, v]) => `<div class="nbar" style="cursor:default"><span class="nbl">${esc(p)}</span><span class="nbt"><i style="width:${(v / Math.max(1, ...Object.values(pm))) * 100}%"></i></span><span class="nbn">${won(v)}</span></div>`).join("");
  return `<div class="nav"><button data-act="mprev" aria-label="이전 달">‹</button><span class="ttl">${S.month.getFullYear()}.${S.month.getMonth() + 1}</span><button data-act="mnext" aria-label="다음 달">›</button><span class="sp"></span><button data-act="mcats">카테고리</button><button class="on" data-act="addmoney">+ 내역</button></div>
<div class="mwrap${isWide() ? " wide" : ""}"><div><div class="sum3"><div><small>수입</small><b class="pos">${won(inc)}</b></div><div><small>지출</small><b>${won(exp)}</b></div><div><small>합계</small><b>${won(inc - exp)}</b></div></div>${list || `<p class="muted">이번 달 내역이 없어요. 오른쪽 위 + 내역으로 추가해 보세요.</p>`}</div>
<aside class="mright"><h3>월별 정리</h3>${bars}${pays ? `<h3 style="margin-top:14px">결제수단</h3>${pays}` : ""}</aside></div>`;
}
function reviewHTML() {
  const y = S.year, D = S.review[String(y)] || {}, now = new Date();
  const cards = [...Array(12)].map((_, i) => {
    const n = i + 1, cur = now.getFullYear() === y && now.getMonth() === i;
    return `<section class="box rv"><div class="bt${cur ? " cur" : ""}">${n}월</div><textarea data-rv="${n}" placeholder="좋아한 노래·콘텐츠, 이달의 이벤트…" aria-label="${n}월 기록">${esc(D["m" + n] || "")}</textarea></section>`;
  }).join("");
  return `<div class="nav"><button data-act="yprev" aria-label="이전 해">‹</button><span class="ttl">${y}</span><button data-act="ynext" aria-label="다음 해">›</button></div><div class="rvgrid">${cards}</div>`;
}
function render() {
  const app = $("#app");
  if (!S.user) { app.innerHTML = loginHTML(); return; }
  const sx = scrollX, sy = scrollY;
  app.innerHTML = headerHTML() + `<main id="main">${S.tab === "plan" ? planHTML() : S.tab === "habit" ? habitHTML() : S.tab === "review" ? reviewHTML() : moneyHTML()}</main>`;
  if (S.tab === "plan") mountInk();
  scrollTo(sx, sy);
}

/* ---------- 손글씨 ---------- */
const LW = 300, LH = 612, INKC = "#2b2a27";
const r1 = (n) => Math.round(n * 10) / 10;
const isBarrel = (e) => e.pointerType === "pen" && ((e.buttons & ~1) !== 0 || e.button === 2 || e.button === 5);
const dbg = (e) => { const el = document.getElementById("pdbg"); if (el) el.textContent = `${e.pointerType} 버튼${e.buttons}`; };
function drawSeg(cv, st, i) {
  const p = st.p, t = st.k === "h" ? cv._hl : cv;
  if (!t) return;
  const ctx = t.getContext("2d"), kx = t.width / LW, ky = t.height / LH;
  ctx.strokeStyle = st.c || INKC; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.lineWidth = st.k === "h" ? kx * 27 : st.k === "f" ? kx * 0.8 : kx * (0.9 + 1.5 * p[i + 2]);
  ctx.beginPath();
  if (i >= 3) ctx.moveTo(p[i - 3] * kx, p[i - 2] * ky); else ctx.moveTo(p[i] * kx, p[i + 1] * ky);
  ctx.lineTo(p[i] * kx + 0.01, p[i + 1] * ky); ctx.stroke();
}
function redraw(cv) {
  for (const c of [cv, cv._hl]) if (c) c.getContext("2d").clearRect(0, 0, c.width, c.height);
  for (const s of S.ink[cv.dataset.ink] || []) for (let i = 0; i < s.p.length; i += 3) drawSeg(cv, s, i);
}
function mountInk() {
  document.querySelectorAll("canvas[data-ink]").forEach((cv) => {
    const date = cv.dataset.ink;
    cv._hl = cv.parentElement.querySelector("canvas[data-hl]");
    const fit = () => { for (const c of [cv, cv._hl]) { if (!c) continue; const r = c.getBoundingClientRect(), dpr = devicePixelRatio || 1; c.width = Math.max(1, Math.round(r.width * dpr)); c.height = Math.max(1, Math.round(r.height * dpr)); } redraw(cv); };
    new ResizeObserver(fit).observe(cv);
    let cur = null, touch = null, tap = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * LW, ((e.clientY - r.top) / r.height) * LH]; };
    const pr = (e) => (e.pointerType === "pen" ? e.pressure || 0.5 : 0.5);
    const erase = (x, y) => {
      const a = S.ink[date] || [];
      const near = (s) => {
        for (let i = 0; i < s.p.length; i += 3) {
          const ax = s.p[i], ay = s.p[i + 1];
          if (Math.hypot(ax - x, ay - y) < 7) return true;
          if (i >= 3) { const bx = s.p[i - 3], by = s.p[i - 2], vx = ax - bx, vy = ay - by, l2 = vx * vx + vy * vy; if (l2 > 0) { const t = Math.max(0, Math.min(1, ((x - bx) * vx + (y - by) * vy) / l2)); if (Math.hypot(bx + t * vx - x, by + t * vy - y) < 7) return true; } }
        }
        return false;
      };
      const keep = a.filter((s) => !near(s));
      if (keep.length !== a.length) { S.ink[date] = keep; cur.changed = true; redraw(cv); }
    };
    const drawCur = () => { redraw(cv); for (let i = 0; i < cur.p.length; i += 3) drawSeg(cv, cur, i); };
    const setLine = (x, y) => {
      const x0 = cur.p[0], y0 = cur.p[1], pr0 = cur.p[2], dx = x - x0, dy = y - y0;
      if (Math.abs(dy) < Math.abs(dx) * 0.09) y = y0; else if (Math.abs(dx) < Math.abs(dy) * 0.09) x = x0; // 거의 수평·수직이면 딱 맞춤
      cur.p = [x0, y0, pr0, r1(x), r1(y), pr0]; drawCur();
    };
    const holdArm = () => { const c = cur; clearTimeout(c.tm); c.tm = setTimeout(() => { if (cur === c && !c.line) { c.line = true; setLine(c.lx, c.ly); } }, 450); };
    const holdWatch = (x, y) => { cur.lx = x; cur.ly = y; if (cur.k !== "h") return; if (Math.hypot(x - cur.ax, y - cur.ay) > 2.5) { cur.ax = x; cur.ay = y; holdArm(); } };
    cv.addEventListener("contextmenu", (e) => e.preventDefault());
    cv.addEventListener("pointerdown", (e) => {
      S.lastInk = date; cv.setPointerCapture(e.pointerId);
      tap = { x: e.clientX, y: e.clientY, moved: false };
      if (e.pointerType === "touch" && S.inkMode === "pen") { touch = { x: e.clientX, y: e.clientY }; return; }
      if (S.tool === "text") return;
      S.drawing = true; const [x, y] = pos(e);
      dbg(e); const barrel = isBarrel(e);
      if (S.tool === "eraser" || barrel) { cur = { er: true, changed: false }; erase(x, y); return; }
      cur = { p: [r1(x), r1(y), r1(pr(e) * 100) / 100], k: S.tool === "hl" ? "h" : S.tool === "fine" ? "f" : "p", c: S.col[S.tool] || INKC }; drawSeg(cv, cur, 0); cur.ax = cur.lx = x; cur.ay = cur.ly = y; if (cur.k === "h") holdArm();
    });
    cv.addEventListener("pointermove", (e) => {
      dbg(e);
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap.moved = true;
      if (cur && !cur.er && isBarrel(e)) { clearTimeout(cur.tm); cur = { er: true, changed: false }; redraw(cv); }
      if (touch) { scrollBy(touch.x - e.clientX, touch.y - e.clientY); touch = { x: e.clientX, y: e.clientY }; return; }
      if (!cur) return;
      for (const ev of e.getCoalescedEvents?.() || [e]) {
        const [x, y] = pos(ev);
        if (cur.er) erase(x, y); else if (cur.line) { cur.lx = x; cur.ly = y; setLine(x, y); } else { cur.p.push(r1(x), r1(y), r1(pr(ev) * 100) / 100); drawSeg(cv, cur, cur.p.length - 3); holdWatch(x, y); }
      }
    });
    const end = (e) => {
      const wasTap = tap && !tap.moved && e.type === "pointerup"; tap = null;
      if (touch) touch = null;
      if (S.tool === "text") { if (wasTap) addText(date, pos(e)); return; }
      if (!cur) return;
      clearTimeout(cur.tm);
      if (cur.er) { if (cur.changed) saveInk(date); }
      else { (S.ink[date] || (S.ink[date] = [])).push({ p: cur.p, k: cur.k, c: cur.c }); saveInk(date); }
      cur = null; S.drawing = false;
      if (S.need) { S.need = false; softRender(); }
    };
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  });
}

function addText(date, [x, y]) {
  const id = uid();
  save(["days", date], S.days, date, { tt: [...(S.days[date]?.tt || []), { id, x: r1(x), y: r1(y), t: "" }] });
  render();
  document.querySelector(`.tx[data-tx="${id}"]`)?.focus();
}

/* ---------- 시트(팝업) ---------- */
function openSheet(html, mount) {
  const m = h(`<div class="modal"><div class="sheet">${html}</div></div>`);
  document.body.appendChild(m);
  const close = () => m.remove();
  m.addEventListener("click", (e) => { if (e.target === m) close(); });
  mount?.(m.querySelector(".sheet"), close);
}
function listSheet(title, getItems, onAdd, onDel, ph) {
  openSheet("", (sheet, close) => {
    const draw = () => {
      sheet.innerHTML = `<h2>${title}</h2>${getItems().map((i) => `<div class="lrow"><span>${esc(i.label)}</span><button data-del="${esc(i.key)}" aria-label="${esc(i.label)} 삭제">×</button></div>`).join("") || `<p class="muted">아직 없어요.</p>`}<div class="addrow"><input placeholder="${ph}" aria-label="${ph}"><button data-add>추가</button></div><div class="acts"><button class="pri" data-close>완료</button></div>`;
      const inp = sheet.querySelector("input");
      const add = () => { const v = inp.value.trim(); if (v) { onAdd(v); draw(); sheet.querySelector("input").focus(); } };
      sheet.querySelector("[data-add]").onclick = add;
      inp.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) add(); };
      sheet.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { if (onDel(b.dataset.del)) draw(); }));
      sheet.querySelector("[data-close]").onclick = close;
    };
    draw();
  });
}
function habitSheet() {
  const set = (list) => { S.habits = list; setDoc(ref("meta", "habits"), { list }).catch(console.error); render(); };
  openSheet("", (sheet, close) => {
    let ty = "check";
    const draw = () => {
      sheet.innerHTML = `<h2>습관 관리</h2>${S.habits.map((x) => `<div class="lrow"><span>${esc(x.name)}</span><small class="muted">${x.type === "color" ? "색깔" : "체크"}</small><button data-del="${esc(x.id)}" aria-label="${esc(x.name)} 삭제">×</button></div>`).join("") || `<p class="muted">아직 없어요.</p>`}<div class="addrow"><input placeholder="새 습관 이름" aria-label="새 습관 이름"></div><div class="seg" style="margin-top:8px"><button data-ty="check" class="${ty === "check" ? "on" : ""}">체크 (했다/안 했다)</button><button data-ty="color" class="${ty === "color" ? "on" : ""}">색깔 (초·노·빨·검정=아픔)</button></div><div class="addrow"><button data-add style="flex:1;padding:8px 0">추가</button></div><div class="acts"><button class="pri" data-close>완료</button></div>`;
      const inp = sheet.querySelector("input");
      const add = () => { const v = inp.value.trim(); if (v) { set([...S.habits, { id: uid(), name: v, type: ty }]); draw(); sheet.querySelector("input").focus(); } };
      sheet.querySelector("[data-add]").onclick = add;
      inp.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) add(); };
      sheet.querySelectorAll("[data-ty]").forEach((b) => (b.onclick = () => { ty = b.dataset.ty; sheet.querySelectorAll("[data-ty]").forEach((x) => x.classList.toggle("on", x === b)); }));
      sheet.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => {
        const x = S.habits.find((y) => y.id === b.dataset.del);
        if (!confirm(`"${x?.name}" 습관을 삭제할까요?\n지난 기록은 화면에서 보이지 않게 돼요.`)) return;
        set(S.habits.filter((y) => y.id !== b.dataset.del)); draw();
      }));
      sheet.querySelector("[data-close]").onclick = close;
    };
    draw();
  });
}
function catSheet() {
  const set = (list) => { S.cats = list; setDoc(ref("meta", "mcats"), { list }).catch(console.error); render(); };
  listSheet("카테고리 관리", () => S.cats.map((c) => ({ key: c, label: c })),
    (v) => { if (!S.cats.includes(v)) set([...S.cats, v]); },
    (k) => { if (!confirm(`"${k}" 카테고리를 삭제할까요?\n이미 쓴 내역은 그대로 남아요.`)) return false; set(S.cats.filter((c) => c !== k)); return true; },
    "새 카테고리 이름");
}
function moneySheet(item) {
  const isNew = !item;
  const inMonth = ymd(new Date()).startsWith(`${S.month.getFullYear()}-${pad(S.month.getMonth() + 1)}`);
  item = item || { id: uid(), type: "지출", date: inMonth ? ymd(new Date()) : ymd(S.month), cat: S.cats[0] || "", title: "", amount: "", pay: "카드" };
  const cats = S.cats.includes(item.cat) || !item.cat ? S.cats : [...S.cats, item.cat];
  const opt = (arr, v) => arr.map((c) => `<option${c === v ? " selected" : ""}>${esc(c)}</option>`).join("");
  openSheet(`<h2>${isNew ? "내역 추가" : "내역 수정"}</h2>
<div class="seg"><button data-type="지출" class="${item.type === "지출" ? "on" : ""}">지출</button><button data-type="수입" class="${item.type === "수입" ? "on" : ""}">수입</button></div>
<label>날짜<input type="date" name="date" value="${esc(item.date)}"></label>
<label>카테고리<select name="cat">${opt(cats, item.cat)}</select></label>
<label>내용<input name="title" value="${esc(item.title)}" autocomplete="off"></label>
<label>금액<input name="amount" inputmode="numeric" value="${esc(item.amount)}" autocomplete="off"></label>
<label>결제수단<select name="pay"><option value="">—</option>${opt(PAYS, item.pay)}</select></label>
<div class="acts">${isNew ? "" : `<button class="dng" data-del>삭제</button>`}<button data-close>취소</button><button class="pri" data-save>저장</button></div>`, (sh, close) => {
    let type = item.type;
    sh.querySelectorAll("[data-type]").forEach((b) => (b.onclick = () => { type = b.dataset.type; sh.querySelectorAll("[data-type]").forEach((x) => x.classList.toggle("on", x === b)); }));
    sh.querySelector("[data-close]").onclick = close;
    sh.querySelector("[data-del]")?.addEventListener("click", () => {
      if (!confirm("이 내역을 삭제할까요?")) return;
      deleteDoc(ref("money", item.id)).catch(console.error);
      S.money = S.money.filter((x) => x.id !== item.id); close(); render();
    });
    sh.querySelector("[data-save]").onclick = () => {
      const v = (n) => sh.querySelector(`[name=${n}]`).value;
      const amount = Number(String(v("amount")).replace(/[^0-9.]/g, "")) || 0;
      if (!v("date")) { alert("날짜를 골라 주세요."); return; }
      if (amount <= 0) { alert("금액을 입력해 주세요."); return; }
      const rec = { id: item.id, type, date: v("date"), cat: v("cat"), title: v("title").trim(), amount, pay: v("pay"), ts: item.ts || Date.now() };
      const { id, ...data } = rec;
      setDoc(ref("money", id), data).catch(console.error);
      S.money = S.money.filter((x) => x.id !== id).concat(rec);
      const d = parse(rec.date);
      if (d.getFullYear() !== S.month.getFullYear() || d.getMonth() !== S.month.getMonth()) { S.month = firstOfMonth(d); rewatch(); }
      close(); render();
    };
  });
}

/* ---------- 이벤트 ---------- */
const app = $("#app");
function shiftMonth(d, n) { return new Date(d.getFullYear(), d.getMonth() + n, 1); }
app.addEventListener("click", (e) => {
  if (e.target.id === "login") return doLogin();
  const b = e.target.closest("button"); if (!b) return;
  const day = b.closest(".day"), date = day?.dataset.date;
  const d = b.dataset;
  if (d.tab) { S.tab = d.tab; rewatch(); render(); return; }
  if (d.q) { const cur = (S.days[date]?.sleep || {}).q; save(["days", date], S.days, date, { sleep: { q: cur === d.q ? "" : d.q } }); render(); return; }
  if (d.hq) { const cur = S.days[date]?.habits?.[d.habit]; save(["days", date], S.days, date, { habits: { [d.habit]: cur === d.hq ? false : d.hq } }); render(); return; }
  if (d.hd) {
    const hb = S.habits.find((y) => y.id === d.habit), cur = S.days[d.hd]?.habits?.[d.habit];
    const next = hb?.type === "color" ? ({ g: "y", y: "r", r: "k", k: false }[cur] || "g") : !cur;
    save(["days", d.hd], S.days, d.hd, { habits: { [d.habit]: next } }); render(); return;
  }
  if (d.habit && date) { const on = !S.days[date]?.habits?.[d.habit]; save(["days", date], S.days, date, { habits: { [d.habit]: on } }); render(); return; }
  if (d.cal) { S.date = parse(d.cal); rewatch(); render(); return; }
  if (d.mode) { S.inkMode = d.mode; render(); return; }
  if (d.col) { S.col[S.tool] = d.col; render(); return; }
  if (d.tool) { S.tool = d.tool; render(); return; }
  if (d.mid !== undefined) { const x = S.money.find((y) => y.id === d.mid); if (x) moneySheet(x); return; }
  if (d.mcat !== undefined) { const p = b.nextElementSibling, o = p.hidden; p.hidden = !o; b.setAttribute("aria-expanded", String(o)); return; }
  const box = b.closest(".todos");
  switch (d.act) {
    case "openday": S.date = parse(date); S.view = "day"; rewatch(); render(); break;
    case "prev": case "next": { const n = d.act === "next" ? 1 : -1; S.date = addDays(S.date, (S.view === "week" ? 7 : 1) * n); rewatch(); render(); break; }
    case "today": S.date = new Date(); rewatch(); render(); break;
    case "view": S.view = S.view === "week" ? "day" : "week"; render(); break;
    case "calprev": case "calnext": { const n = d.act === "calnext" ? 1 : -1; const t = shiftMonth(S.date, n); S.date = new Date(t.getFullYear(), t.getMonth(), Math.min(S.date.getDate(), endOfMonth(t).getDate())); rewatch(); render(); break; }
    case "tcycle": case "tdel": {
      const id = b.closest(".td").dataset.id, items = getTodos(box.dataset.scope, box.dataset.key);
      const next = d.act === "tdel" ? items.filter((t) => t.id !== id) : items.map((t) => (t.id === id ? { ...t, s: (t.s + 1) % 3 } : t));
      setTodos(box.dataset.scope, box.dataset.key, next); render(); break;
    }
    case "habits": habitSheet(); break;
    case "hprev": case "hnext": S.month = shiftMonth(S.month, d.act === "hnext" ? 1 : -1); rewatch(); render(); break;
    case "mprev": case "mnext": S.month = shiftMonth(S.month, d.act === "mnext" ? 1 : -1); S.money = []; rewatch(); render(); break;
    case "yprev": case "ynext": S.year += d.act === "ynext" ? 1 : -1; rewatch(); render(); break;
    case "addmoney": moneySheet(); break;
    case "mcats": catSheet(); break;
    case "undo": { const k = S.lastInk || ymd(S.date), a = S.ink[k]; if (a?.length) { a.pop(); saveInk(k); document.querySelectorAll(`canvas[data-ink="${k}"]`).forEach(redraw); } break; }
    case "clearink": { const k = S.lastInk || ymd(S.date); if (S.ink[k]?.length && confirm(`${k} 손글씨를 모두 지울까요?`)) { S.ink[k] = []; saveInk(k); document.querySelectorAll(`canvas[data-ink="${k}"]`).forEach(redraw); } break; }
    case "logout": if (confirm("로그아웃할까요?")) { flushAll(); signOut(auth); } break;
  }
});
app.addEventListener("input", (e) => {
  const t = e.target, day = t.closest(".day");
  if (t.dataset.sf && day) {
    const [a, c] = t.dataset.sf.split(".");
    save(["days", day.dataset.date], S.days, day.dataset.date, c ? { [a]: { [c]: t.value } } : { [a]: t.value });
  } else if (t.dataset.tx && day) {
    const date = day.dataset.date;
    save(["days", date], S.days, date, { tt: (S.days[date]?.tt || []).map((x) => (x.id === t.dataset.tx ? { ...x, t: t.value } : x)) });
  } else if (t.dataset.rv) {
    const y = String(S.year);
    save(["review", y], S.review, y, { ["m" + t.dataset.rv]: t.value });
  } else if (t.dataset.in === "ttext") {
    const box = t.closest(".todos"), id = t.closest(".td").dataset.id;
    setTodos(box.dataset.scope, box.dataset.key, getTodos(box.dataset.scope, box.dataset.key).map((x) => (x.id === id ? { ...x, t: t.value } : x)));
  }
});
app.addEventListener("keydown", (e) => {
  const t = e.target;
  if (t.dataset?.in === "tadd" && e.key === "Enter" && !e.isComposing && t.value.trim()) {
    const box = t.closest(".todos"), { scope, key } = box.dataset;
    setTodos(scope, key, [...getTodos(scope, key), { id: uid(), t: t.value.trim(), s: 0 }]);
    render();
    document.querySelector(`.todos[data-scope="${scope}"][data-key="${key}"] .tadd`)?.focus();
  }
});
app.addEventListener("change", (e) => {
  if (e.target.dataset.in === "jump" && e.target.value) { S.date = parse(e.target.value); rewatch(); render(); }
});

app.addEventListener("focusout", (e) => {
  const t = e.target;
  if (t.dataset?.tx && !t.value.trim()) {
    const date = t.closest(".day").dataset.date;
    save(["days", date], S.days, date, { tt: (S.days[date]?.tt || []).filter((x) => x.id !== t.dataset.tx) });
    render();
  }
});

async function doLogin() {
  const prov = new GoogleAuthProvider();
  try { await signInWithPopup(auth, prov); }
  catch (err) {
    if (["auth/popup-blocked", "auth/cancelled-popup-request"].includes(err.code)) return signInWithRedirect(auth, prov);
    const el = $("#err"); if (el) el.textContent = err.code === "auth/unauthorized-domain" ? "이 주소가 Firebase 승인 도메인에 없어요. README의 3번을 확인해 주세요." : `로그인에 실패했어요 (${err.code || err.message})`;
  }
}
onAuthStateChanged(auth, (u) => {
  S.ready = true; S.user = u; unwatchAll();
  if (u) { S.date = new Date(); S.month = firstOfMonth(new Date()); startWatch(); }
  render();
});
matchMedia("(min-width:900px)").addEventListener("change", (e) => { S.view = e.matches ? "week" : "day"; render(); });
addEventListener("online", render); addEventListener("offline", render);
render();
if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(console.error));
