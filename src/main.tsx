import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { db, defaults, uid, hasThirdSide, nextCardSide, validCardImage, type CardSide, reorderDecks, createDeck, deleteDeck, duplicateDeck, appendCards, parseTable, detectColumns, mapRows, shuffle, cardFace, exportDeck, exportBackup, restoreBackup, validateBackup, download, type Deck, type Card, type Settings, type Backup } from './model';
import { useCardSwipe } from './useCardSwipe';
import { useDeckReorder } from './useDeckReorder';
import './styles.css';

type Screen = 'decks' | 'editor' | 'study' | 'settings';
type IconName = 'decks' | 'study' | 'settings' | 'plus' | 'arrow' | 'upload' | 'search' | 'more' | 'close' | 'list' | 'grid' | 'sun' | 'download' | 'trash' | 'edit';
function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    decks: <><rect x="4" y="5" width="14" height="16" rx="2"/><path d="M8 2h11a2 2 0 0 1 2 2v13M8 10h6M8 14h6"/></>,
    study: <><path d="m9 5 11 7-11 7Z"/></>,
    settings: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></>,
    plus: <path d="M12 5v14M5 12h14"/>, arrow: <path d="m9 5 7 7-7 7"/>,
    upload: <><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></>,
    search: <><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></>,
    more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
    edit: <><path d="m16 3 5 5-12 12-6 1 1-6Z M14 5l5 5"/></>,
    trash: <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/></>,
    download: <><path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/></>,
    list: <><path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    close: <path d="m6 6 12 12M6 18 18 6"/>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function Modal({ title, children, close, className }: { title: string; children: React.ReactNode; close: () => void; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = ref.current!; el.showModal(); return () => el.close(); }, []);
  return <dialog ref={ref} className={className} onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) close(); }}><div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Close dialog"><Icon name="close"/></button></div>{children}</dialog>;
}
function StudyCardForm({ deck, card, close, saved }: { deck: Deck; card?: Card; close: () => void; saved: () => void }) {
  const [values, setValues] = useState({ japanese: card?.japanese ?? '', english: card?.english ?? '', romaji: card?.romaji ?? '', notes: card?.notes ?? '', side3: card?.side3 ?? '', side3Image: card?.side3Image ?? '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const [readingImage, setReadingImage] = useState(false);
  const [thirdOpen, setThirdOpen] = useState(hasThirdSide(card));
  const imageRead = useRef(0);
  useEffect(() => () => { imageRead.current++; }, []);
  const chooseImage = async (file: File) => {
    const request = ++imageRead.current;
    setReadingImage(true); setError('');
    try {
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 3_000_000) throw new Error('Choose a PNG, JPEG, WebP, or GIF picture under 3 MB.');
      const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Could not read this picture.')); reader.readAsDataURL(file); });
      if (!validCardImage(data)) throw new Error('Could not read this picture.');
      await new Promise<void>((resolve, reject) => { const image = new Image(); image.onload = () => resolve(); image.onerror = () => reject(new Error('This picture could not be opened.')); image.src = data; });
      if (imageRead.current === request) setValues(previous => ({ ...previous, side3Image: data }));
    } catch (error) { if (imageRead.current === request) setError(error instanceof Error ? error.message : 'Could not read this picture.'); }
    finally { if (imageRead.current === request) setReadingImage(false); }
  };
  useLayoutEffect(() => {
    const dialog = form.current?.closest('dialog');
    const viewport = window.visualViewport;
    const resize = () => {
      if (!dialog || (viewport && Math.abs(viewport.scale - 1) > .01)) return;
      const height = viewport?.height ?? window.innerHeight;
      dialog.style.setProperty('--add-card-height', `${Math.max(120, height - 24)}px`);
      dialog.style.setProperty('--add-card-top', `${(viewport?.offsetTop ?? 0) + height / 2}px`);
    };
    resize(); viewport?.addEventListener('resize', resize); viewport?.addEventListener('scroll', resize); window.addEventListener('resize', resize);
    return () => { viewport?.removeEventListener('resize', resize); viewport?.removeEventListener('scroll', resize); window.removeEventListener('resize', resize); };
  }, []);
  useEffect(() => { form.current?.querySelector('textarea')?.focus(); }, []);
  const valid = !!values.japanese.trim() && !!values.english.trim() && !readingImage;
  return <Modal title={card ? "Edit card" : "Add card"} className="add-card-dialog" close={busy ? () => {} : close}>
    <form ref={form} className="add-card-form" onSubmit={event => {
      event.preventDefault(); if (!valid || busy) return;
      setBusy(true); setError('');
      const save = card ? db.transaction('rw', db.cards, db.decks, async () => {
        const stored = await db.cards.get(card.id);
        if (!stored || stored.deckId !== deck.id || !await db.decks.get(deck.id)) throw new Error('This card or deck no longer exists.');
        const now = Date.now();
        await db.cards.update(card.id, { ...values, updatedAt: now });
        await db.decks.update(deck.id, { updatedAt: now });
      }) : appendCards(deck.id, [values], false);
      void save.then(saved).catch(error => { setError(error instanceof Error ? error.message : 'Could not save the card. Please try again.'); setBusy(false); });
    }}>
      {(['japanese', 'english', 'romaji', 'notes'] as const).map((field, index) => <label key={field}><span>{index < 2 ? `Side ${index + 1} · ${field[0].toUpperCase() + field.slice(1)}` : field[0].toUpperCase() + field.slice(1)}{index < 2 && <span aria-hidden="true"> *</span>}</span><textarea aria-label={field[0].toUpperCase() + field.slice(1)} name={field} autoFocus={index === 0} required={index < 2} rows={field === 'notes' ? 3 : 2} value={values[field]} disabled={busy} onChange={event => setValues(previous => ({ ...previous, [field]: event.target.value }))}/></label>)}
      <details className="third-side-form" open={thirdOpen} onToggle={event => setThirdOpen(event.currentTarget.open)}>
        <summary>Side 3 <span className="muted">optional</span></summary>
        <label>Text<textarea aria-label="Side 3" value={values.side3} disabled={busy} rows={3} onChange={event => setValues(previous => ({ ...previous, side3: event.target.value }))}/></label>
        <label>Picture<input aria-label="Side 3 picture" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy || readingImage} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void chooseImage(file); }}/></label>
        {readingImage && <small role="status">Reading picture…</small>}
        {values.side3Image && <div className="third-side-picture"><img src={values.side3Image} alt="Side 3 preview"/><button type="button" disabled={busy} onClick={() => setValues(previous => ({ ...previous, side3Image: '' }))}>Remove picture</button></div>}
        <small className="muted">Pictures stay on this device and are included in JSON backups, not CSV. Up to 3 MB.</small>
      </details>
      {error && <p role="alert" className="danger-text">{error}</p>}
      <div className="modal-actions"><button type="button" onClick={close} disabled={busy}>Cancel</button><button className="primary" type="submit" disabled={!valid || busy}>{busy ? (card ? 'Saving…' : 'Adding…') : (card ? 'Save changes' : 'Add card')}</button></div>
    </form>
  </Modal>;
}

function App() {
  const decks = useLiveQuery(() => db.decks.orderBy('sortOrder').toArray(), []) || [];
  const counts = useLiveQuery(async () => { const map: Record<string, number> = {}; await db.cards.each(c => { map[c.deckId] = (map[c.deckId] || 0) + 1; }); return map; }, []) || {};
  const preferences = useLiveQuery(() => db.settings.get('preferences'), []);
  const settings = preferences || defaults;
  const [screen, setScreen] = useState<Screen>('decks');
  const studyReturnScroll = useRef(0);
  const deckList = useRef<HTMLElement>(null);
  const deckListScroll = useRef(0);
  const deckMenuButton = useRef<HTMLButtonElement>(null);
  const viewMenuButton = useRef<HTMLButtonElement>(null);
  const [deckMenu, setDeckMenu] = useState<'actions' | 'view' | null>(null);
  const deckView = settings.deckView || 'grid';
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
  useLayoutEffect(() => {
    if (screen !== 'decks') return;
    document.documentElement.classList.add('decks-open');
    window.scrollTo(0, 0);
    if (deckList.current) deckList.current.scrollTop = deckListScroll.current;
    return () => document.documentElement.classList.remove('decks-open');
  }, [screen]);
  useLayoutEffect(() => {
    if (screen !== 'settings') return;
    document.documentElement.classList.add('settings-open');
    window.scrollTo(0, 0);
    return () => document.documentElement.classList.remove('settings-open');
  }, [screen]);
  useLayoutEffect(() => {
    if (screen !== 'editor') return;
    const root = document.documentElement;
    root.classList.add('editor-open');
    window.scrollTo(0, 0);
    const viewport = window.visualViewport;
    const resize = () => {
      if (viewport && Math.abs(viewport.scale - 1) > .01) return;
      root.style.setProperty('--editor-height', `${viewport?.height ?? window.innerHeight}px`);
      root.style.setProperty('--editor-top', `${viewport?.offsetTop ?? 0}px`);
    };
    resize();
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    window.addEventListener('resize', resize);
    return () => {
      root.classList.remove('editor-open');
      root.style.removeProperty('--editor-height'); root.style.removeProperty('--editor-top');
      viewport?.removeEventListener('resize', resize); viewport?.removeEventListener('scroll', resize);
      window.removeEventListener('resize', resize);
    };
  }, [screen]);
  useEffect(() => {
    if (screen !== 'decks') return;
    const dismissOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      deckList.current?.querySelectorAll<HTMLDetailsElement>('details.deck-menu[open]').forEach(menu => {
        if (!menu.contains(event.target as Node)) menu.open = false;
      });
    };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const menu = deckList.current?.querySelector<HTMLDetailsElement>('details.deck-menu[open]');
      if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); }
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('keydown', dismissWithEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('keydown', dismissWithEscape);
    };
  }, [screen]);
  useEffect(() => {
    if (!deckMenu) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setDeckMenu(null); (deckMenu === 'view' ? viewMenuButton : deckMenuButton).current?.focus(); } };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [deckMenu]);
  useLayoutEffect(() => {
    if (screen !== 'study' || !active) return;
    const previousScroll = studyReturnScroll.current;
    document.documentElement.classList.add('study-open');
    window.scrollTo(0, 0);
    return () => {
      document.documentElement.classList.remove('study-open');
      requestAnimationFrame(() => {
        if (!document.documentElement.classList.contains('study-open')) window.scrollTo(0, previousScroll);
      });
    };
  }, [screen, active?.id]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 6500); return () => clearTimeout(t); }, [notice]);
  const updateSettings = (patch: Partial<Settings>) => run(async () => { await db.transaction('rw', db.settings, async () => { const current = await db.settings.get('preferences') || defaults; await db.settings.put({ ...current, ...patch }); }); });
  const navigate = (view: Screen) => { if (screen === 'decks' && deckList.current) deckListScroll.current = deckList.current.scrollTop; if (view === 'study' && screen !== 'study') studyReturnScroll.current = window.scrollY; setDeckMenu(null); setScreen(view); };
  const open = (view: Screen, deck?: Deck) => { if (deck) setActive(deck); navigate(view); };
  const visibleDecks = decks.filter(d => d.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const reorder = useDeckReorder({ container: deckList, enabled: screen === 'decks' && !deckMenu && !nameModal && !deleteTarget && !importing && !busy, ids: visibleDecks.map(deck => deck.id), save: ids => reorderDecks(ids), onError: error => setError(error instanceof Error ? error.message : 'Could not save the deck order. Please try again.') });
  const visibleById = new Map(visibleDecks.map(deck => [deck.id, deck]));
  const displayedDecks = reorder.order.map(id => visibleById.get(id)!).filter(Boolean);
  const liftedDeck = decks.find(deck => deck.id === reorder.drag?.id);
  return <div className={`app ${screen === 'study' ? 'studying' : screen === 'decks' ? 'browsing-decks' : screen === 'settings' ? 'viewing-settings' : screen === 'editor' ? 'editing-cards' : ''}`}>
    <aside className="sidebar"><a href="#" className="brand" onClick={e => { e.preventDefault(); setScreen('decks'); }}><span className="brand-mark" lang="ja">言</span><span>kotoba<span className="brand-sub">JAPANESE FLASHCARDS</span></span></a>
      <nav aria-label="Main navigation">{(['decks', 'study', 'settings'] as const).map(tab => <button key={tab} aria-label={tab[0].toUpperCase() + tab.slice(1)} className={screen === tab || (tab === 'decks' && screen === 'editor') ? 'nav active' : 'nav'} onClick={() => navigate(tab)}><Icon name={tab}/><span>{tab[0].toUpperCase() + tab.slice(1)}</span>{tab === 'decks' && <span className="nav-count">{decks.length}</span>}</button>)}</nav>
      <div className="sidebar-foot"><span className="local-dot"/> Stored on this device</div>
    </aside>
    <main>
      {needRefresh && <div className="banner">A new version is ready. Finish editing before updating.<button onClick={() => void updateServiceWorker(true)}>Update app</button></div>}
      {error && <div role="alert" className="banner error">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
      {notice && <div role="status" className="toast">{notice}</div>}
      {screen === 'decks' && <>
        <header className="decks-header">
          <h1>Decks <span className="badge">{decks.length}</span></h1>
          <label className="search"><Icon name="search"/><input aria-label="Search decks" value={search} onChange={event => { deckListScroll.current = 0; if (deckList.current) deckList.current.scrollTop = 0; setSearch(event.target.value); }} placeholder="Find a deck…"/></label>
          {deckMenu && <button className="deck-menu-backdrop" aria-label={deckMenu === 'view' ? 'Close deck view' : 'Close deck actions'} tabIndex={-1} onClick={() => { setDeckMenu(null); (deckMenu === 'view' ? viewMenuButton : deckMenuButton).current?.focus(); }}/>}
          <div className="decks-header-controls">
          <div className="decks-menu">
            <button ref={viewMenuButton} className="icon-button" aria-label="Deck view" title="Deck view" aria-expanded={deckMenu === 'view'} aria-controls="deck-view" onClick={() => setDeckMenu(current => current === 'view' ? null : 'view')}><Icon name={deckView}/></button>
            {deckMenu === 'view' && <div className="decks-menu-panel" id="deck-view" role="group" aria-label="Deck view">
              {(['list', 'grid'] as const).map(view => <button key={view} aria-pressed={deckView === view} onClick={() => { void updateSettings({ deckView: view }); deckListScroll.current = 0; if (deckList.current) deckList.current.scrollTop = 0; setDeckMenu(null); viewMenuButton.current?.focus(); }}><Icon name={view}/>{view === 'list' ? 'List view' : 'Grid view'}</button>)}
            </div>}
          </div>
          <div className="decks-menu">
            <button ref={deckMenuButton} className="icon-button" aria-label="Deck actions" title="Deck actions" aria-expanded={deckMenu === 'actions'} aria-controls="deck-actions" onClick={() => setDeckMenu(current => current === 'actions' ? null : 'actions')}><Icon name="more"/></button>
            {deckMenu === 'actions' && <div className="decks-menu-panel" id="deck-actions" role="group" aria-label="Deck actions">
              <button onClick={() => { setDeckMenu(null); setNameModal({ name: '' }); }}><Icon name="plus"/>New deck</button>
              <button onClick={() => { setDeckMenu(null); setImporting({ deckId: '' }); }}><Icon name="upload"/>Import vocabulary</button>
            </div>}
          </div>
          </div>
        </header>
        <section ref={deckList} className="collection" aria-label="Deck list" aria-busy={reorder.saving} onScroll={event => { deckListScroll.current = event.currentTarget.scrollTop; }}>
          {!decks.length ? <div className="empty"><p>No decks yet.</p></div> : <div className={`deck-grid ${deckView === 'list' ? 'deck-list' : ''}`}>{displayedDecks.map(deck => <article className={`deck${reorder.drag?.id === deck.id ? ' drag-source deck-drop-target' : ''}`} data-deck-id={deck.id} key={deck.id}>
            <details className="deck-menu"><summary aria-label={`Options for ${deck.name}`}><Icon name="more"/></summary><div className="menu-content" onClick={event => { if (event.target instanceof Element && event.target.closest('button')) { const menu = event.currentTarget.closest('details'); if (menu) menu.open = false; } }}><button onClick={() => open('editor', deck)}>Edit</button><button onClick={() => setNameModal({ deck, name: deck.name })}>Rename</button><button onClick={() => void run(async () => { await duplicateDeck(deck); setNotice('Deck duplicated.'); })}>Duplicate</button><button onClick={() => setImporting({ deckId: deck.id })}>Import into deck</button><button onClick={() => void run(async () => { await exportDeck(deck); if (await db.cards.where('deckId').equals(deck.id).filter(card => !!card.side3Image).count()) setNotice('CSV includes text only. Use a JSON backup to keep pictures.'); })}>Export CSV</button><button className="danger-text" onClick={() => setDeleteTarget(deck)}>Delete deck</button></div></details>
            <h3><button className="deck-name" aria-description="Hold and drag to reorder. On a keyboard, use Alt and the up or down arrow." aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" onKeyDown={event => reorder.keyDown(event, deck.id)} onClick={() => open('study', deck)}>{deck.name}</button></h3><p className="deck-count">{(counts[deck.id] || 0).toLocaleString()} cards</p>
          </article>)}</div>}
          {decks.length > 0 && !decks.some(d => d.name.toLowerCase().includes(search.toLowerCase())) && <p className="muted">No decks match your search.</p>}
        </section>
      </>}
      {screen === 'editor' && active && <Editor deck={active} back={() => setScreen('decks')} study={() => navigate('study')} importRows={() => setImporting({ deckId: active.id })} run={run}/>}
      {screen === 'study' && <Study deck={active} decks={decks} choose={deck => { studyReturnScroll.current = window.scrollY; setActive(deck); }} settings={settings} updateSettings={updateSettings} notify={setNotice} back={() => setScreen('decks')}/>}
      {screen === 'settings' && <SettingsView settings={settings} update={updateSettings} run={run} notify={setNotice} restored={() => { setActive(null); }}/>}
    </main>
    <span className="sr-only" aria-live="polite" aria-atomic="true">{reorder.announcement}</span>
    {reorder.drag && liftedDeck && <div ref={reorder.preview} className="deck-drag-preview" aria-hidden="true" style={{ width: reorder.drag.width, height: reorder.drag.height }}><strong>{liftedDeck.name}</strong><span>{(counts[liftedDeck.id] || 0).toLocaleString()} cards</span></div>}
    {nameModal && <Modal title={nameModal.deck ? 'Rename deck' : 'Create a deck'} close={() => setNameModal(null)}><form onSubmit={e => { e.preventDefault(); if (busy) return; setBusy(true); void run(async () => { try { if (nameModal.deck) { await db.decks.update(nameModal.deck.id, { name: nameModal.name.trim(), updatedAt: Date.now() }); if (active?.id === nameModal.deck.id) setActive({ ...active, name: nameModal.name.trim() }); } else { await createDeck(nameModal.name); } setNameModal(null); } finally { setBusy(false); } }); }}><label>Deck name<input autoFocus required value={nameModal.name} onChange={e => setNameModal({ ...nameModal, name: e.target.value })} placeholder="e.g. Everyday Japanese"/></label><div className="modal-actions"><button type="button" onClick={() => setNameModal(null)}>Cancel</button><button className="primary" disabled={!nameModal.name.trim() || busy}>{nameModal.deck ? 'Save name' : 'Create deck'}</button></div></form></Modal>}
    {deleteTarget && <Modal title="Delete this deck?" close={() => setDeleteTarget(null)}><p>“{deleteTarget.name}” and all its cards will be permanently deleted from this device.</p><div className="modal-actions"><button onClick={() => setDeleteTarget(null)}>Cancel</button><button className="danger" disabled={busy} onClick={() => { setBusy(true); void run(async () => { try { await deleteDeck(deleteTarget.id); if (active?.id === deleteTarget.id) setActive(null); setDeleteTarget(null); setNotice('Deck deleted.'); } finally { setBusy(false); } }); }}>Delete deck</button></div></Modal>}
    {importing && <ImportModal decks={decks} initial={importing.deckId} close={() => setImporting(null)} run={run} done={n => { setImporting(null); setNotice(`Imported ${n.toLocaleString()} cards.`); }}/>}
  </div>;
}

type Run = (work: () => Promise<unknown>) => Promise<void>;
type Field = 'japanese' | 'english' | 'romaji' | 'notes' | 'side3';
const fields: Field[] = ['japanese', 'english', 'romaji', 'notes', 'side3'];
const fieldLabel = (field: Field) => field === 'side3' ? 'Side 3' : field[0].toUpperCase() + field.slice(1);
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
  const [editing, setEditing] = useState<Card | null>(null);
  const [query, setQuery] = useState(''); const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState('All changes saved'); const [limit, setLimit] = useState(100);
  const [pendingCells, setPendingCells] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null);
  const write = (work: () => Promise<unknown>) => { setStatus('Saving…'); return run(async () => { try { await work(); setStatus('All changes saved'); } catch (e) { setStatus('Save failed — keep this page open and retry'); throw e; } }); };
  const add = () => write(async () => { const now = Date.now(); const last = await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder'); await db.transaction('rw', db.cards, db.decks, async () => { await db.cards.add({ id: uid(), deckId: deck.id, japanese: '', english: '', romaji: '', notes: '', sortOrder: (last.at(-1)?.sortOrder ?? -1) + 1, createdAt: now, updatedAt: now }); await db.decks.update(deck.id, { updatedAt: now }); }); setLimit(n => Math.max(n, cards.length + 1)); });
  const paste = (card: Card, field: Field, raw: string) => write(async () => {
    const rows = parseTable(raw); const startColumn = fields.indexOf(field);
    await db.transaction('rw', db.cards, db.decks, async () => {
      const all = await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder');
      const start = all.findIndex(c => c.id === card.id); if (start < 0) return;
      const now = Date.now(); let order = (all.at(-1)?.sortOrder ?? -1) + 1;
      const changed = rows.map((row, i) => { const next = { ...(all[start + i] || { id: uid(), deckId: deck.id, japanese: '', english: '', romaji: '', notes: '', sortOrder: order++, createdAt: now }), updatedAt: now }; row.slice(0, fields.length - startColumn).forEach((value, j) => { next[fields[startColumn + j]] = value; }); return next; });
      await db.cards.bulkPut(changed); await db.decks.update(deck.id, { updatedAt: now });
    });
  });
  const move = (card: Card, delta: number) => write(async () => { await db.transaction('rw', db.cards, db.decks, async () => { const all = await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder'); const index = all.findIndex(c => c.id === card.id); const other = all[index + delta]; if (!other) return; [all[index], all[index + delta]] = [all[index + delta], all[index]]; const now = Date.now(); await db.cards.bulkPut(all.map((c, i) => ({ ...c, sortOrder: i, updatedAt: now }))); await db.decks.update(deck.id, { updatedAt: now }); }); });
  const filtered = cards.filter(c => fields.some(f => (c[f] || '').toLowerCase().includes(query.toLowerCase())));
  const visible = filtered.slice(0, limit);
  return <><section className="editor-page">
    <header className="editor-header compact-head">
      <button className="icon-button editor-back" aria-label="Back to decks" title="Back to decks" onClick={back}><Icon name="arrow"/></button>
      <div className="editor-title"><h1 title={deck.name}>{deck.name}</h1><p className="subtitle">{cards.length.toLocaleString()} cards · <span role="status">{status.startsWith('Save failed') ? status : pendingCells.size ? 'Saving…' : status}</span></p></div>
      <div className="head-actions"><button aria-label="Import" onClick={importRows}><Icon name="upload"/><span className="editor-control-text">Import</span></button><button className="primary" aria-label="Study deck" onClick={study}><Icon name="study"/><span className="editor-control-text">Study</span></button></div>
    </header>
    <div className="editor-toolbar"><label className="search"><Icon name="search"/><input placeholder="Search vocabulary…" aria-label="Search vocabulary" value={query} onChange={e => { setQuery(e.target.value); setLimit(100); }}/></label><div className="head-actions">{selected.size > 0 && <button className="danger-text" aria-label={`Delete selected (${selected.size})`} onClick={() => setConfirmDelete([...selected])}><Icon name="trash"/><span>{selected.size}</span></button>}<button aria-label="Add row" onClick={add}><Icon name="plus"/><span className="editor-control-text">Add row</span></button></div></div>
    <div className="table-wrap" role="region" aria-label="Card rows" tabIndex={0}><table className="vocab-table"><thead><tr><th><input aria-label="Select visible rows" type="checkbox" checked={visible.length > 0 && visible.every(c => selected.has(c.id))} onChange={e => setSelected(prev => { const next = new Set(prev); visible.forEach(c => e.target.checked ? next.add(c.id) : next.delete(c.id)); return next; })}/></th><th>No.</th><th>Side 1 · Japanese <span>*</span></th><th>Side 2 · English <span>*</span></th><th>Romaji <span>optional</span></th><th>Notes <span>optional</span></th><th>Side 3 <span>optional</span></th><th>Order / delete</th></tr></thead><tbody>{visible.map(card => <tr key={card.id} data-card-id={card.id} className={!card.japanese.trim() || !card.english.trim() ? 'incomplete' : ''}><td><input aria-label={`Select row ${card.sortOrder + 1}`} type="checkbox" checked={selected.has(card.id)} onChange={e => setSelected(prev => { const next = new Set(prev); if (e.target.checked) next.add(card.id); else next.delete(card.id); return next; })}/></td><td className="row-number">{cards.indexOf(card) + 1}</td>{fields.map(field => <td key={field} data-label={fieldLabel(field)}><Cell pending={saving => setPendingCells(previous => { const key = `${card.id}:${field}`; if (previous.has(key) === saving) return previous; const next = new Set(previous); if (saving) next.add(key); else next.delete(key); return next; })} value={card[field] || ''} label={`${field} row ${cards.indexOf(card) + 1}`} commit={text => write(async () => { await db.transaction('rw', db.cards, db.decks, async () => { await db.cards.update(card.id, { [field]: text, updatedAt: Date.now() }); await db.decks.update(deck.id, { updatedAt: Date.now() }); }); })} paste={raw => paste(card, field, raw)}/></td>)}<td className="row-actions"><button aria-label={`Edit row ${cards.indexOf(card) + 1}`} disabled={pendingCells.size > 0} title={card.side3Image ? "Edit card · picture attached" : "Edit card / add picture"} onClick={() => setEditing(card)}><Icon name="edit" size={16}/>{card.side3Image && <span className="picture-dot" aria-label="Picture attached"/>}</button><button aria-label={`Move row ${cards.indexOf(card) + 1} up`} disabled={cards[0]?.id === card.id} onClick={() => move(card, -1)}>↑</button><button aria-label={`Move row ${cards.indexOf(card) + 1} down`} disabled={cards.at(-1)?.id === card.id} onClick={() => move(card, 1)}>↓</button><button aria-label={`Delete row ${cards.indexOf(card) + 1}`} onClick={() => setConfirmDelete([card.id])}>×</button></td></tr>)}</tbody></table></div>
    {!cards.length && <div className="editor-empty"><p>Your deck is ready for its first words.</p><button onClick={add}>Add a row</button><button onClick={importRows}>Import vocabulary</button></div>}
    {filtered.length > limit && <button className="load-more" onClick={() => setLimit(n => n + 100)}>Show next 100 rows ({filtered.length.toLocaleString()} total)</button>}
    {cards.some(c => !c.japanese.trim() || !c.english.trim()) && <p className="muted editor-drafts">Draft rows are saved but not studied.</p>}
    </section>
    {editing && <StudyCardForm key={editing.id} deck={deck} card={editing} close={() => setEditing(null)} saved={() => setEditing(null)}/>}
    {confirmDelete && <Modal title={`Delete ${confirmDelete.length} ${confirmDelete.length === 1 ? 'row' : 'rows'}?`} close={() => setConfirmDelete(null)}><p>This permanently removes the selected vocabulary.</p><div className="modal-actions"><button onClick={() => setConfirmDelete(null)}>Cancel</button><button className="danger" onClick={() => { write(async () => { await db.transaction('rw', db.cards, db.decks, async () => { await db.cards.bulkDelete(confirmDelete); const all = await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder'); await db.cards.bulkPut(all.map((c, i) => ({ ...c, sortOrder: i }))); await db.decks.update(deck.id, { updatedAt: Date.now() }); }); setSelected(new Set()); setConfirmDelete(null); }); }}>Delete rows</button></div></Modal>}
  </>;
}

function ImportModal({ decks, initial, close, run, done }: { decks: Deck[]; initial: string; close: () => void; run: Run; done: (n: number) => void }) {
  const [destination, setDestination] = useState(initial); const [newName, setNewName] = useState('');
  const [raw, setRaw] = useState(''); const [rows, setRows] = useState<string[][]>([]);
  const [header, setHeader] = useState(false); const [mapping, setMapping] = useState([0, 1, 2, 3, 4]);
  const [skip, setSkip] = useState(true); const [busy, setBusy] = useState(false); const [filename, setFilename] = useState('');
  const parse = (text: string) => { const parsed = parseTable(text); const detected = detectColumns(parsed); setRows(parsed); setHeader(detected.header); setMapping(detected.mapping); };
  const mapped = mapRows(rows, mapping, header);
  const columns = Math.max(5, ...rows.slice(0, 100).map(r => r.length));
  const mappingValid = mapping[0] >= 0 && mapping[1] >= 0 && new Set(mapping.filter(i => i >= 0)).size === mapping.filter(i => i >= 0).length;
  return <Modal title="Import vocabulary" close={busy ? () => {} : close}><div className="import-form">
    <p className="muted">Bring your words from Excel, Google Sheets, or Files.</p>
    <label>1. Destination deck<select value={destination} onChange={e => setDestination(e.target.value)}><option value="">Create a new deck</option>{decks.map(d => <option value={d.id} key={d.id}>{d.name}</option>)}</select></label>
    {!destination && <label>New deck name<input required placeholder="e.g. Everyday Japanese" value={newName} onChange={e => setNewName(e.target.value)}/></label>}
    <label className="file-picker">2. Choose a CSV or TSV file<input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" disabled={busy} onChange={e => { const file = e.target.files?.[0]; if (file) void run(async () => { const text = await file.text(); setRaw(text); setFilename(file.name); setRows([]); parse(text); }); }}/></label>
    {filename && <small className="muted">{filename}</small>}
    <label>Or paste spreadsheet data<textarea className="paste-area" value={raw} onChange={e => { setRaw(e.target.value); setRows([]); setFilename(''); }} placeholder={'Japanese\tEnglish\tRomaji\tNotes\tSide 3\n統計\tStatistics\tToukei\tUsed in reports\t統計を調べます。'}/></label>
    <button disabled={!raw.trim() || busy} onClick={() => void run(async () => parse(raw))}>Preview vocabulary</button>
    {rows.length > 0 && <><hr/><h3>3. Review your import</h3><label className="check"><input type="checkbox" checked={header} onChange={e => setHeader(e.target.checked)}/>First row contains column headers</label>
      <div className="mapping">{fields.map((f, i) => <label key={f}>{fieldLabel(f)}{i < 2 ? ' *' : ''}<select value={mapping[i]} onChange={e => { const column = Number(e.target.value); setMapping(old => old.map((value, index) => index === i ? column : index >= 2 && column >= 0 && value === column ? -1 : value)); }}>{i >= 2 && <option value={-1}>Not included</option>}{Array.from({ length: columns }, (_, n) => <option key={n} value={n}>Column {n + 1}{header && rows[0][n] ? ` · ${rows[0][n].slice(0, 25)}` : ''}</option>)}</select></label>)}</div>
      {!mappingValid && <p role="alert" className="danger-text">Choose a different column for each field.</p>}
      <div className="preview-wrap"><table><thead><tr><th>Japanese</th><th>English</th><th>Romaji</th><th>Notes</th><th>Side 3</th></tr></thead><tbody>{mapped.valid.slice(0, 5).map((r, i) => <tr key={i}><td lang="ja">{r.japanese}</td><td>{r.english}</td><td>{r.romaji}</td><td>{r.notes}</td><td>{r.side3}</td></tr>)}</tbody></table></div>
      <p>{mapped.valid.length.toLocaleString()} valid cards{mapped.valid.length > 5 && ' · first 5 shown'}{mapped.invalid > 0 && ` · ${mapped.invalid.toLocaleString()} rows missing Japanese or English will be skipped`}</p>
      <label>Duplicate entries<select value={skip ? 'skip' : 'keep'} onChange={e => setSkip(e.target.value === 'skip')}><option value="skip">Skip duplicates</option><option value="keep">Keep duplicates</option></select></label><small className="muted">Duplicates have the same Japanese, English, Romaji, Notes, and Side 3, ignoring surrounding spaces.</small>
    </>}
    <div className="modal-actions"><button disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={!rows.length || !mapped.valid.length || !mappingValid || (!destination && !newName.trim()) || busy} onClick={() => { setBusy(true); void run(async () => { try { const n = await db.transaction('rw', db.decks, db.cards, async () => { const target = destination || (await createDeck(newName)).id; return appendCards(target, mapped.valid, skip); }); done(n); } finally { setBusy(false); } }); }}>{busy ? 'Importing…' : 'Confirm import'}</button></div>
  </div></Modal>;
}

function Study({ deck, decks, choose, settings, updateSettings, back, notify }: { deck: Deck | null; decks: Deck[]; choose: (d: Deck) => void; settings: Settings; updateSettings: (s: Partial<Settings>) => void; back: () => void; notify: (message: string) => void }) {
  const cards = useLiveQuery<Card[]>(() => deck ? db.cards.where('deckId').equals(deck.id).sortBy('sortOrder') : Promise.resolve([] as Card[]), [deck?.id]);
  const [sequence, setSequence] = useState<Card[]>([]); const [index, setIndex] = useState(0); const [side, setSide] = useState<CardSide>(0); const flipped = side === 1;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<Card | null>(null);
  const previousForm = useRef<'add' | 'edit' | null>(null);
  const session = useRef<{ deck: string | undefined; order: Settings['studyOrder'] } | null>(null);
  const optionsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const form = adding ? 'add' : editing ? 'edit' : null;
    if (!form && previousForm.current) (previousForm.current === 'add' ? addButton : optionsButton).current?.focus();
    previousForm.current = form;
  }, [adding, editing]);
  const cardElement = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (cardElement.current) cardElement.current.scrollTop = 0; }, [sequence[index]?.id, side, settings.studyDirection]);
  useEffect(() => {
    if (!optionsOpen) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setOptionsOpen(false); optionsButton.current?.focus(); } };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [optionsOpen]);
  useLayoutEffect(() => {
    if (!cards) return;
    const valid = cards.filter(card => card.japanese.trim() && card.english.trim());
    const reset = session.current?.deck !== deck?.id || session.current?.order !== settings.studyOrder;
    session.current = { deck: deck?.id, order: settings.studyOrder };
    if (reset) { setSequence(settings.studyOrder === 'random' ? shuffle(valid) : valid); setIndex(0); setSide(0); return; }
    const currentId = sequence[index]?.id;
    const byId = new Map(valid.map(card => [card.id, card]));
    const known = new Set(sequence.map(card => card.id));
    const next = settings.studyOrder === 'ordered' ? valid : [...sequence.filter(card => byId.has(card.id)).map(card => byId.get(card.id)!), ...shuffle(valid.filter(card => !known.has(card.id)))];
    setSequence(next);
    const position = currentId ? next.findIndex(card => card.id === currentId) : -1;
    setIndex(position >= 0 ? position : Math.min(index, next.length));
    if (position < 0) setSide(0);
    else if (side === 2 && !hasThirdSide(next[position])) setSide(1);
  }, [cards, settings.studyOrder, deck?.id]);
  useLayoutEffect(() => setSide(0), [settings.studyDirection]);
  const previous = () => { setIndex(i => Math.max(0, i - 1)); setSide(0); };
  const next = () => { setIndex(i => Math.min(sequence.length, i + 1)); setSide(0); };
  const cardSwipe = useCardSwipe({
    next, previous, flip: () => setSide(s => nextCardSide(s, sequence[index])), canGoPrevious: index > 0,
    resetKey: `${deck?.id}:${index}:${settings.studyDirection}:${settings.studyOrder}:${optionsOpen}:${adding}:${editing?.id ?? ''}`,
  });
  const complete = sequence.length > 0 && index === sequence.length;
  useEffect(() => { const handler = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (cardSwipe.motion.phase !== 'idle' || optionsOpen || adding || editing || e.altKey || e.ctrlKey || e.metaKey || target.closest('input,textarea,select,dialog,[contenteditable="true"]') || !sequence.length) return;
    if (e.code === 'Space' && target.closest('button:not(.flashcard)')) return;
    if (['Space', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.code === 'Space' && !complete) setSide(s => nextCardSide(s, sequence[index]));
    if (e.code === 'ArrowLeft') previous(); if (e.code === 'ArrowRight') next();
  }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler); }, [sequence, index, complete, optionsOpen, adding, editing, cardSwipe.motion.phase]);
  const restart = (random: boolean) => { if (random) { updateSettings({ studyOrder: 'random' }); setSequence(shuffle(sequence)); } setIndex(0); setSide(0); };
  if (!deck) return <><header className="compact-head"><div><p className="eyebrow">TAKE A MOMENT</p><h1>Ready when you are.</h1><p className="subtitle">Choose a deck to start studying.</p></div></header><div className="deck-picker">{decks.map(d => <button key={d.id} onClick={() => choose(d)}>{d.name}<Icon name="arrow"/></button>)}{!decks.length && <p>Create or import a deck in the Decks section first.</p>}</div></>;
  const current = sequence[index]; const face = current ? cardFace(current, settings.studyDirection, flipped, settings.showRomaji) : null;
  const preview = (card: Card | undefined, position: 'previous' | 'next') => {
    if (!card) return null;
    const front = cardFace(card, settings.studyDirection, false, false);
    return <div className={`flashcard-preview ${position}`} aria-hidden="true"><span className="card-preview-word" lang={front.japanese ? 'ja' : 'en'} style={{ fontSize: front.japanese ? settings.japaneseFontSize : settings.englishFontSize }}>{front.text}</span></div>;
  };
  return <section className="study-page">
    <header className="study-heading">
      <button className="icon-button study-back" aria-label="Back to decks" title="Back to decks" onClick={back}><Icon name="arrow"/></button>
      <div className="study-title"><h1 title={deck.name}>{deck.name}</h1><span className="study-position">{sequence.length ? Math.min(index + 1, sequence.length) : 0} / {sequence.length}</span></div>
      <button ref={addButton} className="icon-button study-add" aria-label="Add card" title="Add card" aria-haspopup="dialog" onClick={() => { setOptionsOpen(false); setEditing(null); setAdding(true); }}><Icon name="plus"/></button>
      {optionsOpen && <button className="study-menu-backdrop" aria-label="Close study options" tabIndex={-1} onClick={() => { setOptionsOpen(false); optionsButton.current?.focus(); }}/>}
      <div className="study-menu">
        <button ref={optionsButton} className="icon-button study-menu-trigger" aria-label="Study options" title="Study options" aria-expanded={optionsOpen} aria-controls="study-preferences" onClick={() => setOptionsOpen(open => !open)}><Icon name="more"/></button>
        {optionsOpen && <div id="study-preferences" className="study-menu-panel" role="group" aria-label="Study preferences">
          <button className="study-option" aria-label={`Study direction: ${settings.studyDirection === 'JE' ? 'Japanese to English' : 'English to Japanese'}`} aria-pressed={settings.studyDirection === 'EJ'} onClick={() => { setSide(0); updateSettings({ studyDirection: settings.studyDirection === 'JE' ? 'EJ' : 'JE' }); }}><strong>{settings.studyDirection === 'JE' ? 'J → E' : 'E → J'}</strong></button>
          <button className="study-option" aria-label={`Card order: ${settings.studyOrder === 'ordered' ? 'Ordered' : 'Random'}`} aria-pressed={settings.studyOrder === 'random'} onClick={() => updateSettings({ studyOrder: settings.studyOrder === 'ordered' ? 'random' : 'ordered' })}><strong>{settings.studyOrder === 'ordered' ? 'Ordered' : 'Random'}</strong></button>
          <button className="study-option" aria-label={`Romaji ${settings.showRomaji ? 'ON' : 'OFF'}`} aria-pressed={settings.showRomaji} title={settings.showRomaji ? 'Hide Romaji' : 'Show Romaji'} onClick={() => updateSettings({ showRomaji: !settings.showRomaji })}><strong className={settings.showRomaji ? undefined : 'study-romaji-off'}>Romaji</strong></button>
          {current && <button className="study-option study-edit" aria-haspopup="dialog" onClick={() => { setOptionsOpen(false); setEditing(current); }}><Icon name="edit"/><strong>Edit card</strong></button>}
        </div>}
      </div>
    </header>
    <progress aria-label="Deck progress" value={complete ? sequence.length : index} max={sequence.length || 1}/>
    {!cards ? <div className="study-empty">Loading cards…</div> : !sequence.length ? <div className="study-empty"><h2>No complete cards yet.</h2><p>Add vocabulary with both Japanese and English to this deck.</p><button onClick={back}>Return to decks</button></div> : complete ? <div className="completion"><span lang="ja">おつかれさま</span><h2>You’ve reached the end.</h2><p>Take another pass, or come back whenever you like.</p><button className="primary" onClick={() => restart(false)}>Study again</button><button onClick={() => restart(true)}>Reshuffle and study again</button><button className="text-button" onClick={back}>Return to decks</button></div> : <>
      <div ref={cardSwipe.containerRef} className="card-stage">
        <div ref={cardSwipe.trackRef} className="card-track" data-swipe-phase={cardSwipe.motion.phase} onTransitionEnd={cardSwipe.onTransitionEnd}>
          {preview(sequence[index - 1], 'previous')}
          <button ref={cardElement} className="flashcard" aria-label={`Flashcard, ${side === 2 ? 'Side 3' : flipped ? 'answer' : 'question'}, ${side === 2 ? 'example' : face?.japanese ? 'Japanese' : 'English'}. Tap for next side. Swipe left for next, right for previous.`} {...cardSwipe.handlers}>{hasThirdSide(current) && <span className="card-side-label">Side {side + 1}</span>}{side === 2 ? <span className="card-third">{current.side3?.trim() && <span className="third-side-text">{current.side3}</span>}{current.side3Image && <img className="card-picture" src={current.side3Image} alt="Side 3 picture" draggable={false}/>}</span> : <span className="card-word" lang={face?.japanese ? 'ja' : 'en'} style={{ fontSize: face?.japanese ? settings.japaneseFontSize : settings.englishFontSize }}>{face?.text}{face?.romaji && <span className="romaji" style={{ fontSize: settings.romajiFontSize }} lang="ja-Latn">{face.romaji}</span>}{face?.notes && <span className="card-notes" style={{ fontSize: Math.min(14, settings.romajiFontSize) }}>{face.notes}</span>}</span>}</button>
          {preview(sequence[index + 1], 'next')}
        </div>
      </div>
    </>}
    {(adding || editing) && <StudyCardForm key={editing?.id || 'new'} deck={deck} card={editing || undefined} close={() => { setAdding(false); setEditing(null); }} saved={() => { setAdding(false); setEditing(null); notify(editing ? 'Card updated.' : 'Card added.'); }}/>}
  </section>;
}

function SettingsView({ settings, update, run, notify, restored }: { settings: Settings; update: (s: Partial<Settings>) => void; run: Run; notify: (s: string) => void; restored: () => void }) {
  const [backup, setBackup] = useState<Backup | null>(null); const [busy, setBusy] = useState(false);
  return <><section className="settings-page">
    <header className="settings-header"><h1>Settings</h1></header>
    <div className="settings-grid">
      <section className="settings-panel" aria-labelledby="appearance-heading">
        <h2 id="appearance-heading"><Icon name="sun"/>Appearance</h2>
        <label className="settings-row"><span>Theme</span><select value={settings.theme} onChange={e => update({ theme: e.target.value as Settings['theme'] })}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
        <fieldset className="settings-fonts"><legend>Text size <span>(px)</span></legend>
          {(['japaneseFontSize', 'englishFontSize', 'romajiFontSize'] as const).map((key, i) => <label className="font-size-row" key={key}><span>{['Japanese', 'English', 'Romaji'][i]}</span><span className="font-size-control"><input aria-label={`${['Japanese', 'English', 'Romaji'][i]} font size`} type="range" min="12" max="80" value={settings[key]} onChange={e => update({ [key]: Number(e.target.value) })}/><output aria-hidden="true">{settings[key]}</output></span></label>)}
        </fieldset>
      </section>
      <section className="settings-panel" aria-labelledby="study-heading">
        <h2 id="study-heading"><Icon name="study"/>Study</h2>
        <label className="settings-row"><span>Direction</span><select aria-label="Study direction" value={settings.studyDirection} onChange={e => update({ studyDirection: e.target.value as Settings['studyDirection'] })}><option value="JE" aria-label="Japanese to English">J → E</option><option value="EJ" aria-label="English to Japanese">E → J</option></select></label>
        <label className="settings-row"><span>Order</span><select aria-label="Card order" value={settings.studyOrder} onChange={e => update({ studyOrder: e.target.value as Settings['studyOrder'] })}><option value="ordered">Ordered</option><option value="random">Random</option></select></label>
        <div className="settings-row"><span>Romaji</span><button className="settings-switch" type="button" role="switch" aria-label="Show Romaji" aria-checked={settings.showRomaji} onClick={() => update({ showRomaji: !settings.showRomaji })}><span className="switch-track"><span/></span></button></div>
      </section>
      <section className="settings-panel backup-panel" aria-labelledby="backup-heading">
        <div><h2 id="backup-heading"><Icon name="download"/>Backup</h2><p>Stored on this device. Keep a backup.</p></div>
        <div className="backup-actions">
          <button className="primary" aria-label="Download JSON backup" onClick={() => void run(async () => { const b = await exportBackup(); download(`kotoba-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b, null, 2), 'application/json'); notify('Backup download started.'); })}><Icon name="download"/>Back up</button>
          <label className="button-label"><Icon name="upload"/>Restore<input aria-label="Restore JSON backup" type="file" accept=".json,application/json" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void run(async () => { setBackup(validateBackup(JSON.parse(await file.text()))); }); }}/></label>
        </div>
      </section>
    </div>
  </section>{backup && <Modal title="Replace all local data?" close={busy ? () => {} : () => setBackup(null)}><p>This backup contains {backup.decks.length.toLocaleString()} decks and {backup.cards.length.toLocaleString()} cards. Restoring replaces all current decks, cards, and settings. Download a current backup first if you need to keep them.</p><div className="modal-actions"><button disabled={busy} onClick={() => setBackup(null)}>Cancel</button><button className="danger" disabled={busy} onClick={() => { setBusy(true); void run(async () => { try { await restoreBackup(backup); setBackup(null); restored(); notify('Backup restored.'); } finally { setBusy(false); } }); }}>{busy ? 'Restoring…' : 'Replace and restore'}</button></div></Modal>}</>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
