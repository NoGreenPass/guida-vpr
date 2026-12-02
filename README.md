# Guida progetto VPR

Sito del gruppo per il progetto 4 di AML 2026 (Visual Place Recognition): ruoli, schede del catalogo, roadmap con i gate, contratti, esperimenti, estensione e richieste tra i membri.

Il sito è statico e viene pubblicato con GitHub Pages. Account e dati condivisi stanno su Firebase (Authentication e Cloud Firestore); per entrare serve il codice del gruppo.

| File | Contenuto |
|---|---|
| `index.html` | Pagina e stili |
| `app.js` | Viste, stati, gate, esperimenti e accesso ai dati |
| `catalog.js` | Catalogo della specifica 1.0: ruoli, 80 schede, 12 candidate 6.4, contratti, milestone, mappa degli ID precedenti |
| `config.js` | Configurazione web di Firebase |
| `tools/dry-run.mjs` | Controllo del catalogo e simulazione della migrazione su una copia dei dati |
| `MIGRAZIONE.md` | Viste aggiornate, mappa degli ID, esito di dry run e collaudo, rollback |
