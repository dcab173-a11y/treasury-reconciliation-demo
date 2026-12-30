'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const R = require('./core');
const tx = (id, reference, cents, date = '2026-11-03') => ({id, date, reference, description: id, cents});

test('sample matches deterministically and leaves ambiguity, amount differences and missing entries open', () => {
  const {ledger, bank} = R.makeSample();
  const pairs = R.autoMatch(ledger, bank);
  assert.equal(pairs.length, 12);
  assert.equal(new Set(pairs.map(p => p.ledgerId)).size, 12);
  assert.equal(new Set(pairs.map(p => p.bankId)).size, 12);
  const { metrics, rows } = R.analyze(ledger, bank, pairs);
  assert.equal(metrics.ledgerCount, 16);
  assert.equal(metrics.bankCount, 17);
  assert.equal(metrics.openCount, 9);
  assert.equal(metrics.rate, 75);
  assert.equal(metrics.matchedVariance, 0);
  assert.equal(rows.find(r => r.ledger?.id === 'L-009').reason, 'Amount or date difference');
  assert.equal(rows.find(r => r.ledger?.id === 'L-014').reason, 'Ambiguous candidate');
});
test('reference matches normalize case, whitespace and 3-day date tolerance', () => {
  const ledger = [tx('L', ' ab 123 ', -5100)];
  const bank = [tx('B', 'AB123', -5100, '2026-11-06')];
  assert.equal(R.autoMatch(ledger, bank)[0].method, 'reference');
  assert.equal(R.autoMatch(ledger, [tx('B','AB123',-5100,'2026-11-07')]).length, 0);
});
test('fallback matches equal signed amounts only when a reference is absent and dates are within one day', () => {
  assert.equal(R.autoMatch([tx('L','',7500)], [tx('B','REF',7500,'2026-11-04')])[0].method, 'amount-date');
  assert.equal(R.autoMatch([tx('L','OTHER',7500)], [tx('B','REF',7500)]).length, 0);
  assert.equal(R.autoMatch([tx('L','',7500)], [tx('B','REF',-7500)]).length, 0);
  assert.equal(R.autoMatch([tx('L','',7500)], [tx('B','REF',7500,'2026-11-05')]).length, 0);
});
test('duplicate candidates remain open in both directions; lower-priority heuristic cannot bypass ambiguous reference', () => {
  assert.equal(R.autoMatch([tx('L','DUP',7500)], [tx('B1','DUP',7500), tx('B2','DUP',7500), tx('B3','',7500)]).length, 0);
  assert.equal(R.autoMatch([tx('L1','',7500),tx('L2','',7500)], [tx('B','',7500)]).length, 0);
});
test('manual match requires a note, preserves discrepancies and persists on rerun', () => {
  const ledger = [tx('L','REF',10000)], bank = [tx('B','REF',9700)];
  assert.throws(() => R.manualPair(ledger, bank, [], 'L', 'B', ''));
  const manual = R.manualPair(ledger, bank, [], 'L', 'B', 'Document verified');
  const pairs = R.autoMatch(ledger, bank, [manual]);
  assert.equal(pairs.length, 1);
  const result = R.analyze(ledger, bank, pairs);
  assert.equal(result.rows[0].status, 'manual');
  assert.equal(result.metrics.matchedVariance, 300);
  assert.throws(() => R.manualPair(ledger, bank, pairs, 'L','B','Already matched'));
});
test('manual pair can resolve a duplicate without losing the remaining uniquely eligible pair', () => {
  const ledger = [tx('L1','DUP',7500), tx('L2','DUP',7500)];
  const bank = [tx('B1','DUP',7500), tx('B2','DUP',7500)];
  const manual = R.manualPair(ledger, bank, [], 'L1', 'B2', 'Reviewed evidence');
  const result = R.autoMatch(ledger, bank, [manual]);
  assert.equal(result.length, 2);
  assert.equal(result.find(p => p.ledgerId === 'L2').bankId, 'B1');
});
test('validated dates and decimal amounts use integer cents', () => {
  assert.equal(R.toCents('10.01'), 1001);
  assert.equal(R.toCents('-0.05'), -5);
  assert.throws(() => R.toCents('10.123'));
  assert.throws(() => R.toCents('1e2'));
  assert.throws(() => R.parseDate('2026-02-30'));
  assert.equal(R.daysBetween('2026-11-02','2026-11-05'), 3);
});
test('quoted CSV fields and newlines are supported; sample export roundtrips', () => {
  const data = R.importTransactions('id,date,reference,description,amount\r\nL1,2026-11-03,R,"Description, with ""quotes""\nline",50.12\r\n');
  assert.equal(data[0].description, 'Description, with "quotes"\nline');
  assert.deepEqual(R.importTransactions(R.exportTransactions(data)), data);
  assert.deepEqual(R.importTransactions(R.exportTransactions(R.makeSample().ledger)), R.makeSample().ledger);
});
test('invalid import header, duplicate ids, missing field and malformed quotes are rejected', () => {
  assert.throws(() => R.importTransactions('id,date,amount\na,2026-11-01,10'));
  assert.throws(() => R.importTransactions('id,date,reference,description,amount\nL,2026-11-01,R,Text,2\nL,2026-11-02,R,Text,3'), /unique/);
  assert.throws(() => R.importTransactions('id,date,reference,description,amount\nL,2026-11-01,R,,2'), /required/);
  assert.throws(() => R.parseCSV('a,b\n"unclosed,field'));
});
test('export includes status, review note, and mitigates spreadsheet formula injection', () => {
  const ledger = [tx('L','=SUM(A1)',-2500)], bank = [tx('B','=SUM(A1)',-2400)];
  const pair = R.manualPair(ledger, bank, [], 'L', 'B', '+test');
  const csv = R.exportReport(R.analyze(ledger, bank, [pair]).rows);
  const fields = R.parseCSV(csv)[1];
  assert.equal(fields[0], 'manual');
  assert.equal(fields[5], "'=SUM(A1)");
  assert.equal(fields[7], '-25.00');
  assert.equal(fields[9], '-1.00');
  assert.equal(fields[11], "'+test");
});
