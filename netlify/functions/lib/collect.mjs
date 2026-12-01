import { getStore } from "@netlify/blobs";
import { INSTRUMENTS, KNOWN_ISIN, ISSUER_HINTS } from "./instruments.mjs";
import { fetchInstrument, fetchIssuer, fetchTerExternal, mapLimit, romeDay, isMarketOpen } from "./bi.mjs";
import { calcAll, envSettings } from "./calc.mjs";

export const store = () => getStore("borsa");

// TELEGRAM_CHAT_ID può contenere più destinatari separati da virgola (es. 123456789,987654321): il messaggio va a tutti
export function chatIds() {
  return String(process.env.TELEGRAM_CHAT_ID || "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
}
function telegramHint(desc) {
  const d = String(desc || "");
  if (/chat not found/i.test(d)) return "chat non trovata: l'id è sbagliato oppure la persona non ha ancora aperto il bot e premuto Avvia";
  if (/can't initiate|cannot initiate/i.test(d)) return "la persona deve prima aprire il bot e premere Avvia";
  if (/blocked/i.test(d)) return "la persona ha bloccato il bot";
  if (/deactivated/i.test(d)) return "l'account Telegram è disattivato";
  return d || "errore sconosciuto";
}
export async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const ids = chatIds();
  const mancanti = [!token && "TELEGRAM_BOT_TOKEN", !ids.length && "TELEGRAM_CHAT_ID"].filter(Boolean);
  if (mancanti.length) throw new Error(`Variabili non viste dal sito: ${mancanti.join(", ")}. Apri /diagnostica.html per capire perché.`);
  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: id, text }),
        });
        if (!r.ok) {
          const raw = await r.text();
          let desc = raw;
          try { desc = JSON.parse(raw).description; } catch { /* testo semplice */ }
          return { id, ok: false, error: telegramHint(desc) };
        }
        return { id, ok: true };
      } catch (e) {
        return { id, ok: false, error: e.message };
      }
    })
  );
  const failed = results.filter((r) => !r.ok);
  if (failed.length === results.length) throw new Error("Telegram: nessun messaggio inviato. " + failed.map((f) => `${f.id}: ${f.error}`).join(" · "));
  return { sent: results.length - failed.length, failed };
}

export async function getInstruments() {
  const saved = await store().get("instruments", { type: "json" });
  if (!saved) return INSTRUMENTS;
  // completa gli ISIN verificati dei titoli salvati senza ISIN (es. SEGA, IBCX)
  let changed = false;
  for (const x of saved) if (!x.isin && KNOWN_ISIN[x.ticker]) { x.isin = KNOWN_ISIN[x.ticker]; changed = true; }
  if (changed) await store().setJSON("instruments", saved);
  return saved;
}
export const saveInstruments = (l) => store().setJSON("instruments", l);

// Valori impostati a schermo (prevalgono sulle variabili d'ambiente); compatibile con la vecchia soglia "highlightDelta"
export async function loadOverrides() {
  const st = (await store().get("settings", { type: "json" })) || {};
  const ov = { ...(st.overrides || {}) };
  if (Number.isFinite(st.highlightDelta) && ov.PRICE_ALERT_DELTA === undefined) ov.PRICE_ALERT_DELTA = st.highlightDelta;
  return ov;
}
export async function loadEnv() { return envSettings(await loadOverrides()); }

export const getAlerts = async () => (await store().get("alerts", { type: "json" })) || [];
export const saveAlerts = (a) => store().setJSON("alerts", a);

// Pagine dell'emittente dell'ETF: quella indicata dall'utente, oppure quella nota per gli ETF iShares verificati
function issuerUrls(inst) {
  if (inst.issuerUrl) return [inst.issuerUrl];
  const id = ISSUER_HINTS[inst.isin];
  return id ? [`https://www.ishares.com/uk/individual/en/products/${id}`, `https://www.blackrock.com/uk/individual/products/${id}/`] : [];
}

// Dati dell'emittente (TER, duration, rendimento): letti una volta al giorno e messi da parte
async function issuerCached(s, inst, today, deadline) {
  if (inst.kind !== "etf") return undefined;
  const urls = issuerUrls(inst);
  if (!urls.length) return undefined;
  const key = "issuer-" + inst.id, sig = urls.join("|");
  const c = await s.get(key, { type: "json" }).catch(() => null);
  if (c && c.day === today && c.url === sig && !c.data?.error) return c.data;
  if (deadline && deadline - Date.now() < 2500) return c?.data;
  try {
    const data = await fetchIssuer(urls);
    await s.setJSON(key, { day: today, url: sig, data });
    return data;
  } catch (e) {
    return c?.data && !c.data.error ? c.data : { error: e.message };
  }
}

// TER da justETF / extraETF: solo se Borsa Italiana e l'emittente non lo danno; una volta al giorno
async function terCached(s, inst, today, deadline) {
  const key = "ter-" + inst.id;
  const c = await s.get(key, { type: "json" }).catch(() => null);
  if (c && c.day === today && c.isin === inst.isin) return c.data;
  if (deadline && deadline - Date.now() < 2500) return c?.data ?? null;
  const data = await fetchTerExternal(inst.isin).catch(() => null);
  await s.setJSON(key, { day: today, isin: inst.isin, data });
  return data;
}

// Cancella le serie dei prezzi rilevati nei giorni precedenti (colonne orarie della tabella)
export async function purgeOldSeries(s, today) {
  const keep = "series-" + today;
  try {
    const { blobs } = await s.list({ prefix: "series-" });
    for (const b of blobs) if (b.key !== keep) await s.delete(b.key);
  } catch { /* nessuna serie da cancellare */ }
}

export async function collect({ budgetMs = 8500 } = {}) {
  const s = store();
  const now = new Date();
  const deadline = Date.now() + budgetMs;
  const old = await s.get("latest", { type: "json" });
  const list = await getInstruments();
  const todayKey = romeDay(now);
  const results = await mapLimit(list, 9, async (i) => {
    try {
      const { fields, last, pct, contracts, value, url, fullName } = await fetchInstrument(i, { deadline });
      const issuer = await issuerCached(s, i, todayKey, deadline);
      const hasTer = Object.keys(fields).some((k) => /commissioni totali annue|\bter\b|spese correnti/i.test(k));
      const terExt = i.kind === "etf" && i.isin && !hasTer && issuer?.ter == null ? await terCached(s, i, todayKey, deadline) : null;
      return [i.id, { fields, last, pct, contracts, value, url, fullName, ...(issuer ? { issuer } : {}), ...(terExt ? { terExt } : {}) }];
    } catch (e) {
      // lettura fallita: si mantiene l'ultimo valore ricevuto (cella "non aggiornata") e si segnala il motivo
      const o = old?.quotes?.[i.id];
      if (o && !o.error && o.fields) return [i.id, { ...o, stale: { since: o.stale?.since || old.t, error: e.message } }];
      return [i.id, { error: e.message }];
    }
  });
  const quotes = Object.fromEntries(results);
  // rilevazione precedente (per evidenziare le variazioni di prezzo)
  const prev = Object.fromEntries(
    Object.entries(old?.quotes || {}).filter(([, q]) => q.last != null).map(([k, q]) => [k, q.last])
  );
  // valori di ogni cella alla rilevazione precedente (per colorare di verde le celle non aggiornate)
  const prevFields = Object.fromEntries(Object.entries(old?.quotes || {}).filter(([, q]) => q.fields).map(([k, q]) => [k, q.fields]));
  const latest = { t: now.toISOString(), prevT: old?.t || null, prev, prevFields, quotes };
  await s.setJSON("latest", latest);

  // Serie intraday del giorno: id -> [[iso, ultimo, n.contratti, controvalore], ...]
  const key = "series-" + romeDay(now);
  const series = (await s.get(key, { type: "json" })) || {};
  for (const [id, q] of results) {
    if (q.last == null) continue;
    (series[id] ||= []).push([latest.t, q.last, q.contracts, q.value]);
  }
  await s.setJSON(key, series);
  await purgeOldSeries(s, romeDay(now)); // a mezzanotte (nuovo giorno) le colonne orarie del giorno prima vengono cancellate

  // Allarmi di prezzo
  const alerts = await getAlerts();
  let changed = false;

  // Avvisi "target": uno per titolo, copiato dal Prezzo Target (colonna 7).
  // Creato alla prima lettura e riallineato una volta al giorno (a mercato aperto) se non è stato impostato a mano.
  const calc = calcAll(list, quotes, await loadEnv(), now);
  const today = romeDay(now);
  // "Blocca target" (attivo di default): gli avvisi automatici restano fissi e non si riallineano ogni giorno
  const locked = ((await s.get("settings", { type: "json" })) || {}).lockTargets !== false;
  for (const inst of list) {
    const t = calc[inst.id]?.target;
    if (t == null) continue;
    const price = Math.round(t * 1000) / 1000;
    const a = alerts.find((x) => x.sys && x.id === inst.id);
    if (!a) {
      alerts.push({ aid: crypto.randomUUID(), sys: true, id: inst.id, cond: "below", price, mode: "auto", active: true, syncDay: today, created: latest.t });
      changed = true;
    } else if (a.mode === "auto" && !locked && a.syncDay !== today && isMarketOpen(now)) {
      Object.assign(a, { price, active: true, triggeredAt: null, triggeredPrice: null, lastError: null, syncDay: today });
      changed = true;
    }
  }

  for (const a of alerts) {
    if (!a.active) continue;
    const last = quotes[a.id]?.last;
    if (last == null) continue;
    const hit = a.cond === "above" ? last >= a.price : last <= a.price;
    if (!hit) continue;
    const inst = list.find((i) => i.id === a.id);
    const hhmm = now.toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
    try {
      const tg = await sendTelegram(
        `🔔 ${a.cond === "above" ? "VENDITA" : "ACQUISTO"} – ${a.sys ? (a.mode === "manual" ? "prezzo alert (manuale)" : "prezzo target") : "prezzo"} raggiunto\n` +
          `${inst?.ticker} – ${quotes[a.id]?.fullName || inst?.name}\n` +
          `ISIN ${inst?.isin}\n` +
          `Soglia ${a.cond === "above" ? "≥" : "≤"} ${a.price.toLocaleString("it-IT")} raggiunta.\n` +
          `Ultimo prezzo: ${last.toLocaleString("it-IT")} alle ${hhmm}`
      );
      a.active = false;
      a.triggeredAt = latest.t;
      a.triggeredPrice = last;
      a.lastError = tg.failed.length ? "Non recapitato a: " + tg.failed.map((f) => `${f.id} (${f.error})`).join(", ") : null;
      changed = true;
    } catch (e) {
      a.lastError = e.message; // riproverà al prossimo giro
      changed = true;
    }
  }
  if (changed) await saveAlerts(alerts);
  return latest;
}
