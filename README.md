# Borsa Monitor v5

App web installabile su Android (PWA) per monitorare i titoli del portafoglio su Borsa Italiana, con prezzo reale, rendimento effettivo, prezzo target e avvisi su Telegram.

> ⚠️ Strumento di supporto, non consulenza finanziaria. I calcoli sono stime basate sui dati letti dal sito di Borsa Italiana (ritardo di circa 15 minuti) e sui parametri inseriti. Verifica sempre i valori prima di operare.

---

## 1. Cosa contiene la cartella

```
borsa-monitor-v4/
├── netlify.toml                    impostazioni di Netlify
├── package.json                    pacchetti usati dalle funzioni
├── README.md                       questo file
├── public/                         il sito
│   ├── index.html                  l'app (tabella, procedura iniziale, avvisi)
│   ├── sw.js, manifest.webmanifest, icon.svg
└── netlify/functions/
    ├── api.mjs                     API dell'app
    ├── collect-scheduled.mjs       controllo automatico ogni 5 minuti
    └── lib/
        ├── bi.mjs                  lettura delle schede di Borsa Italiana
        ├── calc.mjs                calcoli: tipo, prezzo reale, rendimento, target
        ├── collect.mjs             rilevazioni, avvisi Telegram, cancellazione serie
        └── (midnight-cleanup.mjs, in functions/: cancella i prezzi orari a mezzanotte)
        └── instruments.mjs         portafoglio iniziale
```

---

## 2. Installazione da zero (GitHub + Netlify)

### 2.1 Crea il repository su GitHub
1. Su github.com: **+** → **New repository**.
2. Nome `borsa-monitor-v4`, scegli **Private**, lascia tutto il resto vuoto, **Create repository**.
3. Nella pagina del repository premi **uploading an existing file**.
4. Scompatta lo zip con **Estrai tutto** e trascina nel browser **il contenuto** della cartella: `public`, `netlify`, `netlify.toml`, `package.json`, `README.md` (non lo zip).
5. **Commit changes**.
6. Controlla che nella pagina principale `public`, `netlify`, `netlify.toml` e `package.json` siano allo stesso livello e che in `netlify/functions` ci siano `api.mjs`, `collect-scheduled.mjs` e la cartella `lib` con 4 file.

### 2.2 Collega il repository a Netlify
1. Netlify → **Add new project** → **Import an existing project** → **GitHub** → scegli `borsa-monitor-v4`.
2. Impostazioni: **Branch** `main`, **Build command** vuoto, **Publish directory** `public`, **Functions directory** `netlify/functions`.
3. Premi **Deploy**. Il primo deploy funzionerà solo in parte: mancano le variabili (punto 4).

---

## 3. Telegram: bot e chat id

1. In Telegram cerca **@BotFather** → `/newbot` → scegli nome e username (finisce con `bot`). Copia il **token** (formato `1234567890:AAE...`).
2. Apri il tuo bot e premi **Avvia**: scrivigli "ciao". Senza questo il bot non può scriverti.
3. Cerca **@userinfobot** → **Avvia**: ti risponde con il tuo **Id** (solo numeri). È il chat id.
4. Prova (da browser, sostituendo i valori): `https://api.telegram.org/botTOKEN/sendMessage?chat_id=ID&text=prova`. Se ricevi "prova" su Telegram e la pagina mostra `"ok":true`, i valori sono giusti.

---

## 4. Variabili d'ambiente su Netlify

Percorso: sito → **Site configuration** → **Environment variables** → **Add a variable** → **Add a single variable**.

La maschera (l'aspetto può variare leggermente):

```
┌──────────────────────────────────────────────────┐
│ Key                                              │
│ [ TELEGRAM_BOT_TOKEN                           ] │
│                                                  │
│ Scopes                                           │
│ (●) All scopes                                   │
│                                                  │
│ Values                                           │
│ (●) Same value for all deploy contexts           │
│                                                  │
│ Value                                            │
│ [ 1234567890:AAExampleTokenAbCdEfGhIjKlMnOpQr  ] │
│                                                  │
│ [ ] Contains secret values                       │
│                                                  │
│                           [ Create variable ]    │
└──────────────────────────────────────────────────┘
```

Il nome (**Key**) accetta solo lettere maiuscole, numeri e trattino basso `_`, senza spazi né due punti. I due punti del token vanno nel **Value**.

### Variabili obbligatorie (ripeti la maschera per ognuna)

| Key | Value (esempio inventato) | Dove lo trovi |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | `1234567890:AAExampleTokenAbCdEfGhIjKlMnOpQr` | BotFather (punto 3.1) |
| `TELEGRAM_CHAT_ID` | `987654321` | @userinfobot (punto 3.3) |
| `APP_KEY` | `lamiapassword2026` | la scegli tu: l'app te la chiede al primo accesso |

### Le tre maschere, compilate

**1) TELEGRAM_BOT_TOKEN**
```
Key    [ TELEGRAM_BOT_TOKEN                                  ]
Scopes (●) All scopes
Values (●) Same value for all deploy contexts
Value  [ 1234567890:AAExampleTokenAbCdEfGhIjKlMnOpQr         ]
[ ] Contains secret values                [ Create variable ]
```
**2) TELEGRAM_CHAT_ID**
```
Key    [ TELEGRAM_CHAT_ID                                    ]
Scopes (●) All scopes
Values (●) Same value for all deploy contexts
Value  [ 987654321                                           ]
[ ] Contains secret values                [ Create variable ]
```
**3) APP_KEY**
```
Key    [ APP_KEY                                             ]
Scopes (●) All scopes
Values (●) Same value for all deploy contexts
Value  [ lamiapassword2026                                   ]
[ ] Contains secret values                [ Create variable ]
```

### Come evitare gli errori
- Una variabile = una maschera. Non mettere due valori nello stesso campo.
- **Key**: copia esattamente il nome, maiuscolo, senza spazi, senza due punti, senza virgolette. Accetta solo lettere, numeri e `_`.
- **Value**: nessuna virgoletta, nessuno spazio prima o dopo, niente `<` `>` o parentesi. Il token si copia intero da BotFather (non riscriverlo a mano).
- **Scopes**: lascia **All scopes**. Se ne scegli solo alcuni, devono comprendere **Functions**: senza, il sito non vede la variabile.
- **Contains secret values**: lascialo vuoto.
- Le variabili vanno inserite nel **sito giusto** (quello collegato al repository di Borsa Monitor), non in un altro tuo progetto.
- Dopo aver salvato: **Deploys → Trigger deploy → Deploy site** e aspetta "Published". Senza questo passaggio il sito non vede le variabili.

### Controllo automatico
Apri `https://IL-TUO-SITO.netlify.app/diagnostica.html`: per le tre variabili obbligatorie mostra ✔ OK oppure l'errore (mancante, spazi, virgolette, formato sbagliato), senza mai mostrare i valori. Sotto, per le cinque facoltative, indica se sono ✔ impostate (con il valore in uso), ℹ non impostate (si usa il predefinito) o ✖ scritte male (ignorate: si usa il predefinito).

### Variabili facoltative (hanno già un valore predefinito)

| Key | Value di esempio | Significato | Predefinito |
|---|---|---|---|
| `PRICE_ALERT_DELTA` | `0.04` | variazione di prezzo (in €) oltre la quale la cella diventa gialla | `0.04` |
| `ECB_SHOCK_PCT` | `0.25` | aumento dei tassi BCE (punti %) per il Prezzo target | `0.25` |
| `EQUITY_DROP_PCT` | `5` | storno del mercato azionario (%) per il Prezzo target | `5` |
| `ETF_HORIZON_YEARS` | `5` | anni su cui contare i costi di gestione (TER) degli ETF nel Prezzo reale | `5` |
| `ASSUMED_INFLATION_PCT` | `2` | inflazione attesa, usata solo per il rendimento nominale indicativo dei BTP€i | `2` |
| `BOLLO_PCT` | `0.2` | imposta di bollo annua (%) sul valore dei titoli, inclusa nel Prezzo reale e nei rendimenti | `0.2` |

Nei valori decimali usa il **punto** (`0.25`), non la virgola, e niente simboli (`%`, `€`).

Dopo aver inserito o cambiato le variabili: **Deploys** → **Trigger deploy** → **Deploy site**. Senza un nuovo deploy non valgono.

---

## 5. Verifica che funzioni

1. In **Deploys** l'ultimo deploy è **Published**.
2. In **Functions** compaiono `api` e `collect-scheduled`.
3. Apri l'indirizzo del sito, inserisci la chiave (`APP_KEY`) e premi **Prova Telegram**: arriva il messaggio.
4. Premi **Aggiorna**: la tabella si riempie.
5. Installa su Android: Chrome → menu ⋮ → **Aggiungi a schermata Home / Installa app**.

Il controllo automatico gira ogni 5 minuti dal lunedì al venerdì, 9:00–17:45 (ora italiana), anche con l'app chiusa.

---

## 6. Come si usa

### 6.1 Procedura iniziale
All'apertura l'app chiede **"Confermi i titoli della tabella?"**.
- **Sì** → procede con i prezzi (puoi spuntare "Non chiedermelo più").
- **No** → puoi **incollare una tabella** da Excel, Fogli Google, Word o CSV (riconosce ISIN, ticker, denominazione, gruppo, importo, anche nel formato "Componente / Strumenti (ISIN) / Importo"), **sostituire** o **aggiungere**, e poi modificare, eliminare o aggiungere titoli a mano.
- Poi il **riepilogo** mostra totali e modifiche; solo dopo **"Conferma e vai avanti"** l'app prosegue. Il tasto **Titoli** riapre la procedura in ogni momento.

Ogni titolo ha il **tipo**: ETF / ETC, BTP, BTP€i (indicizzato), Obbligazione (altra), Azione. Sotto "Parametri per i calcoli (facoltativi)" puoi inserire i dati che Borsa Italiana non fornisce (vedi 7).

### 6.2 La tabella dei risultati
| # | Colonna | Contenuto |
|---|---|---|
| 1 | **Tipo** | BTP, BTP€i, OAT, BUND, OBBLIGAZIONE, ETF, AZIONE (dal tipo scelto, dall'ISIN e dalla denominazione) |
| 2 | **ISIN** | codice del titolo |
| 3 | **Denominazione** | come definita da Borsa Italiana (se non letta, il nome che hai inserito) |
| 4 | **Prezzo attuale** | ultimo prezzo letto da Borsa Italiana |
| 5 | **Prezzo reale** | prezzo secco + rateo (× coefficiente di indicizzazione per i BTP€i); per gli ETF + spese di ingresso e costi di gestione |
| 6 | **Interesse effettivo annuo** | rendimento a scadenza sul prezzo reale, con la stima dopo imposte sotto |
| 7 | **Prezzo target** | prezzo con tassi BCE +0,25% (titoli di stato, BTP€i, ETF obbligazionari) o storno del 5% (ETF azionari e azioni) |
| 8 | **Prezzo alert (modificabile)** | valore che fa partire il messaggio Telegram |
| … | Importo, Peso, Δ prec., Var %, Var. € stima, Intraday, N. contratti, Controvalore, **e tutte le altre voci della scheda di Borsa Italiana** | come nella v3 |

Le celle del prezzo attuale e di Δ prec. diventano **gialle** se il prezzo varia di oltre 0,04 € dalla rilevazione precedente.

### 6.3 Prezzo alert e messaggi Telegram
- Il **Prezzo target** (colonna 7) si ricalcola a ogni rilevazione e segue il prezzo; il **Prezzo alert** (colonna 8) è invece un valore **fisso** salvato sul server: il messaggio parte quando l'ultimo prezzo scende fino a quel valore.
- Alla prima rilevazione di un titolo il target viene **copiato** nell'alert. Con **🔒 Blocca i target** attivo (predefinito) l'alert automatico **non cambia più** finché non premi **↻ target** o **Copia i target negli avvisi**. Se togli il blocco, gli alert automatici si riallineano al target una volta al giorno all'apertura del mercato (ma se il titolo scende piano per più giorni l'alert scende con lui e può non scattare).
- Puoi **scrivere un valore tuo** nella cella: da quel momento l'avviso resta **manuale** e non viene più sovrascritto.
- **↻ target** riporta la cella al Prezzo target; cancellare il valore e confermare fa lo stesso.
- **Copia i target negli avvisi** (barra sopra la tabella) aggiorna tutti gli avvisi automatici; quelli manuali restano.
- Quando il prezzo scende fino alla soglia arriva un messaggio Telegram con tipo, ISIN, denominazione, soglia e prezzo. L'avviso scatta una sola volta; **Riattiva** lo riarma (gli automatici si riarmano da soli il giorno dopo).
- Toccando una riga trovi anche altri avvisi facoltativi ("scende a" / "sale a").

---

## 7. Come sono calcolati i valori

**Tipo.** Dal tipo scelto per il titolo e dall'ISIN/denominazione: IT con denominazione indicizzata → BTP€i; FR → OAT (OAT€i se indicizzato); DE → BUND/BOBL/SCHATZ; altre obbligazioni → OBBLIGAZIONE; ETF → ETF (con sottotipo azionario/obbligazionario).

**Prezzo reale – titoli obbligazionari.** `(prezzo secco + rateo) × coefficiente di indicizzazione` (coefficiente = 1 se non indicizzato). Il prezzo secco è il prezzo in lettera se Borsa Italiana lo fornisce, altrimenti l'ultimo. Il rateo è calcolato con la convenzione Act/Act sulla cedola e sulle date di stacco ricavate dalla scadenza. Le commissioni bancarie sono escluse.

**Prezzo reale – ETF.** `prezzo × (1 + spese di ingresso) × (1 + TER × anni di gestione)`; gli anni sono `ETF_HORIZON_YEARS` (5).

**Interesse effettivo annuo.** Rendimento annuo composto a scadenza sul prezzo reale (per i BTP€i in termini reali, cioè sopra l'inflazione; sotto compare il valore nominale indicativo con l'inflazione ipotizzata). La stima **dopo imposte** usa 12,5% sui titoli di stato e 26% sulle altre obbligazioni, applicata alle cedole (al netto del rateo pagato) e al guadagno a scadenza. Per gli ETF il valore è il **rendimento atteso/YTM del fondo** (da inserire) al netto di spese di ingresso e TER; senza quel dato la cella mostra "n.d.".

**Prezzo target.** Rendimento calcolato sull'ultimo prezzo, aumentato di `ECB_SHOCK_PCT`, e riconvertito in prezzo secco. Per gli ETF obbligazionari: `ultimo × (1 − duration × shock)`; la duration viene dai parametri o, se manca, è stimata dal nome del fondo (e indicato nel dettaglio). Per ETF azionari e azioni: `ultimo × (1 − 5%)`. Per i BTP€i vengono mostrati il prezzo secco e il **prezzo reale di acquisto** con indicizzazione e rateo.

### Dati che potrebbero mancare
Se Borsa Italiana non espone un dato, la cella mostra **n.d.** e la voce "manca: …". Inseriscilo da **Titoli** → titolo → **Parametri per i calcoli**: cedola, scadenza, cedole all'anno, coefficiente di indicizzazione, TER, spese di ingresso, duration, rendimento atteso, classe ETF, URL della scheda. I valori scritti da te hanno la precedenza.

---

## 8. Se qualcosa non funziona

| Problema | Cosa fare |
|---|---|
| "Prova Telegram" dà errore "non configurati" | Variabile con nome sbagliato o deploy non rifatto: controlla il nome (sezione 4) e fai **Trigger deploy** |
| "chat not found" | Chat id sbagliato o non hai premuto Avvia sul bot (sezione 3) |
| "Unauthorized" | Token sbagliato o revocato |
| Riga con errore "tabella dati non riconosciuta" / HTTP 404 | Il titolo non è stato trovato con l'indirizzo standard: apri la scheda su borsaitaliana.it, copia l'indirizzo e incollalo in **Parametri → URL scheda**; controlla anche l'ISIN e il tipo |
| "n.d." su prezzo reale o rendimento | Dato mancante: compila i parametri (sezione 7) |
| Dati fermi / banner giallo | Premi **Aggiorna**; controlla in Netlify che `collect-scheduled` sia presente e che il deploy sia **Published** |
| Vedi ancora la versione vecchia | Ricarica la pagina due volte o chiudi e riapri l'app installata |

La lettura delle pagine di Borsa Italiana dipende dalla struttura del sito, che può cambiare: in tal caso le tabelle potrebbero richiedere un adattamento. Usa l'app per uso personale e con frequenza bassa, nel rispetto dei termini del sito.

---

## 9. Aggiornare in futuro
Sostituisci i file nel repository GitHub (Add file → Upload files, mantenendo le stesse cartelle) e fai **Commit**: Netlify pubblica da solo. Le variabili d'ambiente e gli avvisi salvati restano.


---

## 10. Aggiornamento automatico dei dati (versione 4.1)

**Come si aggiornano i prezzi**
1. **Controllo programmato** (`collect-scheduled`): ogni 5 minuti, dal lunedì al venerdì, 9:00–17:45 ora italiana, anche con l'app chiusa. Salva la rilevazione, le serie dell'andamento di oggi e controlla gli avvisi Telegram.
2. **Aggiornamento di riserva**: quando apri l'app a mercato aperto e l'ultima rilevazione ha più di 5 minuti, il sito rilegge i prezzi da solo.
3. **Tasto Aggiorna**: forza una lettura immediata.

**Come verificare che il controllo programmato sia attivo**
1. Netlify → sito → **Functions**: deve comparire `collect-scheduled` con il badge **Scheduled** e la data della prossima esecuzione.
2. Per provarlo subito: apri `collect-scheduled` e premi **Run now**; poi riapri l'app e premi Aggiorna.
3. Il controllo gira solo sul deploy **Published** e solo negli orari di mercato: fuori orario (sera, sabato, domenica) è normale che non parta.
4. Apri `https://IL-TUO-SITO.netlify.app/diagnostica.html`: in fondo, "Lettura di prova da Borsa Italiana" prova a leggere un titolo e dice da quanti minuti è stata salvata l'ultima rilevazione.

**Correzioni della lettura da Borsa Italiana (v4.1)**
Sulle schede di Borsa Italiana il prezzo e la variazione % compaiono sotto il titolo, senza etichetta: la v4 li cercava nelle tabelle e per questo mostrava "n.d." e trattini. Ora vengono letti dall'intestazione della scheda. Corretti anche: cedola dei BTP (Borsa Italiana indica la cedola periodale, es. 2,20 semestrale = 4,40 annuo), scadenza, TER degli ETF ("Commissioni totali annue"), indirizzo corretto delle schede dei BTP, controvalore stimato delle obbligazioni (volume nominale × prezzo) e rateo calcolato a regolamento T+2.


---

## 11. Novità della versione 5

**Tabella dei titoli (procedura iniziale e tasto "Titoli")**
- Ogni cella bianca è modificabile: tipo, ISIN, ticker, denominazione, gruppo, importo e tutti i parametri di calcolo (cedola, scadenza, cedole/anno, coefficiente di indicizzazione, TER, spese di ingresso, bollo, spread, duration, rendimento atteso, classe ETF, URL della scheda Borsa Italiana, URL dell'emittente).
- Le celle **grigie** mostrano i dati letti da internet (denominazione di Borsa Italiana, TER, duration, rendimento, cedola, scadenza) e **non si possono modificare**: se vuoi usare un valore tuo, scrivilo nella cella bianca corrispondente (ha la precedenza).
- Per ogni riga: **＋↑** inserisce una riga sopra, **＋↓** sotto, **↑ ↓** sposta, **✕** elimina. **Ordina per tipo** mette prima i titoli di Stato (BTP, BTP€i, OAT, BUND, BONOS…), poi le obbligazioni, gli ETF e le azioni.

**Calcoli (colonne Prezzo reale, Interesse effettivo annuo, Prezzo target)**
- **Bollo annuo** (`BOLLO_PCT`, 0,2%): calcolato su tutta la durata (a scadenza per le obbligazioni, `ETF_HORIZON_YEARS` per ETF e azioni) e incluso nel Prezzo reale e quindi nei rendimenti, lordo e dopo imposte.
- **Spread denaro/lettera**: se Borsa Italiana espone il book (prezzo di acquisto e di vendita), il Prezzo reale parte dal prezzo in lettera. Se non lo espone, puoi indicare uno **spread stimato %** nei parametri del titolo.
- **ETF, valori automatici**: il TER si legge da Borsa Italiana ("Commissioni totali annue"). Duration, rendimento a scadenza (YTM) e TER dell'emittente si leggono dalla pagina dell'emittente se indichi l'**URL emittente** (già inserito per IEAC; per gli altri incolla l'indirizzo della pagina del fondo su iShares, Vanguard, Amundi…). Le spese di ingresso sono 0% perché sul mercato secondario il fondo non le addebita (le commissioni bancarie sono escluse). Se un dato non si trova resta "n.d." o, per la duration, viene stimato dal nome del fondo.

**Tabella dei risultati**
- **Colori**: giallo = prezzo variato di più di 0,04 € dalla rilevazione precedente; **verde** = cella non aggiornata, che riporta l'ultimo valore ricevuto.
- **Colonne uguali eliminate**: colonne con lo stesso titolo, vuote o con valori identici a un'altra non vengono mostrate. Il mini-grafico è stato tolto perché i prezzi orari sono ora nelle colonne finali.
- **Prezzi rilevati oggi**: in fondo alla tabella, dopo tutte le altre colonne, una colonna per ogni rilevazione della giornata.
- **Mezzanotte**: allo scoccare della mezzanotte italiana queste colonne vengono cancellate (la tabella mostra solo la giornata in corso) e una funzione notturna (`midnight-cleanup`, ore 00:05) elimina anche i dati salvati del giorno prima. Il nuovo giorno lo spazio è libero per le nuove rilevazioni.
- Nei risultati l'unica cella modificabile è **Prezzo alert**. Tutte le altre celle con dati da internet sono di sola lettura.

**Dopo il deploy**: in Netlify → **Functions** devono comparire anche `midnight-cleanup` (programmata) e le altre due funzioni.


---

## 12. Correzioni della versione 5.1 (celle vuote, "n.d." e testi tagliati)

- **Testi lunghi tagliati**: voci come "Descrizione Payout" erano scritte su una sola riga e si vedeva solo la fine ("…nominale del prestito."). Ora vanno a capo.
- **"n.d." solo dove serve**: le voci che Borsa Italiana pubblica soltanto per un'altra categoria di titoli (ad esempio "Performance 1 mese" o "Prezzo di Chiusura" degli ETF, che i BTP non hanno) mostrano un trattino "–" con la spiegazione, non "n.d.". "n.d." resta solo quando il dato dovrebbe esserci e Borsa Italiana non lo fornisce.
- **Dati ricavati**: la cedola annua dei BTP, quando Borsa Italiana indica solo quella periodale, è ricavata (periodale × cedole all'anno); il mercato dei titoli obbligazionari è "MOT".
- **Lettura più robusta**: massimo 9 richieste contemporanee a Borsa Italiana, un nuovo tentativo se il sito risponde con errore o è lento, tempo massimo per ogni aggiornamento.
- **Se un titolo non si legge**: l'app mantiene l'ultimo valore ricevuto (le celle diventano verdi: valore non aggiornato) e nella prima colonna compare "⚠ non aggiornato dalle HH:MM" con il motivo. Se il titolo non è mai stato letto compare "⚠ non letto" con il motivo (es. HTTP 503, tempo scaduto, ISIN mancante).
- Colori verdi più leggibili anche con il tema scuro.


---

## 13. Intervallo di aggiornamento scelto da te (versione 5.2)

- Nella barra sopra la tabella trovi **"⏱ Aggiorna ogni [ 5 ] minuti"** e il tasto **Salva intervallo**: scrivi un **numero intero di minuti da 1 a 240** e salva (anche con Invio). Il valore è sempre in minuti e vale per tutti i dispositivi. Predefinito: 5.
- Come funziona: la funzione `collect-scheduled` ora si attiva **ogni minuto** (lun–ven, orario di mercato) e rilegge i prezzi solo se dall'ultima rilevazione è trascorso l'intervallo scelto. Le altre volte termina subito senza leggere nulla. In pratica l'intervallo reale può essere di un minuto più lungo di quello impostato.
- Anche l'aggiornamento "di riserva" (quando apri l'app e i dati sono più vecchi dell'intervallo) usa lo stesso valore. L'app rilegge i dati salvati ogni 20–60 secondi.
- In Netlify → **Functions** la programmazione di `collect-scheduled` deve risultare `* 7-16 * * 1-5` (ogni minuto).
- Attenzione: con intervalli brevi (1–2 minuti) le colonne "Prezzi rilevati oggi" diventano molte (fino a oltre 500 al giorno con 1 minuto) e la tabella si appesantisce; ogni lettura fa anche richieste in più a Borsa Italiana. Per un uso normale bastano 5–15 minuti.
- Gli avvisi Telegram vengono controllati a ogni lettura, quindi un intervallo più breve li rende più tempestivi.
- `diagnostica.html` mostra l'intervallo scelto e da quanti minuti è stata salvata l'ultima rilevazione.


---

## 14. Versione 6: lettura su monitor da 24" e navigazione da tastiera

- **Celle arancioni**: dove un valore non ha senso per quel titolo (ad esempio le "Performance" degli ETF per un BTP, o il rendimento effettivo di un ETF azionario senza rendimento atteso) la cella è arancione e riporta **"Valore non significativo per questo titolo"**. Il trattino "–" resta solo per i titoli che non si sono potuti leggere.
- **Bordi sempre visibili**: ogni cella ha i bordi su tutti i lati, anche durante lo scorrimento e con tema chiaro o scuro.
- **Colonne e intestazione bloccate**: su schermo largo (da 1000 px) restano fisse a sinistra **Tipo, ISIN e Denominazione** e in alto le due righe di intestazione; su telefono resta fissa la colonna Tipo.
- **Schermo 1920×1080**: la tabella occupa tutta l'altezza disponibile (con barra superiore, riquadri e legenda compatti) e il carattere si ingrandisce su schermi larghi.
- **Frecce della tastiera**: la prima pressione di una freccia seleziona una cella; poi **← → ↑ ↓** spostano la selezione e la tabella scorre da sola in orizzontale e in verticale, senza mai nascondere le colonne e l'intestazione bloccate. **Home/Fine** vanno alla prima/ultima colonna, **Pag↑/Pag↓** saltano di 8 righe, **Invio** apre il dettaglio del titolo selezionato. Nella casella "Prezzo alert" le frecce muovono il cursore di testo: **Invio** salva, **Esc** esce e restituisce le frecce alla tabella.
- **Controlli sul codice**: le funzioni del server sono state provate con una memoria simulata (rilevazioni, avvisi Telegram, errori di lettura con ultimo valore mantenuto, sostituzione della tabella, intervallo, pulizia delle serie), la navigazione da tastiera con una tabella simulata, e corretta la creazione del CSV (nessuna colonna duplicata).


---

## 15. Versione 6.1: TER, rendimento (YTM) e duration degli ETF in automatico

**Cosa si legge da solo, e da dove**
| Dato | Fonte | Per quali ETF |
|---|---|---|
| **TER** | Borsa Italiana ("Commissioni totali annue" nella scheda); se manca, pagina dell'emittente, poi justETF ed extraETF (indirizzi costruiti con l'ISIN) | tutti |
| **Rendimento a scadenza (YTM)** e **duration effettiva** | pagine iShares (ishares.com / blackrock.com), lette una volta al giorno | **IEAC, IBGS, SEGA, IBCI, IBCX** (indirizzi già verificati) e ogni ETF per cui indichi l'**URL emittente** |
| **Classe** (azionario / obbligazionario) e sottotipo | Borsa Italiana ("Classe", "Area Benchmark") | tutti |
| **Rendimento reale** | pagina iShares ("Real Yield"), usato al posto del rendimento nominale per gli ETF indicizzati all'inflazione (IBCI) | ETF indicizzati |

**Cosa non si può leggere da solo**
- **Morningstar**: richiede un codice interno del fondo (non ricavabile dall'ISIN) e carica i dati con programmi che il sito non rende leggibili; resta un link di consultazione.
- **Altri emittenti** (Vanguard, Amundi, Xtrackers…): per VECA, VWCE, SWDA, MEUD, IMEU, INFR l'indirizzo della scheda va incollato in **URL emittente** (la lettura funziona solo se la pagina contiene quei dati) oppure i valori si scrivono nelle colonne **YTM %** e **Duration**. Per gli ETF azionari il rendimento a scadenza non esiste: la cella resta arancione ("Valore non significativo") se non indichi un rendimento atteso.
- **Spese di ingresso**: nessuna sul mercato secondario (0%); la banca ha le sue commissioni, escluse dal calcolo.

**Nella tabella dei titoli (procedura iniziale e tasto Titoli)**
- Riquadro **"Come completare TER, rendimento (YTM) e duration degli ETF"** con le regole e i siti utili: Borsa Italiana, justETF, extraETF, Morningstar, iShares, Vanguard, Xtrackers, Amundi ETF.
- Sotto ogni ISIN, i **link di ricerca** già pronti: Borsa It., justETF, extraETF, Morningstar ed Emittente (ricerca della scheda del fondo).
- Le celle grigie (TER, Duration, YTM) mostrano quello che il programma ha letto e non si modificano; per usare un valore tuo scrivilo nella colonna bianca corrispondente (ha la precedenza).

**ISIN completati**: SEGA = IE00B4WXJJ64 e IBCX = IE0032523478 (verificati sulle schede di Borsa Italiana). Anche nell'elenco già salvato i due ISIN mancanti vengono completati da soli.


---

## 16. Versione 6.2: verde più chiaro, valori centrati, celle adattate e grafico

- **Verde più chiaro**: le celle "non aggiornate" (ultimo valore ricevuto, nessun aggiornamento) hanno ora sfondo verde chiaro e caratteri neri, sia con tema chiaro sia scuro.
- **Valori centrati**: in tutte le celle della tabella dei risultati i valori sono centrati in orizzontale e in verticale. Fanno eccezione solo le fasce con il nome del gruppo (es. "Titoli di Stato"), che restano allineate a sinistra e fisse durante lo scorrimento.
- **Celle adattate al contenuto**: ogni colonna ha la larghezza del suo contenuto più largo (i testi molto lunghi vanno a capo) e le righe l'altezza che serve; anche le colonne bloccate a sinistra (Tipo, ISIN, Denominazione) si adattano.
- **Colonna "Andamento" con il grafico**: prima delle colonne dei prezzi rilevati oggi, un grafico per ogni titolo con un punto per ogni rilevazione, cioè gli stessi valori delle colonne orarie. Si aggiorna a ogni lettura, quindi secondo l'intervallo scelto in "Aggiorna ogni … minuti". Verde se il prezzo è sopra la prima rilevazione di oggi, rosso se sotto; a sinistra il massimo e il minimo, passando sul punto compaiono ora e prezzo. Con meno di due rilevazioni mostra "in attesa". A mezzanotte, come le colonne orarie, si azzera.

**Nota v6.3**: il verde delle celle non aggiornate è stato reso un po' più deciso (`#c4eed0`, sempre chiaro, caratteri neri) perché il tono precedente, molto pallido, su molti monitor appariva bianco. La logica non cambia: una cella è verde quando il suo valore è identico a quello della rilevazione precedente. A mercato chiuso non arrivano nuove rilevazioni, quindi i colori restano quelli dell'ultimo confronto.

---

## 17. Versione 6.4: verde RGB 131-245-44, soglia del giallo impostabile, colore a scelta

- **Verde delle celle non aggiornate**: RGB 131, 245, 44 (`#83f52c`), caratteri neri.
- **Colore a scelta**: accanto alla barra sopra la tabella, "🟩 Verde celle non aggiornate" apre il selettore di colore (si salva su questo dispositivo); **↺** ripristina il verde predefinito.
- **Soglia del giallo impostabile**: "🟨 Giallo se variazione > [ 0,10 ] €" e **Salva soglia**. Importo in euro maggiore di 0 e fino a 100, con virgola o punto. Ha la precedenza sulla variabile `PRICE_ALERT_DELTA` (che resta il valore iniziale finché non salvi una soglia). Legenda e riquadro "Evidenziati" si aggiornano subito.
- **Numero di versione** accanto al titolo (v6.4): se non lo vedi, il sito mostra ancora i file vecchi e va ripubblicato.

---

## 18. Versione 6.5: più destinatari su Telegram

- `TELEGRAM_CHAT_ID` può contenere **più id separati da virgola**, ad esempio `123456789,987654321` (anche con spazi attorno alle virgole). Il messaggio di avviso e quello di prova vanno a **tutti**.
- Ogni destinatario deve aver **aperto il bot e premuto Avvia** (un bot non può scrivere per primo) e avere il proprio id numerico (si ottiene scrivendo a **@userinfobot**). Con un gruppo basta un solo id (negativo, inizia con `-`): tutti i membri del gruppo ricevono il messaggio.
- Se un destinatario non può essere raggiunto, **Prova Telegram** lo dice (chat non trovata, bot bloccato, ecc.) e gli altri ricevono comunque il messaggio. Negli avvisi, l'elenco dei non recapitati compare nella riga dell'avviso.
- `diagnostica.html` mostra quanti destinatari ha letto e segnala id non validi o ripetuti.
- Nelle versioni precedenti l'intero valore `id1,id2` veniva inviato a Telegram come un unico id, e quindi non funzionava.

---

## 19. Versione 6.6: variabili facoltative modificabili a schermo

- Il tasto **⚙ Parametri di calcolo** (barra sopra la tabella) mostra le sei variabili facoltative: soglia del giallo (`PRICE_ALERT_DELTA`), aumento tassi BCE (`ECB_SHOCK_PCT`), storno azionario (`EQUITY_DROP_PCT`), anni di gestione ETF (`ETF_HORIZON_YEARS`), inflazione ipotizzata (`ASSUMED_INFLATION_PCT`) e bollo annuo (`BOLLO_PCT`). L'intervallo di aggiornamento resta nella barra, vicino a "Aggiorna ogni … minuti".
- **Precedenza**: valore scritto a schermo → variabile di Netlify → valore predefinito. Per ogni parametro vedi da dove arriva il valore in uso e cosa varrebbe senza il valore a schermo (nella casella vuota compare in grigio).
- **Casella vuota** = si usa la variabile (o il predefinito). **Ripristina tutti** cancella tutti i valori scritti a schermo. I valori si salvano sul server: valgono per tutti i dispositivi e non richiedono un nuovo deploy.
- Si scrive solo il numero, con virgola o punto, senza simboli; i valori fuori intervallo vengono rifiutati con un messaggio.
- I calcoli cambiano subito (prezzo reale, rendimento, prezzo target). Gli avvisi automatici già creati restano fissi finché non premi **Copia i target negli avvisi**.
- `diagnostica.html` indica, per ogni parametro, se è in uso quello impostato a schermo e quanto vale la variabile.
- La soglia del giallo nella barra ("Giallo se variazione > … €") e quella nel pannello sono lo stesso valore.

---

## 20. Versione 6.7: grassetto, testi neri sulle celle colorate, grafico a tratti colorati, esportazione Excel

- **Testi neri sulle celle colorate**: nelle celle verdi, gialle e arancioni tutti i testi (compresi "dopo imposte", "Borsa It.", i dettagli del prezzo reale) sono neri. Sulle celle con sfondo nero restano bianchi.
- **Grassetto ovunque nella tabella**: tutti i valori delle celle sono in grassetto; lo sono anche le indicazioni e le spiegazioni dei colori nella parte alta della schermata.
- **Sfondo nero spiegato**: nella legenda e in "Come leggere la tabella": nelle celle dei dati lo sfondo nero (bianco con il tema chiaro) indica un valore in aggiornamento, cioè cambiato rispetto alla rilevazione precedente o alla prima lettura, mentre una cella uguale alla lettura precedente diventa verde. Spiegate anche le altre celle nere: intestazioni, colonne bloccate, fasce dei gruppi e riquadri in alto.
- **Denominazione più stretta**: la colonna ha una larghezza fissa di circa 180 px e il testo va a capo.
- **Grafico "Andamento"**: ogni tratto ha il colore della propria direzione, **verde** se il prezzo sale, **rosso** se scende, grigio se resta uguale (lo stesso nel grafico del dettaglio). Anche i valori massimo e minimo sono in grassetto.
- **Esporta Excel (.xlsx)**: il tasto nella barra sopra la tabella salva la tabella come file Excel, esattamente come appare (filtri compresi): stessi colori giallo, verde e arancione, celle unite, valori numerici come numeri, prime tre colonne e due righe di intestazione bloccate. Il secondo foglio, "Legenda", spiega i colori. Il file viene generato nel browser, senza librerie esterne, e va nella cartella Download del dispositivo. La colonna Andamento riporta primo e ultimo valore di oggi. Il CSV resta disponibile.
