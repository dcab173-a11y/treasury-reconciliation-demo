/* Standalone reconciliation engine. Amounts are integer cents. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Reconciliation = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const DAY = 86400000;
  const COLUMNS = ['id', 'date', 'reference', 'description', 'amount'];
  function parseDate(value) {
    const s = String(value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Date must be YYYY-MM-DD.');
    const t = Date.parse(s + 'T00:00:00Z');
    if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== s) throw new Error('Invalid date.');
    return t;
  }
  function daysBetween(a, b) { return Math.abs(parseDate(a) - parseDate(b)) / DAY; }
  function toCents(value) {
    const s = String(value).trim();
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(s)) throw new Error('Amount must be a signed decimal with up to 2 decimal places.');
    const negative = s[0] === '-';
    const [major, fraction = ''] = (negative ? s.slice(1) : s).split('.');
    const cents = Number(major) * 100 + Number(fraction.padEnd(2, '0'));
    if (!Number.isSafeInteger(cents) || cents > 100000000000) throw new Error('Amount is outside the allowed range.');
    return negative ? -cents : cents;
  }
  function reference(value) { return String(value || '').trim().toUpperCase().replace(/\s+/g, ''); }
  function parseCSV(text) {
    const input = String(text).replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], cell = '', quoted = false, closed = false;
    const pushCell = () => { row.push(cell); cell = ''; closed = false; };
    const pushRow = () => { pushCell(); if (row.some(v => v.trim() !== '')) rows.push(row); row = []; };
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (quoted) {
        if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') { quoted = false; closed = true; }
        else cell += ch;
      } else if (ch === ',' ) { pushCell(); }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && input[i + 1] === '\n') i++; pushRow(); }
      else if (ch === '"' && cell === '' && !closed) { quoted = true; }
      else if (closed && ch.trim() !== '') throw new Error('Unexpected characters after quoted CSV field.');
      else if (ch === '"') throw new Error('Unexpected quote in CSV field.');
      else if (!closed) cell += ch;
    }
    if (quoted) throw new Error('Unclosed quoted CSV field.');
    if (cell !== '' || row.length || closed) pushRow();
    return rows;
  }
  function importTransactions(text) {
    const rows = parseCSV(text);
    const header = (rows.shift() || []).map(x => x.trim().toLowerCase());
    if (header.join(',') !== COLUMNS.join(',')) throw new Error('Expected CSV header: ' + COLUMNS.join(','));
    if (!rows.length) throw new Error('CSV contains no transaction rows.');
    if (rows.length > 5000) throw new Error('Maximum 5,000 rows per file.');
    const seen = new Set();
    return rows.map((fields, i) => {
      try {
        if (fields.length !== 5) throw new Error('Exactly 5 fields are required.');
        const [id, date, ref, description, amount] = fields.map(v => v.trim());
        if (!id || seen.has(id)) throw new Error('Transaction id must be present and unique.');
        parseDate(date);
        if (!description) throw new Error('Description is required.');
        if ([id, ref, description].some(v => v.length > 250)) throw new Error('Text fields must be at most 250 characters.');
        seen.add(id);
        return { id, date, reference: ref, description, cents: toCents(amount) };
      } catch (err) { throw new Error('CSV row ' + (i + 2) + ': ' + err.message); }
    });
  }
  function isExactReference(a, b) {
    return a.cents === b.cents && reference(a.reference) &&
      reference(a.reference) === reference(b.reference) && daysBetween(a.date, b.date) <= 3;
  }
  function isExactAmountDate(a, b) {
    return a.cents === b.cents && (!reference(a.reference) || !reference(b.reference)) &&
      daysBetween(a.date, b.date) <= 1;
  }
  function indexes(ledger, bank, pairs) {
    return {
      ledgerMap: new Map(ledger.map(t => [t.id, t])),
      bankMap: new Map(bank.map(t => [t.id, t])),
      ledgerPairs: new Map(pairs.map(p => [p.ledgerId, p])),
      bankPairs: new Map(pairs.map(p => [p.bankId, p])),
    };
  }
  function manualPair(ledger, bank, pairs, ledgerId, bankId, note) {
    const idx = indexes(ledger, bank, pairs);
    if (!idx.ledgerMap.has(ledgerId) || !idx.bankMap.has(bankId)) throw new Error('Select existing transactions.');
    if (idx.ledgerPairs.has(ledgerId) || idx.bankPairs.has(bankId)) throw new Error('One or both entries are already matched.');
    if (String(note || '').trim().length < 3) throw new Error('Add a short explanation for the manual match.');
    return { ledgerId, bankId, method: 'manual', note: String(note).trim() };
  }
  function autoMatch(ledger, bank, existingPairs = []) {
    const pairs = existingPairs.filter(p => p.method === 'manual');
    const usedL = new Set(), usedB = new Set();
    for (const p of pairs) {
      if (!ledger.some(t => t.id === p.ledgerId) || !bank.some(t => t.id === p.bankId)) throw new Error('Manual pair refers to missing entry.');
      if (usedL.has(p.ledgerId) || usedB.has(p.bankId)) throw new Error('Duplicate manual pair.');
      usedL.add(p.ledgerId); usedB.add(p.bankId);
    }
    // A candidate must be unique in both directions. Never auto-resolve ambiguous ties.
    const ambiguousL = new Set(), ambiguousB = new Set();
    for (const [predicate, method] of [[isExactReference, 'reference'], [isExactAmountDate, 'amount-date']]) {
      const ls = ledger.filter(t => !usedL.has(t.id) && !ambiguousL.has(t.id));
      const bs = bank.filter(t => !usedB.has(t.id) && !ambiguousB.has(t.id));
      const candidateL = new Map(ls.map(l => [l.id, []]));
      const candidateB = new Map(bs.map(b => [b.id, []]));
      // Index by signed cents to avoid cross-amount comparisons.
      const byAmount = new Map();
      bs.forEach(b => { if (!byAmount.has(b.cents)) byAmount.set(b.cents, []); byAmount.get(b.cents).push(b); });
      ls.forEach(l => (byAmount.get(l.cents) || []).forEach(b => {
        if (predicate(l, b)) { candidateL.get(l.id).push(b); candidateB.get(b.id).push(l); }
      }));
      for (const l of ls) {
        const choices = candidateL.get(l.id);
        if (choices.length === 1 && candidateB.get(choices[0].id).length === 1) {
          pairs.push({ ledgerId: l.id, bankId: choices[0].id, method, note: '' });
          usedL.add(l.id); usedB.add(choices[0].id);
        }
      }
      if (method === 'reference') {
        for (const l of ls) if (!usedL.has(l.id) && candidateL.get(l.id).length) ambiguousL.add(l.id);
        for (const b of bs) if (!usedB.has(b.id) && candidateB.get(b.id).length) ambiguousB.add(b.id);
      }
    }
    return pairs;
  }
  function suggestedMatches(transaction, pool, limit = 6) {
    return pool.map(t => ({
      transaction: t, difference: Math.abs(t.cents - transaction.cents),
      days: daysBetween(t.date, transaction.date),
      sameReference: !!reference(t.reference) && reference(t.reference) === reference(transaction.reference)
    })).sort((a, b) => Number(b.sameReference) - Number(a.sameReference) ||
      a.difference - b.difference || a.days - b.days || a.transaction.id.localeCompare(b.transaction.id)).slice(0, limit);
  }
  function exceptionReason(t, candidates) {
    const exactReference = candidates.filter(x => isExactReference(t, x));
    const exactFallback = candidates.filter(x => isExactAmountDate(t, x));
    if (exactReference.length + exactFallback.length > 0) return 'Ambiguous candidate';
    if (reference(t.reference) && candidates.some(x => reference(x.reference) === reference(t.reference))) return 'Amount or date difference';
    return 'No corresponding entry';
  }
  function analyze(ledger, bank, pairs) {
    const idx = indexes(ledger, bank, pairs);
    const openL = ledger.filter(t => !idx.ledgerPairs.has(t.id));
    const openB = bank.filter(t => !idx.bankPairs.has(t.id));
    const rows = ledger.map(l => {
      const p = idx.ledgerPairs.get(l.id);
      if (!p) return { id: 'L:' + l.id, ledger: l, bank: null, pair: null, status: 'exception', reason: exceptionReason(l, openB), difference: null };
      const b = idx.bankMap.get(p.bankId);
      return { id: 'L:' + l.id, ledger: l, bank: b, pair: p, status: p.method === 'manual' ? 'manual' : 'matched', reason: p.method === 'manual' ? 'Manually verified' : (p.method === 'reference' ? 'Reference + amount' : 'Amount + date'), difference: l.cents - b.cents };
    }).concat(openB.map(b => ({ id: 'B:' + b.id, ledger: null, bank: b, pair: null, status: 'bank-only', reason: exceptionReason(b, openL), difference: null })));
    const total = arr => arr.reduce((s, t) => s + t.cents, 0);
    const metrics = { ledgerCount: ledger.length, bankCount: bank.length, matchedCount: pairs.length,
      openCount: openL.length + openB.length, ledgerOpen: openL.length, bankOpen: openB.length,
      ledgerNet: total(ledger), bankNet: total(bank), netDifference: total(ledger) - total(bank),
      matchedVariance: rows.reduce((sum, r) => sum + (r.difference === null ? 0 : Math.abs(r.difference)), 0),
      rate: ledger.length ? Math.round(pairs.length / ledger.length * 100) : 0 };
    return { rows, metrics, openL, openB };
  }
  function quote(value) {
    let s = String(value ?? '');
    if (/^[=+@-]/.test(s) && !/^-?\d+(?:\.\d+)?$/.test(s)) s = "'" + s; // spreadsheet formula mitigation
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function decimal(cents) { return (cents / 100).toFixed(2); }
  function exportTransactions(transactions) {
    return [COLUMNS.join(','), ...transactions.map(t => [t.id, t.date, t.reference, t.description, decimal(t.cents)].map(quote).join(','))].join('\r\n') + '\r\n';
  }
  function exportReport(rows) {
    const header = ['status', 'ledger_id', 'bank_id', 'ledger_date', 'bank_date', 'ledger_reference', 'bank_reference', 'ledger_amount', 'bank_amount', 'difference', 'reason', 'note'];
    return [header.join(','), ...rows.map(r => [r.status, r.ledger?.id, r.bank?.id, r.ledger?.date, r.bank?.date,
      r.ledger?.reference, r.bank?.reference, r.ledger ? decimal(r.ledger.cents) : '', r.bank ? decimal(r.bank.cents) : '',
      r.difference === null ? '' : decimal(r.difference), r.reason, r.pair?.note].map(quote).join(','))].join('\r\n') + '\r\n';
  }
  const L = `id,date,reference,description,amount
L-001,2026-11-02,INV-341,Wholesale invoice,24850.00
L-002,2026-11-03,PAY-102,Packaging supplier,-4280.50
L-003,2026-11-04,INV-342,Service invoice,12650.00
L-004,2026-11-05,EXP-718,Equipment maintenance,-1920.00
L-005,2026-11-06,INV-343,Consulting retainer,18500.00
L-006,2026-11-09,RENT-11,Office rent,-7200.00
L-007,2026-11-10,INV-344,Installation services,9350.00
L-008,2026-11-11,,Courier reimbursement,310.00
L-009,2026-11-12,EXP-719,Materials order,-2450.00
L-010,2026-11-13,INV-345,Project milestone,17300.00
L-011,2026-11-16,INV-346,Subscription renewals,4200.00
L-012,2026-11-17,EXP-720,Office supplies,-680.00
L-013,2026-11-18,INV-347,Custom order,6550.00
L-014,2026-11-19,DEP-801,Customer deposit,1500.00
L-015,2026-11-19,DEP-801,Second customer deposit,1500.00
L-016,2026-11-23,INV-348,Final project payment,8800.00`;
  const B = `id,date,reference,description,amount
B-001,2026-11-02,INV-341,Incoming transfer,24850.00
B-002,2026-11-04,PAY-102,Supplier payment,-4280.50
B-003,2026-11-04,INV-342,Incoming transfer,12650.00
B-004,2026-11-06,EXP-718,Maintenance service,-1920.00
B-005,2026-11-06,INV-343,Incoming transfer,18500.00
B-006,2026-11-09,RENT-11,Rental transfer,-7200.00
B-007,2026-11-11,INV-344,Incoming transfer,9350.00
B-008,2026-11-11,,Transfer,310.00
B-009,2026-11-12,EXP-719,Materials charge,-2490.00
B-010,2026-11-14,INV-345,Incoming transfer,17300.00
B-011,2026-11-16,INV-346,Incoming transfer,4200.00
B-012,2026-11-17,EXP-720,Office supply payment,-680.00
B-013,2026-11-19,INV-347,Incoming transfer,6550.00
B-014,2026-11-19,DEP-801,Incoming transfer,1500.00
B-015,2026-11-19,DEP-801,Incoming transfer,1500.00
B-016,2026-11-23,BANK-FEE,Monthly bank fee,-350.00
B-017,2026-11-24,,Unknown incoming transfer,1250.00`;
  const makeSample = () => ({ ledger: importTransactions(L), bank: importTransactions(B) });
  return Object.freeze({ parseDate, toCents, daysBetween, reference, parseCSV, importTransactions, autoMatch, manualPair, analyze, suggestedMatches, exportTransactions, exportReport, makeSample });
});
