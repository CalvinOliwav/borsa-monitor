import { INSTRUMENTS } from "./lib/instruments.mjs";
import { isMarketOpen, romeDay, fetchInstrument } from "./lib/bi.mjs";
import { calcAll, envSettings, envNum, paramInfo, OPZIONALI } from "./lib/calc.mjs";
import { collect, store, getAlerts, saveAlerts, sendTelegram, chatIds, getInstruments, saveInstruments, loadOverrides, loadEnv } from "./lib/collect.mjs";

const KINDS = ["etf", "btp", "btpi", "bond", "stock"];
const NUM_FIELDS = ["coupon", "freq", "indexRatio", "ter", "entry", "duration", "ytm", "taxRate", "bollo", "spread"];
const round3 = (n) => Math.round(n * 1000) / 1000;

// Parametri facoltativi di calcolo di ogni titolo (cedola, scadenza, TER, duration, ecc.)
function cleanParams(x, n) {
  const o = {};
  for (const k of NUM_FIELDS) {
    const v = x[k];
    if (v === null || v === undefined || v === "") continue;
    const nv = Number(v);
    if (!Number.isFinite(nv) || (nv < 0 && k !== "ytm")) throw new Error(`Riga ${n + 1}: valore non valido per ${k}`);
    o[k] = nv;
  }
  if (o.freq != null && ![1, 2, 4].includes(o.freq)) throw new Error(`Riga ${n + 1}: frequenza cedole non valida (1, 2 o 4)`);
  if (x.maturity) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.maturity)) throw new Error(`Riga ${n + 1}: scadenza non valida`);
    o.maturity = x.maturity;
  }
  if (x.etfClass) {
    if (!["equity", "bond"].includes(x.etfClass)) throw new Error(`Riga ${n + 1}: classe ETF non valida`);
    o.etfClass = x.etfClass;
  }
  if (x.url) {
    if (!String(x.url).startsWith("https://www.borsaitaliana.it/")) throw new Error(`Riga ${n + 1}: l'URL Borsa Italiana deve iniziare con https://www.borsaitaliana.it/`);
    o.url = String(x.url).trim();
  }
  if (x.issuerUrl) {
    if (!/^https:\/\/[^\s]+$/.test(String(x.issuerUrl).trim())) throw new Error(`Riga ${n + 1}: l'URL dell'emittente deve iniziare con https://`);
    o.issuerUrl = String(x.issuerUrl).trim();
  }
  return o;
}

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// Controllo delle variabili d'ambiente: mostra solo se sono presenti e ben formate, mai i valori
// TELEGRAM_CHAT_ID: uno o più id separati da virgola (es. 123456789,987654321); i gruppi hanno id negativi
function checkChat() {
  const val = process.env.TELEGRAM_CHAT_ID;
  if (val === undefined) return { presente: false, esito: "MANCANTE: la funzione non vede questa variabile (nome sbagliato, scope senza Functions, o deploy non rifatto)" };
  const ids = chatIds();
  const bad = ids.filter((x) => !/^-?\d{5,}$/.test(x));
  if (!ids.length) return { presente: true, lunghezza: val.length, esito: "PRESENTE MA VUOTA: scrivi uno o più id numerici separati da virgola" };
  if (bad.length) return { presente: true, lunghezza: val.length, esito: `PRESENTE MA DA CORREGGERE: id non valido (${bad.length}): devono essere solo numeri, separati da virgola` };
  const dup = ids.length - new Set(ids).size;
  return { presente: true, lunghezza: val.length, destinatari: ids.length, esito: `OK: ${ids.length} destinatar${ids.length === 1 ? "io" : "i"}${dup ? ` (attenzione: ${dup} id ripetut${dup === 1 ? "o" : "i"})` : ""}` };
}

function diagnostica(ov = {}) {
  const v = (n) => process.env[n];
  const check = (n, re, aiuto) => {
    const val = v(n);
    if (val === undefined) return { presente: false, esito: "MANCANTE: la funzione non vede questa variabile (nome sbagliato, scope senza Functions, o deploy non rifatto)" };
    const problemi = [];
    if (val !== val.trim()) problemi.push("ci sono spazi all'inizio o alla fine");
    if (/["'“”]/.test(val)) problemi.push("contiene virgolette");
    if (re && !re.test(val.trim().replace(/["'“”]/g, ""))) problemi.push(aiuto);
    return { presente: true, lunghezza: val.length, esito: problemi.length ? "PRESENTE MA DA CORREGGERE: " + problemi.join("; ") : "OK" };
  };
  return {
    TELEGRAM_BOT_TOKEN: check("TELEGRAM_BOT_TOKEN", /^\d{6,}:[A-Za-z0-9_-]{20,}$/, "formato atteso: numero, due punti, lettere/numeri (es. 1234567890:AAE...)"),
    TELEGRAM_CHAT_ID: checkChat(),
    APP_KEY: check("APP_KEY", /^\S{4,}$/, "scegli una password senza spazi, di almeno 4 caratteri"),
    facoltative: OPZIONALI.map((o) => {
      const r = envNum(o.nome, ov), base = envNum(o.nome);
      const esito =
        r.stato === "schermo" ? `IN USO il valore impostato a schermo: ${r.valore} (prevale sulla variabile${base.stato === "ok" ? ", che vale " + base.valore : base.stato === "errore" ? ", scritta male" : ", non impostata"})`
        : r.stato === "default" ? `NON IMPOSTATA: uso il valore predefinito ${o.def}`
        : r.stato === "errore" ? `VALORE NON VALIDO ("${r.raw}"): ignorato, uso il predefinito ${o.def}. Scrivi solo il numero con il punto (es. ${o.def}), senza %, € né virgole`
        : `OK: in uso ${r.valore}${r.spazi ? " (ho ignorato gli spazi attorno al valore)" : ""}`;
      return { nome: o.nome, descrizione: o.desc, predefinito: o.def, valore: r.valore, stato: r.stato, esito };
    }),
    ricordati: "Se hai appena inserito o cambiato le variabili, devi fare Deploys → Trigger deploy → Deploy site.",
  };
}

export default async (req) => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\/?/, "");
  if (route === "diagnostica") {
    const d = diagnostica(await loadOverrides());
    if (url.searchParams.get("prova") === "1") {
      // lettura di prova di un titolo + stato dell'ultima rilevazione automatica
      const list = await getInstruments();
      const latest = await store().get("latest", { type: "json" });
      const stDiag = (await store().get("settings", { type: "json" })) || {};
      d.ultimaRilevazione = latest
        ? { intervalloMinuti: Number.isInteger(stDiag.refreshMinutes) ? stDiag.refreshMinutes : 5, quando: latest.t, minutiFa: Math.round((Date.now() - new Date(latest.t)) / 60000), mercatoAperto: isMarketOpen() }
        : null;
      const inst = list.find((i) => i.isin);
      if (!inst) d.lettura = { esito: "ERRORE: nessun titolo con ISIN nella tabella" };
      else {
        try {
          const r = await fetchInstrument(inst);
          d.lettura = { esito: r.last != null ? "OK" : "LETTA MA SENZA PREZZO", titolo: inst.ticker, isin: inst.isin, denominazione: r.fullName, prezzo: r.last, variazionePct: r.pct, campiLetti: Object.keys(r.fields).length, indirizzo: r.url };
        } catch (e) {
          d.lettura = { esito: "ERRORE: " + e.message, titolo: inst.ticker, isin: inst.isin };
        }
      }
    }
    return json(d);
  }

  const key = process.env.APP_KEY;
  if (key && req.headers.get("x-app-key") !== key) return json({ error: "non autorizzato" }, 401);

  const s = store();

  try {
    if (route === "data" && req.method === "GET") {
      const list = await getInstruments();
      let latest = await s.get("latest", { type: "json" });
      const age = latest ? Date.now() - new Date(latest.t).getTime() : Infinity;
      const st = (await s.get("settings", { type: "json" })) || {};
      const ov = await loadOverrides();
      const rf = url.searchParams.get("refresh");
      const force = (rf === "1" && age > 20000) || rf === "force";
      const missing = latest && list.some((i) => !(i.id in latest.quotes));
      // aggiornamento "pigro": se il controllo automatico non ha girato e i dati hanno più di 5 minuti a mercato aperto, rileggo adesso
      const refreshMinutes = Number.isInteger(st.refreshMinutes) ? st.refreshMinutes : 5;
      const stale = isMarketOpen() && age > Math.max(refreshMinutes * 60000 - 10000, 50000);
      let refreshError = null;
      if (!latest || force || missing || stale) {
        try { latest = await collect(); }
        catch (e) { if (!latest) throw e; refreshError = e.message; }
      }
      const series = (await s.get("series-" + romeDay(), { type: "json" })) || {};
      return json({ refreshMinutes, refreshError, threshold: envNum("PRICE_ALERT_DELTA", ov).valore, params: paramInfo(ov), lockTargets: st.lockTargets !== false, settings: envSettings(ov), calc: calcAll(list, latest.quotes, envSettings(ov)), instruments: list, total: list.reduce((t, i) => t + i.amount, 0), latest, series, alerts: await getAlerts(), marketOpen: isMarketOpen() });
    }

    if (route === "alerts" && req.method === "POST") {
      const b = await req.json();
      const price = Number(b.price);
      if (!(await getInstruments()).some((i) => i.id === b.id) || !["above", "below"].includes(b.cond) || !(price > 0))
        return json({ error: "dati non validi" }, 400);
      const alerts = await getAlerts();
      alerts.push({ aid: crypto.randomUUID(), id: b.id, cond: b.cond, price, active: true, created: new Date().toISOString() });
      await saveAlerts(alerts);
      return json({ alerts });
    }

    if (route === "instruments" && req.method === "GET") {
      // valori letti da internet (sola lettura nell'editor): denominazione, TER, duration, rendimento, cedola, scadenza...
      const list = await getInstruments();
      const latest = await s.get("latest", { type: "json" });
      const auto = {};
      if (latest) {
        const calc = calcAll(list, latest.quotes, await loadEnv());
        for (const i of list) auto[i.id] = { fullName: latest.quotes[i.id]?.fullName || null, ...(calc[i.id]?.auto || {}), errore: latest.quotes[i.id]?.error || null };
      }
      return json({ instruments: list, auto });
    }

    if (route === "instruments/replace" && req.method === "POST") {
      const b = await req.json();
      const old = await getInstruments();
      const items = Array.isArray(b.instruments) ? b.instruments : [];
      if (!items.length) return json({ error: "La tabella è vuota" }, 400);
      if (items.length > 40) return json({ error: "Massimo 40 titoli" }, 400);
      const seen = new Set();
      const list = [];
      for (const [n, x] of items.entries()) {
        const isin = String(x.isin || "").trim().toUpperCase();
        const ticker = String(x.ticker || "").trim();
        const group = String(x.group || "").trim();
        if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) return json({ error: `Riga ${n + 1}: ISIN non valido` }, 400);
        if (!ticker || !group) return json({ error: `Riga ${n + 1}: ticker e gruppo sono obbligatori` }, 400);
        if (!KINDS.includes(x.kind)) return json({ error: `Riga ${n + 1}: tipo non valido` }, 400);
        let extra;
        try { extra = cleanParams(x, n); } catch (e) { return json({ error: e.message }, 400); }
        if (seen.has(isin)) return json({ error: `ISIN ${isin} ripetuto` }, 400);
        seen.add(isin);
        const id = x.id && old.some((o) => o.id === x.id) ? x.id : isin;
        list.push({ id, isin, ticker, name: String(x.name || "").trim() || ticker, group, amount: Math.max(0, Number(x.amount) || 0), kind: x.kind, ...extra });
      }
      if (new Set(list.map((i) => i.id)).size !== list.length) return json({ error: "Identificativi duplicati" }, 400);
      await saveInstruments(list);
      // gli avvisi automatici dei titoli rimasti si riallineranno al nuovo target alla prossima rilevazione
      const kept = (await getAlerts()).filter((a) => list.some((i) => i.id === a.id));
      kept.forEach((a) => { if (a.sys && a.mode === "auto") a.syncDay = null; });
      await saveAlerts(kept);
      return json({ instruments: list });
    }

    if (route === "settings" && req.method === "POST") {
      const b = await req.json();
      const st = (await s.get("settings", { type: "json" })) || {};
      if (typeof b.lockTargets === "boolean") st.lockTargets = b.lockTargets;
      if (b.highlightDelta !== undefined) {
        const d = Number(b.highlightDelta);
        if (!Number.isFinite(d) || d <= 0 || d > 100) return json({ error: "Inserisci una variazione in euro maggiore di 0 e fino a 100 (es. 0,10)" }, 400);
        st.overrides = { ...(st.overrides || {}), PRICE_ALERT_DELTA: Math.round(d * 10000) / 10000 };
        delete st.highlightDelta;
      }
      // parametri di calcolo impostati a schermo: prevalgono sulle variabili di Netlify; valore vuoto (null) = si torna alla variabile/predefinito
      if (b.overrides && typeof b.overrides === "object") {
        st.overrides = { ...(st.overrides || {}) };
        for (const [nome, v] of Object.entries(b.overrides)) {
          const o = OPZIONALI.find((x) => x.nome === nome);
          if (!o) return json({ error: `Parametro sconosciuto: ${nome}` }, 400);
          if (v === null || v === "") { delete st.overrides[nome]; if (nome === "PRICE_ALERT_DELTA") delete st.highlightDelta; continue; }
          const n = Number(v);
          if (!Number.isFinite(n) || !o.ok(n)) return json({ error: `${nome}: valore non valido, deve essere ${o.range} (${o.unit})` }, 400);
          st.overrides[nome] = Math.round(n * 1e6) / 1e6;
        }
      }
      if (b.refreshMinutes !== undefined) {
        const n = Number(b.refreshMinutes);
        if (!Number.isInteger(n) || n < 1 || n > 240) return json({ error: "Inserisci un numero intero di minuti da 1 a 240" }, 400);
        st.refreshMinutes = n;
      }
      await s.setJSON("settings", st);
      const ovNow = { ...(st.overrides || {}) };
      if (Number.isFinite(st.highlightDelta) && ovNow.PRICE_ALERT_DELTA === undefined) ovNow.PRICE_ALERT_DELTA = st.highlightDelta;
      return json({ highlightDelta: envNum("PRICE_ALERT_DELTA", ovNow).valore, params: paramInfo(ovNow), lockTargets: st.lockTargets !== false, refreshMinutes: Number.isInteger(st.refreshMinutes) ? st.refreshMinutes : 5 });
    }

    if (route === "alerts/sys" && req.method === "POST") {
      const b = await req.json();
      const list = await getInstruments();
      if (!list.some((i) => i.id === b.id)) return json({ error: "Titolo non trovato" }, 404);
      const latest = await s.get("latest", { type: "json" });
      const target = latest ? calcAll(list, latest.quotes, await loadEnv())[b.id]?.target : null;
      const alerts = await getAlerts();
      let a = alerts.find((x) => x.sys && x.id === b.id);
      if (!a) { a = { aid: crypto.randomUUID(), sys: true, id: b.id, cond: "below", price: 0, mode: "auto", active: true, created: new Date().toISOString() }; alerts.push(a); }
      const reset = { active: true, triggeredAt: null, triggeredPrice: null, lastError: null };
      if (b.price === null || b.price === undefined || b.price === "") {
        if (target == null) return json({ error: "Prezzo target non disponibile per questo titolo" }, 400);
        Object.assign(a, reset, { mode: "auto", price: round3(target), syncDay: romeDay() });
      } else {
        const p = Number(b.price);
        if (!(p > 0)) return json({ error: "Prezzo non valido" }, 400);
        Object.assign(a, reset, { mode: "manual", price: p, cond: ["below", "above"].includes(b.cond) ? b.cond : a.cond });
      }
      await saveAlerts(alerts);
      return json({ alerts });
    }

    if (route === "alerts/sync-all" && req.method === "POST") {
      const list = await getInstruments();
      const latest = await s.get("latest", { type: "json" });
      if (!latest) return json({ error: "Nessuna rilevazione disponibile" }, 400);
      const calc = calcAll(list, latest.quotes, await loadEnv());
      const alerts = await getAlerts();
      let n = 0;
      for (const i of list) {
        const t = calc[i.id]?.target;
        if (t == null) continue;
        let a = alerts.find((x) => x.sys && x.id === i.id);
        if (!a) { a = { aid: crypto.randomUUID(), sys: true, id: i.id, cond: "below", price: 0, mode: "auto", active: true, created: new Date().toISOString() }; alerts.push(a); }
        if (a.mode === "manual") continue;
        Object.assign(a, { mode: "auto", cond: "below", price: round3(t), active: true, triggeredAt: null, triggeredPrice: null, lastError: null, syncDay: romeDay() });
        n++;
      }
      await saveAlerts(alerts);
      return json({ alerts, updated: n });
    }

    if (route === "instruments" && req.method === "POST") {
      const b = await req.json();
      const isin = String(b.isin || "").trim().toUpperCase();
      const ticker = String(b.ticker || "").trim();
      const group = String(b.group || "").trim();
      if (!ticker || !group) return json({ error: "Ticker e gruppo sono obbligatori" }, 400);
      if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) return json({ error: "ISIN non valido (12 caratteri, es. IE00BK5BQT80)" }, 400);
      if (!KINDS.includes(b.kind)) return json({ error: "Tipo non valido" }, 400);
      const list = await getInstruments();
      const item = { ticker, isin, name: String(b.name || "").trim() || ticker, group, amount: Math.max(0, Number(b.amount) || 0), kind: b.kind };
      if (b.id) {
        const i = list.findIndex((x) => x.id === b.id);
        if (i < 0) return json({ error: "Titolo non trovato" }, 404);
        list[i] = { ...list[i], ...item };
      } else {
        if (list.some((x) => x.id === isin || x.isin === isin)) return json({ error: "Titolo già presente" }, 400);
        list.push({ id: isin, ...item });
      }
      // raggruppa per gruppo mantenendo l'ordine di prima apparizione
      const order = [...new Set(list.map((x) => x.group))];
      list.sort((a, b2) => order.indexOf(a.group) - order.indexOf(b2.group));
      await saveInstruments(list);
      return json({ instruments: list });
    }

    if (route === "instruments" && req.method === "DELETE") {
      const id = url.searchParams.get("id");
      const list = (await getInstruments()).filter((x) => x.id !== id);
      await saveInstruments(list);
      await saveAlerts((await getAlerts()).filter((a) => a.id !== id));
      return json({ instruments: list });
    }

    if (route === "instruments/reset" && req.method === "POST") {
      await s.delete("instruments");
      await saveAlerts((await getAlerts()).filter((a) => INSTRUMENTS.some((i) => i.id === a.id)));
      return json({ instruments: INSTRUMENTS });
    }

    if (route === "alerts" && req.method === "DELETE") {
      const alerts = (await getAlerts()).filter((a) => a.aid !== url.searchParams.get("aid"));
      await saveAlerts(alerts);
      return json({ alerts });
    }

    if (route === "alerts/reactivate" && req.method === "POST") {
      const alerts = await getAlerts();
      const a = alerts.find((x) => x.aid === url.searchParams.get("aid"));
      if (a) Object.assign(a, { active: true, triggeredAt: null, triggeredPrice: null, lastError: null });
      await saveAlerts(alerts);
      return json({ alerts });
    }

    if (route === "telegram-test" && req.method === "POST") {
      const tg = await sendTelegram("✅ Borsa Monitor: Telegram collegato correttamente.");
      return json({ ok: true, ...tg });
    }

    return json({ error: "non trovato" }, 404);
  } catch (e) {
    return json({ error: e.message }, 500);
  }
};

export const config = { path: "/api/*" };
