import { store, purgeOldSeries } from "./lib/collect.mjs";
import { romeDay, romeHour } from "./lib/bi.mjs";

// Ogni notte, poco dopo la mezzanotte italiana, cancella i prezzi rilevati nei diversi orari del giorno trascorso:
// nel nuovo giorno la parte finale della tabella resta libera per le nuove rilevazioni.
// La funzione parte alle 22:05 e alle 23:05 UTC; agisce solo quando in Italia è mezzanotte (ora legale o solare).
export default async () => {
  if (romeHour() !== 0) return new Response("non è mezzanotte in Italia");
  await purgeOldSeries(store(), romeDay());
  return new Response("serie del giorno precedente cancellate");
};

export const config = { schedule: "5 22,23 * * *" };
