const firebaseConfig = {
  apiKey: "AIzaSyBxZYXhfJITj6VgHHHKoo58_T0kIYHRJ7U",
  authDomain: "://firebaseapp.com",
  projectId: "vuslat-a9bd5",
  storageBucket: "vuslat-a9bd5.firebasestorage.app",
  messagingSenderId: "757001180650",
  appId: "1:757001180650:web:98ed2b7bf251b5ed830e93",
  measurementId: "G-YTLE4CPMPH"
};

const CURRENCIES = {
  TRY: { symbol: "₺", name: "Türk Lirası" },
  USD: { symbol: "$", name: "ABD Doları" },
  EUR: { symbol: "€", name: "Euro" },
  GBP: { symbol: "£", name: "İngiliz Sterlini" },
  CHF: { symbol: "Fr", name: "İsviçre Frangı" },
  SAR: { symbol: "﷼", name: "Suudi Riyali" }
};

const DEFAULT_RATES = {
  TRY: 1, USD: 50.74, EUR: 54.80, GBP: 65.45, CHF: 58.10, SAR: 13.53
};

let state = {
  transactions: [], banks: [], debts: [], budgets: [],
  rates: JSON.parse(localStorage.getItem("kb_rates_v3") || "null") || { ...DEFAULT_RATES }
};
let dbOnline = false, idb = null;

const FS_BASE = "https://googleapis.com" +
  firebaseConfig.projectId + "/databases/(default)/documents";

async function fetchLiveRates() {
  if (!navigator.onLine) return;
  const urls = [
    "https://er-api.com",
    "https://frankfurter.app"
  ];
  for (const u of urls) {
    try {
      const r = await fetch(u, { cache: "no-store" });
      if (!r.ok) continue;
      const d = await r.json();
      if (d && d.rates) {
        ["USD", "EUR", "GBP", "CHF", "SAR"].forEach(c => {
          if (d.rates[c] > 0) state.rates[c] = Number((1 / d.rates[c]).toFixed(4));
        });
        if (!d.rates.SAR && state.rates.USD) {
          state.rates.SAR = Number((state.rates.USD / 3.75).toFixed(4));
        }
        localStorage.setItem("kb_rates_v3", JSON.stringify(state.rates));
        if (typeof window.renderAll === "function") window.renderAll();
        break;
      }
    } catch (_) {}
  }
}

function openIDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("KasaBendeDB", 1);
    r.onupgradeneeded = e => {
      const d = e.target.result;
      ["transactions", "banks", "debts", "budgets", "syncQueue"].forEach(s => {
        if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: "id" });
      });
    };
    r.onsuccess = e => { idb = e.target.result; res(idb); };
    r.onerror = e => rej(e);
  });
}

const idbPut = (s, it) => new Promise(res => {
  if (!idb) return res();
  const tx = idb.transaction(s, "readwrite");
  tx.objectStore(s).put(it);
  tx.oncomplete = () => res();
});
const idbDel = (s, id) => new Promise(res => {
  if (!idb) return res();
  const tx = idb.transaction(s, "readwrite");
  tx.objectStore(s).delete(id);
  tx.oncomplete = () => res();
});
const idbAll = (s) => new Promise(res => {
  if (!idb) return res([]);
  const r = idb.transaction(s, "readonly").objectStore(s).getAll();
  r.onsuccess = () => res(r.result || []);
  r.onerror = () => res([]);
});

async function fsWrite(col, rec) {
  const url = `${FS_BASE}/kb_${col}/${rec.id}?key=${firebaseConfig.apiKey}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { payload: { stringValue: JSON.stringify(rec) } } })
  });
  return res.ok;
}

async function fsRemove(col, id) {
  const url = `${FS_BASE}/kb_${col}/${id}?key=${firebaseConfig.apiKey}`;
  const res = await fetch(url, { method: "DELETE" });
  return res.ok;
}

async function connectFirebase() {
  updateNetUI(false);
  fetchLiveRates();
  if (!navigator.onLine) return;
  try {
    await syncFromFS();
    await flushQueue();
    dbOnline = true;
    updateNetUI(true);
  } catch (_) {
    dbOnline = false;
    updateNetUI(false);
  }
}

async function persistRecord(col, rec) {
  await idbPut(col, rec);
  if (navigator.onLine) {
    try {
      if (await fsWrite(col, rec)) { dbOnline = true; updateNetUI(true); return; }
    } catch (_) {}
  }
  await idbPut("syncQueue", { id: col + "_" + rec.id, act: "put", col, rec });
}

async function removeRecord(col, id) {
  await idbDel(col, id);
  if (navigator.onLine) {
    try {
      if (await fsRemove(col, id)) { dbOnline = true; updateNetUI(true); return; }
    } catch (_) {}
  }
  await idbPut("syncQueue", { id: col + "_" + id, act: "del", col, docId: id });
}

async function flushQueue() {
  if (!navigator.onLine) return;
  for (const q of await idbAll("syncQueue")) {
    try {
      const ok = q.act === "put" ? await fsWrite(q.col, q.rec) : await fsRemove(q.col, q.docId);
      if (ok) await idbDel("syncQueue", q.id);
    } catch (_) {}
  }
}

async function syncFromFS() {
  for (const col of ["transactions", "banks", "debts", "budgets"]) {
    const url = `${FS_BASE}/kb_${col}?key=${firebaseConfig.apiKey}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("FS_ERR");
    const data = await res.json();
    if (data.documents) {
      const arr = [];
      for (const doc of data.documents) {
        const raw = doc.fields?.payload?.stringValue;
        if (raw) { const obj = JSON.parse(raw); arr.push(obj); await idbPut(col, obj); }
      }
      state[col] = arr;
    }
  }
}

function updateNetUI(fbOk = dbOnline) {
  const dot = document.getElementById("netDot"), txt = document.getElementById("netText");
  if (navigator.onLine && fbOk) { dot.className = "dot on"; txt.textContent = "Çevrimiçi • Firestore"; }
  else if (navigator.onLine) { dot.className = "dot on"; txt.textContent = "Çevrimiçi • IndexedDB"; }
  else { dot.className = "dot"; txt.textContent = "Çevrimdışı • IndexedDB"; }
}


const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const todayISO = () => new Date().toISOString().slice(0, 10);
const toBase = (a, c) =>
  (Number(a) * (state.rates[c] || 1)) /
  (state.rates[document.getElementById("baseCurrency").value || "TRY"] || 1);
const fmt = (a, c) => {
  const cur = c || document.getElementById("baseCurrency").value || "TRY";
  return Number(a || 0).toLocaleString("tr-TR", {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  }) + " " + (CURRENCIES[cur]?.symbol || cur);
};
const esc = s => String(s || "").replace(/[&<>"']/g, m =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m])
);

function populateSelects() {
  ["incCurrency", "expCurrency", "cashCurrency", "bankCurrency",
   "debtCurrency", "recCurrency", "budCurrency"].forEach(id => {
    const el = document.getElementById(id), p = el.value || "TRY";
    el.innerHTML = Object.keys(CURRENCIES).map(c =>
      `<option value="${c}">${c} (${CURRENCIES[c].symbol})</option>`
    ).join("");
    el.value = p;
  });
  const accs = [`<option value="cash">💵 Ana Nakit Kasa</option>`]
    .concat(state.banks.map(b =>
      `<option value="bank:${b.id}">🏦 ${esc(b.name)} (${b.currency})</option>`
    )).join("");
  ["incAccount", "expAccount", "payAccount"].forEach(id => {
    const el = document.getElementById(id), p = el.value;
    el.innerHTML = accs;
    if (p) el.value = p;
  });
  const cats = Array.from(new Set(state.transactions.map(t => t.category)));
  const rc = document.getElementById("repCat"), p = rc.value || "all";
  rc.innerHTML = `<option value="all">Tümü</option>` +
    cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  rc.value = p;
}

const accountLabel = acc => (!acc || acc === "cash")
  ? "💵 Ana Nakit Kasa"
  : acc.startsWith("bank:")
    ? ("🏦 " + (state.banks.find(x => x.id === acc.slice(5))?.name || "Banka"))
    : acc;

window.saveTransaction = async (e, type) => {
  e.preventDefault();
  const p = type === "income" ? "inc" : "exp";
  const amount = parseFloat(document.getElementById(p + "Amount").value);
  if (!amount || amount <= 0) return alert("Geçerli tutar giriniz.");
  const editId = document.getElementById(p + "EditId").value;
  const rec = {
    id: editId || uid(), type, amount,
    currency: document.getElementById(p + "Currency").value,
    category: document.getElementById(p + "Category").value,
    account: document.getElementById(p + "Account").value,
    date: document.getElementById(p + "Date").value,
    desc: document.getElementById(p + "Desc").value.trim(),
    createdAt: Date.now()
  };
  if (editId) {
    const idx = state.transactions.findIndex(t => t.id === editId);
    if (idx > -1) state.transactions[idx] = rec;
  } else state.transactions.push(rec);
  await persistRecord("transactions", rec);
  window.resetTxForm(type);
  window.renderAll();
};
window.editTransaction = id => {
  const tx = state.transactions.find(t => t.id === id);
  if (!tx) return;
  window.switchSection(tx.type);
  const p = tx.type === "income" ? "inc" : "exp";
  document.getElementById(p + "FormTitle").textContent =
    tx.type === "income" ? "Geliri Düzenle" : "Gideri Düzenle";
  document.getElementById(p + "EditId").value = tx.id;
  document.getElementById(p + "Amount").value = tx.amount;
  document.getElementById(p + "Currency").value = tx.currency;
  document.getElementById(p + "Category").value = tx.category;
  document.getElementById(p + "Account").value = tx.account;
  document.getElementById(p + "Date").value = tx.date;
  document.getElementById(p + "Desc").value = tx.desc;
};

window.resetTxForm = type => {
  const p = type === "income" ? "inc" : "exp";
  document.getElementById(p + "FormTitle").textContent =
    type === "income" ? "Yeni Gelir Kaydı" : "Yeni Gider Kaydı";
  document.getElementById(p + "EditId").value = "";
  document.getElementById(type + "Form").reset();
  document.getElementById(p + "Date").value = todayISO();
};

window.deleteTransaction = async id => {
  if (!confirm("Silmek istediğinize emin misiniz?")) return;
  state.transactions = state.transactions.filter(t => t.id !== id);
  await removeRecord("transactions", id);
  window.renderAll();
};

window.saveCashMove = async e => {
  e.preventDefault();
  const amount = parseFloat(document.getElementById("cashAmount").value);
  const dir = document.getElementById("cashDir").value;
  if (!amount || amount <= 0) return alert("Geçerli tutar giriniz.");
  const rec = {
    id: uid(), type: dir, amount,
    currency: document.getElementById("cashCurrency").value,
    category: dir === "income" ? "Kasa Girişi" : "Kasa Çıkışı",
    account: "cash",
    date: document.getElementById("cashDate").value,
    desc: document.getElementById("cashDesc").value.trim(),
    createdAt: Date.now()
  };
  state.transactions.push(rec);
  await persistRecord("transactions", rec);
  e.target.reset();
  document.getElementById("cashDate").value = todayISO();
  window.renderAll();
};

window.saveBank = async e => {
  e.preventDefault();
  const rec = {
    id: uid(),
    name: document.getElementById("bankName").value.trim(),
    iban: document.getElementById("bankIban").value.trim(),
    currency: document.getElementById("bankCurrency").value,
    opening: parseFloat(document.getElementById("bankOpening").value) || 0
  };
  state.banks.push(rec);
  await persistRecord("banks", rec);
  e.target.reset();
  window.renderAll();
};

window.deleteBank = async id => {
  if (!confirm("Banka hesabını silmek istediğinize emin misiniz?")) return;
  state.banks = state.banks.filter(b => b.id !== id);
  await removeRecord("banks", id);
  window.renderAll();
};
window.saveDebtItem = async (e, kind) => {
  e.preventDefault();
  const p = kind === "debt" ? "debt" : "rec";
  const amount = parseFloat(document.getElementById(p + "Amount").value);
  if (!amount || amount <= 0) return alert("Geçerli tutar giriniz.");
  const rec = {
    id: uid(), kind, amount, paid: 0,
    party: document.getElementById(p + "Party").value.trim(),
    currency: document.getElementById(p + "Currency").value,
    due: document.getElementById(p + "Due").value,
    desc: document.getElementById(p + "Desc").value.trim()
  };
  state.debts.push(rec);
  await persistRecord("debts", rec);
  e.target.reset();
  window.renderAll();
};

window.openPayModal = id => {
  const it = state.debts.find(d => d.id === id);
  if (!it) return;
  const rem = Math.max(0, it.amount - it.paid);
  document.getElementById("payModalTitle").textContent =
    (it.kind === "debt" ? "Borç Ödemesi: " : "Tahsilat: ") + it.party;
  document.getElementById("payItemId").value = id;
  document.getElementById("payAmount").value = rem.toFixed(2);
  document.getElementById("payDate").value = todayISO();
  document.getElementById("payModal").style.display = "grid";
};

window.submitDebtPayment = async e => {
  e.preventDefault();
  const id = document.getElementById("payItemId").value;
  const amt = parseFloat(document.getElementById("payAmount").value);
  const it = state.debts.find(d => d.id === id);
  if (!it || !amt || amt <= 0 || amt > it.amount - it.paid + 0.001) {
    return alert("Hatalı tutar.");
  }
  it.paid = Number((it.paid + amt).toFixed(2));
  await persistRecord("debts", it);
  const tx = {
    id: uid(),
    type: it.kind === "debt" ? "expense" : "income",
    amount: amt, currency: it.currency,
    category: it.kind === "debt" ? "Borç Ödemesi" : "Alacak Tahsilatı",
    account: document.getElementById("payAccount").value,
    date: document.getElementById("payDate").value,
    desc: it.party, createdAt: Date.now()
  };
  state.transactions.push(tx);
  await persistRecord("transactions", tx);
  window.closeModal("payModal");
  window.renderAll();
};

window.deleteDebtItem = async id => {
  if (!confirm("Silmek istediğinize emin misiniz?")) return;
  state.debts = state.debts.filter(d => d.id !== id);
  await removeRecord("debts", id);
  window.renderAll();
};

window.saveBudget = async e => {
  e.preventDefault();
  const limit = parseFloat(document.getElementById("budLimit").value);
  const month = document.getElementById("budMonth").value;
  const category = document.getElementById("budCategory").value;
  const old = state.budgets.find(b => b.month === month && b.category === category);
  const rec = {
    id: old ? old.id : uid(), month, category, limit,
    currency: document.getElementById("budCurrency").value
  };
  if (old) Object.assign(old, rec); else state.budgets.push(rec);
  await persistRecord("budgets", rec);
  e.target.reset();
  document.getElementById("budMonth").value = todayISO().slice(0, 7);
  window.renderAll();
};

window.deleteBudget = async id => {
  if (!confirm("Bütçeyi silmek istediğinize emin misiniz?")) return;
  state.budgets = state.budgets.filter(b => b.id !== id);
  await removeRecord("budgets", id);
  window.renderAll();
};

function calcMetrics() {
  let totalInc = 0, totalExp = 0, cashBal = 0, bankBal = 0;
  let pendingDebt = 0, pendingRec = 0;
  state.transactions.forEach(t => {
    const v = toBase(t.amount, t.currency);
    if (t.type === "income") {
      totalInc += v;
      if (t.account === "cash") cashBal += v; else bankBal += v;
    } else {
      totalExp += v;
      if (t.account === "cash") cashBal -= v; else bankBal -= v;
    }
  });
  state.banks.forEach(b => bankBal += toBase(b.opening, b.currency));
  state.debts.forEach(d => {
    const r = toBase(Math.max(0, d.amount - d.paid), d.currency);
    if (d.kind === "debt") pendingDebt += r; else pendingRec += r;
  });
  return {
    totalBal: cashBal + bankBal, totalInc, totalExp,
    netProfit: totalInc - totalExp, cashBal, bankBal,
    pendingDebt, pendingRec
  };
}
function renderDashboard() {
  const m = calcMetrics();
  const kpis = [
    { t: "Toplam Bakiye", v: fmt(m.totalBal), c: m.totalBal >= 0 ? "pos" : "neg", s: "Kasa + Bankalar" },
    { t: "Toplam Gelir", v: fmt(m.totalInc), c: "pos", s: "Tüm gelirler" },
    { t: "Toplam Gider", v: fmt(m.totalExp), c: "neg", s: "Tüm giderler" },
    { t: "Net Kâr / Zarar", v: fmt(m.netProfit), c: m.netProfit >= 0 ? "pos" : "neg", s: m.netProfit >= 0 ? "Kâr" : "Zarar" },
    { t: "Kasa Bakiyesi", v: fmt(m.cashBal), c: "", s: "Nakit kasa" },
    { t: "Banka Bakiyesi", v: fmt(m.bankBal), c: "", s: state.banks.length + " hesap" },
    { t: "Bekleyen Borç", v: fmt(m.pendingDebt), c: "wrn", s: "Ödenecek" },
    { t: "Bekleyen Alacak", v: fmt(m.pendingRec), c: "pos", s: "Tahsil edilecek" }
  ];
  document.getElementById("dashKpis").innerHTML = kpis.map(k =>
    `<div class="card"><div class="kt">${k.t}</div>
     <div class="kv ${k.c}">${k.v}</div><div class="ks">${k.s}</div></div>`
  ).join("");

  const sorted = [...state.transactions]
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  document.getElementById("recentTxBody").innerHTML = sorted.length
    ? sorted.map(t => `<tr>
        <td>${t.date}</td>
        <td><span class="bdg ${t.type === "income" ? "bi" : "be"}">
          ${t.type === "income" ? "Gelir" : "Gider"}</span></td>
        <td>${esc(t.category)}</td>
        <td>${esc(accountLabel(t.account))}</td>
        <td>${esc(t.desc || "-")}</td>
        <td class="${t.type === "income" ? "pos" : "neg"}">
          <b>${fmt(t.amount, t.currency)}</b></td>
      </tr>`).join("")
    : `<tr><td colspan="6" style="text-align:center;
        color:var(--mut)">Henüz işlem yok.</td></tr>`;
  drawCharts();
}

function drawCharts() {
  const c1 = document.getElementById("mainChart");
  const ctx1 = c1.getContext("2d"), dpr = window.devicePixelRatio || 1;
  c1.width = c1.clientWidth * dpr; c1.height = 210 * dpr;
  ctx1.scale(dpr, dpr);
  const W = c1.clientWidth, H = 210;
  ctx1.clearRect(0, 0, W, H);
  const months = [], now = new Date();
  for (let i = 5; i >= 0; i--) {
    months.push(new Date(now.getFullYear(), now.getMonth() - i, 1)
      .toISOString().slice(0, 7));
  }
  const incD = months.map(m => state.transactions
    .filter(t => t.type === "income" && t.date.startsWith(m))
    .reduce((s, t) => s + toBase(t.amount, t.currency), 0));
  const expD = months.map(m => state.transactions
    .filter(t => t.type === "expense" && t.date.startsWith(m))
    .reduce((s, t) => s + toBase(t.amount, t.currency), 0));
  const maxV = Math.max(10, ...incD, ...expD);
  const pad = 28, slot = (W - pad * 2) / 6, bw = Math.min(18, slot * 0.3);
  months.forEach((m, i) => {
    const cx = pad + slot * i + slot / 2;
    const h1 = ((H - pad * 2) * incD[i]) / maxV;
    const h2 = ((H - pad * 2) * expD[i]) / maxV;
    ctx1.fillStyle = "#10b981"; ctx1.fillRect(cx - bw - 2, H - pad - h1, bw, h1);
    ctx1.fillStyle = "#f43f5e"; ctx1.fillRect(cx + 2, H - pad - h2, bw, h2);
    ctx1.fillStyle = "#94a3b8"; ctx1.font = "10px sans-serif";
    ctx1.textAlign = "center";
    ctx1.fillText(m.slice(5) + "/" + m.slice(2, 4), cx, H - 8);
  });

  const c2 = document.getElementById("catChart"), ctx2 = c2.getContext("2d");
  c2.width = c2.clientWidth * dpr; c2.height = 210 * dpr;
  ctx2.scale(dpr, dpr);
  const W2 = c2.clientWidth, H2 = 210;
  ctx2.clearRect(0, 0, W2, H2);
  const cm = {};
  state.transactions.filter(t => t.type === "expense").forEach(t =>
    cm[t.category] = (cm[t.category] || 0) + toBase(t.amount, t.currency)
  );
  const ent = Object.entries(cm).sort((a, b) => b - a);
  const tot = ent.reduce((s, e) => s + e, 0);
  const pal = ["#38bdf8", "#818cf8", "#f43f5e", "#f59e0b", "#10b981", "#ec4899"];
  if (!tot) {
    ctx2.fillStyle = "#94a3b8"; ctx2.font = "12px sans-serif";
    ctx2.textAlign = "center";
    ctx2.fillText("Gider kaydı bekleniyor.", W2 / 2, H2 / 2);
    return;
  }
  let ang = -Math.PI / 2;
  const r = Math.min(W2 * 0.25, 65), cx2 = r + 20, cy2 = H2 / 2;
  ent.forEach(([cat, val], i) => {
    const sl = (val / tot) * Math.PI * 2;
    ctx2.beginPath(); ctx2.moveTo(cx2, cy2);
    ctx2.arc(cx2, cy2, r, ang, ang + sl);
    ctx2.fillStyle = pal[i % pal.length]; ctx2.fill(); ang += sl;
    if (i < 5) {
      const ly = 28 + i * 25;
      ctx2.fillStyle = pal[i % pal.length];
      ctx2.fillRect(cx2 + r + 16, ly - 8, 9, 9);
      ctx2.fillStyle = "#e2e8f0"; ctx2.font = "11px sans-serif";
      ctx2.textAlign = "left";
      ctx2.fillText(`${cat} (%${Math.round((val / tot) * 100)})`, cx2 + r + 30, ly);
    }
  });
  ctx2.beginPath(); ctx2.arc(cx2, cy2, r * 0.52, 0, Math.PI * 2);
  ctx2.fillStyle = "#0e1525"; ctx2.fill();
}
function renderTables() {
  ["income", "expense"].forEach(tp => {
    const rows = state.transactions
      .filter(t => t.type === tp)
      .sort((a, b) => b.date.localeCompare(a.date));
    document.getElementById(tp + "TableBody").innerHTML = rows.length
      ? rows.map(t => `<tr>
          <td>${t.date}</td>
          <td>${esc(t.category)}</td>
          <td>${esc(accountLabel(t.account))}</td>
          <td>${esc(t.desc || "-")}</td>
          <td class="${tp === "income" ? "pos" : "neg"}">
            <b>${fmt(t.amount, t.currency)}</b>
          </td>
          <td>
            <button class="btn b-gho b-sm"
              onclick="editTransaction('${t.id}')">✏️</button>
            <button class="btn b-err b-sm"
              onclick="deleteTransaction('${t.id}')">🗑️</button>
          </td>
        </tr>`).join("")
      : `<tr><td colspan="6" style="text-align:center;
          color:var(--mut)">Kayıt yok.</td></tr>`;
  });

  const cTxs = state.transactions
    .filter(t => t.account === "cash")
    .sort((a, b) => b.date.localeCompare(a.date));
  const byC = {};
  cTxs.forEach(t => {
    byC[t.currency] = (byC[t.currency] || 0) +
      (t.type === "income" ? t.amount : -t.amount);
  });
  document.getElementById("cashKpis").innerHTML =
    `<div class="card"><div class="kt">Toplam Kasa</div>
     <div class="kv pos">${fmt(calcMetrics().cashBal)}</div></div>` +
    Object.entries(byC).map(([c, v]) => `
      <div class="card"><div class="kt">${c} Kasa</div>
      <div class="kv ${v >= 0 ? "pos" : "neg"}">${fmt(v, c)}</div>
      </div>`).join("");

  document.getElementById("cashTableBody").innerHTML = cTxs.length
    ? cTxs.map(t => `<tr>
        <td>${t.date}</td>
        <td><span class="bdg ${t.type === "income" ? "bi" : "be"}">
          ${t.type === "income" ? "Giriş" : "Çıkış"}</span></td>
        <td>${esc(t.desc || t.category)}</td>
        <td class="${t.type === "income" ? "pos" : "neg"}">
          <b>${fmt(t.amount, t.currency)}</b></td>
        <td><button class="btn b-err b-sm"
          onclick="deleteTransaction('${t.id}')">🗑️</button></td>
      </tr>`).join("")
    : `<tr><td colspan="5" style="text-align:center;
        color:var(--mut)">Hareket yok.</td></tr>`;

  document.getElementById("bankCardsGrid").innerHTML = state.banks.length
    ? state.banks.map(b => {
        const net = state.transactions
          .filter(t => t.account === "bank:" + b.id)
          .reduce((s, t) => s + (t.type === "income" ? t.amount : -t.amount),
            Number(b.opening || 0));
        return `<div class="card"><div class="row-h"><div>
          <div class="kt">${esc(b.name)}</div>
          <div class="kv ${net >= 0 ? "pos" : "neg"}">
            ${fmt(net, b.currency)}</div>
          <div class="ks">${esc(b.iban || "-")}</div></div>
          <button class="btn b-err b-sm"
            onclick="deleteBank('${b.id}')">🗑️</button>
        </div></div>`;
      }).join("")
    : `<div class="card"><p style="color:var(--mut);
        font-size:12px">Banka hesabı yok.</p></div>`;

  const bTxs = state.transactions
    .filter(t => t.account?.startsWith("bank:"))
    .sort((a, b) => b.date.localeCompare(a.date));
  document.getElementById("bankTxBody").innerHTML = bTxs.length
    ? bTxs.map(t => `<tr>
        <td>${t.date}</td>
        <td>${esc(accountLabel(t.account))}</td>
        <td><span class="bdg ${t.type === "income" ? "bi" : "be"}">
          ${t.type === "income" ? "Giriş" : "Çıkış"}</span></td>
        <td>${esc(t.category)}</td>
        <td>${esc(t.desc || "-")}</td>
        <td class="${t.type === "income" ? "pos" : "neg"}">
          <b>${fmt(t.amount, t.currency)}</b></td>
      </tr>`).join("")
    : `<tr><td colspan="6" style="text-align:center;
        color:var(--mut)">Hareket yok.</td></tr>`;

  [["debt", "debtTableBody", "Öde"],
   ["receivable", "recTableBody", "Tahsil Et"]].forEach(([k, bid, lbl]) => {
    const list = state.debts
      .filter(d => d.kind === k)
      .sort((a, b) => a.due.localeCompare(b.due));
    document.getElementById(bid).innerHTML = list.length
      ? list.map(d => {
          const rem = Math.max(0, d.amount - d.paid);
          const done = rem <= 0.009;
          const late = !done && d.due < todayISO();
          return `<tr>
            <td><b>${esc(d.party)}</b></td>
            <td>${d.due}</td>
            <td>${fmt(d.amount, d.currency)}</td>
            <td class="pos">${fmt(d.paid, d.currency)}</td>
            <td class="${done ? "" : "wrn"}">
              <b>${fmt(rem, d.currency)}</b></td>
            <td><span class="bdg ${done ? "bi" : late ? "be" : "bw"}">
              ${done ? "Kapandı" : late ? "Gecikmiş" : "Açık"}</span></td>
            <td>${!done ? `<button class="btn b-pri b-sm"
              onclick="openPayModal('${d.id}')">${lbl}</button> ` : ""}
              <button class="btn b-err b-sm"
              onclick="deleteDebtItem('${d.id}')">🗑️</button></td>
          </tr>`;
        }).join("")
      : `<tr><td colspan="7" style="text-align:center;
          color:var(--mut)">Kayıt yok.</td></tr>`;
  });

  document.getElementById("budgetCardsGrid").innerHTML = state.budgets.length
    ? state.budgets.map(b => {
        const sp = state.transactions
          .filter(t => t.type === "expense" &&
            t.category === b.category && t.date.startsWith(b.month))
          .reduce((s, t) => s + toBase(t.amount, t.currency), 0);
        const lm = toBase(b.limit, b.currency);
        const pct = lm > 0 ? Math.min(100, Math.round((sp / lm) * 100)) : 0;
        const ov = sp > lm;
        return `<div class="card"><div class="row-h">
          <span class="kt">${esc(b.category)} • ${b.month}</span>
          <button class="btn b-err b-sm"
            onclick="deleteBudget('${b.id}')">🗑️</button></div>
          <div class="kv ${ov ? "neg" : ""}" style="font-size:16px">
            ${fmt(sp)} / ${fmt(lm)}</div>
          <div class="pb"><div class="pf" style="width:${pct}%;
            ${ov ? "background:var(--err)" : ""}"></div></div>
          <div class="ks">
            ${ov ? "⚠️ Limit aşıldı!" : `Kullanım: %${pct}`}</div>
        </div>`;
      }).join("")
    : `<div class="card"><p style="color:var(--mut);
        font-size:12px">Bütçe hedefi yok.</p></div>`;
}
window.renderCashflow = () => {
  const mode = document.getElementById("cfPeriod").value;
  const b = {};
  state.transactions.forEach(t => {
    let k = t.date;
    if (mode === "monthly") k = t.date.slice(0, 7);
    else if (mode === "weekly") {
      const d = new Date(t.date);
      d.setDate(d.getDate() - (d.getDay() || 7) + 1);
      k = d.toISOString().slice(0, 10) + " Haftası";
    }
    if (!b[k]) b[k] = { i: 0, e: 0 };
    const v = toBase(t.amount, t.currency);
    if (t.type === "income") b[k].i += v; else b[k].e += v;
  });
  let cum = 0;
  const keys = Object.keys(b).sort();
  document.getElementById("cashflowBody").innerHTML = keys.length
    ? keys.map(k => {
        const net = b[k].i - b[k].e;
        cum += net;
        return `<tr>
          <td><b>${k}</b></td>
          <td class="pos">+${fmt(b[k].i)}</td>
          <td class="neg">-${fmt(b[k].e)}</td>
          <td class="${net >= 0 ? "pos" : "neg"}"><b>${fmt(net)}</b></td>
          <td><b>${fmt(cum)}</b></td>
        </tr>`;
      }).join("")
    : `<tr><td colspan="5" style="text-align:center;
        color:var(--mut)">Veri yok.</td></tr>`;
};

window.renderPnL = () => {
  const s = document.getElementById("pnlStart").value;
  const e = document.getElementById("pnlEnd").value;
  const list = state.transactions
    .filter(t => (!s || t.date >= s) && (!e || t.date <= e));
  const ic = {}, ec = {};
  let ti = 0, te = 0;
  list.forEach(t => {
    const v = toBase(t.amount, t.currency);
    if (t.type === "income") { ti += v; ic[t.category] = (ic[t.category] || 0) + v; }
    else { te += v; ec[t.category] = (ec[t.category] || 0) + v; }
  });
  const net = ti - te;
  const mrg = ti > 0 ? ((net / ti) * 100).toFixed(1) : "0.0";
  document.getElementById("pnlContent").innerHTML =
    `<div class="g2"><div><h4 style="color:var(--ok);margin-bottom:6px">
      GELİRLER</h4><table><tbody>` +
    Object.entries(ic).map(([c, v]) =>
      `<tr><td>${esc(c)}</td><td class="pos" style="text-align:right">
       ${fmt(v)}</td></tr>`).join("") +
    `<tr><th>TOPLAM GELİR</th><th class="pos" style="text-align:right">
     ${fmt(ti)}</th></tr></tbody></table></div>
     <div><h4 style="color:var(--err);margin-bottom:6px">GİDERLER</h4>
     <table><tbody>` +
    Object.entries(ec).map(([c, v]) =>
      `<tr><td>${esc(c)}</td><td class="neg" style="text-align:right">
       ${fmt(v)}</td></tr>`).join("") +
    `<tr><th>TOPLAM GİDER</th><th class="neg" style="text-align:right">
     ${fmt(te)}</th></tr></tbody></table></div></div>
     <div class="card" style="background:var(--elev);
       display:flex;justify-content:space-between">
       <div><span class="kt">NET KÂR / ZARAR</span>
       <div class="kv ${net >= 0 ? "pos" : "neg"}">${fmt(net)}</div></div>
       <div><span class="kt">KÂR MARJI</span>
       <div class="kv">${mrg}%</div></div></div>`;
};

const getFilteredReports = () => {
  const s = document.getElementById("repStart").value;
  const e = document.getElementById("repEnd").value;
  const tp = document.getElementById("repType").value;
  const cat = document.getElementById("repCat").value;
  return state.transactions.filter(t =>
    (!s || t.date >= s) && (!e || t.date <= e) &&
    (tp === "all" || t.type === tp) && (cat === "all" || t.category === cat)
  ).sort((a, b) => b.date.localeCompare(a.date));
};

window.renderReports = () => {
  const rows = getFilteredReports();
  const inc = rows.filter(t => t.type === "income")
    .reduce((s, t) => s + toBase(t.amount, t.currency), 0);
  const exp = rows.filter(t => t.type === "expense")
    .reduce((s, t) => s + toBase(t.amount, t.currency), 0);
  document.getElementById("reportSummary").innerHTML =
    `Kayıt: ${rows.length} | <span class="pos">Gelir: ${fmt(inc)}</span> |
     <span class="neg">Gider: ${fmt(exp)}</span> | Net: ${fmt(inc - exp)}`;
  document.getElementById("reportTableBody").innerHTML = rows.length
    ? rows.map(t => `<tr>
        <td>${t.date}</td>
        <td><span class="bdg ${t.type === "income" ? "bi" : "be"}">
          ${t.type === "income" ? "Gelir" : "Gider"}</span></td>
        <td>${esc(t.category)}</td>
        <td>${esc(accountLabel(t.account))}</td>
        <td>${esc(t.desc || "-")}</td>
        <td>${fmt(t.amount, t.currency)}</td>
        <td class="${t.type === "income" ? "pos" : "neg"}">
          <b>${fmt(toBase(t.amount, t.currency))}</b></td>
        <td>
          <button class="btn b-gho b-sm"
            onclick="editTransaction('${t.id}')">✏️</button>
          <button class="btn b-err b-sm"
            onclick="deleteTransaction('${t.id}')">🗑️</button>
        </td></tr>`).join("")
    : `<tr><td colspan="8" style="text-align:center;
        color:var(--mut)">Kayıt yok.</td></tr>`;
};

window.resetReportFilters = () => {
  ["repStart", "repEnd"].forEach(id => document.getElementById(id).value = "");
  document.getElementById("repType").value = "all";
  document.getElementById("repCat").value = "all";
  window.renderReports();
};

window.exportCSV = () => {
  const lines = ["Tarih;Tur;Kategori;Hesap;Aciklama;Tutar;Birim"].concat(
    getFilteredReports().map(t => [
      t.date, t.type === "income" ? "Gelir" : "Gider", t.category,
      accountLabel(t.account), `"${(t.desc || "").replace(/"/g, '""')}"`,
      String(t.amount).replace(".", ","), t.currency
    ].join(";"))
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" })
  );
  a.download = `KasaBende_${todayISO()}.csv`;
  a.click();
};

window.switchSection = sec => {
  document.querySelectorAll(".sec").forEach(el => el.classList.remove("active"));
  document.getElementById("sec-" + sec).classList.add("active");
  document.querySelectorAll(".nav-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.sec === sec);
    if (b.dataset.sec === sec) {
      document.getElementById("pageTitle").textContent =
        b.textContent.replace(/^[^\s]+\s/, "");
    }
  });
  document.getElementById("sidebar").classList.remove("open");
  if (sec === "dashboard") drawCharts();
};

window.toggleSidebar = () =>
  document.getElementById("sidebar").classList.toggle("open");
window.closeModal = id =>
  document.getElementById(id).style.display = "none";

window.openRateModal = () => {
  document.getElementById("rateInputs").innerHTML = Object.keys(CURRENCIES)
    .filter(c => c !== "TRY")
    .map(c => `<div class="fld"><label>1 ${c} = ? TRY</label>
      <input type="number" step="0.0001" id="rate_${c}"
      value="${state.rates[c]}" /></div>`).join("");
  document.getElementById("rateModal").style.display = "grid";
};

window.saveRates = () => {
  Object.keys(CURRENCIES).filter(c => c !== "TRY").forEach(c => {
    const v = parseFloat(document.getElementById("rate_" + c).value);
    if (v > 0) state.rates[c] = v;
  });
  localStorage.setItem("kb_rates", JSON.stringify(state.rates));
  window.closeModal("rateModal");
  window.renderAll();
};

window.renderAll = () => {
  populateSelects();
  renderDashboard();
  renderTables();
  window.renderCashflow();
  window.renderPnL();
  window.renderReports();
};

(async function init() {
  document.getElementById("todayDate").textContent =
    new Date().toLocaleDateString("tr-TR", {
      weekday: "long", year: "numeric", month: "long", day: "numeric"
    });
  ["incDate", "expDate", "cashDate", "debtDue", "recDue"].forEach(id =>
    document.getElementById(id).value = todayISO()
  );
  document.getElementById("budMonth").value = todayISO().slice(0, 7);
  document.querySelectorAll(".nav-btn").forEach(b =>
    b.addEventListener("click", () => window.switchSection(b.dataset.sec))
  );

  await openIDB();
  state.transactions = await idbAll("transactions");
  state.banks = await idbAll("banks");
  state.debts = await idbAll("debts");
  state.budgets = await idbAll("budgets");

  window.renderAll();
  await connectFirebase();
  window.renderAll();

  window.addEventListener("online", async () => {
    updateNetUI(); await flushQueue(); await syncFromFS(); window.renderAll();
  });
  window.addEventListener("offline", () => updateNetUI(false));
  window.addEventListener("resize", drawCharts);
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
