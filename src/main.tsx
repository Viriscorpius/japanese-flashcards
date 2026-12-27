import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { db, defaults, uid, createDeck, deleteDeck, duplicateDeck, appendCards, parseTable, detectColumns, mapRows, shuffle, cardFace, exportDeck, exportBackup, restoreBackup, validateBackup, download, type Deck, type Card, type Settings, type Backup } from './model';
import './styles.css';

type Screen = 'decks' | 'editor' | 'study' | 'settings';
type IconName = 'decks' | 'study' | 'settings' | 'plus' | 'arrow' | 'upload' | 'search' | 'more' | 'close' | 'ordered' | 'shuffle';
function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    decks: <><rect x="4" y="5" width="14" height="16" rx="2"/><path d="M8 2h11a2 2 0 0 1 2 2v13M8 10h6M8 14h6"/></>,
    study: <><path d="m9 5 11 7-11 7Z"/></>,
    settings: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></>,
    plus: <path d="M12 5v14M5 12h14"/>, arrow: <path d="m9 5 7 7-7 7"/>,
    upload: <><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></>,
    search: <><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></>,
    more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
    close: <path d="m6 6 12 12M6 18 18 6"/>,
    ordered: <><path d="M10 6h10M10 12h10M10 18h10M4 5h1v3M3.5 11.5c0-2 3-2 3 0 0 1-3 2-3 3h3M4 18h2m-2-1c3-1 3 4 0 3"/></>,
    shuffle: <><path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 3.5-2 5-5m2-3c1.5-2.5 3-4 5-4h3m-4-4 4 4-4 4"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function Modal({ title, children, close }: { title: string; children: React.ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = ref.current!; el.showModal(); return () => el.close(); }, []);
  return <dialog ref={ref} onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) close(); }}><div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Close dialog"><Icon name="close"/></button></div>{children}</dialog>;
}
function App() {
  const decks = useLiveQuery(() => db.decks.orderBy('createdAt').toArray(), []) || [];
  const counts = useLiveQuery(async () => { const map: Record<string, number> = {}; await db.cards.each(c => { map[c.deckId] = (map[c.deckId] || 0) + 1; }); return map; }, []) || {};
  const preferences = useLiveQuery(() => db.settings.get('preferences'), []);
  const settings = preferences || defaults;
  const [screen, setScreen] = useState<Screen>('decks');
  const [active, setActive] = useState<Deck | null>(null);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState(''); const [error, setError] = useState('');
  const [nameModal, setNameModal] = useState<{ deck?: Deck; name: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Deck | null>(null);
  const [importing, setImporting] = useState<{ deckId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW();
  const run = useCallback(async (work: () => Promise<unknown>) => {
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : 'Operation failed. Please try again.'); }
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = settings.theme; }, [settings.theme]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 6500); return () => clearTimeout(t); }, [notice]);
  const updateSettings = (patch: Partial<Settings>) => run(async () => { await db.transaction('rw', db.settings, async () => { const current = await db.settings.get('preferences') || defaults; await db.settings.put({ ...current, ...patch }); }); });
  const open = (view: Screen, deck?: Deck) => { if (deck) setActive(deck); setScreen(view); };
  return <div className={`app ${screen === 'study' ? 'studying' : ''}`}>
    <aside className="sidebar"><a href="#" className="brand" onClick={e => { e.preventDefault(); setScreen('decks'); }}><span className="brand-mark" lang="ja">言</span><span>kotoba<span className="brand-sub">JAPANESE FLASHCARDS</span></span></a>
      <nav aria-label="Main navigation">{(['decks', 'study', 'settings'] as const).map(tab => <button key={tab} aria-label={tab[0].toUpperCase() + tab.slice(1)} className={screen === tab || (tab === 'decks' && screen === 'editor') ? 'nav active' : 'nav'} onClick={() => setScreen(tab)}><Icon name={tab}/><span>{tab[0].toUpperCase() + tab.slice(1)}</span>{tab === 'decks' && <span className="nav-count">{decks.length}</span>}</button>)}</nav>
      <div className="sidebar-foot"><span className="local-dot"/> Stored on this device<p>Your words. Your pace.</p></div>
    </aside>
    <main>
      <div className="topline"><span>YOUR JAPANESE, A LITTLE EVERY DAY</span><span className="device-label">Local & offline-ready</span></div>
      {needRefresh && <div className="banner">A new version is ready. Finish editing before updating.<button onClick={() => void updateServiceWorker(true)}>Update app</button></div>}
      {error && <div role="alert" className="banner error">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
      {notice && <div role="status" className="toast">{notice}</div>}
      {screen === 'decks' && <>
        <header className="page-head"><div><p className="eyebrow">YOUR COLLECTION</p><h1>A few words,<br className="desktop-break"/> a little closer.</h1><p className="subtitle">Make room for the Japanese you want to remember.</p></div><div className="head-actions"><button className="secondary" onClick={() => setImporting({ deckId: '' })}><Icon name="upload"/>Import vocabulary</button><button className="primary" onClick={() => setNameModal({ name: '' })}><Icon name="plus"/>New deck</button></div></header>
        <section className="collection"><div className="section-bar"><h2>My decks <span className="badge">{decks.length}</span></h2><label className="search"><Icon name="search"/><input aria-label="Search decks" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a deck…"/></label></div>
          {!decks.length ? <div className="empty"><span className="empty-mark" lang="ja">始</span><h2>Every word starts somewhere.</h2><p>Create your first deck, or bring in a vocabulary list<br/>from Excel or Google Sheets.</p><button className="primary" onClick={() => setImporting({ deckId: '' })}><Icon name="upload"/>Import your first words</button><small>CSV, TSV, or a simple copy and paste</small></div> : <div className="deck-grid">{decks.filter(d => d.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map((deck, i) => <article className="deck" key={deck.id}>
            <div className="deck-top"><span className="deck-symbol" lang="ja">{['言', '学', '文', '読'][i % 4]}</span><details className="deck-menu"><summary aria-label={`Options for ${deck.name}`}><Icon name="more"/></summary><div className="menu-content"><button onClick={() => setNameModal({ deck, name: deck.name })}>Rename</button><button onClick={() => void run(async () => { await duplicateDeck(deck); setNotice('Deck duplicated.'); })}>Duplicate</button><button onClick={() => setImporting({ deckId: deck.id })}>Import into deck</button><button onClick={() => void run(() => exportDeck(deck))}>Export CSV</button><button className="danger-text" onClick={() => setDeleteTarget(deck)}>Delete deck</button></div></details></div>
            <h3>{deck.name}</h3><p className="deck-count">{(counts[deck.id] || 0).toLocaleString()} cards</p><div className="deck-actions"><button className="study-deck" onClick={() => open('study', deck)}>Study deck<Icon name="arrow" size={17}/></button><button className="edit-button" onClick={() => open('editor', deck)}>Edit</button></div>
          </article>)}<button className="new-deck-tile" onClick={() => setNameModal({ name: '' })}><span><Icon name="plus" size={26}/></span>Create a new deck</button></div>}
          {decks.length > 0 && !decks.some(d => d.name.toLowerCase().includes(search.toLowerCase())) && <p className="muted">No decks match your search.</p>}
        </section><div className="collection-note"><Icon name="upload"/><p><strong>From your spreadsheet to your next study session.</strong><br/>Import a CSV from Files on your iPhone, or paste rows straight from your spreadsheet.</p><button className="text-button" onClick={() => setImporting({ deckId: '' })}>Import words <span aria-hidden="true">↗</span></button></div>
      </>}
      {screen === 'editor' && active && <Editor deck={active} back={() => setScreen('decks')} study={() => setScreen('study')} importRows={() => setImporting({ deckId: active.id })} run={run}/>}
      {screen === 'study' && <Study deck={active} decks={decks} choose={setActive} settings={settings} updateSettings={updateSettings} back={() => setScreen('decks')}/>}
      {screen === 'settings' && <SettingsView settings={settings} update={updateSettings} run={run} notify={setNotice} restored={() => { setActive(null); }}/>}
      <footer><span>KOTOBA</span><span>A quiet space for your words.</span></footer>
    </main>
    {nameModal && <Modal title={nameModal.deck ? 'Rename deck' : 'Create a deck'} close={() => setNameModal(null)}><form onSubmit={e => { e.preventDefault(); if (busy) return; setBusy(true); void run(async () => { try { if (nameModal.deck) { await db.decks.update(nameModal.deck.id, { name: nameModal.name.trim(), updatedAt: Date.now() }); if (active?.id === nameModal.deck.id) setActive({ ...active, name: nameModal.name.trim() }); } else { await createDeck(nameModal.name); } setNameModal(null); } finally { setBusy(false); } }); }}><label>Deck name<input autoFocus required value={nameModal.name} onChange={e => setNameModal({ ...nameModal, name: e.target.value })} placeholder="e.g. Everyday Japanese"/></label><div className="modal-actions"><button type="button" onClick={() => setNameModal(null)}>Cancel</button><button className="primary" disabled={!nameModal.name.trim() || busy}>{nameModal.deck ? 'Save name' : 'Create deck'}</button></div></form></Modal>}
    {deleteTarget && <Modal title="Delete this deck?" close={() => setDeleteTarget(null)}><p>“{deleteTarget.name}” and all its cards will be permanently deleted from this device.</p><div className="modal-actions"><button onClick={() => setDeleteTarget(null)}>Cancel</button><button className="danger" disabled={busy} onClick={() => { setBusy(true); void run(async () => { try { await deleteDeck(deleteTarget.id); if (active?.id === deleteTarget.id) setActive(null); setDeleteTarget(null); setNotice('Deck deleted.'); } finally { setBusy(false); } }); }}>Delete deck</button></div></Modal>}
    {importing && <ImportModal decks={decks} initial={importing.deckId} close={() => setImporting(null)} run={run} done={n => { setImporting(null); setNotice(`Imported ${n.toLocaleString()} cards.`); }}/>}
  </div>;
}

type Run = (work: () => Promise<unknown>) => Promise<void>;
type Field = 'japanese' | 'english' | 'romaji';
const fields: Field[] = ['japanese', 'english', 'romaji'];
function Cell({ value, label, commit, paste, pending }: { value: string; label: string; commit: (s: string) => Promise<void>; paste: (s: string) => void; pending: (saving: boolean) => void }) {
  const [text, setText] = useState(value);
  const latest = useRef(value);
  const submitted = useRef<string | undefined>(undefined);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const callbacks = useRef({ commit, pending });
  callbacks.current = { commit, pending };
  const flush = () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    submitted.current = latest.current;
    const sent = latest.current;
    void callbacks.current.commit(sent).then(() => {
      if (!dirty.current && latest.current === sent) callbacks.current.pending(false);
    });
  };
  useEffect(() => {
    // Ignore older acknowledgements while a newer edit is waiting to be saved.
    if (dirty.current || (submitted.current !== undefined && value !== submitted.current)) return;
    submitted.current = undefined;
    latest.current = value;
    setText(value);
    callbacks.current.pending(false);
  }, [value]);
  useEffect(() => () => { flush(); callbacks.current.pending(false); }, []);
  return <textarea aria-label={label} value={text} rows={2} onChange={e => {
    latest.current = e.target.value; setText(e.target.value); dirty.current = true;
    callbacks.current.pending(true); clearTimeout(timer.current);
    timer.current = setTimeout(flush, 350);
  }} onBlur={() => { if (latest.current !== value) dirty.current = true; flush(); }} onPaste={e => {
    const raw = e.clipboardData.getData('text/plain');
    if (raw.includes('\t') || raw.includes('\n')) {
      e.preventDefault(); clearTimeout(timer.current); dirty.current = false;
      submitted.current = undefined; callbacks.current.pending(false);
      try { const first = parseTable(raw)[0]?.[0] ?? ''; latest.current = first; setText(first); } catch { /* The editor reports parsing errors. */ }
      paste(raw);
    }
  }}/>;
}
function Editor({ deck, back, study, importRows, run }: { deck: Deck; back: () => void; study: () => void; importRows: () => void; run: Run }) {
  const cards = useLiveQuery(() => db.cards.where('deckId').equals(deck.id).sortBy('sortOrder'), [deck.id]) || [];
  const [query, setQuery] = useState(''); const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState('All changes saved'); const [limit, setLimit] = useState(100);
  const [pendingCells, setPendingCells] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const write = (work: () => Promise<unknown>) => { setStatus('Saving…'); return run(async () => { try { await work(); setStatus('All changes saved'); } catch (e) { setStatus('Save failed — keep this page open and retry'); throw e; } }); };
  const add = () => write(async () => { const now = Date.now(); const last = await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder'); await db.transaction('rw', db.cards, db.decks, async () => { await db.cards.add({ id: uid(), deckId: deck.id, japanese: '', english: '', romaji: '', sortOrder: (last.at(-1)?.sortOrder ?? -1) + 1, createdAt: now, updatedAt: now }); await db.decks.update(deck.id, { updatedAt: now }); }); setLimit(n => Math.max(n, cards.length + 1)); });
  const paste = (card: Card, field: Field, raw: string) => write(async () => {
    const rows = parseTable(raw); const startColumn = fields.indexOf(field);
    await db.transaction('rw', db.cards, db.decks, async () => {
      const all = await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder');
      const start = all.findIndex(c => c.id === card.id); if (start < 0) return;
      const now = Date.now(); let order = (all.at(-1)?.sortOrder ?? -1) + 1;
      const changed = rows.map((row, i) => { const next = { ...(all[start + i] || { id: uid(), deckId: deck.id, japanese: '', english: '', romaji: '', sortOrder: order++, createdAt: now }), updatedAt: now }; row.slice(0, 3 - startColumn).forEach((value, j) => { next[fields[startColumn + j]] = value; }); return next; });
      await db.cards.bulkPut(changed); await db.decks.update(deck.id, { updatedAt: now });
    });
  });
  const move = (card: Card, delta: number) => write(async () => { await db.transaction('rw', db.cards, db.decks, async () => { const all = await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder'); const index = all.findIndex(c => c.id === card.id); const other = all[index + delta]; if (!other) return; [all[index], all[index + delta]] = [all[index + delta], all[index]]; const now = Date.now(); await db.cards.bulkPut(all.map((c, i) => ({ ...c, sortOrder: i, updatedAt: now }))); await db.decks.update(deck.id, { updatedAt: now }); }); });
  const filtered = cards.filter(c => fields.some(f => c[f].toLowerCase().includes(query.toLowerCase())));
  const visible = filtered.slice(0, limit);
  return <><button className="back text-button" onClick={back}>← Back to decks</button><header className="compact-head"><div><p className="eyebrow">VOCABULARY EDITOR</p><h1>{deck.name}</h1><p className="subtitle">{cards.length.toLocaleString()} cards · <span role="status">{status.startsWith('Save failed') ? status : pendingCells.size ? 'Saving…' : status}</span></p></div><div className="head-actions"><button onClick={importRows}><Icon name="upload"/>Import</button><button className="primary" onClick={study}><Icon name="study"/>Study deck</button></div></header>
    <p className="editor-hint">Edit any cell. Paste spreadsheet rows into a cell to fill across and down. Japanese and English are required for study.</p>
    <div className="editor-toolbar"><label className="search"><Icon name="search"/><input placeholder="Search vocabulary…" aria-label="Search vocabulary" value={query} onChange={e => { setQuery(e.target.value); setLimit(100); }}/></label><div className="head-actions">{selected.size > 0 && <button className="danger-text" onClick={() => setConfirmDelete([...selected])}>Delete selected ({selected.size})</button>}<button onClick={add}><Icon name="plus"/>Add row</button></div></div>
    <div className="table-wrap"><table className="vocab-table"><thead><tr><th><input aria-label="Select visible rows" type="checkbox" checked={visible.length > 0 && visible.every(c => selected.has(c.id))} onChange={e => setSelected(prev => { const next = new Set(prev); visible.forEach(c => e.target.checked ? next.add(c.id) : next.delete(c.id)); return next; })}/></th><th>No.</th><th>Japanese <span>*</span></th><th>English <span>*</span></th><th>Romaji <span>optional</span></th><th>Order / delete</th></tr></thead><tbody>{visible.map(card => <tr key={card.id} className={!card.japanese.trim() || !card.english.trim() ? 'incomplete' : ''}><td><input aria-label={`Select row ${card.sortOrder + 1}`} type="checkbox" checked={selected.has(card.id)} onChange={e => setSelected(prev => { const next = new Set(prev); if (e.target.checked) next.add(card.id); else next.delete(card.id); return next; })}/></td><td className="row-number">{cards.indexOf(card) + 1}</td>{fields.map(field => <td key={field} data-label={field[0].toUpperCase() + field.slice(1)}><Cell pending={saving => setPendingCells(previous => { const key = `${card.id}:${field}`; if (previous.has(key) === saving) return previous; const next = new Set(previous); if (saving) next.add(key); else next.delete(key); return next; })} value={card[field]} label={`${field} row ${cards.indexOf(card) + 1}`} commit={text => write(async () => { await db.transaction('rw', db.cards, db.decks, async () => { await db.cards.update(card.id, { [field]: text, updatedAt: Date.now() }); await db.decks.update(deck.id, { updatedAt: Date.now() }); }); })} paste={raw => paste(card, field, raw)}/></td>)}<td className="row-actions"><button aria-label={`Move row ${cards.indexOf(card) + 1} up`} disabled={cards[0]?.id === card.id} onClick={() => move(card, -1)}>↑</button><button aria-label={`Move row ${cards.indexOf(card) + 1} down`} disabled={cards.at(-1)?.id === card.id} onClick={() => move(card, 1)}>↓</button><button aria-label={`Delete row ${cards.indexOf(card) + 1}`} onClick={() => setConfirmDelete([card.id])}>×</button></td></tr>)}</tbody></table></div>
    {!cards.length && <div className="editor-empty"><p>Your deck is ready for its first words.</p><button onClick={add}>Add a row</button><button onClick={importRows}>Import vocabulary</button></div>}
    {filtered.length > limit && <button className="load-more" onClick={() => setLimit(n => n + 100)}>Show next 100 rows ({filtered.length.toLocaleString()} total)</button>}
    {cards.some(c => !c.japanese.trim() || !c.english.trim()) && <p className="muted">Incomplete rows are saved as drafts and excluded from study.</p>}
    {confirmDelete && <Modal title={`Delete ${confirmDelete.length} ${confirmDelete.length === 1 ? 'row' : 'rows'}?`} close={() => setConfirmDelete(null)}><p>This permanently removes the selected vocabulary.</p><div className="modal-actions"><button onClick={() => setConfirmDelete(null)}>Cancel</button><button className="danger" onClick={() => { write(async () => { await db.transaction('rw', db.cards, db.decks, async () => { await db.cards.bulkDelete(confirmDelete); const all = await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder'); await db.cards.bulkPut(all.map((c, i) => ({ ...c, sortOrder: i }))); await db.decks.update(deck.id, { updatedAt: Date.now() }); }); setSelected(new Set()); setConfirmDelete(null); }); }}>Delete rows</button></div></Modal>}
  </>;
}

function ImportModal({ decks, initial, close, run, done }: { decks: Deck[]; initial: string; close: () => void; run: Run; done: (n: number) => void }) {
  const [destination, setDestination] = useState(initial); const [newName, setNewName] = useState('');
  const [raw, setRaw] = useState(''); const [rows, setRows] = useState<string[][]>([]);
  const [header, setHeader] = useState(false); const [mapping, setMapping] = useState([0, 1, 2]);
  const [skip, setSkip] = useState(true); const [busy, setBusy] = useState(false); const [filename, setFilename] = useState('');
  const parse = (text: string) => { const parsed = parseTable(text); const detected = detectColumns(parsed); setRows(parsed); setHeader(detected.header); setMapping(detected.mapping); };
  const mapped = mapRows(rows, mapping, header);
  const columns = Math.max(3, ...rows.slice(0, 100).map(r => r.length));
  const mappingValid = mapping[0] >= 0 && mapping[1] >= 0 && new Set(mapping.filter(i => i >= 0)).size === mapping.filter(i => i >= 0).length;
  return <Modal title="Import vocabulary" close={busy ? () => {} : close}><div className="import-form">
    <p className="muted">Bring your words from Excel, Google Sheets, or Files.</p>
    <label>1. Destination deck<select value={destination} onChange={e => setDestination(e.target.value)}><option value="">Create a new deck</option>{decks.map(d => <option value={d.id} key={d.id}>{d.name}</option>)}</select></label>
    {!destination && <label>New deck name<input required placeholder="e.g. Everyday Japanese" value={newName} onChange={e => setNewName(e.target.value)}/></label>}
    <label className="file-picker">2. Choose a CSV or TSV file<input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" disabled={busy} onChange={e => { const file = e.target.files?.[0]; if (file) void run(async () => { const text = await file.text(); setRaw(text); setFilename(file.name); setRows([]); parse(text); }); }}/></label>
    {filename && <small className="muted">{filename}</small>}
    <label>Or paste spreadsheet data<textarea className="paste-area" value={raw} onChange={e => { setRaw(e.target.value); setRows([]); setFilename(''); }} placeholder={'Japanese\tEnglish\tRomaji\n統計\tStatistics\tToukei'}/></label>
    <button disabled={!raw.trim() || busy} onClick={() => void run(async () => parse(raw))}>Preview vocabulary</button>
    {rows.length > 0 && <><hr/><h3>3. Review your import</h3><label className="check"><input type="checkbox" checked={header} onChange={e => setHeader(e.target.checked)}/>First row contains column headers</label>
      <div className="mapping">{fields.map((f, i) => <label key={f}>{f[0].toUpperCase() + f.slice(1)}{i < 2 ? ' *' : ''}<select value={mapping[i]} onChange={e => setMapping(old => old.map((v, j) => j === i ? Number(e.target.value) : v))}>{i === 2 && <option value={-1}>Not included</option>}{Array.from({ length: columns }, (_, n) => <option key={n} value={n}>Column {n + 1}{header && rows[0][n] ? ` · ${rows[0][n].slice(0, 25)}` : ''}</option>)}</select></label>)}</div>
      {!mappingValid && <p role="alert" className="danger-text">Choose a different column for each field.</p>}
      <div className="preview-wrap"><table><thead><tr><th>Japanese</th><th>English</th><th>Romaji</th></tr></thead><tbody>{mapped.valid.slice(0, 5).map((r, i) => <tr key={i}><td lang="ja">{r.japanese}</td><td>{r.english}</td><td>{r.romaji}</td></tr>)}</tbody></table></div>
      <p>{mapped.valid.length.toLocaleString()} valid cards{mapped.valid.length > 5 && ' · first 5 shown'}{mapped.invalid > 0 && ` · ${mapped.invalid.toLocaleString()} rows missing Japanese or English will be skipped`}</p>
      <label>Duplicate entries<select value={skip ? 'skip' : 'keep'} onChange={e => setSkip(e.target.value === 'skip')}><option value="skip">Skip duplicates</option><option value="keep">Keep duplicates</option></select></label><small className="muted">Duplicates have the same Japanese, English, and Romaji, ignoring surrounding spaces.</small>
    </>}
    <div className="modal-actions"><button disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={!rows.length || !mapped.valid.length || !mappingValid || (!destination && !newName.trim()) || busy} onClick={() => { setBusy(true); void run(async () => { try { const n = await db.transaction('rw', db.decks, db.cards, async () => { const target = destination || (await createDeck(newName)).id; return appendCards(target, mapped.valid, skip); }); done(n); } finally { setBusy(false); } }); }}>{busy ? 'Importing…' : 'Confirm import'}</button></div>
  </div></Modal>;
}

function Study({ deck, decks, choose, settings, updateSettings, back }: { deck: Deck | null; decks: Deck[]; choose: (d: Deck) => void; settings: Settings; updateSettings: (s: Partial<Settings>) => void; back: () => void }) {
  const cards = useLiveQuery<Card[]>(() => deck ? db.cards.where('deckId').equals(deck.id).sortBy('sortOrder') : Promise.resolve([] as Card[]), [deck?.id]);
  const [sequence, setSequence] = useState<Card[]>([]); const [index, setIndex] = useState(0); const [flipped, setFlipped] = useState(false);
  useLayoutEffect(() => { if (!cards) return; const valid = cards.filter(c => c.japanese.trim() && c.english.trim()); setSequence(settings.studyOrder === 'random' ? shuffle(valid) : valid); setIndex(0); setFlipped(false); }, [cards, settings.studyOrder]);
  useLayoutEffect(() => setFlipped(false), [settings.studyDirection]);
  const previous = () => { setIndex(i => Math.max(0, i - 1)); setFlipped(false); };
  const next = () => { setIndex(i => Math.min(sequence.length, i + 1)); setFlipped(false); };
  const swipe = useRef<{ id: number; x: number; y: number; vertical: boolean } | null>(null);
  const suppressTap = useRef(false);
  const startSwipe = (event: React.TouchEvent<HTMLButtonElement>) => {
    suppressTap.current = event.touches.length !== 1;
    const touch = event.touches[0];
    swipe.current = event.touches.length === 1 ? { id: touch.identifier, x: touch.clientX, y: touch.clientY, vertical: false } : null;
  };
  const trackSwipe = (event: React.TouchEvent<HTMLButtonElement>) => {
    const gesture = swipe.current;
    if (!gesture) return;
    if (event.touches.length !== 1) { swipe.current = null; suppressTap.current = true; return; }
    const touch = Array.from(event.touches).find(t => t.identifier === gesture.id);
    if (!touch) return;
    const dx = Math.abs(touch.clientX - gesture.x); const dy = Math.abs(touch.clientY - gesture.y);
    if (Math.max(dx, dy) >= 10) suppressTap.current = true;
    if (dy >= 10 && dy > dx) gesture.vertical = true;
  };
  const endSwipe = (event: React.TouchEvent<HTMLButtonElement>) => {
    const gesture = swipe.current; swipe.current = null;
    if (!gesture) return;
    const touch = Array.from(event.changedTouches).find(t => t.identifier === gesture.id);
    if (!touch || event.touches.length) { suppressTap.current = true; return; }
    const dx = touch.clientX - gesture.x; const dy = touch.clientY - gesture.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= 10) suppressTap.current = true;
    if (gesture.vertical || Math.abs(dx) < 60 || Math.abs(dx) <= Math.abs(dy) * 1.3) return;
    if (dx > 0) next(); else if (index > 0) previous();
  };
  const complete = sequence.length > 0 && index === sequence.length;
  useEffect(() => { const handler = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (e.altKey || e.ctrlKey || e.metaKey || target.closest('input,textarea,select,dialog,[contenteditable="true"]') || !sequence.length) return;
    if (['Space', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.code === 'Space' && !complete) setFlipped(f => !f);
    if (e.code === 'ArrowLeft') previous(); if (e.code === 'ArrowRight') next();
  }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler); }, [sequence.length, complete]);
  const restart = (random: boolean) => { if (random) { updateSettings({ studyOrder: 'random' }); setSequence(shuffle(sequence)); } setIndex(0); setFlipped(false); };
  if (!deck) return <><header className="compact-head"><div><p className="eyebrow">TAKE A MOMENT</p><h1>Ready when you are.</h1><p className="subtitle">Choose a deck to start studying.</p></div></header><div className="deck-picker">{decks.map(d => <button key={d.id} onClick={() => choose(d)}>{d.name}<Icon name="arrow"/></button>)}{!decks.length && <p>Create or import a deck in the Decks section first.</p>}</div></>;
  const current = sequence[index]; const face = current ? cardFace(current, settings.studyDirection, flipped, settings.showRomaji) : null;
  return <section className="study-page"><button className="back text-button" onClick={back}>← Back to decks</button><div className="study-heading"><h1>{deck.name}</h1><span>{sequence.length ? Math.min(index + 1, sequence.length) : 0} / {sequence.length}</span></div><progress aria-label="Deck progress" value={complete ? sequence.length : index} max={sequence.length || 1}/>
    <div className="study-controls" role="group" aria-label="Study preferences">
      <button className="study-toggle" aria-label={`Study direction: ${settings.studyDirection === 'JE' ? 'Japanese to English' : 'English to Japanese'}`} aria-pressed={settings.studyDirection === 'EJ'} title={`${settings.studyDirection === 'JE' ? 'Japanese → English' : 'English → Japanese'} · Tap to switch direction`} onClick={() => { setFlipped(false); updateSettings({ studyDirection: settings.studyDirection === 'JE' ? 'EJ' : 'JE' }); }}>
        <span className="toggle-direction" aria-hidden="true">{settings.studyDirection === 'JE' ? 'J→E' : 'E→J'}</span>
      </button>
      <button className="study-toggle" aria-label={`Card order: ${settings.studyOrder === 'ordered' ? 'Ordered' : 'Random'}`} aria-pressed={settings.studyOrder === 'random'} title={`${settings.studyOrder === 'ordered' ? 'Ordered' : 'Random'} · Tap to switch order`} onClick={() => updateSettings({ studyOrder: settings.studyOrder === 'ordered' ? 'random' : 'ordered' })}>
        <Icon name={settings.studyOrder === 'ordered' ? 'ordered' : 'shuffle'} size={22}/>
      </button>
      <button className="study-toggle" aria-label={`Romaji ${settings.showRomaji ? 'ON' : 'OFF'}`} aria-pressed={settings.showRomaji} title={`Romaji ${settings.showRomaji ? 'ON · Tap to hide' : 'OFF · Tap to show on answers'}`} onClick={() => updateSettings({ showRomaji: !settings.showRomaji })}>
        <span className="toggle-romaji" aria-hidden="true">Aa</span><span className="toggle-state" aria-hidden="true">{settings.showRomaji ? 'ON' : 'OFF'}</span>
      </button>
    </div>
    {!cards ? <div className="study-empty">Loading cards…</div> : !sequence.length ? <div className="study-empty"><h2>No complete cards yet.</h2><p>Add vocabulary with both Japanese and English to this deck.</p><button onClick={back}>Return to decks</button></div> : complete ? <div className="completion"><span lang="ja">おつかれさま</span><h2>You’ve reached the end.</h2><p>Take another pass, or come back whenever you like.</p><button className="primary" onClick={() => restart(false)}>Study again</button><button onClick={() => restart(true)}>Reshuffle and study again</button><button className="text-button" onClick={previous}>← Previous card</button><button className="text-button" onClick={back}>Return to decks</button></div> : <>
      <button className="flashcard" aria-label={`Flashcard, ${face?.japanese ? 'Japanese' : 'English'} side. Tap to flip. Swipe right for next, left for previous.`} onTouchStart={startSwipe} onTouchMove={trackSwipe} onTouchEnd={endSwipe} onTouchCancel={() => { swipe.current = null; suppressTap.current = true; }} onClick={event => { if (suppressTap.current && event.detail !== 0) { suppressTap.current = false; return; } setFlipped(f => !f); }}><span className="card-language">{face?.japanese ? 'JAPANESE' : 'ENGLISH'} · {flipped ? 'BACK' : 'FRONT'}</span><span className="card-word" lang={face?.japanese ? 'ja' : 'en'} style={{ fontSize: face?.japanese ? settings.japaneseFontSize : settings.englishFontSize }}>{face?.text}{face?.romaji && <span className="romaji" style={{ fontSize: settings.romajiFontSize }} lang="ja-Latn">{face.romaji}</span>}</span><span className="flip-hint">↻ &nbsp; Tap to flip<span className="swipe-hint">Swipe ← previous · next →</span></span></button>
      <div className="study-navigation"><button disabled={index === 0} onClick={previous}>← Previous</button><span>{flipped ? 'Back of card' : 'Front of card'}</span><button className="primary" onClick={next}>{index === sequence.length - 1 ? 'Finish' : 'Next'} →</button></div>
    </>}
    {sequence.length > 0 && !complete && <div className="study-bottom"><button className="text-button" onClick={() => restart(false)}>Restart deck</button>{settings.studyOrder === 'random' && <button className="text-button" onClick={() => restart(true)}>Reshuffle</button>}<span>Space to flip · ← → to move</span></div>}
  </section>;
}

function SettingsView({ settings, update, run, notify, restored }: { settings: Settings; update: (s: Partial<Settings>) => void; run: Run; notify: (s: string) => void; restored: () => void }) {
  const [backup, setBackup] = useState<Backup | null>(null); const [busy, setBusy] = useState(false);
  return <><header className="compact-head"><div><p className="eyebrow">MAKE YOURSELF AT HOME</p><h1>Settings</h1><p className="subtitle">A few preferences for a comfortable study session.</p></div></header><div className="settings-grid">
    <section className="settings-panel"><h2>Appearance</h2><label>Theme<select value={settings.theme} onChange={e => update({ theme: e.target.value as Settings['theme'] })}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>{(['japaneseFontSize', 'englishFontSize', 'romajiFontSize'] as const).map((key, i) => <label key={key}>{['Japanese', 'English', 'Romaji'][i]} font size <span className="muted">{settings[key]} px</span><input type="range" min="12" max="80" value={settings[key]} onChange={e => update({ [key]: Number(e.target.value) })}/></label>)}<div className="font-preview"><span lang="ja" style={{ fontSize: settings.japaneseFontSize }}>言葉</span><span style={{ fontSize: settings.romajiFontSize }}>Kotoba</span><span style={{ fontSize: settings.englishFontSize }}>Words</span></div></section>
    <section className="settings-panel"><h2>Study defaults</h2><label>Study direction<select value={settings.studyDirection} onChange={e => update({ studyDirection: e.target.value as Settings['studyDirection'] })}><option value="JE">Japanese → English</option><option value="EJ">English → Japanese</option></select></label><label>Card order<select value={settings.studyOrder} onChange={e => update({ studyOrder: e.target.value as Settings['studyOrder'] })}><option value="ordered">Ordered</option><option value="random">Random</option></select></label><label className="check"><input type="checkbox" checked={settings.showRomaji} onChange={e => update({ showRomaji: e.target.checked })}/>Show supplied Romaji on answers in both directions</label><p className="muted">Changes you make while studying are remembered here, too.</p></section>
    <section className="settings-panel backup-panel"><div><h2>Keep a copy of your words</h2><p>Your decks live in this browser on this device. Deleting browser data, removing the app, or losing this device may remove your vocabulary. Back up regularly.</p><p className="muted">A JSON backup includes every deck, card, and preference. On iPhone, save or share the download to Files / iCloud Drive where supported.</p></div><div className="backup-actions"><button className="primary" onClick={() => void run(async () => { const b = await exportBackup(); download(`kotoba-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b, null, 2), 'application/json'); notify('Backup download started.'); })}>Download JSON backup</button><label className="button-label">Restore JSON backup<input type="file" accept=".json,application/json" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void run(async () => { setBackup(validateBackup(JSON.parse(await file.text()))); }); }}/></label></div></section>
  </div>{backup && <Modal title="Replace all local data?" close={busy ? () => {} : () => setBackup(null)}><p>This backup contains {backup.decks.length.toLocaleString()} decks and {backup.cards.length.toLocaleString()} cards. Restoring replaces all current decks, cards, and settings. Download a current backup first if you need to keep them.</p><div className="modal-actions"><button disabled={busy} onClick={() => setBackup(null)}>Cancel</button><button className="danger" disabled={busy} onClick={() => { setBusy(true); void run(async () => { try { await restoreBackup(backup); setBackup(null); restored(); notify('Backup restored.'); } finally { setBusy(false); } }); }}>{busy ? 'Restoring…' : 'Replace and restore'}</button></div></Modal>}</>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
