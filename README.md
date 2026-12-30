# Ledgerline — Treasury & bank reconciliation demo

**Independent software portfolio demonstration by Cristian Daniel Barrientos Arenas.**

Ledgerline demonstrates an end-to-end workflow for matching financial transaction records across an internal ledger and a bank statement. It is an original, browser-based example built with fictitious data, not a reproduction of any client's software.

## Run locally

No account, installation, backend, API key or external service is required.

1. Download or clone this repository.
2. Open `index.html` in a modern browser (**Chrome, Firefox, Edge or Safari**).
3. The synthetic sample loads automatically.

Alternatively, serve the root directory with Python:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`. The app uses relative assets and is ready for a static host.

## Explore the workflow

1. The sample contains **16 internal ledger entries and 17 bank statement entries**. They include matching references, one blank-reference fallback, a difference in recorded amount, duplicated references and unmatched entries.
2. The initial automatic run resolves 12 pairs (75% of ledger records) and leaves 9 individual entries open (4 ledger, 5 bank). These are reproducible synthetic results, not client performance claims.
3. Filter **Exceptions** or **Bank-only**, or search for `EXP-719`.
4. Inspect the amount difference. Choose a suggested counterpart or use the selector to choose any unmatched entry. Add a review note and confirm the manual match.
5. A manually matched entry preserves any monetary variance and the reviewer note. Undo a match to reopen the records. Running auto-match again keeps manual pairs.
6. Export a reconciliation report as CSV, including each pair, exceptions, balance differences, match rationale and manual notes.
7. Import custom CSVs or download synthetic input templates. Reset sample data when finished.

## Features

- Deterministic one-to-one matching using references, signed amounts, and posting-date windows.
- Conservative ambiguity handling: a match is automatic only when unique on **both** sides; uncertain records remain open.
- Structured exception review and candidate ranking by normalized reference, amount variance and date proximity.
- Manual pairing with a required explanatory note; explicit variance; reversible match decisions.
- CSV parsing with quoted fields, duplicate-ID/date/amount validation, input-file size limits and report export.
- Responsive, keyboard-accessible reconciliation workspace.
- Exact integer-cent monetary arithmetic (MXN), not floating-point addition.

### CSV format

```csv
id,date,reference,description,amount
L-001,2026-11-02,INV-341,Sample invoice,24850.00
L-002,2026-11-03,PAY-102,Sample supplier payment,-4280.50
```

Each input file must contain the columns shown in that order. References may be blank; IDs must be unique within the file; dates must use ISO calendar format `YYYY-MM-DD`; amounts must use signed decimal notation and at most two fractional digits. Negative amounts represent cash outflows. Commas and embedded quotes are supported through standard CSV quoting. Maximum 5,000 transactions per file (3 MB file input limit); this is a lightweight demonstration, not a high-throughput production system. When importing a dataset, use the same currency and period on both sides.

### Matching rules

| Rule | Conditions |
| --- | --- |
| Reference | Identical normalized nonempty references and signed cent amounts; dates within 3 days |
| Amount + date | Identical signed cent amount, within 1 day, and a missing reference on at least one side |
| Manual | Select an unmatched record on each side and document the reviewer rationale |

Each automatic match must be unique in both directions. Unresolved reference ambiguity cannot be bypassed with the amount/date fallback. The app does not silently write off differences.

**Net difference** = total ledger cents − total bank cents across all imported/sample entries.

**Matched variance** = sum of the absolute monetary differences among matched pairs. Matching a discrepancy does not imply that the accounting difference was corrected.

## Source layout and tests

| File | Purpose |
| --- | --- |
| `index.html` | Workspace and accessible controls |
| `styles.css` | Responsive, original dashboard styling |
| `core.js` | CSV validation, reconciliation engine, exception analysis, and sample data |
| `app.js` | Interaction, filtering, import/export and review flow |
| `core.test.js` | Unit tests of the business logic |

Run unit tests with Node.js 20 or later (no third-party packages):

```bash
node --test core.test.js
```

Tests cover deterministic matching, duplicate and competing candidates, date or amount tolerances, manual decisions, integer-cent arithmetic, malformed CSVs, CSV quoting and safe spreadsheet export.

## Data and limitations

- All built-in records, descriptions, amounts, and references are synthetic. No client code, bank credentials or client financial records are included.
- Input files remain in the current browser session; nothing is intentionally uploaded, persisted, or sent to a financial institution.
- Reloading the page resets the workspace. Export before leaving if a record of the review is needed.
- This is a single-currency, single-period prototype. It does not connect to banks, track account balances or support split/many-to-one settlement, foreign exchange, approval workflows or accounting adjustments.
- No claims about any real client's deployment, performance, or financial results are made.

## Resumen en español

Demostración original de conciliación bancaria para un portafolio profesional. Compara un libro de movimientos con un estado de cuenta, identifica coincidencias únicas, detecta excepciones y permite vincular operaciones manualmente con una justificación. Las diferencias monetarias permanecen visibles en el reporte. Incluye importación y exportación CSV, filtros, búsqueda y pruebas del motor de conciliación.

Todos los datos son ficticios. Se puede ejecutar abriendo `index.html`; la información introducida permanece únicamente en la sesión del navegador.

## Contact

[LinkedIn — Cristian Daniel Barrientos Arenas](https://www.linkedin.com/in/cristian-daniel-barrientos-arenas-32a59b287/)
