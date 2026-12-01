// Calcoli finanziari di Borsa Monitor v5.
// Tutto è una stima basata sui dati letti da Borsa Italiana e sui parametri inseriti per ogni titolo.
import { num } from "./bi.mjs";

const DAY = 86400000;
const utc = (y, m, d) => new Date(Date.UTC(y, m, d));

// Variabili facoltative: valore numerico con il punto decimale (es. 0.25). Se mancano o sono scritte male si usa il predefinito.
export const OPZIONALI = [
  { nome: "PRICE_ALERT_DELTA", def: 0.04, unit: "€", range: "maggiore di 0 e fino a 100", ok: (v) => v > 0 && v <= 100, desc: "variazione in € oltre cui la cella diventa gialla" },
  { nome: "ECB_SHOCK_PCT", def: 0.25, unit: "punti %", range: "da 0 a 10", ok: (v) => v >= 0 && v <= 10, desc: "aumento dei tassi BCE in punti % (Prezzo target)" },
  { nome: "EQUITY_DROP_PCT", def: 5, unit: "%", range: "da 0 a meno di 100", ok: (v) => v >= 0 && v < 100, desc: "storno del mercato azionario in % (Prezzo target)" },
  { nome: "ETF_HORIZON_YEARS", def: 5, unit: "anni", range: "maggiore di 0 e fino a 50", ok: (v) => v > 0 && v <= 50, desc: "anni di costi di gestione degli ETF nel Prezzo reale" },
  { nome: "ASSUMED_INFLATION_PCT", def: 2, unit: "%", range: "da 0 a 30", ok: (v) => v >= 0 && v <= 30, desc: "inflazione ipotizzata per il valore nominale dei BTP€i" },
  { nome: "BOLLO_PCT", def: 0.2, unit: "% annuo", range: "da 0 a 5", ok: (v) => v >= 0 && v <= 5, desc: "imposta di bollo annua sul valore dei titoli (%)" },
];
// Precedenza: valore impostato a schermo (overrides) > variabile d'ambiente di Netlify > valore predefinito
export function envNum(nome, overrides = {}) {
  const o = OPZIONALI.find((x) => x.nome === nome);
  const ov = overrides?.[nome];
  if (typeof ov === "number" && Number.isFinite(ov) && o.ok(ov)) return { valore: ov, stato: "schermo", raw: String(ov) };
  const raw = process.env[nome];
  const t = raw === undefined ? "" : String(raw).trim();
  if (!t) return { valore: o.def, stato: "default", raw: "" };
  if (!/^\d+(\.\d+)?$/.test(t) || !o.ok(Number(t))) return { valore: o.def, stato: "errore", raw: t };
  return { valore: Number(t), stato: "ok", raw: t, spazi: raw !== t };
}

export function envSettings(overrides = {}) {
  return {
    shockPct: envNum("ECB_SHOCK_PCT", overrides).valore, // aumento tassi BCE (punti %)
    equityDropPct: envNum("EQUITY_DROP_PCT", overrides).valore, // storno azionario (%)
    horizon: envNum("ETF_HORIZON_YEARS", overrides).valore, // anni per capitalizzare i costi di gestione degli ETF
    inflationPct: envNum("ASSUMED_INFLATION_PCT", overrides).valore, // inflazione attesa (solo per il valore nominale indicativo)
    bolloPct: envNum("BOLLO_PCT", overrides).valore, // imposta di bollo annua (%)
  };
}

// Elenco dei parametri per la schermata "Parametri di calcolo": valore in uso, da dove arriva e valore che varrebbe senza quello impostato a schermo
export function paramInfo(overrides = {}) {
  return OPZIONALI.map((o) => {
    const eff = envNum(o.nome, overrides), base = envNum(o.nome);
    return {
      nome: o.nome, desc: o.desc, unit: o.unit, range: o.range, def: o.def,
      valore: eff.valore, schermo: eff.stato === "schermo" ? eff.valore : null,
      fonte: eff.stato === "schermo" ? "schermo" : base.stato === "ok" ? "variabile Netlify" : "predefinito",
      senzaSchermo: base.valore, fonteSenzaSchermo: base.stato === "ok" ? "variabile Netlify" : "predefinito",
    };
  });
}

export function parseDate(s) {
  if (!s) return null;
  const t = String(s).trim();
  let m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return utc(+m[1], +m[2] - 1, +m[3]);
  m = t.match(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
  if (m) {
    let y = +m[3];
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    return utc(y, +m[2] - 1, +m[1]);
  }
  return null;
}

function addBusinessDays(d, n) {
  const x = new Date(d.getTime());
  let left = n;
  while (left > 0) {
    x.setUTCDate(x.getUTCDate() + 1);
    const wd = x.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return x;
}

function addMonths(base, n, anchorDay) {
  const y = base.getUTCFullYear(), m = base.getUTCMonth() + n;
  const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return utc(y, m, Math.min(anchorDay, dim));
}

// Date cedola future (dates) e ultima cedola staccata (prev)
function schedule(maturity, freq, settle) {
  const step = 12 / freq, anchor = maturity.getUTCDate();
  const dates = [];
  let i = 0, d = maturity;
  while (d > settle && i < 500) {
    dates.unshift(d);
    i++;
    d = addMonths(maturity, -step * i, anchor);
  }
  return { prev: d, dates };
}

const cashflows = (c, freq, dates) => dates.map((d, i) => ({ d, cf: c / freq + (i === dates.length - 1 ? 100 : 0) }));
const pv = (y, cfs, settle) => cfs.reduce((s, x) => s + x.cf / Math.pow(1 + y, (x.d - settle) / (365 * DAY)), 0);
function solveYield(dirty, cfs, settle) {
  let lo = -0.5, hi = 3;
  if (pv(lo, cfs, settle) < dirty || pv(hi, cfs, settle) > dirty) return null;
  for (let k = 0; k < 90; k++) {
    const mid = (lo + hi) / 2;
    if (pv(mid, cfs, settle) > dirty) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---- Tipo del titolo ----
export function detectType(inst, fullName, fields = {}) {
  const name = String(fullName || inst.name || "").toUpperCase();
  const cc = String(inst.isin || "").slice(0, 2);
  const k = inst.kind;
  if (k === "stock") return { label: "AZIONE", sub: "" };
  if (k === "etf") return { label: "ETF", sub: etfSub(inst, name, fields) };
  const struttura = String(fields["Struttura Bond"] || "");
  const linker = k === "btpi" || /inflaz|indicizz|linked/i.test(struttura) || /€\s?I\b|\bIND\b|INDICIZZ|INFLAZ|LINKED|BTP\s?I\b|OAT\s?€?I/.test(name);
  if (k === "bond") return { label: "OBBLIGAZIONE", sub: "" };
  if (cc === "IT") {
    if (linker) return { label: "BTP€i", sub: "indicizzato all'inflazione" };
    if (/ITALIA/.test(name)) return { label: "BTP Italia", sub: "" };
    if (/\bCCT/.test(name)) return { label: "CCT", sub: "" };
    if (/\bBOT\b/.test(name)) return { label: "BOT", sub: "" };
    return { label: "BTP", sub: "tasso fisso" };
  }
  if (cc === "FR") return { label: linker ? "OAT€i" : "OAT", sub: "Francia" };
  if (cc === "DE") return { label: /BOBL/.test(name) ? "BOBL" : /SCHATZ|BKO/.test(name) ? "SCHATZ" : "BUND", sub: "Germania" };
  if (cc === "ES") return { label: "BONOS", sub: "Spagna" };
  return { label: "TITOLO DI STATO", sub: cc };
}
// Classe dell'ETF: parametro manuale, poi i dati di Borsa Italiana ("Classe", "Area Benchmark"), poi il nome
function etfClass(inst, name, f = {}) {
  if (inst.etfClass) return inst.etfClass;
  const cls = String(f["Classe"] || ""), area = String(f["Area Benchmark"] || "");
  if (/obbligaz/i.test(cls)) return "bond";
  if (/azion/i.test(cls)) return "equity";
  if (/BOND|GOVERNMENT|CORPORATE|INFLATION|OBBLIG/i.test(area)) return "bond";
  if (/EQUITY|AZION/i.test(area)) return "equity";
  return /BOND|GOVT|GOVERNMENT|GOVERNATIV|TREASURY|OBBLIG|CORP|INFLATION|LINKED|BTP|GILT|AGGREGATE|CREDIT/i.test(name) ? "bond" : "equity";
}
function etfSub(inst, name, f = {}) {
  const area = String(f["Area Benchmark"] || "");
  if (etfClass(inst, name, f) === "equity") return /INFRA|THEM|SECTOR|SETTOR/i.test(name) ? "azionario tematico" : "azionario";
  if (/CORPORATE/i.test(area) || /CORP|CREDIT/i.test(name)) return "obbligazionario corporate";
  if (/INFLATION/i.test(area) || /INFLAT|LINKED|INDICIZZ/i.test(name)) return "obbligazionario indicizzato";
  return "obbligazionario governativo";
}
function estimateDuration(name) {
  const m = name.match(/(\d{1,2})\s*[-–]\s*(\d{1,2})\s*(?:Y|YR|YRS|ANNI)?/i);
  if (m) {
    const mid = (+m[1] + +m[2]) / 2;
    return +(mid * (mid <= 3 ? 0.95 : mid <= 7 ? 0.9 : mid <= 12 ? 0.85 : 0.68)).toFixed(1);
  }
  if (/CORP|CREDIT/i.test(name)) return 4.5;
  return /GOVT|GOVERNMENT|GOVERNATIV|TREASURY|INFLAT|LINKED/i.test(name) ? 7 : 6;
}

const keyVal = (f, re) => { const k = Object.keys(f || {}).find((k) => re.test(k)); return k ? f[k] : null; };
const parseFreq = (s) => {
  if (!s) return null;
  if (/seme/i.test(s)) return 2; if (/trime/i.test(s)) return 4; if (/annu/i.test(s)) return 1;
  const n = num(s); return [1, 2, 4].includes(n) ? n : null;
};
const opt = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(+v) ? +v : null);

export function calcOne(inst, q, env, settle = new Date()) {
  const f = q?.fields || {};
  const type = detectType(inst, q?.fullName, f);
  const out = { type: type.label, sub: type.sub, notes: [], missing: [], parts: [], auto: {} };
  if (!q || q.error || q.last == null) return { ...out, nd: true };
  const iss = q.issuer || {};
  const last = q.last;
  const shock = env.shockPct / 100;
  const name = String(q.fullName || inst.name || "").toUpperCase();

  // ---- spread denaro/lettera: si compra al prezzo in lettera ----
  const ask = num(keyVal(f, /^prezzo vendita|lettera/i));
  const bid = num(keyVal(f, /^prezzo acquisto|denaro/i));
  const spreadManual = opt(inst.spread);
  let base = last, baseSrc = "ultimo";
  if (ask != null && ask > 0) { base = ask; baseSrc = "lettera"; }
  else if (spreadManual != null && spreadManual > 0) { base = last * (1 + spreadManual / 200); baseSrc = "spread manuale"; }
  const spreadCost = base - last;
  out.base = base; out.baseSrc = baseSrc; out.spreadCost = spreadCost;
  if (ask != null && bid != null && ask >= bid) out.spreadPct = ((ask - bid) / ((ask + bid) / 2)) * 100;
  out.auto.ask = ask; out.auto.bid = bid; out.auto.spreadPct = out.spreadPct ?? null;
  if (baseSrc === "ultimo") out.notes.push("Spread denaro/lettera non disponibile da Borsa Italiana: non incluso. Puoi indicare uno spread stimato in Titoli → Spread %.");
  else if (baseSrc === "lettera") out.notes.push(`Spread: si acquista al prezzo in lettera ${ask} invece dell'ultimo ${last}.`);
  else out.notes.push(`Spread stimato manualmente (${spreadManual}%): prezzo di acquisto ${base.toFixed(4)}.`);

  const bollo = opt(inst.bollo) ?? env.bolloPct;
  out.auto.bollo = env.bolloPct;
  out.borsaYield = num(keyVal(f, /rendimento effettivo.*lordo|rendimento effettivo|rend.*lordo/i));

  /* ---------- Titoli di stato / obbligazioni ---------- */
  if (inst.kind === "btp" || inst.kind === "btpi" || inst.kind === "bond") {
    const linker = type.label.includes("€i") || inst.kind === "btpi";
    const maturityAuto = parseDate(keyVal(f, /^(data )?scadenza$/i));
    const maturity = inst.maturity ? parseDate(inst.maturity) : maturityAuto;
    const freq = opt(inst.freq) || parseFreq(keyVal(f, /frequenza|periodicit/i)) || (type.label.startsWith("BTP") || type.label === "CCT" ? 2 : 1);
    const annual = num(keyVal(f, /cedola.*(su base )?annu/i));
    const periodal = num(keyVal(f, /cedola.*period/i));
    const couponAuto = annual ?? (periodal != null ? periodal * freq : null) ?? (() => { const m = name.match(/(\d+[,.]\d+)\s*%/); return m ? num(m[1]) : null; })();
    const coupon = opt(inst.coupon) ?? couponAuto;
    out.auto.coupon = couponAuto; out.auto.maturity = maturityAuto ? maturityAuto.toISOString().slice(0, 10) : null;
    let ratio = 1;
    if (linker) {
      const r = opt(inst.indexRatio) ?? num(keyVal(f, /coefficiente/i));
      if (r && r > 0.5 && r < 3) ratio = r;
      else { out.missing.push("coefficiente di indicizzazione"); out.notes.push("Coefficiente di indicizzazione non disponibile: il prezzo reale è senza indicizzazione. Inseriscilo in Titoli → Coeff. indic."); }
    }
    out.ratio = ratio;
    const gov = inst.kind !== "bond";
    const tax = (opt(inst.taxRate) ?? (gov ? 12.5 : 26)) / 100;
    const dur = num(keyVal(f, /duration|durata finanziaria/i));
    const sett = addBusinessDays(settle, 2); // regolamento T+2

    if (coupon != null && maturity && maturity > sett) {
      const { prev, dates } = schedule(maturity, freq, sett);
      const accrued = (coupon / freq) * ((sett - prev) / (dates[0] - prev));
      const cfs = cashflows(coupon, freq, dates);
      const Hb = (maturity - sett) / (365.25 * DAY);
      const dirty = base + accrued;
      const bolloCost = dirty * (bollo / 100) * Hb;
      const outlay = dirty + bolloCost; // esborso complessivo per 100 nominali (in termini reali per i BTP€i)
      out.accrued = accrued; out.coupon = coupon; out.maturity = maturity.toISOString().slice(0, 10); out.bolloCost = bolloCost;
      out.real = outlay * ratio;
      out.parts = [["secco", last], ["spread", spreadCost], ["rateo", accrued], ["bollo", bolloCost]];
      const yReal = solveYield(outlay, cfs, sett);
      if (yReal != null) {
        out.yieldGross = yReal * 100;
        if (linker) out.yieldNominal = ((1 + yReal) * (1 + env.inflationPct / 100) - 1) * 100;
        const nc = cfs.map((x, i) => {
          const cpn = coupon / freq;
          let tcf = i === 0 ? cpn - tax * Math.max(0, cpn - accrued) : cpn * (1 - tax);
          if (i === dates.length - 1) tcf += 100 - tax * Math.max(0, 100 - base);
          return { d: x.d, cf: tcf };
        });
        const yn = solveYield(outlay, nc, sett);
        if (yn != null) out.yieldNet = yn * 100;
      }
      const yLast = solveYield(last + accrued, cfs, sett);
      if (yLast != null) {
        out.target = pv(yLast + shock, cfs, sett) - accrued;
        if (linker) out.targetReal = (out.target + accrued) * ratio;
      }
      out.notes.push(`Rateo (Act/Act, regolamento T+2): ${accrued.toFixed(3)} per 100 nominali su cedola ${coupon.toLocaleString("it-IT")}% ${freq === 2 ? "semestrale" : freq === 4 ? "trimestrale" : "annuale"}.`);
      out.notes.push(`Bollo ${bollo}% annuo su ${Hb.toFixed(1)} anni a scadenza = ${bolloCost.toFixed(3)} per 100 nominali, incluso nel prezzo reale e nel rendimento.`);
      out.notes.push(`Rendimento netto: imposta ${tax * 100}% su cedole (al netto del rateo pagato) e sul guadagno a scadenza; il bollo non è deducibile.`);
    } else {
      if (coupon == null) out.missing.push("cedola");
      if (!maturity) out.missing.push("scadenza");
      const rateo = num(keyVal(f, /^rateo/i)) ?? 0;
      const bolloCost = (base + rateo) * (bollo / 100) * env.horizon;
      out.accrued = rateo; out.bolloCost = bolloCost; out.real = (base + rateo + bolloCost) * ratio;
      out.parts = [["secco", last], ["spread", spreadCost], ["rateo", rateo], ["bollo", bolloCost]];
      out.notes.push("Cedola o scadenza non disponibili: rendimento non calcolabile. Inseriscile in Titoli → Cedola e Scadenza.");
      if (dur) { out.target = (last + rateo) * (1 - dur * shock) - rateo; out.notes.push(`Target stimato con la duration di Borsa Italiana (${dur}).`); }
    }
    return out;
  }

  /* ---------- ETF e azioni ---------- */
  const klass = inst.kind === "stock" ? "equity" : etfClass(inst, name, f);
  out.klass = klass;
  const H = env.horizon;
  const terParsed = num(keyVal(f, /commissioni totali annue|\bter\b|spese correnti|commission.*gestione|costi correnti/i));
  const terAuto = terParsed ?? iss.ter ?? q.terExt?.value ?? null;
  const ter = inst.kind === "etf" ? opt(inst.ter) ?? terAuto : 0;
  out.auto.ter = terAuto; out.auto.terSrc = terParsed != null ? "Borsa Italiana" : iss.ter != null ? "emittente" : q.terExt?.value != null ? q.terExt.src : null;
  const entry = opt(inst.entry) ?? 0;
  if (inst.kind === "etf" && ter == null) { out.missing.push("TER"); out.notes.push("TER non trovato: costi di gestione non inclusi."); }
  const entryCost = base * (entry / 100);
  const terCost = base * ((ter || 0) / 100) * H;
  const bolloCost = base * (bollo / 100) * H;
  out.cost = spreadCost + entryCost + terCost + bolloCost;
  out.bolloCost = bolloCost;
  out.real = base + entryCost + terCost + bolloCost;
  out.parts = [["prezzo", last], ["spread", spreadCost]];
  if (inst.kind === "etf") out.parts.push(["ingresso", entryCost], ["gestione", terCost]);
  out.parts.push(["bollo", bolloCost]);
  out.notes.push(`Prezzo reale = prezzo${baseSrc === "lettera" ? " in lettera" : ""} + spese di ingresso ${entry}%${inst.kind === "etf" ? ` + TER ${ter ?? 0}% × ${H} anni` : ""} + bollo ${bollo}% × ${H} anni.`);
  if (inst.kind === "etf" && opt(inst.entry) == null) out.notes.push("Spese di ingresso: 0%, perché sul mercato secondario il fondo non addebita commissioni di ingresso (le commissioni della banca sono escluse).");

  const ytmManual = opt(inst.ytm);
  // ETF indicizzati all'inflazione: si usa il rendimento reale dell'emittente (come per i BTP€i), altrimenti il rendimento a scadenza
  const linkedEtf = /INFLAT|LINKED|INDICIZZ/i.test(name) || /INFLATION/i.test(String(f["Area Benchmark"] || ""));
  const ytmAuto = linkedEtf && iss.realYield != null ? iss.realYield : iss.ytm ?? null;
  const ytm = ytmManual ?? ytmAuto;
  out.auto.ytm = ytmAuto; out.auto.ytmReal = linkedEtf && iss.realYield != null;
  if (ytm != null) {
    out.yieldGross = ((1 + ytm / 100) / Math.pow(out.real / last, 1 / H) - 1) * 100;
    out.notes.push(`Rendimento: ${ytm}% atteso (${ytmManual != null ? "inserito da te" : out.auto.ytmReal ? "rendimento reale dell'emittente" : "dato dell'emittente"}) al netto di spread, spese di ingresso, TER e bollo.`);
  } else out.missing.push(klass === "bond" ? "rendimento a scadenza (YTM) del fondo" : "rendimento atteso annuo");

  if (klass === "equity") {
    out.target = last * (1 - env.equityDropPct / 100);
    out.notes.push(`Target: storno del mercato del ${env.equityDropPct}% sull'ultimo prezzo.`);
  } else {
    const durManual = opt(inst.duration);
    const dur = durManual ?? iss.duration ?? estimateDuration(name);
    out.auto.duration = iss.duration ?? null;
    out.duration = dur; out.durationSrc = durManual != null ? "inserita da te" : iss.duration != null ? "dell'emittente" : "stimata dal nome";
    out.target = last * (1 - dur * shock);
    out.notes.push(`Target: tassi BCE +${env.shockPct}% con duration ${dur} (${out.durationSrc}).`);
  }
  return out;
}

export function calcAll(list, quotes, env = envSettings(), settle = new Date()) {
  const out = {};
  for (const i of list) {
    try { out[i.id] = calcOne(i, quotes[i.id], env, settle); }
    catch (e) { out[i.id] = { type: i.kind, notes: ["Errore di calcolo: " + e.message], missing: [], parts: [], auto: {}, nd: true }; }
  }
  return out;
}
