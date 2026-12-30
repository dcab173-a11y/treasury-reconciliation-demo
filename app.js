'use strict';
(() => {
  const R = window.Reconciliation;
  const $ = id => document.getElementById(id);
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'MXN', currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2 });
  const fmt = cents => money.format(cents / 100);
  const safe = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const label = status => ({ matched: 'Matched', manual: 'Manual', exception: 'Exception', 'bank-only': 'Bank-only' }[status]);
  const state = { ...R.makeSample(), pairs: [], dataset: 'sample', view: 'all', query: '', sort: 'date', selected: null, result: null };
  const display = (id, text) => { $(id).textContent = text; };
  const entry = row => row.ledger || row.bank;
  const isOpen = row => !row.pair;
  function notice(message = '', error = false) {
    display('notice', message);
    $('notice').classList.toggle('error', error);
  }
  function download(name, contents) {
    const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function filteredRows() {
    const q = state.query.trim().toLowerCase();
    const rows = state.result.rows.filter(r => {
      if (state.view === 'open' && !isOpen(r)) return false;
      if (state.view === 'matched' && isOpen(r)) return false;
      if (state.view === 'bank-only' && r.status !== 'bank-only') return false;
      return !q || [r.reason, label(r.status), r.ledger?.id, r.ledger?.reference, r.ledger?.description, r.bank?.id, r.bank?.reference, r.bank?.description, entry(r).date, fmt(entry(r).cents)].some(x => String(x ?? '').toLowerCase().includes(q));
    });
    const dateSort = (a, b) => entry(a).date.localeCompare(entry(b).date) || a.id.localeCompare(b.id);
    return rows.sort((a, b) => {
      if (state.sort === 'attention') return Number(isOpen(b)) - Number(isOpen(a)) || dateSort(a, b);
      if (state.sort === 'amount') return Math.abs(entry(b).cents) - Math.abs(entry(a).cents) || dateSort(a, b);
      return dateSort(a, b);
    });
  }
  function highlight() {
    document.querySelectorAll('[data-view]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === state.view);
      btn.setAttribute('aria-pressed', btn.dataset.view === state.view ? 'true' : 'false');
    });
  }
  function metrics() {
    const m = state.result.metrics;
    display('m-ledger', m.ledgerCount);
    display('m-bank', m.bankCount + ' bank statement entries');
    display('m-matched', m.matchedCount);
    $('progress-fill').style.width = m.rate + '%';
    display('m-rate', m.rate + '% reconciled');
    display('m-exceptions', m.openCount);
    display('m-open', m.ledgerOpen + ' ledger · ' + m.bankOpen + ' bank');
    display('m-difference', fmt(m.netDifference));
    display('m-variance', fmt(m.matchedVariance) + ' matched variance');
    display('f-all', state.result.rows.length);
    display('f-matched', m.matchedCount);
    display('f-open', m.openCount);
    display('f-bank', m.bankOpen);
    display('nav-count', m.openCount);
    display('dataset-state', state.dataset === 'sample' ? 'SYNTHETIC DATASET' : 'IMPORTED DATASET · LOCAL SESSION');
  }
  function renderRows() {
    const rows = filteredRows();
    if (!rows.some(r => r.id === state.selected)) state.selected = rows[0]?.id || null;
    $('rows').innerHTML = rows.length ? rows.map(r => {
      const t = entry(r);
      return `<tr class="${r.id === state.selected ? 'selected' : ''}" data-row="${safe(r.id)}">
        <td><button class="transaction-name" data-inspect="${safe(r.id)}" title="${safe(t.description)}">${safe(t.description)}</button>
          <span class="transaction-meta">${safe(t.date)} · ${safe(t.reference || t.id)}</span></td>
        <td class="${t.cents >= 0 ? 'positive' : 'negative'}">${safe(fmt(t.cents))}</td>
        <td><span class="status-pill status-${r.status}">${label(r.status)}</span></td>
        <td><button class="inspect-btn" data-inspect="${safe(r.id)}" aria-label="Inspect ${safe(t.id)}">›</button></td>
      </tr>`;
    }).join('') : '<tr class="empty"><td colspan="4">No transactions match the current filters.</td></tr>';
    display('record-count', `${rows.length} of ${state.result.rows.length} reconciliation records`);
    display('table-subtitle', { all: 'Review your ledger and statement entries.', matched: 'Entries matched automatically or manually.', open: 'Unresolved ledger entries and bank records.', 'bank-only': 'Bank entries without a ledger match.' }[state.view]);
    details();
  }
  function block(t, source) {
    if (!t) return '';
    return `<div class="detail-block"><div class="detail-block-head"><span>${safe(source)}</span><span>${safe(t.id)}</span></div>
      <div class="detail-block-title">${safe(t.description)}</div><div class="detail-amount ${t.cents >= 0 ? 'positive' : 'negative'}">${safe(fmt(t.cents))}</div>
      <div class="detail-line"><span>Date</span><span>${safe(t.date)}</span></div>
      <div class="detail-line"><span>Reference</span><span>${safe(t.reference || '—')}</span></div></div>`;
  }
  function details() {
    const row = state.result.rows.find(r => r.id === state.selected);
    if (!row) {
      display('detail-title', 'Inspect a transaction'); display('detail-help', 'Select a row to review its matching evidence.');
      $('details-content').innerHTML = '<div class="detail-note">No record is selected.</div>'; return;
    }
    const t = entry(row);
    display('detail-title', row.pair ? 'Match evidence' : 'Resolve exception');
    display('detail-help', row.reason);
    let html = block(row.ledger, 'Ledger') + block(row.bank, 'Bank statement');
    if (row.pair) {
      html += `<div class="detail-note"><strong>${safe(row.reason)}</strong><div class="detail-line"><span>Ledger − bank</span><span>${safe(fmt(row.difference))}</span></div>
      <div class="detail-line"><span>Days apart</span><span>${R.daysBetween(row.ledger.date, row.bank.date)}</span></div>
      ${row.pair.note ? '<p style="margin-top:8px;color:inherit">' + safe(row.pair.note) + '</p>' : ''}</div>
      <button class="button secondary full" id="unlink">Undo this match</button>`;
      $('details-content').innerHTML = html;
      $('unlink').addEventListener('click', () => {
        state.pairs = state.pairs.filter(p => p !== row.pair);
        notice('Match removed. Review the entries before linking again.');
        render();
      });
      return;
    }
    const candidates = row.ledger ? state.result.openB : state.result.openL;
    const suggested = R.suggestedMatches(t, candidates, 3);
    const otherType = row.ledger ? 'bank' : 'ledger';
    html += `<div class="detail-note amber"><strong>${safe(row.reason)}</strong><br>Automatic matching requires a unique eligible transaction on both sides.</div>`;
    if (!candidates.length) {
      $('details-content').innerHTML = html + '<p>No unresolved entries remain on the opposite side.</p>';
      return;
    }
    html += `<h3>Suggested ${otherType} entries</h3><div class="candidate-list">${suggested.map(({transaction:c,difference,days}) =>
      `<label class="candidate"><input type="radio" name="candidate" value="${safe(c.id)}"><div class="candidate-content"><strong>${safe(c.description)}</strong><small>${safe(c.id)} · ${safe(c.reference || 'No reference')} · ${days}d apart</small></div><div class="candidate-money">${safe(fmt(c.cents))}<br><small>${safe(fmt(difference))} diff.</small></div></label>`
    ).join('')}</div><div class="manual-controls">
      <label class="select-label">Choose any unmatched ${otherType} entry<select id="candidate-select"><option value="">Select an entry</option>${candidates.map(c => `<option value="${safe(c.id)}">${safe(c.id)} · ${safe(c.description)} · ${safe(fmt(c.cents))}</option>`).join('')}</select></label>
      <div id="candidate-difference" class="detail-note" hidden></div>
      <label class="note-label">Review note (required)<textarea id="review-note" maxlength="300" placeholder="Explain why these records correspond…"></textarea></label>
      <button class="button primary full" id="manual-match" disabled>Confirm manual match</button>
    </div>`;
    $('details-content').innerHTML = html;
    const select = $('candidate-select'), note = $('review-note'), confirm = $('manual-match'), diff = $('candidate-difference');
    function selectionChanged() {
      const c = candidates.find(x => x.id === select.value);
      document.querySelectorAll('input[name="candidate"]').forEach(radio => { radio.checked = radio.value === select.value; });
      diff.hidden = !c;
      if (c) {
        const variance = row.ledger ? t.cents - c.cents : c.cents - t.cents;
        diff.textContent = 'Ledger − bank: ' + fmt(variance) + (variance ? '. Non-zero variance will remain visible in the report.' : '. Amounts agree.');
      }
      confirm.disabled = !c || note.value.trim().length < 3;
    }
    document.querySelectorAll('input[name="candidate"]').forEach(radio => radio.addEventListener('change', () => { select.value = radio.value; selectionChanged(); }));
    select.addEventListener('change', selectionChanged); note.addEventListener('input', selectionChanged);
    confirm.addEventListener('click', () => {
      try {
        const ledgerId = row.ledger ? row.ledger.id : select.value;
        const bankId = row.bank ? row.bank.id : select.value;
        state.pairs.push(R.manualPair(state.ledger, state.bank, state.pairs, ledgerId, bankId, note.value));
        state.selected = 'L:' + ledgerId;
        notice('Manual match recorded with its review note.');
        render();
      } catch (err) { notice(err.message, true); }
    });
  }
  function render() {
    state.result = R.analyze(state.ledger, state.bank, state.pairs);
    highlight(); metrics(); renderRows();
  }
  function reset() {
    Object.assign(state, R.makeSample());
    state.pairs = R.autoMatch(state.ledger, state.bank);
    state.view = 'all'; state.query = ''; state.sort = 'date'; state.dataset = 'sample';
    state.selected = 'L:L-009'; $('query').value = ''; $('sort').value = 'date';
    notice('Synthetic sample refreshed. Automatic matches have been recalculated.');
    render();
  }
  document.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => {
    state.view = btn.dataset.view; highlight(); renderRows();
  }));
  $('rows').addEventListener('click', ev => {
    const btn = ev.target.closest('[data-inspect]');
    const tr = ev.target.closest('[data-row]');
    if (!btn && !tr) return;
    state.selected = btn ? btn.dataset.inspect : tr.dataset.row;
    renderRows();
  });
  $('query').addEventListener('input', ev => { state.query = ev.target.value; renderRows(); });
  $('sort').addEventListener('change', ev => { state.sort = ev.target.value; renderRows(); });
  $('run').addEventListener('click', () => {
    state.pairs = R.autoMatch(state.ledger, state.bank, state.pairs);
    notice('Auto match complete. ' + state.pairs.length + ' pairs reconciled; ambiguous entries left open.');
    render();
  });
  $('reset').addEventListener('click', reset);
  $('export').addEventListener('click', () => { download('reconciliation-report.csv', R.exportReport(state.result.rows)); notice('Reconciliation report generated for all entries.'); });
  function toggleImport(show) {
    $('import-panel').hidden = !show;
    $('import-toggle').setAttribute('aria-expanded', String(show));
  }
  $('import-toggle').addEventListener('click', () => toggleImport($('import-panel').hidden));
  $('import-close').addEventListener('click', () => toggleImport(false));
  $('download-ledger').addEventListener('click', () => download('synthetic-ledger.csv', R.exportTransactions(R.makeSample().ledger)));
  $('download-bank').addEventListener('click', () => download('synthetic-bank.csv', R.exportTransactions(R.makeSample().bank)));
  async function importFile(event, type) {
    const file = event.target.files[0]; if (!file) return;
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('CSV must be smaller than 3 MB.');
      const data = R.importTransactions(await file.text());
      state[type] = data;
      state.pairs = R.autoMatch(state.ledger, state.bank);
      state.dataset = 'imported'; state.selected = null;
      notice(`${data.length} ${type} entries imported. Previous matches rebuilt against the new datasets.`);
      render();
    } catch (err) { notice('Import failed: ' + err.message, true); }
    finally { event.target.value = ''; }
  }
  $('ledger-file').addEventListener('change', ev => importFile(ev, 'ledger'));
  $('bank-file').addEventListener('change', ev => importFile(ev, 'bank'));
  state.pairs = R.autoMatch(state.ledger, state.bank);
  state.selected = 'L:L-009';
  render();
})();
