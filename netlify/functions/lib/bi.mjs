import * as cheerio from "cheerio";

const BASE = "https://www.borsaitaliana.it/borsa";

// Possibili URL della scheda (si prova il primo che restituisce dati)
function candidateUrls(inst) {
  const q = "?lang=it";
  // URL della scheda indicato a mano (ha la precedenza)
  const custom = typeof inst.url === "string" && inst.url.startsWith("https://www.borsaitaliana.it/") ? [inst.url] : [];
  if (inst.kind === "stock") return [...custom, `${BASE}/azioni/scheda/${inst.isin}.html${q}`];
  if (inst.kind === "etf") return [...custom, `${BASE}/etf/scheda/${inst.isin}.html${q}`];
  const btp = [
    `${BASE}/obbligazioni/mot/btp/scheda/${inst.isin}.html${q}`,
    `${BASE}/titoli-di-stato/mot/btp/scheda/${inst.isin}.html${q}`,
    `${BASE}/obbligazioni/mot/btp-italia/scheda/${inst.isin}.html${q}`,
  ];
  if (inst.kind === "bond")
    return [
      ...custom,
      `${BASE}/obbligazioni/mot/obbligazioni-in-euro/scheda/${inst.isin}.html${q}`,
      `${BASE}/obbligazioni/mot/titoli-di-stato-esteri/scheda/${inst.isin}.html${q}`,
      ...btp.slice(0, 2),
    ];
  return [...custom, ...btp];
}

// "1.234,56" -> 1234.56
export function num(s) {
  if (s == null) return null;
  const t = String(s).replace(/[^\d,.\-]/g, "");
  if (!/\d/.test(t)) return null;
  const n = parseFloat(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

// Etichette -> valori: legge tutte le coppie "etichetta / valore" presenti nelle tabelle della scheda
// Intestazione della scheda: "116,72 +0,03% Fase: Continuous Ultimo Contratto: 23/11/26 11.03.49 Venue: Milan"
// Il prezzo e la variazione NON hanno un'etichetta nelle tabelle: vanno letti da qui.
export function parseHeaderText(text) {
  const t = String(text).replace(/\s+/g, " ");
  const out = {};
  const hm = t.match(/(\d[\d.]*,\d+)\s*([+-]?\d[\d.]*,\d+)\s*%\s*Fase\s*:/i);
  if (hm) {
    out["Ultimo prezzo"] = hm[1];
    out["Var %"] = hm[2] + "%";
  }
  const fase = t.match(/Fase\s*:\s*([A-Za-z]+(?: [A-Za-z]+)?)\s*(?:Ultimo|Venue|$)/i);
  if (fase) out["Fase di mercato"] = fase[1];
  const ult = t.match(/Ultimo\s*Contratto\s*:\s*(\d{1,2}\/\d{1,2}\/\d{2,4}\s+\d{1,2}[.:]\d{2}[.:]\d{2})/i);
  if (ult) out["Data/ora ultimo contratto"] = ult[1].replace(/\s+/g, " ");
  const ven = t.match(/Venue\s*:\s*([A-Za-z]+)/i);
  if (ven) out["Mercato (venue)"] = ven[1];
  return out;
}

export function parseFields(html) {
  const $ = cheerio.load(html);
  const fields = {};
  // 1) intestazione con prezzo e variazione
  const head = parseHeaderText($("body").text());
  if (!head["Ultimo prezzo"]) {
    // alternativa: cerca prezzo e variazione vicino al titolo della pagina
    let el = $("h1").first();
    for (let i = 0; i < 4 && el.length; i++) {
      el = el.parent();
      const m = el.text().replace(/\s+/g, " ").match(/(\d[\d.]*,\d+)\s*([+-]\d[\d.]*,\d+)\s*%/);
      if (m) { head["Ultimo prezzo"] = m[1]; head["Var %"] = m[2] + "%"; break; }
    }
  }
  Object.assign(fields, head);
  // 2) tabelle etichetta / valore (si scartano le righe senza etichetta, come l'elenco dei contratti con le ore)
  $("tr").each((_, tr) => {
    const cells = $(tr)
      .children("td,th")
      .map((_, c) => $(c).text().replace(/\s+/g, " ").trim())
      .get();
    for (let i = 0; i + 1 < cells.length; i += 2) {
      const k = cells[i];
      const v = cells[i + 1];
      if (k && v && k.length < 45 && /[A-Za-zÀ-ù]/.test(k) && !(k in fields)) fields[k] = v;
    }
  });
  return fields;
}

// Completa i dati che Borsa Italiana non espone per tutti gli strumenti
export function enrich(inst, fields) {
  if (num(fields["Ultimo prezzo"]) == null) {
    const alt = fields["Prezzo ufficiale"] ?? fields["Prezzo di riferimento"];
    const m = alt && String(alt).match(/\d[\d.]*,\d+/);
    if (m) fields["Ultimo prezzo (da prezzo di riferimento)"] = m[0];
  }
  // obbligazioni: Borsa Italiana indica il volume nominale, non il controvalore
  if (inst.kind !== "etf" && inst.kind !== "stock" && !Object.keys(fields).some((k) => /controvalore/i.test(k))) {
    const vol = num(fields["Volume totale"]);
    const px = num(fields["Ultimo prezzo"] ?? fields["Ultimo prezzo (da prezzo di riferimento)"]);
    if (vol != null && px != null)
      fields["Controvalore (stima)"] = Math.round((vol * px) / 100).toLocaleString("it-IT");
  }
  if (inst.kind !== "etf" && inst.kind !== "stock") {
    // cedola annua: se Borsa Italiana indica solo quella periodale la ricavo (periodale × cedole all'anno)
    if (!Object.keys(fields).some((k) => /cedola.*annu/i.test(k))) {
      const kp = Object.keys(fields).find((k) => /cedola.*period/i.test(k));
      const per = kp ? num(fields[kp]) : null;
      const kf = Object.keys(fields).find((k) => /^periodicit/i.test(k));
      const f = kf ? (/seme/i.test(fields[kf]) ? 2 : /trime/i.test(fields[kf]) ? 4 : /mens/i.test(fields[kf]) ? 12 : /annu/i.test(fields[kf]) ? 1 : null) : null;
      if (per != null && f) fields["Tasso Cedola su base Annua"] = (per * f).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
    }
    if (!fields["Mercato (venue)"]) fields["Mercato (venue)"] = "MOT";
  }
  return fields;
}

const find = (f, re) => {
  const k = Object.keys(f).find((k) => re.test(k));
  return k ? f[k] : null;
};

// Denominazione completa dello strumento (dalla scheda di Borsa Italiana)
export function parseName(html, fields) {
  const k = Object.keys(fields).find((k) => /^(denominazione|descrizione|nome|strumento)$/i.test(k));
  if (k && fields[k]) return fields[k];
  const $ = cheerio.load(html);
  const clean = (t) =>
    (t || "")
      .replace(/\s+/g, " ")
      .replace(/\s*[-–|]\s*Borsa Italiana.*$/i, "")
      .replace(/^(scheda|quotazione)\s*[-–:]?\s*/i, "")
      .trim();
  const cands = [$("h1").first().text(), $('meta[property="og:title"]').attr("content"), $("title").text()];
  for (const c of cands) {
    const t = clean(c);
    if (t.length > 3 && t.length < 120) return t;
  }
  return "";
}

const UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36";
const fmtP = (n) => n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 5 });

// Numero con virgola (it) oppure con punto (en): "4,22" / "4.22"
export function numAny(s) {
  if (s == null) return null;
  const t = String(s).trim();
  if (/,\d{1,5}$/.test(t)) return num(t);
  const n = parseFloat(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

// Book di negoziazione (miglior denaro / miglior lettera): righe "proposte | quantità | prezzo acquisto | prezzo vendita | quantità | proposte"
export function parseBook(html) {
  const $ = cheerio.load(html);
  let out = { bid: null, ask: null };
  $("tr").each((_, tr) => {
    if (out.bid != null) return;
    const cells = $(tr).children("td,th").map((_, c) => $(c).text().replace(/\s+/g, " ").trim()).get();
    if (cells.length >= 6 && /^\d[\d.]*,\d+$/.test(cells[2]) && /^\d[\d.]*,\d+$/.test(cells[3])) {
      const b = num(cells[2]), a = num(cells[3]);
      if (b != null && a != null && a >= b) out = { bid: b, ask: a };
    }
  });
  return out;
}
async function fetchBook(inst) {
  const BOOK = { etf: "etf", btp: "obbligazioni/mot/btp", btpi: "obbligazioni/mot/btp", stock: "azioni" }[inst.kind];
  if (!BOOK) return null;
  try {
    const r = await fetch(`${BASE}/${BOOK}/book.html?isin=${inst.isin}&lang=it`, { headers: { "user-agent": UA, "accept-language": "it-IT,it;q=0.9" }, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const b = parseBook(await r.text());
    return b.ask != null ? b : null;
  } catch { return null; }
}

// Dati dell'ETF dalle pagine dell'emittente (TER, duration, rendimento a scadenza) e, per il solo TER, da justETF / extraETF
const NUM = "(\\d+(?:[.,]\\d+)?)";
export function cleanText(t) {
  return String(t).replace(/\s+/g, " ")
    .replace(/\b\d{1,2}[-\/ .][A-Za-z]{3,4}[-\/ .]?\d{2,4}\b/g, " ") // date tipo 20-Nov-26, 13.Jul2026, 24/Jul/2026
    .replace(/\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b/g, " ");
}
function pageText(html) {
  const $ = cheerio.load(html);
  $("script,style,noscript").remove();
  return cleanText($("body").text());
}
export function pickFrom(t, list) {
  for (const src of list) {
    const m = t.match(new RegExp(src.replace("{N}", NUM), "i"));
    if (m) { const v = numAny(m[1]); if (v != null) return v; }
  }
  return null;
}
export async function fetchIssuer(urls) {
  const list = Array.isArray(urls) ? urls : [urls];
  let best = null, lastErr = "nessuna pagina dell'emittente letta";
  for (const url of list) {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA, "accept-language": "en,it;q=0.8" }, signal: AbortSignal.timeout(7000) });
      if (!r.ok) { lastErr = "emittente HTTP " + r.status; continue; }
      const t = pageText(await r.text());
      const d = {
        ter: pickFrom(t, ["Total Expense Ratio[^0-9]{0,40}?{N}\\s*%", "Ongoing charges?[^0-9]{0,40}?{N}\\s*%", "Spese correnti[^0-9]{0,40}?{N}\\s*%"]),
        duration: pickFrom(t, ["Effective Duration[^0-9]{0,40}?{N}", "Modified Duration[^0-9]{0,40}?{N}", "Duration modificata[^0-9]{0,40}?{N}", "Durata modificata[^0-9]{0,40}?{N}"]),
        ytm: pickFrom(t, ["Weighted Av(?:g|erage|\\.)?\\s*YTM[^0-9]{0,40}?{N}", "Average Yield to Maturity[^0-9]{0,80}?{N}\\s*%", "Yield to Maturity[^0-9]{0,80}?{N}\\s*%", "Rendimento (?:medio )?a scadenza[^0-9]{0,60}?{N}\\s*%", "Gross Redemption Yield[^0-9]{0,60}?{N}"]),
        realYield: pickFrom(t, ["Real Yield[^0-9]{0,40}?{N}"]),
      };
      if (d.ter != null || d.duration != null || d.ytm != null) {
        best = { ...d, url };
        if (d.duration != null || d.ytm != null) break;
      }
    } catch (e) { lastErr = e.name === "TimeoutError" ? "emittente: tempo scaduto" : e.message; }
  }
  if (!best) throw new Error(lastErr);
  return best;
}

// TER da siti di confronto, consultati solo se Borsa Italiana e l'emittente non lo forniscono (indirizzi costruiti con l'ISIN)
export async function fetchTerExternal(isin) {
  const sources = [
    ["justETF", `https://www.justetf.com/it/etf-profile.html?isin=${isin}`, ["\\bTER\\b[^0-9]{0,25}?{N}\\s*%"]],
    ["extraETF", `https://extraetf.com/it/etf-profile/${isin}`, ["\\(TER\\)[^0-9]{0,10}?{N}\\s*%", "{N}\\s*%\\s*TER\\b"]],
  ];
  for (const [src, url, pats] of sources) {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA, "accept-language": "it-IT,it;q=0.9" }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) continue;
      const v = pickFrom(pageText(await r.text()), pats);
      if (v != null && v >= 0 && v < 5) return { value: v, src };
    } catch { /* si prova la fonte successiva */ }
  }
  return null;
}

export const PIN = {
  last: /^ultimo (contratto|prezzo)|^ultimo$/i,
  pct: /^var/i,
  contracts: /contratti/i,
  value: /controvalore/i,
};

export function summarize(f) {
  return {
    last: num(find(f, PIN.last)),
    pct: num(find(f, PIN.pct)),
    contracts: num(find(f, PIN.contracts)),
    value: num(find(f, PIN.value)),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Esegue fn su tutti gli elementi, ma al massimo "limit" alla volta (per non sovraccaricare il sito di Borsa Italiana)
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    })
  );
  return out;
}

export async function fetchInstrument(inst, opts = {}) {
  if (!inst.isin) throw new Error("ISIN mancante: completalo in Titoli");
  const left = () => (opts.deadline ? opts.deadline - Date.now() : Infinity);
  const tmo = (max) => Math.max(1500, Math.min(max, left()));
  let lastErr = "Nessun dato trovato";
  for (const url of candidateUrls(inst)) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(url, { headers: { "user-agent": UA, "accept-language": "it-IT,it;q=0.9" }, signal: AbortSignal.timeout(tmo(6000)) });
        if (!r.ok) {
          lastErr = `HTTP ${r.status}`;
          if ((r.status >= 500 || r.status === 429) && left() > 3000) { await sleep(500); continue; } // riprova una volta
          break;
        }
        const html = await r.text();
        const fields = enrich(inst, parseFields(html));
        if (Object.keys(fields).length >= 3) {
          const book = left() > 2500 ? await fetchBook(inst) : null;
          if (book) {
            fields["Prezzo acquisto (denaro)"] = fmtP(book.bid);
            fields["Prezzo vendita (lettera)"] = fmtP(book.ask);
          }
          return { url, fields, fullName: parseName(html, fields), ...summarize(fields) };
        }
        lastErr = "Pagina letta ma tabella dati non riconosciuta";
        break;
      } catch (e) {
        lastErr = e.name === "TimeoutError" ? "tempo scaduto (Borsa Italiana non ha risposto in tempo)" : e.message;
        if (left() > 3000) { await sleep(300); continue; }
        break;
      }
    }
    if (left() < 1500) break;
  }
  throw new Error(lastErr);
}

// ---- Orari mercato (Europe/Rome) ----
export function romeParts(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Rome",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return { wd: p.weekday, mins: +p.hour * 60 + +p.minute };
}
export function isMarketOpen(d = new Date()) {
  const { wd, mins } = romeParts(d);
  return !["Sat", "Sun"].includes(wd) && mins >= 9 * 60 && mins <= 17 * 60 + 45;
}
export function romeHour(d = new Date()) {
  return +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", hourCycle: "h23" }).format(d);
}
export const romeDay = (d = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(d);
