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
const CELLC = ["#e2e2df", "#f1dc7e", "#f2bccf", "#bddba9", "#aecde6"];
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
  days: {}, ink: {}, fixed: [], flog: {}, weeks: {}, money: [], habits: [], cats: DEF_CATS, review: {}, year: new Date().getFullYear(), wishMap: {}, bookMap: {}, bwishMap: {}, bookYear: new Date().getFullYear(),
  inkMode: "pen", tool: "paint", paint: "#e2e2df", lastInk: null, drawing: false, need: false,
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
function watchMap(key, col, store) {
  watch(key, collection(db, "users", S.user.uid, col), (snap) => {
    snap.docChanges().forEach((ch) => {
      const id = ch.doc.id;
      if (pend[col + "/" + id]) return;
      if (ch.type === "removed") delete store[id]; else store[id] = ch.doc.data();
    });
    soft(snap);
  });
}
function startWatch() {
  const u = S.user.uid;
  watch("habits", doc(db, "users", u, "meta", "habits"), (s) => { S.habits = s.data()?.list || []; soft(s); });
  watch("cats", doc(db, "users", u, "meta", "mcats"), (s) => { S.cats = s.data()?.list || DEF_CATS; soft(s); });
  watch("fixed", doc(db, "users", u, "meta", "fixed"), (s) => { S.fixed = s.data()?.list || []; soft(s); });
  rewatch();
}
function rewatch() {
  if (!S.user) return;
  const wk = monday(S.date);
  let a = ymd(wk), b = ymd(addDays(wk, 6));
  if (S.tab === "habit") { a = ymd(S.month); b = ymd(endOfMonth(S.month)); }
  watchDocs("days", "days", a, b, S.days, false);
  const wkey = ymd(wk);
  watch("week", ref("weeks", wkey), (s) => { if (!pend["weeks/" + wkey]) S.weeks[wkey] = s.data() || {}; soft(s); });
  if (S.tab === "money") {
    const ym = `${S.month.getFullYear()}-${pad(S.month.getMonth() + 1)}`;
    const q = query(collection(db, "users", S.user.uid, "money"), where("date", ">=", ym + "-01"), where("date", "<=", ym + "-31"));
    watch("money", q, (snap) => { S.money = snap.docs.map((d) => ({ id: d.id, ...d.data() })); soft(snap); });
    watch("flog", ref("fixedlog", ym), (s) => { if (!pend["fixedlog/" + ym]) S.flog[ym] = s.data() || {}; soft(s); });
  } else { subs.money?.(); delete subs.money; subs.flog?.(); delete subs.flog; }
  if (S.tab === "review") { const y = String(S.year); watch("review", ref("review", y), (s) => { if (!pend["review/" + y]) S.review[y] = s.data() || {}; soft(s); }); } else { subs.review?.(); delete subs.review; }
  if (S.tab === "wish") watchMap("wish", "wishlist", S.wishMap); else { subs.wish?.(); delete subs.wish; }
  if (S.tab === "books") { watchMap("books", "books", S.bookMap); watchMap("bwish", "bookwish", S.bwishMap); } else { subs.books?.(); delete subs.books; subs.bwish?.(); delete subs.bwish; }
}

/* ---------- 화면 조각 ---------- */
function loginHTML(err) {
  if (!S.ready) return `<div class="login"><p>불러오는 중…</p></div>`;
  return `<div class="login"><h1>Diary Book</h1><p>구글 계정으로 로그인하면<br>폰과 탭의 기록이 같이 보여요.</p><button class="go" id="login">Google로 로그인</button><div class="err" id="err">${esc(err || "")}</div></div>`;
}
function headerHTML() {
  const t = (k, n) => `<button data-tab="${k}" class="${S.tab === k ? "on" : ""}">${n}</button>`;
  return `<header class="top"><div class="brand"><span class="dot ${navigator.onLine ? "" : "off"}" title="${navigator.onLine ? "연결됨" : "오프라인 — 연결되면 자동으로 맞춰져요"}"></span>Diary Book</div><nav class="tabs">${t("plan", "플래너")}${t("habit", "해빗")}${t("money", "Money")}${t("review", "Yearbook")}${t("wish", "Wishlist")}${t("books", "Books")}</nav>${localStorage.getItem("imported1") ? "" : `<button class="ghost" data-act="imp">기존 기록 가져오기</button>`}<button class="ghost" data-act="logout">로그아웃</button></header>`;
}
const getTodos = (scope, key) => (scope === "day" ? S.days[key]?.todos : scope === "wdone" ? S.weeks[key]?.dones : S.weeks[key]?.todos) || [];
function setTodos(scope, key, arr) {
  if (scope === "day") save(["days", key], S.days, key, { todos: arr });
  else if (scope === "wdone") save(["weeks", key], S.weeks, key, { dones: arr });
  else save(["weeks", key], S.weeks, key, { todos: arr });
}
function todoInner(scope, key) {
  const items = getTodos(scope, key);
  return `<div class="todos" data-scope="${scope}" data-key="${key}">${items.map((t) => `<div class="td s${t.s}${scope === "wdone" ? " plain" : ""}" data-id="${t.id}">${scope === "wdone" ? "" : `<button class="cb" data-act="tcycle" aria-label="${TNAME[t.s]} (누르면 바뀌어요)" title="${TNAME[t.s]}">${TMARK[t.s]}</button>`}<input class="tin" data-in="ttext" value="${esc(t.t)}" aria-label="할 일"><button class="x" data-act="tdel" aria-label="삭제">×</button></div>`).join("")}<div class="td"><input class="tadd" data-in="tadd" placeholder="+ 추가" enterkeyhint="done"><button class="x" data-act="tadd" aria-label="추가">＋</button></div></div>`;
}
function habitsInner(D) {
  if (!S.habits.length) return `<button class="mini" data-act="habits">+ 습관 추가</button>`;
  return S.habits.map((x) => x.type === "color"
    ? `<div class="hbc"><span class="nm2">${esc(x.name)}</span><span class="qs3">${["r", "y", "g", "k"].map((k) => `<button class="qb sm ${k}${D.habits?.[x.id] === k ? " on" : ""}" data-hq="${k}" data-habit="${x.id}" aria-label="${esc(x.name)} ${QNAME[k]}" title="${QNAME[k]}"></button>`).join("")}</span></div>`
    : `<button class="hb ${D.habits?.[x.id] ? "on" : ""}" data-habit="${x.id}"><i></i>${esc(x.name)}</button>`).join("");
}
function cellsHTML(D) {
  const C = D.cells || {};
  let h = "";
  for (let i = 0; i < 36; i++) { const c = C[i] || {}; h += `<div class="cell" data-i="${i}"${c.c ? ` style="background:${c.c}"` : ""}></div>`; }
  return h;
}
// 글자는 한 시간(왼쪽+오른쪽 두 칸)에 하나씩, 왼쪽 칸(짝수 번호)에 저장
function txtsHTML(D) {
  const C = D.cells || {};
  let h = "";
  for (let r = 0; r < 18; r++) h += `<input class="ci" data-ci="${r * 2}" value="${esc(C[r * 2]?.t || C[r * 2 + 1]?.t || "")}" aria-label="${6 + r}시 메모" autocomplete="off">`;
  return h;
}
function dayCard(date, full) {
  const d = parse(date), D = S.days[date] || {}, sl = D.sleep || {};
  const today = date === ymd(new Date());
  return `<section class="day${full ? " full" : ""}${today ? " today" : ""}" data-date="${date}">
<button class="dh" data-act="${full ? "noop" : "openday"}">${DOW[(d.getDay() + 6) % 7]} ${d.getDate()}</button>
<div class="box sleep"><div class="bt">수면</div><div class="row"><label>취침<input type="time" data-sf="sleep.bed" value="${esc(sl.bed || "")}"></label><label>기상<input type="time" data-sf="sleep.wake" value="${esc(sl.wake || "")}"></label></div><div class="qs">${["r", "y", "g"].map((k) => `<button class="qb ${k}${sl.q === k ? " on" : ""}" data-q="${k}" aria-label="수면의 질 ${QNAME[k]}" title="${QNAME[k]}"></button>`).join("")}</div><input class="msent" data-sf="sleep.msg" value="${esc(sl.msg || "")}" placeholder="Morning sentence" maxlength="100" autocomplete="off" aria-label="Morning sentence"></div>
<div class="box"><div class="bt">해빗<button class="mini" data-act="habits">관리</button></div>${habitsInner(D)}</div>
<div class="box"><div class="bt">to do<span class="lg">□ 미완 · ✓ 완료 · → 미룸</span></div>${todoInner("day", date)}</div>
<div class="tt${S.tool === "text" ? " typing" : ""}" data-tt="${date}"><div class="hrs">${HLAB.map((n) => `<span>${n}</span>`).join("")}</div><div class="cells">${cellsHTML(D)}</div><div class="txts">${txtsHTML(D)}</div></div>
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
  return `<div class="nav pnav"><button data-act="prev" aria-label="이전">‹</button><span class="ttl">${label}</span><button data-act="next" aria-label="다음">›</button><button data-act="today">오늘</button><input type="date" data-in="jump" value="${ymd(S.date)}" aria-label="날짜 이동">${wide ? `<button data-act="view">${S.view === "week" ? "하루씩 보기" : "한 주 보기"}</button>` : ""}<span class="sp"></span><div class="inkbar">시간표 ${t("paint", "색칠 모드")}${t("text", "글자 모드")}<i></i>${CELLC.map((c) => `<button class="sw${S.tool === "paint" && S.paint === c ? " on" : ""}" data-col="${c}" style="background:${c}" aria-label="색 ${c}"></button>`).join("")}<button class="${S.tool === "paint" && !S.paint ? "on" : ""}" data-col="none">지우기</button><i></i>${m("pen", "scroll")}${m("all", "color")}</div></div>`;
}
function planHTML() {
  const wide = isWide();
  if (!wide) S.view = "day";
  const wk = monday(S.date), wkey = ymd(wk);
  const side = wide ? `<aside class="side">${miniCal()}<div class="box"><div class="bt">이번 주 to do</div>${todoInner("week", wkey)}</div><div class="box"><div class="bt">done list👍</div>${todoInner("wdone", wkey)}</div></aside>` : "";
  const main = S.view === "week"
    ? `<div class="week">${[0, 1, 2, 3, 4, 5, 6].map((i) => dayCard(ymd(addDays(wk, i)), false)).join("")}</div>`
    : `<div class="dayview">${wide ? "" : `<details class="box weekbox"><summary>이번 주 to do</summary>${todoInner("week", wkey)}<div class="bt">done list👍</div>${todoInner("wdone", wkey)}</details>`}${dayCard(ymd(S.date), true)}</div>`;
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
const fxAmt = (f, ym) => { const v = (S.flog[ym] || {}).amt?.[f.id]; return v === undefined || v === "" ? Number(f.amount) || 0 : Number(v) || 0; };
function fixedHTML(ym) {
  const L = S.fixed, lg = S.flog[ym] || {}, paid = lg.paid || {};
  if (!L.length) return `<div class="box fixed"><div class="bt">고정비</div><p class="muted">오른쪽 위 고정비 설정에서 매달 나가는 항목을 등록하면 매달 자동으로 떠요.</p></div>`;
  const done = L.filter((f) => paid[f.id]).length, tot = L.reduce((s, f) => s + fxAmt(f, ym), 0), pd = L.filter((f) => paid[f.id]).reduce((s, f) => s + fxAmt(f, ym), 0);
  return `<div class="box fixed"><div class="bt">고정비 <span class="lg">${done}/${L.length} 완료 · ${won(pd)} / ${won(tot)}</span></div>${L.map((f) => `<div class="fx${paid[f.id] ? " on" : ""}"><button class="cb" data-fxck="${f.id}" aria-pressed="${!!paid[f.id]}" aria-label="${esc(f.name)} 납부 표시">${paid[f.id] ? "✓" : ""}</button><span class="fxn">${esc(f.name)}</span><input class="fxa" data-fxa="${f.id}" inputmode="numeric" value="${fxAmt(f, ym)}" aria-label="${esc(f.name)} 이번 달 금액"><span>원</span></div>`).join("")}</div>`;
}
function fixedSheet() {
  openSheet("", (sheet, close) => {
    const setL = (list) => { S.fixed = list; setDoc(ref("meta", "fixed"), { list }).catch(console.error); };
    const draw = () => {
      sheet.innerHTML = `<h2>고정비 설정</h2><p class="muted">여기 등록한 항목은 매달 자동으로 나타나요. 금액을 바꾸면 이후 달에 적용돼요(이번 달만 바꾸려면 목록에서 금액을 직접 고치세요).</p>${S.fixed.map((f) => `<div class="lrow"><input data-fn="${f.id}" value="${esc(f.name)}" aria-label="이름"><input class="fxa" data-fa="${f.id}" inputmode="numeric" value="${esc(f.amount)}" aria-label="금액"><button data-del="${f.id}" aria-label="삭제">×</button></div>`).join("") || `<p class="muted">아직 없어요.</p>`}<div class="addrow"><input data-nn placeholder="이름 (예: 월세, 통신비)" autocomplete="off"><input class="fxa" data-na placeholder="금액" inputmode="numeric" autocomplete="off"><button data-add>추가</button></div><div class="acts"><button class="pri" data-close>완료</button></div>`;
      sheet.querySelector("[data-close]").onclick = () => { close(); render(); };
      sheet.querySelectorAll("[data-fn]").forEach((i) => (i.onchange = () => setL(S.fixed.map((f) => (f.id === i.dataset.fn ? { ...f, name: i.value.trim() || f.name } : f)))));
      sheet.querySelectorAll("[data-fa]").forEach((i) => (i.onchange = () => setL(S.fixed.map((f) => (f.id === i.dataset.fa ? { ...f, amount: Number(String(i.value).replace(/[^0-9.]/g, "")) || 0 } : f)))));
      sheet.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { const f = S.fixed.find((x) => x.id === b.dataset.del); if (!confirm(`"${f?.name}" 고정비를 삭제할까요?\n모든 달에서 사라져요.`)) return; setL(S.fixed.filter((x) => x.id !== b.dataset.del)); draw(); }));
      const add = () => { const n = sheet.querySelector("[data-nn]").value.trim(); if (!n) return; setL([...S.fixed, { id: uid(), name: n, amount: Number(String(sheet.querySelector("[data-na]").value).replace(/[^0-9.]/g, "")) || 0 }]); draw(); sheet.querySelector("[data-nn]").focus(); };
      sheet.querySelector("[data-add]").onclick = add;
      sheet.querySelector("[data-na]").onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); add(); } };
    };
    draw();
  });
}
function moneyHTML() {
  const ym = `${S.month.getFullYear()}-${pad(S.month.getMonth() + 1)}`;
  const base = S.money.filter((x) => x.date?.startsWith(ym));
  const fpaid = (S.flog[ym] || {}).paid || {};
  const FX = S.fixed.filter((f) => fpaid[f.id]).map((f) => ({ id: "fx-" + f.id, type: "지출", cat: "고정비", title: f.name + " (고정비)", amount: fxAmt(f, ym), pay: "", date: ym + "-01", ts: 0 }));
  const L = [...base, ...FX];
  const sum = (a) => a.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const inc = sum(L.filter((x) => x.type === "수입")), exp = sum(L.filter((x) => x.type === "지출"));
  const cm = {}, pm = {};
  L.filter((x) => x.type === "지출").forEach((x) => { const c = x.cat || "미분류"; cm[c] = (cm[c] || 0) + x.amount; if (x.pay) pm[x.pay] = (pm[x.pay] || 0) + x.amount; });
  const cats = Object.entries(cm).sort((a, b) => b[1] - a[1]), mx = Math.max(1, ...cats.map((c) => c[1]));
  const sorted = [...base].sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0));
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
  return `<div class="nav"><button data-act="mprev" aria-label="이전 달">‹</button><span class="ttl">${S.month.getFullYear()}.${S.month.getMonth() + 1}</span><button data-act="mnext" aria-label="다음 달">›</button><span class="sp"></span><button data-act="fixedsheet">고정비 설정</button><button data-act="mcats">카테고리</button><button class="on" data-act="addmoney">+ 내역</button></div>
<div class="mwrap${isWide() ? " wide" : ""}"><div><div class="sum3"><div><small>수입</small><b class="pos">${won(inc)}</b></div><div><small>지출</small><b>${won(exp)}</b></div><div><small>합계</small><b>${won(inc - exp)}</b></div></div>${fixedHTML(ym)}${list || `<p class="muted">이번 달 내역이 없어요. 오른쪽 위 + 내역으로 추가해 보세요.</p>`}</div>
<aside class="mright"><h3>월별 정리</h3>${bars}${pays ? `<h3 style="margin-top:14px">결제수단</h3>${pays}` : ""}</aside></div>`;
}
function reviewHTML() {
  const y = S.year, D = S.review[String(y)] || {}, now = new Date();
  const cards = [...Array(12)].map((_, i) => {
    const n = i + 1, cur = now.getFullYear() === y && now.getMonth() === i;
    return `<section class="box rv"><div class="bt${cur ? " cur" : ""}">${n}월</div><div class="rvh">Goals✨</div><textarea data-rv="g${n}" placeholder="이달의 목표" aria-label="${n}월 Goals">${esc(D["g" + n] || "")}</textarea><div class="rvh">Review💫</div><textarea data-rv="m${n}" placeholder="좋아한 노래·콘텐츠, 이달의 이벤트…" aria-label="${n}월 Review">${esc(D["m" + n] || "")}</textarea></section>`;
  }).join("");
  return `<div class="nav"><button data-act="yprev" aria-label="이전 해">‹</button><span class="ttl">${y}</span><button data-act="ynext" aria-label="다음 해">›</button><input class="ygoal" data-rv="yg" value="${esc(D.yg || "")}" placeholder="올해의 목표 (짧게)" maxlength="80" autocomplete="off" aria-label="${y}년 목표"></div><div class="rvgrid">${cards}</div>`;
}
const num = (v) => Number(String(v ?? "").replace(/[^0-9.]/g, "")) || 0;
const hrefOf = (u) => (/^https?:\/\//i.test(u) ? u : "https://" + u);
function wishHTML() {
  const rows = Object.entries(S.wishMap).map(([id, w]) => ({ id, ...w })).sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.ts || 0) - (a.ts || 0));
  const f = (id, k, v, extra = "") => `<input data-wi="${id}|${k}" value="${esc(v ?? "")}" aria-label="${k}" autocomplete="off" ${extra}>`;
  const ck = (id, k, on, label) => `<button class="wck${on ? " on" : ""}" data-wf="${id}|${k}" aria-pressed="${!!on}" aria-label="${label}">${on ? "✓" : ""}</button>`;
  const body = rows.map((w) => `<tr class="${w.bought ? "done" : ""}"><td>${f(w.id, "date", w.date, 'type="date"')}</td><td>${f(w.id, "name", w.name, 'enterkeyhint="done"')}</td><td>${f(w.id, "price", w.price, 'inputmode="numeric"')}</td><td><div class="uc">${f(w.id, "url", w.url, 'inputmode="url"')}${w.url ? `<a class="lnk" href="${esc(hrefOf(w.url))}" target="_blank" rel="noopener noreferrer" aria-label="링크 열기">↗</a>` : ""}</div></td><td class="c">${ck(w.id, "wl", w.wl, "Want Low")}</td><td class="c">${ck(w.id, "wh", w.wh, "Want High")}</td><td class="c">${ck(w.id, "nl", w.nl, "Need Low")}</td><td class="c">${ck(w.id, "nh", w.nh, "Need High")}</td><td class="c">${ck(w.id, "bought", w.bought, "구매함")}</td><td><button class="x" data-rm="wishlist|${w.id}" aria-label="삭제">×</button></td></tr>`).join("");
  const left = rows.filter((w) => !w.bought);
  return `<div class="nav"><span class="ttl">Wishlist</span><span class="sp"></span><button class="on" data-act="wadd">+ 항목 추가</button></div><div class="tblwrap"><table class="tbl"><thead><tr><th rowspan="2" class="w-d">날짜</th><th rowspan="2" class="w-n">이름</th><th rowspan="2" class="w-p">가격</th><th rowspan="2" class="w-u">URL</th><th colspan="2">Want</th><th colspan="2">Need</th><th rowspan="2">구매</th><th rowspan="2"></th></tr><tr><th>Low</th><th>High</th><th>Low</th><th>High</th></tr></thead><tbody>${body || `<tr><td colspan="10" class="muted" style="padding:14px;text-align:center">아직 없어요. 오른쪽 위 + 항목 추가로 시작해 보세요.</td></tr>`}</tbody></table></div><div class="wtotal">아직 안 산 것 ${left.length}개 · 합계 ${won(left.reduce((t, w) => t + num(w.price), 0))}</div>`;
}
function bookList(y) {
  const td = ymd(new Date());
  return Object.entries(S.bookMap).map(([id, b]) => ({ id, ...b })).filter((b) => +(b.start || td).slice(0, 4) === y).sort((a, b) => (Number(a.no) || 9999) - (Number(b.no) || 9999) || (a.start || "").localeCompare(b.start || ""));
}
function booksHTML() {
  const y = S.bookYear, list = bookList(y);
  const f = (id, k, v, extra = "") => `<input data-bi="${id}|${k}" value="${esc(v ?? "")}" aria-label="${k}" autocomplete="off" ${extra}>`;
  const rows = list.map((b, i) => `<tr><td class="c no">${esc(b.no || i + 1)}</td><td>${f(b.id, "title", b.title, 'enterkeyhint="done"')}</td><td>${f(b.id, "author", b.author)}</td><td>${f(b.id, "start", b.start, 'type="date"')}</td><td>${f(b.id, "end", b.end, 'type="date"')}</td><td class="c stars">${[1, 2, 3, 4, 5].map((n) => `<button class="${n <= (b.rate || 0) ? "on" : ""}" data-bstar="${b.id}|${n}" aria-label="별 ${n}개">★</button>`).join("")}</td><td>${f(b.id, "comment", b.comment)}</td><td><button class="x" data-rm="books|${b.id}" aria-label="삭제">×</button></td></tr>`).join("");
  const W = Object.entries(S.bwishMap).map(([id, w]) => ({ id, ...w })).sort((a, b) => Number(!!a.done) - Number(!!b.done) || (a.ts || 0) - (b.ts || 0));
  const g = (id, k, v) => `<input data-bwi="${id}|${k}" value="${esc(v ?? "")}" aria-label="${k}" autocomplete="off">`;
  const wrows = W.map((w) => `<tr class="${w.done ? "done" : ""}"><td class="c"><button class="wck${w.done ? " on" : ""}" data-bw="${w.id}" aria-pressed="${!!w.done}" aria-label="${w.done ? "안 읽음으로" : "읽음으로"} 표시">${w.done ? "✓" : ""}</button></td><td>${g(w.id, "title", w.title)}</td><td>${g(w.id, "author", w.author)}</td><td>${g(w.id, "publisher", w.publisher)}</td><td>${g(w.id, "memo", w.memo)}</td><td><button class="x" data-rm="bookwish|${w.id}" aria-label="삭제">×</button></td></tr>`).join("");
  return `<div class="nav"><button data-act="byprev" aria-label="이전 해">‹</button><span class="ttl">${y} · ${list.length}권</span><button data-act="bynext" aria-label="다음 해">›</button></div>
<div class="tblwrap"><table class="tbl"><thead><tr><th class="w-no">No.</th><th class="w-n">Title</th><th class="w-a">Author</th><th class="w-d">Start</th><th class="w-d">End</th><th class="w-r">Rate</th><th class="w-c">Comment</th><th></th></tr></thead><tbody>${rows}<tr class="newrow"><td class="c no">${Math.max(0, ...list.map((b) => Number(b.no) || 0)) + 1}</td><td><input data-in="bkadd" placeholder="+ 새 책 제목" enterkeyhint="done" aria-label="새 책 제목" autocomplete="off"></td><td colspan="6"></td></tr></tbody></table></div>
<div class="sectionh">읽고 싶은 책 · ${W.filter((w) => !w.done).length}권</div>
<div class="tblwrap"><table class="tbl"><thead><tr><th></th><th class="w-n">Title</th><th class="w-a">Author</th><th class="w-a">Publisher</th><th class="w-c">Memo</th><th></th></tr></thead><tbody>${wrows}<tr class="newrow"><td></td><td><input data-in="bwadd" placeholder="+ 새 책 제목" enterkeyhint="done" aria-label="읽고 싶은 책 추가" autocomplete="off"></td><td colspan="4"></td></tr></tbody></table></div>`;
}
function render() {
  const app = $("#app");
  if (!S.user) { app.innerHTML = loginHTML(); return; }
  const sx = scrollX, sy = scrollY;
  app.innerHTML = headerHTML() + `<main id="main">${S.tab === "plan" ? planHTML() : S.tab === "habit" ? habitHTML() : S.tab === "review" ? reviewHTML() : S.tab === "wish" ? wishHTML() : S.tab === "books" ? booksHTML() : moneyHTML()}</main>`;
  if (S.tab === "plan") mountGrid();
  { const h = document.querySelector(".top"); if (h) document.documentElement.style.setProperty("--topH", h.offsetHeight + "px"); }
  scrollTo(sx, sy);
}

/* ---------- 타임테이블 (30분 칸) ---------- */
function mountGrid() {
  document.querySelectorAll(".tt").forEach((tt) => {
    const date = tt.dataset.tt, cells = tt.querySelector(".cells");
    // 한 시간 = 한 줄, 왼쪽 칸 = 정각~29분(짝수 번호), 오른쪽 칸 = 30~59분(홀수 번호)
    const idx = (x, y) => {
      const r = cells.getBoundingClientRect();
      const row = Math.max(0, Math.min(17, Math.floor(((y - r.top) / r.height) * 18)));
      return row * 2 + (x - r.left < r.width / 2 ? 0 : 1);
    };
    const colorOf = (i) => S.days[date]?.cells?.[i]?.c || "";
    let st = null;
    const paintCell = (k) => {
      if (colorOf(k) === st.val) return;
      save(["days", date], S.days, date, { cells: { [k]: { c: st.val } } });
      const el = cells.querySelector(`.cell[data-i="${k}"]`); if (el) el.style.background = st.val;
    };
    const paintTo = (x, y) => {
      const a0 = st.lx, b0 = st.ly; st.lx = x; st.ly = y;
      const n = Math.max(1, Math.ceil(Math.hypot(x - a0, y - b0) / 4)); // 빠르게 그어도 지나간 칸을 빠짐없이
      for (let q = 1; q <= n; q++) paintCell(idx(a0 + ((x - a0) * q) / n, b0 + ((y - b0) * q) / n));
    };
    cells.addEventListener("contextmenu", (e) => e.preventDefault());
    cells.addEventListener("pointerdown", (e) => {
      if (S.tool === "text") return; // 글자 모드: 칸을 눌러 바로 타이핑
      const i = idx(e.clientX, e.clientY);
      cells.setPointerCapture(e.pointerId);
      if (e.pointerType === "touch" && S.inkMode === "pen") { st = { scroll: true, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false, i }; return; }
      S.drawing = true;
      st = { val: S.paint && colorOf(i) === S.paint ? "" : S.paint, lx: e.clientX, ly: e.clientY }; // 같은 색 칸에서 시작하면 지우기
      paintCell(i);
    });
    cells.addEventListener("pointermove", (e) => {
      if (!st) return;
      if (st.scroll) {
        if (Math.hypot(e.clientX - st.sx, e.clientY - st.sy) > 8) st.moved = true;
        scrollBy(st.x - e.clientX, st.y - e.clientY); st.x = e.clientX; st.y = e.clientY; return;
      }
      for (const ev of e.getCoalescedEvents?.() || [e]) paintTo(ev.clientX, ev.clientY);
    });
    const end = (e) => {
      if (!st) return;
      const s0 = st; st = null; S.drawing = false;
      if (s0.scroll && !s0.moved && e.type === "pointerup") tt.querySelector(`.ci[data-ci="${s0.i - (s0.i % 2)}"]`)?.focus(); // 손가락으로 톡 → 타이핑
      if (S.need) { S.need = false; softRender(); }
    };
    cells.addEventListener("pointerup", end); cells.addEventListener("pointercancel", end);
  });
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
      sheet.innerHTML = `<h2>습관 관리</h2>${S.habits.map((x) => `<div class="lrow"><span>${esc(x.name)}</span><small class="muted">${x.type === "color" ? "색깔" : "체크"}</small><button class="mv" data-mv="-1" data-id="${esc(x.id)}" aria-label="${esc(x.name)} 위로">↑</button><button class="mv" data-mv="1" data-id="${esc(x.id)}" aria-label="${esc(x.name)} 아래로">↓</button><button data-del="${esc(x.id)}" aria-label="${esc(x.name)} 삭제">×</button></div>`).join("") || `<p class="muted">아직 없어요.</p>`}<div class="addrow"><input placeholder="새 습관 이름" aria-label="새 습관 이름"></div><div class="seg" style="margin-top:8px"><button data-ty="check" class="${ty === "check" ? "on" : ""}">체크 (했다/안 했다)</button><button data-ty="color" class="${ty === "color" ? "on" : ""}">색깔 (초·노·빨·검정=아픔)</button></div><div class="addrow"><button data-add style="flex:1;padding:8px 0">추가</button></div><div class="acts"><button class="pri" data-close>완료</button></div>`;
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
      sheet.querySelectorAll("[data-mv]").forEach((b) => (b.onclick = () => {
        const a = [...S.habits], i = a.findIndex((y) => y.id === b.dataset.id), j = i + Number(b.dataset.mv);
        if (i < 0 || j < 0 || j >= a.length) return;
        [a[i], a[j]] = [a[j], a[i]]; set(a); draw();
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
  if (d.mode) { S.inkMode = d.mode; if (d.mode === "all") S.tool = "paint"; render(); return; }
  if (d.col) { S.paint = d.col === "none" ? "" : d.col; S.tool = "paint"; render(); return; }
  if (d.tool) { S.tool = d.tool; render(); return; }
  if (d.mid !== undefined) { const x = S.money.find((y) => y.id === d.mid); if (x) moneySheet(x); return; }
  if (d.mcat !== undefined) { const p = b.nextElementSibling, o = p.hidden; p.hidden = !o; b.setAttribute("aria-expanded", String(o)); return; }
  if (d.wf) {
    const [id, f] = d.wf.split("|"), w = S.wishMap[id] || {}, patch = { [f]: !w[f] };
    if (f === "wl" && patch.wl) patch.wh = false; if (f === "wh" && patch.wh) patch.wl = false;
    if (f === "nl" && patch.nl) patch.nh = false; if (f === "nh" && patch.nh) patch.nl = false;
    save(["wishlist", id], S.wishMap, id, patch); render(); return;
  }
  if (d.fxck) { const ym = `${S.month.getFullYear()}-${pad(S.month.getMonth() + 1)}`, cur = !!(S.flog[ym] || {}).paid?.[d.fxck]; save(["fixedlog", ym], S.flog, ym, { paid: { [d.fxck]: !cur } }); render(); return; }
  if (d.bstar) { const [id, n] = d.bstar.split("|"), cur = S.bookMap[id]?.rate || 0; save(["books", id], S.bookMap, id, { rate: cur === +n ? 0 : +n }); render(); return; }
  if (d.bw) { save(["bookwish", d.bw], S.bwishMap, d.bw, { done: !S.bwishMap[d.bw]?.done }); render(); return; }
  if (d.rm) { const [col, id] = d.rm.split("|"); if (confirm("이 항목을 삭제할까요?")) removeDoc(col, id); return; }
  const box = b.closest(".todos");
  switch (d.act) {
    case "openday": S.date = parse(date); S.view = "day"; rewatch(); render(); break;
    case "prev": case "next": { const n = d.act === "next" ? 1 : -1; S.date = addDays(S.date, (S.view === "week" ? 7 : 1) * n); rewatch(); render(); break; }
    case "today": S.date = new Date(); rewatch(); render(); break;
    case "view": S.view = S.view === "week" ? "day" : "week"; render(); break;
    case "calprev": case "calnext": { const n = d.act === "calnext" ? 1 : -1; const t = shiftMonth(S.date, n); S.date = new Date(t.getFullYear(), t.getMonth(), Math.min(S.date.getDate(), endOfMonth(t).getDate())); rewatch(); render(); break; }
    case "tadd": { const inp = b.closest(".td").querySelector(".tadd"); addTodo(inp); break; }
    case "tcycle": case "tdel": {
      const id = b.closest(".td").dataset.id, items = getTodos(box.dataset.scope, box.dataset.key);
      const next = d.act === "tdel" ? items.filter((t) => t.id !== id) : items.map((t) => (t.id === id ? { ...t, s: (t.s + 1) % 3 } : t));
      setTodos(box.dataset.scope, box.dataset.key, next); render(); break;
    }
    case "habits": habitSheet(); break;
    case "hprev": case "hnext": S.month = shiftMonth(S.month, d.act === "hnext" ? 1 : -1); rewatch(); render(); break;
    case "mprev": case "mnext": S.month = shiftMonth(S.month, d.act === "mnext" ? 1 : -1); S.money = []; rewatch(); render(); break;
    case "yprev": case "ynext": S.year += d.act === "ynext" ? 1 : -1; rewatch(); render(); break;
    case "wadd": { const id = uid(); save(["wishlist", id], S.wishMap, id, { date: ymd(new Date()), name: "", price: "", url: "", wl: false, wh: false, nl: false, nh: false, bought: false, ts: Date.now() }); render(); document.querySelector(`[data-wi="${id}|name"]`)?.focus(); break; }
    case "bkadd": addBook(b.previousElementSibling); break;
    case "bwadd": addBookWish(b.previousElementSibling); break;
    case "byprev": case "bynext": S.bookYear += d.act === "bynext" ? 1 : -1; render(); break;
    case "addmoney": moneySheet(); break;
    case "mcats": catSheet(); break;
    case "fixedsheet": fixedSheet(); break;
    case "imp": importLegacy(); break;
    case "logout": if (confirm("로그아웃할까요?")) { flushAll(); signOut(auth); } break;
  }
});
app.addEventListener("input", (e) => {
  const t = e.target, day = t.closest(".day");
  if (t.dataset.sf && day) {
    const [a, c] = t.dataset.sf.split(".");
    save(["days", day.dataset.date], S.days, day.dataset.date, c ? { [a]: { [c]: t.value } } : { [a]: t.value });
  } else if (t.dataset.ci !== undefined && day) {
    save(["days", day.dataset.date], S.days, day.dataset.date, { cells: { [t.dataset.ci]: { t: t.value } } });
  } else if (t.dataset.wi) {
    const [id, f] = t.dataset.wi.split("|"); save(["wishlist", id], S.wishMap, id, { [f]: t.value });
  } else if (t.dataset.bi) {
    const [id, f] = t.dataset.bi.split("|"); save(["books", id], S.bookMap, id, { [f]: t.value });
  } else if (t.dataset.bwi) {
    const [id, f] = t.dataset.bwi.split("|"); save(["bookwish", id], S.bwishMap, id, { [f]: t.value });
  } else if (t.dataset.rv) {
    const y = String(S.year);
    save(["review", y], S.review, y, { [t.dataset.rv]: t.value });
  } else if (t.dataset.in === "ttext") {
    const box = t.closest(".todos"), id = t.closest(".td").dataset.id;
    setTodos(box.dataset.scope, box.dataset.key, getTodos(box.dataset.scope, box.dataset.key).map((x) => (x.id === id ? { ...x, t: t.value } : x)));
  }
});
function removeDoc(col, id) {
  const store = { wishlist: S.wishMap, books: S.bookMap, bookwish: S.bwishMap }[col];
  const k = col + "/" + id; clearTimeout(tm[k]); delete pend[k]; if (store) delete store[id];
  deleteDoc(ref(col, id)).catch(console.error); render();
}
let lastAdd = { k: "", at: 0 };
const dupAdd = (k) => { const n = Date.now(); if (lastAdd.k === k && n - lastAdd.at < 800) return true; lastAdd = { k, at: n }; return false; };
function addBook(inp) {
  const title = inp?.value.trim(); if (!title || dupAdd("bk" + title)) return;
  const y = S.bookYear, t = ymd(new Date()), no = Math.max(0, ...bookList(y).map((b) => Number(b.no) || 0)) + 1, id = uid();
  save(["books", id], S.bookMap, id, { title, author: "", start: +t.slice(0, 4) === y ? t : `${y}-01-01`, end: "", rate: 0, comment: "", no, ts: Date.now() });
  render(); document.querySelector('[data-in="bkadd"]')?.focus();
}
function addBookWish(inp) {
  const title = inp?.value.trim(); if (!title || dupAdd("bw" + title)) return;
  const id = uid();
  save(["bookwish", id], S.bwishMap, id, { title, author: "", publisher: "", memo: "", done: false, ts: Date.now() });
  render(); document.querySelector('[data-in="bwadd"]')?.focus();
}
let lastTodo = { k: "", t: "", at: 0 };
function addTodo(inp) {
  const text = inp.value.trim(), box = inp.closest(".todos");
  if (!text || !box) return;
  const { scope, key } = box.dataset, k = scope + key;
  if (lastTodo.k === k && lastTodo.t === text && Date.now() - lastTodo.at < 800) return; // Enter와 change가 겹쳐 두 번 들어가는 것 방지
  lastTodo = { k, t: text, at: Date.now() };
  setTodos(scope, key, [...getTodos(scope, key), { id: uid(), t: text, s: 0 }]);
  render();
}
app.addEventListener("keydown", (e) => {
  const t = e.target;
  if ((t.dataset?.in === "bkadd" || t.dataset?.in === "bwadd") && (e.key === "Enter" || e.keyCode === 13) && !e.isComposing) { e.preventDefault(); (t.dataset.in === "bkadd" ? addBook : addBookWish)(t); return; }
  if (t.dataset?.in === "tadd" && (e.key === "Enter" || e.keyCode === 13) && !e.isComposing) {
    e.preventDefault(); addTodo(t);
    const box = t.closest(".todos");
    document.querySelector(`.todos[data-scope="${box.dataset.scope}"][data-key="${box.dataset.key}"] .tadd`)?.focus();
  }
});
app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.in === "jump" && t.value) { S.date = parse(t.value); rewatch(); render(); }
  else if (t.dataset.in === "tadd") addTodo(t); // 폰 키보드의 완료/엔터, 칸을 벗어날 때도 추가
  else if (t.dataset.fxa) { const ym = `${S.month.getFullYear()}-${pad(S.month.getMonth() + 1)}`; save(["fixedlog", ym], S.flog, ym, { amt: { [t.dataset.fxa]: Number(String(t.value).replace(/[^0-9.]/g, "")) || 0 } }); render(); }
  else if (t.dataset.in === "bkadd") addBook(t);
  else if (t.dataset.in === "bwadd") addBookWish(t);
  else if ((t.dataset.wi || t.dataset.bi) && t.type === "date") render(); // 날짜를 바꾸면 순서·해당 연도 목록을 다시 정리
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

async function importLegacy() {
  if (!confirm("기존 아티팩트의 가계부(12월 이후)와 Books 기록을 가져올까요? 한 번만 하세요.")) return;
  try {
    const D = (await import("./import-data.js?v=1")).default;
    const put = (c, r) => { const { id, ...data } = r; return setDoc(ref(c, id), data); };
    await Promise.all([...D.money.map((r) => put("money", r)), ...D.books.map((r) => put("books", r)), ...D.bookwish.map((r) => put("bookwish", r))]);
    try { localStorage.setItem("imported1", "1"); } catch (e) {}
    alert(`가져왔어요: 가계부 ${D.money.length}건, 책 ${D.books.length}권, 읽고 싶은 책 ${D.bookwish.length}권`); render();
  } catch (e) { console.error(e); alert("가져오지 못했어요.\n원인: " + (e && (e.code || e.message) || e) + "\n(import-data.js 파일이 GitHub에 올라가 있는지 확인해 주세요)"); }
}
