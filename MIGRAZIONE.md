# Aggiornamento alla specifica 1.0 (2 dicembre 2026)

Il sito segue ora la *Specifica per il sito privato* rev. 1.0: 80 schede core P1.01–P4.19, 12 candidate EXT.01–EXT.12 della 6.4, i sei contratti C01–C06, gate e freeze del PLAN. La migrazione è conservativa: nessun dato esistente viene riscritto o cancellato.

## Viste aggiornate

| Vista | Cosa mostra | Come verificarlo nel sito |
|---|---|---|
| Mappa `#mappa` | Avanzamento = schede core Done / 80, per Step 1 (50) e Step 2 (30); le 12 candidate contate a parte; mappa dei quattro ruoli attraverso Gate 0, Integrazione, Gate 1, Gate 2, Gate 3 e Consegna; scadenze vicine; richieste aperte; stato dei gate. | Il riquadro in alto riporta “N schede Done su 80” e “Candidate 6.4, fuori dal conteggio”. |
| Schede `#schede` | Le 80 schede raggruppate per target, con filtri per ruolo, step, stato, contratto e “Solo pronte”; mosaico di stato; attività aggiunte dal gruppo; sezione “Dal catalogo precedente”. | Filtrando per ruolo si ottengono 18, 23, 20 e 19 schede; per step 50 e 30. |
| Scheda `#scheda-ID` | Cosa fare, deliverable, criteri “Completato quando” da spuntare, stato con storico, evidenza, link PR/MR, note, prerequisiti (pronti o in attesa), schede sbloccate, file, contratti, richieste collegate. | Su P2.03: prerequisito P2.02, contratto C06, file `utils.py`, target 5 dicembre. |
| Roadmap `#roadmap` | Step 0–4 con gate, finestre (Pilot, Kickoff, Buffer), checklist di Step 0, Drive e Step 4, requisiti del PLAN di ogni gate, chiusura con evidenze e decisione, riapertura con motivo. | Il gate Integrazione elenca i 14 requisiti del PLAN e resta chiudibile solo quando sono Done. |
| Contratti `#contratti` | C01–C06 con provider → consumer, schema, note e schede collegate. | Sei schede di contratto, ognuna con le sue schede. |
| Esperimenti `#esperimenti` | Le due condizioni pre-test, i quattro record di freeze (ft_strategy, output_dim, checkpoint, split hash), Table 1 sui sette test set, tabella GSV-XS Validation, protocollo. | Con il freeze non chiuso o senza scelta dell’estensione il modulo dei test resta bloccato. |
| Estensione `#estensione` | Le sei opzioni 6.1–6.6 con il segnale dalla validation, scelta del gruppo con motivazione e ripartizione in quattro, conferma della ripartizione 6.4, schede EXT. | Prima della conferma le 12 schede EXT sono “Candidata” e fuori dal conteggio. |
| Richieste `#richieste` | Come prima, con la scheda collegata scelta dal nuovo catalogo. | Una richiesta collegata a un vecchio ID porta alla nuova scheda quando la corrispondenza è sicura. |
| Ruoli `#ruolo-1…4` | Titolo e ambito nuovi, schede di Step 1 e Step 2, candidate 6.4, contratti forniti e usati, handoff. | P3 mostra 12 schede di Step 1 e 8 di Step 2. |

I vecchi link restano validi: `#checklist` apre Schede, `#piano` apre Roadmap, `#scheda-<vecchio ID>` apre la scheda nuova quando la corrispondenza è sicura.

### Ruoli

P2 e P3 non cambiano. GeM e SALAD si scambiano: **P1 diventa Data Engineering & SALAD** (prima Data Engineering & GeM) e **P4 diventa Model Architecture & GeM** (prima Model Architecture & SALAD). Chi ha già scelto un ruolo resta collegato allo stesso numero e allo stesso account.

### Stati

Not Started → In Progress → In Review → Done, con Blocked (motivo obbligatorio, si riprende lo stato precedente) e riapertura da Done con motivo, registrata nello storico. Una scheda va a Done solo con tutti i criteri spuntati, un’evidenza scritta e i prerequisiti Done. I final test P1.17, P2.22, P3.16 e P4.18 richiedono anche il Freeze baseline chiuso e la scelta dell’estensione con P3.15 Done. Una data passata non cambia lo stato e un link alla PR/MR non vale come merge.

## Dove stanno i dati

Nelle stesse raccolte di Firestore e con le stesse regole di accesso di prima, che non cambiano.

| Raccolta | Prima | Ora, in aggiunta |
|---|---|---|
| `tasks` | `tasks/<vecchio ID>` con `s` 0/1/2 | `tasks/<ID catalogo>` con `status`, `crit`, `evidence`, `pr`, `note`, `log`, `reason`, `prev`, `verifiedBy`, `legacyFrom`; `s` resta scritto per compatibilità |
| `settings` | `plan` con `ext` | `plan` con `why`, `split`, `extConfirmed`; `ms-<gate>` chiusure; `ck-<voce>` checklist; `fz-<modello>` freeze; `rs-<modello>-<split>-<test set>` risultati; `mig-<vecchio ID>` decisioni di migrazione |
| `roles`, `members`, `requests`, `extra` | invariati | — |

“Scarica una copia dei dati”, in fondo a ogni pagina, salva uno snapshot JSON di tutte le raccolte leggibili dai membri.

## Mappa degli ID

I 48 ID del catalogo precedente: 9 corrispondenze sicure, 23 da rivedere, 16 senza corrispondenza.

- **Sicuro**: il sito mostra lo stato salvato sulla nuova scheda, in sola lettura. Al primo cambio di stato la scheda nuova ottiene un record proprio, con `legacyFrom`.
- **Da rivedere**: se il vecchio record ha progressi, compare in Schede › “Dal catalogo precedente” con i pulsanti “Applica a …” e “Tieni come legacy”. “Applica” crea la scheda nuova con lo stato e il valore originale (`legacyRaw`) e registra la decisione in `settings/mig-<ID>`; se la scheda nuova ha già un record, non scrive nulla.
- **Orfano**: resta consultabile nella stessa sezione.

| ID precedente | Titolo precedente | Ruolo | Nuova scheda | Esito |
|---|---|---|---|---|
| `p1-if` | Interfacce Dataset e DataLoader concordate | P1 | — | Orfano, resta consultabile |
| `p1-load` | Dataset loading e preprocessing | P1 | P1.03 Dataset Audit; P1.07 Data Preprocessing | Da rivedere: Diviso fra audit e preprocessing |
| `p1-split` | Split persistente Training/Validation | P1 | P1.04 Train/Validation Split | Sicuro, applicato in lettura |
| `p1-coord` | Verifica delle coordinate e dei Place IDs | P1 | P1.03 Dataset Audit | Da rivedere: La nuova scheda copre anche immagini e struttura gallery/query |
| `p1-mock` | DataLoader testato con immagini finte e place ID sintetici | P1 | P1.06 DataLoader | Da rivedere: La nuova scheda richiede anche uno smoke run |
| `p1-gem` | Implementazione GeM | P1 | P4.09 GeM Implementation | Da rivedere: GeM è passato da P1 a P4 |
| `p1-gemtrain` | Addestramento GeM ed esperimenti di Validation | P1 | P4.15 Addestrare GeM sul Training Set; P4.16 Tuning GeM sulla Validation | Da rivedere: GeM è passato da P1 a P4 e il lavoro è diviso in training e tuning |
| `p1-ext` | Work package dell’estensione | P1 | — | Orfano, resta consultabile |
| `p1-rep` | Parte del report su dati e GeM | P1 | — | Orfano, resta consultabile |
| `p2-if` | Interfaccia della Loss concordata | P2 | — | Orfano, resta consultabile |
| `p2-loss` | Contrastive Loss comune | P2 | P2.03 Loss Implementation | Sicuro, applicato in lettura |
| `p2-loop` | Training loop indipendente dall’aggregatore | P2 | P2.06 Generic Training Engine | Sicuro, applicato in lettura |
| `p2-ckpt` | Checkpointing e Resume | P2 | P2.09 Checkpoint Schema; P2.10 Resume Training | Da rivedere: Diviso fra schema dei checkpoint e resume |
| `p2-mock` | Training e checkpoint testati con dummy model e batch artificiali | P2 | P2.12 Training Unit Tests | Da rivedere: La nuova suite copre anche resume e limiti del loader |
| `p2-pilot` | Supporto al Fine-Tuning pilot | P2 | — | Orfano, resta consultabile |
| `p2-nv` | Implementazione NetVLAD e cluster initialization | P2 | P2.13 NetVLAD Implementation; P2.14 NetVLAD Initialization | Da rivedere: Diviso fra implementazione e inizializzazione |
| `p2-nvtrain` | Addestramento ed esperimenti NetVLAD | P2 | P2.19 Addestrare NetVLAD sul Training Set; P2.20 Tuning NetVLAD sulla Validation | Da rivedere: Diviso fra training e tuning |
| `p2-ext` | Work package dell’estensione | P2 | — | Orfano, resta consultabile |
| `p2-rep` | Parte del report su training e NetVLAD | P2 | P2.23 Documentare loss e NetVLAD | Da rivedere: Prima era alla consegna, ora è a Gate 2 |
| `p3-if` | Interfacce di Retrieval ed Evaluation concordate | P3 | — | Orfano, resta consultabile |
| `p3-desc` | Descriptor extraction e caching | P3 | P3.01 Descriptor Extraction | Sicuro, applicato in lettura |
| `p3-search` | Similarity Search e Recall@N | P3 | P3.02 Similarity Search; P3.03 Recall Metrics | Da rivedere: Diviso fra ricerca e metriche |
| `p3-mock` | Recall@N verificata su descrittori sintetici con risultato noto | P3 | P3.11 Evaluation Unit Tests | Da rivedere: La nuova suite è più ampia |
| `p3-eval` | Evaluator comune per tutti i modelli | P3 | P3.05 Validation Protocol; P3.07 Dynamic Model Loading | Da rivedere: Diviso fra aggancio al trainer e caricamento dei modelli |
| `p3-proto` | Validation protocol | P3 | P3.05 Validation Protocol | Sicuro, applicato in lettura |
| `p3-gap` | Valutazione della baseline GAP, appena il backbone è disponibile | P3 | P3.10 Zero-Shot Baseline | Sicuro, applicato in lettura |
| `p3-pilot` | Supporto al Fine-Tuning pilot | P3 | — | Orfano, resta consultabile |
| `p3-res` | Raccolta risultati e analisi degli errori | P3 | P3.17 Raccogliere i risultati fine-tuned; P3.19 Analisi sperimentale ed errori | Da rivedere: Diviso fra raccolta dei risultati e analisi |
| `p3-ext` | Coordinamento scientifico e infrastruttura dell’estensione | P3 | P3.12 Extension Preparation; P3.20 Preparare lo Step 3 | Da rivedere: Diviso fra preparazione e Step 3 |
| `p3-tab` | Script di analisi e generazione delle tabelle | P3 | P3.18 Generare Table 1 | Da rivedere: Prima era alla consegna, ora è a Gate 2 |
| `p4-if` | Interfacce Backbone, Aggregator e VPR Model concordate, con output_dim | P4 | — | Orfano, resta consultabile |
| `p4-resnet` | ResNet18 Feature Extraction | P4 | P4.01 ResNet18 Feature Extraction | Sicuro, applicato in lettura |
| `p4-trunc` | Backbone Truncation e Layer Freezing | P4 | P4.02 Backbone Truncation; P4.03 Selective Freezing | Da rivedere: Diviso fra truncation e freezing |
| `p4-model` | Modular VPR Model | P4 | P4.05 Model Factory | Sicuro, applicato in lettura |
| `p4-mock` | Shape e gradienti testati con immagini e feature map artificiali | P4 | P4.08 Backbone Unit Tests | Da rivedere: La nuova suite copre anche strategie e BN |
| `p4-gap` | GAP zero-shot baseline | P4 | P4.05 Model Factory; P4.07 Descriptor Normalization | Da rivedere: La GAP ora fa parte della factory e della normalizzazione |
| `p4-pilot` | Fine-Tuning strategy pilot | P4 | P4.11 Fine-Tuning Pilot | Sicuro, applicato in lettura |
| `p4-salad` | Adattamento CNN-SALAD | P4 | P1.10 SALAD Implementation | Da rivedere: SALAD è passato da P4 a P1 |
| `p4-saladtrain` | Addestramento ed esperimenti SALAD | P4 | P1.14 Addestrare SALAD sul Training Set; P1.15 Tuning SALAD sulla Validation | Da rivedere: SALAD è passato da P4 a P1 e il lavoro è diviso in training e tuning |
| `p4-ext` | Work package dell’estensione | P4 | — | Orfano, resta consultabile |
| `p4-rep` | Parte del report su architettura e SALAD | P4 | — | Orfano, resta consultabile |
| `all-freeze0` | Ruoli e interfacce congelati da tutti | Tutti | — | Orfano, resta consultabile |
| `all-strategy` | Strategia sperimentale comune congelata dopo il pilot | Tutti | P4.12 Strategy Selection | Da rivedere: Ora la scelta della strategia è di P4 |
| `all-ext` | Estensione scelta tra 6.3 e 6.4 | Tutti | P3.15 Coordinare la scelta dell’estensione | Da rivedere: Ora la scelta dell’estensione è coordinata da P3 |
| `all-freeze2` | Configurazioni delle baseline congelate | Tutti | — | Orfano, resta consultabile |
| `all-final` | Esperimenti finali di baseline ed estensione | Tutti | — | Orfano, resta consultabile |
| `all-report` | Report completo, scritto progressivamente da tutti | Tutti | — | Orfano, resta consultabile |
| `all-code` | Codice consegnabile | Tutti | — | Orfano, resta consultabile |

## Dry run

`node tools/dry-run.mjs` controlla il catalogo; `node tools/dry-run.mjs copia-dati.json` simula la migrazione su uno snapshot scaricato dal sito, senza scrivere nulla (Node 22 o successivo).

Esito sul catalogo:

```
ID: 92 (92 unici), core 80 (P1 18, P2 23, P3 20, P4 19; Step 1 50, Step 2 30), candidate 6.4 12
Contratti: C01 C02 C03 C04 C05 C06, 100 collegamenti dalle schede
Prerequisiti: 124 collegamenti, tutti risolti e senza cicli
Mappa precedente: 48 ID, 9 sicuri, 23 da rivedere, 16 orfani
Catalogo valido.
```

Esito su uno snapshot di prova con dati della versione precedente, prima e dopo le decisioni di revisione:

```
Prima:  1 Done su 80; p1-split → P1.04 e p3-gap → P3.10 applicati in lettura; p1-load e p3-search in revisione;
        p1-if orfano; conflitti 0, duplicati 0, collegamenti rotti 0, scritture 0.
Dopo:   2 Done su 80; p1-load applicato a P1.03, p3-search tenuto come legacy; in revisione 0, duplicati 0;
        1 conflitto segnalato (p3-gap In Progress, P3.10 In Review: vale il record di P3.10); scritture 0.
```

Due esecuzioni sullo stesso snapshot danno lo stesso risultato.

## Collaudo

146 verifiche su una copia del sito con un Firebase sostitutivo che applica le stesse regole, su telefono (390 px), laptop (1280 px) e tema scuro. Tutte superate.

| Caso della specifica | Verificato |
|---|---|
| Catalogo e navigazione | 80 schede (18/23/20/19), 50 + 30 per step, 12 candidate a parte, 6 contratti con le schede collegate, filtri, vecchi link `#checklist`, `#piano`, `#ruolo-3`, `#scheda-p1-split`. Nessuno scorrimento orizzontale su telefono. |
| Progresso preservato | Un Done della versione precedente resta Done con data e autore, con l’avviso “criteri ed evidenze da completare”; ruoli e account invariati; criteri, evidenza, link e storico si conservano anche dopo una riapertura. |
| Conflitti e idempotenza | All’apertura e al ricaricamento il sito non scrive nulla; i vecchi record restano identici; “Applica” scrive solo la scheda nuova e la decisione; secondo dry run con zero duplicati e nulla in revisione. |
| Rollback | La versione precedente, aperta sui dati dopo la migrazione, funziona senza errori, mostra i propri record e non scrive nulla. |
| Integrazione e gate | Con P3.05 bloccata, Integrazione non si chiude e P4.11 resta in attesa; con P3.05 Done il gate si chiude solo con l’evidenza; Gate 0 richiede le sei voci di checklist; la riapertura richiede un motivo. |
| Test dopo freeze | Con il freeze chiuso ma senza estensione i final test restano in attesa e il modulo dei test è bloccato; con estensione scelta e P3.15 Done P3.16 va a Done; il record di freeze richiede checkpoint e split hash. |
| Estensione e metriche | 6.4 candidata e fuori dal conteggio fino alla conferma; dopo la conferma conteggio a parte, core sempre su 80; EXT.01 attende Gate 2; validation e test separati; R@1 = 0 resta 0, un campo vuoto resta vuoto; unità e numero di query conservati; recall oltre 100 rifiutata. |
| Accesso e stato reale | Registrazione con codice di gruppo, regole Firestore invariate; nessuno stato dedotto da date o link. |

## Scelte da confermare

1. **Requisiti dei gate.** Il PLAN elenca le prove per ogni gate; il sito le ha tradotte in schede che bloccano la chiusura. Integrazione: P1.05, P1.06, P2.03–P2.09, P3.02, P3.05, P3.06, P4.05, P4.07. Gate 1: P4.12, P1.03, P1.05, P2.04, P4.08, P1.11, P2.15, P4.10, P2.12, P3.10. Freeze baseline: P3.10, P1.16, P2.21, P4.17 e i quattro record di freeze verificati. Gate 2: P1.17, P2.22, P3.16, P4.18, P3.17, P3.18, P3.19, P3.15, P3.20. Le altre schede con lo stesso target sono mostrate ma non bloccano. Draft, retrospettiva e budget vanno nell’evidenza della chiusura. Gli elenchi si cambiano in `catalog.js`, campo `requires` delle milestone.
2. **Corrispondenze da rivedere.** Le 23 voci “da rivedere” contano solo se il vecchio record ha progressi; il gruppo decide dalla sezione “Dal catalogo precedente”. `all-freeze0` e `all-freeze2` corrispondono a milestone (Gate 0, Freeze baseline), non a schede: si chiudono con le evidenze nella Roadmap.
3. **Owner proposti per la 6.4.** EXT.01–EXT.12 restano candidate finché il gruppo non sceglie la 6.4 e conferma la ripartizione.

## Rollback

1. Su GitHub, annullare il commit di questo aggiornamento (`git revert <commit>` e push): GitHub Pages ripubblica la versione precedente in circa un minuto; i browser la caricano entro dieci minuti.
2. I dati non vanno ripristinati: i record della versione precedente non sono stati modificati e quelli nuovi vengono ignorati. Prima del rollback conviene comunque scaricare una copia dei dati.
3. Le attività aggiunte con scadenza Freeze baseline, Proofread o Submission non compaiono nella versione precedente, che non ha quelle tappe, ma restano salvate.
4. Ripubblicando poi questa versione, il sito rilegge anche gli aggiornamenti fatti nel frattempo.
