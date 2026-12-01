import { collect, store } from "./lib/collect.mjs";
import { isMarketOpen } from "./lib/bi.mjs";

// Si attiva ogni minuto nei giorni feriali (UTC 7-16). L'intervallo di aggiornamento è scelto dall'utente nell'app
// (minuti interi, predefinito 5): se dall'ultima rilevazione non è passato abbastanza tempo, non fa nulla.
// Il controllo reale degli orari 9:00-17:45 è in isMarketOpen().
export default async () => {
  if (!isMarketOpen()) return new Response("mercato chiuso");
  const s = store();
  const st = (await s.get("settings", { type: "json" })) || {};
  const n = Number.isInteger(st.refreshMinutes) ? st.refreshMinutes : 5;
  const latest = await s.get("latest", { type: "json" });
  if (latest && Date.now() - new Date(latest.t).getTime() < n * 60000 - 30000) return new Response(`intervallo di ${n} minuti non ancora trascorso`);
  await collect({ budgetMs: 25000 });
  return new Response("ok");
};

export const config = { schedule: "* 7-16 * * 1-5" };
