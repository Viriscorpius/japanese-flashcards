import Dexie, { type Table } from 'dexie';
import Papa from 'papaparse';

export interface Deck { id: string; name: string; createdAt: number; updatedAt: number; sortOrder?: number }
export interface Vocabulary { japanese: string; english: string; romaji: string; notes?: string; side3?: string; side3Image?: string }
export interface Card extends Vocabulary { id: string; deckId: string; sortOrder: number; createdAt: number; updatedAt: number }
export interface Settings {
  id: 'preferences'; studyDirection: 'JE' | 'EJ'; showRomaji: boolean;
  deckView?: 'list' | 'grid';
  studyOrder: 'ordered' | 'random'; theme: 'light' | 'dark' | 'system';
  japaneseFontSize: number; englishFontSize: number; romajiFontSize: number;
}
export const defaults: Settings = { id: 'preferences', studyDirection: 'JE', showRomaji: false, studyOrder: 'ordered', theme: 'system', japaneseFontSize: 44, englishFontSize: 32, romajiFontSize: 20 };
export class FlashcardDB extends Dexie {
  decks!: Table<Deck, string>; cards!: Table<Card, string>; settings!: Table<Settings, string>;
  constructor(name = 'kotoba-flashcards') {
    super(name);
    this.version(1).stores({ decks: 'id,name,updatedAt', cards: 'id,deckId,[deckId+sortOrder]', settings: 'id' });
    this.version(2).stores({ decks: 'id,name,createdAt,updatedAt' });
    this.version(3).stores({ decks: 'id,name,createdAt,updatedAt,sortOrder' }).upgrade(async transaction => {
      const decks = await transaction.table<Deck, string>('decks').orderBy('createdAt').toArray();
      await transaction.table<Deck, string>('decks').bulkPut(decks.map((deck, sortOrder) => ({ ...deck, sortOrder })));
    });
    this.version(4).stores({ cards: 'id,deckId,[deckId+sortOrder]' }).upgrade(transaction => transaction.table<Card, string>('cards').toCollection().modify(card => { card.notes = card.notes ?? ''; }));
  }
}
export const db = new FlashcardDB();
export const uid = () => crypto.randomUUID();
export async function createDeck(name: string) {
  return db.transaction('rw', db.decks, async () => {
    const last = await db.decks.orderBy('sortOrder').last();
    const deck: Deck = { id: uid(), name: name.trim(), createdAt: Date.now(), updatedAt: Date.now(), sortOrder: (last?.sortOrder ?? -1) + 1 };
    if (!deck.name) throw new Error('Enter a deck name.');
    await db.decks.add(deck); return deck;
  });
}
export async function reorderDecks(ids: string[]) {
  await db.transaction('rw', db.decks, async () => {
    const current = await db.decks.orderBy('sortOrder').toArray();
    const selected = new Set(ids);
    if (selected.size !== ids.length || ids.some(id => !current.some(deck => deck.id === id))) throw new Error('The deck collection changed. Please try again.');
    const byId = new Map(current.map(deck => [deck.id, deck]));
    let position = 0;
    // Unlisted (filtered-out or newly created) decks keep their places.
    const ordered = current.map(deck => selected.has(deck.id) ? byId.get(ids[position++])! : deck);
    await db.decks.bulkPut(ordered.map((deck, sortOrder) => ({ ...deck, sortOrder })));
  });
}
export async function deleteDeck(id: string) {
  await db.transaction('rw', db.decks, db.cards, async () => { await db.cards.where('deckId').equals(id).delete(); await db.decks.delete(id); });
}
export async function duplicateDeck(deck: Deck) {
  return db.transaction('rw', db.decks, db.cards, async () => {
    const copy = await createDeck(`${deck.name} (copy)`);
    const cards = await db.cards.where('deckId').equals(deck.id).toArray();
    await db.cards.bulkAdd(cards.map(c => ({ ...c, id: uid(), deckId: copy.id, createdAt: copy.createdAt, updatedAt: copy.updatedAt })));
    return copy;
  });
}
export const fingerprint = (v: Vocabulary) => JSON.stringify([v.japanese.trim(), v.english.trim(), v.romaji.trim(), (v.notes ?? '').trim(), (v.side3 ?? '').trim(), v.side3Image ?? '']);
export async function appendCards(deckId: string, rows: Vocabulary[], skipDuplicates: boolean) {
  return db.transaction('rw', db.decks, db.cards, async () => {
    if (!await db.decks.get(deckId)) throw new Error('This deck no longer exists.');
    const existing = await db.cards.where('deckId').equals(deckId).toArray();
    const seen = new Set(existing.map(fingerprint));
    let order = existing.reduce((max, c) => Math.max(max, c.sortOrder), -1) + 1;
    const now = Date.now(); const cards: Card[] = [];
    for (const row of rows) {
      if (!row.japanese.trim() || !row.english.trim()) continue;
      const key = fingerprint(row);
      if (skipDuplicates && seen.has(key)) continue;
      seen.add(key); cards.push({ ...row, notes: row.notes ?? '', id: uid(), deckId, sortOrder: order++, createdAt: now, updatedAt: now });
    }
    await db.cards.bulkAdd(cards); await db.decks.update(deckId, { updatedAt: now }); return cards.length;
  });
}
export async function saveCard(card: Card) {
  await db.transaction('rw', db.decks, db.cards, async () => {
    if (!await db.decks.get(card.deckId)) throw new Error('This deck no longer exists.');
    await db.cards.put({ ...card, notes: card.notes ?? '', updatedAt: Date.now() });
    await db.decks.update(card.deckId, { updatedAt: Date.now() });
  });
}
export function parseTable(text: string): string[][] {
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy' });
  const serious = result.errors.filter(e => e.code !== 'UndetectableDelimiter');
  if (serious.length) throw new Error(`Could not read file: ${serious[0].message}`);
  return result.data;
}
export function detectColumns(rows: string[][]) {
  const first = rows[0]?.map(x => x.trim().toLowerCase()) || [];
  const aliases = [['japanese', '日本語', 'side 1', 'side1'], ['english', '英語', 'side 2', 'side2'], ['romaji', 'rōmaji', 'ローマ字'], ['notes', 'note', 'メモ', 'ノート', '備考'], ['side 3', 'side3', 'example', 'example sentence']];
  const mapped = aliases.map(a => first.findIndex(x => a.includes(x)));
  const header = mapped[0] >= 0 && mapped[1] >= 0;
  return { header, mapping: header ? mapped : [0, 1, 2, (rows[0]?.length || 0) > 3 ? 3 : -1, (rows[0]?.length || 0) > 4 ? 4 : -1] };
}
export function mapRows(rows: string[][], mapping: number[], header: boolean) {
  const valid: Vocabulary[] = []; let invalid = 0;
  rows.slice(header ? 1 : 0).forEach(row => {
    const [japanese, english, romaji, notes, side3] = [0, 1, 2, 3, 4].map(column => (row[mapping[column] ?? -1] || '').trim());
    if (!japanese || !english) invalid++; else valid.push({ japanese, english, romaji, notes, ...(side3 ? { side3 } : {}) });
  }); return { valid, invalid };
}
export function shuffle<T>(items: T[], random = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; }
  return result;
}
export type CardSide = 0 | 1 | 2;
export const hasThirdSide = (card: Vocabulary | undefined) => !!(card?.side3?.trim() || card?.side3Image);
export const nextCardSide = (side: CardSide, card: Vocabulary | undefined): CardSide => side === 0 ? 1 : side === 1 && hasThirdSide(card) ? 2 : 0;
export const validCardImage = (value: string) => value === '' || (value.length <= 4_200_000 && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value));
export function cardFace(card: Vocabulary, direction: Settings['studyDirection'], flipped: boolean, showRomaji: boolean) {
  const japanese = (direction === 'JE') !== flipped;
  return { japanese, text: japanese ? card.japanese : card.english, romaji: flipped && showRomaji ? card.romaji : '', notes: flipped ? card.notes || '' : '' };
}
export interface Backup { version: 1; decks: Deck[]; cards: Card[]; settings: Settings[] }
export function validateBackup(value: unknown): Backup {
  const fail = () => { throw new Error('Invalid backup. Choose a complete Kotoba JSON backup.'); };
  if (!value || typeof value !== 'object') return fail();
  const b = value as Backup;
  if (b.version !== 1 || !Array.isArray(b.decks) || !Array.isArray(b.cards) || !Array.isArray(b.settings)) return fail();
  const ids = new Set<string>(); const cardIds = new Set<string>();
  const str = (x: unknown): x is string => typeof x === 'string';
  const time = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  for (const d of b.decks) {
    if (!d || !str(d.id) || !d.id || ids.has(d.id) || !str(d.name) || !d.name.trim() || !time(d.createdAt) || !time(d.updatedAt)) return fail();
    if (d.sortOrder !== undefined && (!Number.isSafeInteger(d.sortOrder) || d.sortOrder < 0)) return fail();
    ids.add(d.id);
  }
  for (const c of b.cards) {
    if (!c || !str(c.id) || !c.id || cardIds.has(c.id) || !ids.has(c.deckId) || !str(c.japanese) || !str(c.english) || !str(c.romaji) || !Number.isInteger(c.sortOrder) || c.sortOrder < 0 || !time(c.createdAt) || !time(c.updatedAt)) return fail();
    if (c.notes !== undefined && !str(c.notes)) return fail();
    if (c.side3 !== undefined && !str(c.side3)) return fail();
    if (c.side3Image !== undefined && (!str(c.side3Image) || !validCardImage(c.side3Image))) return fail();
    cardIds.add(c.id);
  }
  if (b.settings.length !== 1) return fail();
  const s = b.settings[0];
  if (!s || s.id !== 'preferences' || !['JE', 'EJ'].includes(s.studyDirection) || !['ordered', 'random'].includes(s.studyOrder) || !['light', 'dark', 'system'].includes(s.theme) || typeof s.showRomaji !== 'boolean') return fail();
  if (s.deckView !== undefined && !['list', 'grid'].includes(s.deckView)) return fail();
  for (const key of ['japaneseFontSize', 'englishFontSize', 'romajiFontSize'] as const) if (!Number.isFinite(s[key]) || s[key] < 12 || s[key] > 80) return fail();
  return b;
}
export async function exportBackup(): Promise<Backup> {
  return db.transaction('r', db.decks, db.cards, db.settings, async () => ({ version: 1, decks: await db.decks.toArray(), cards: (await db.cards.toArray()).map(card => ({ ...card, notes: card.notes ?? '' })), settings: [await db.settings.get('preferences') || defaults] }));
}
export async function restoreBackup(value: unknown) {
  const b = validateBackup(value);
  await db.transaction('rw', db.decks, db.cards, db.settings, async () => {
    await db.decks.clear(); await db.cards.clear(); await db.settings.clear();
    const ordered = [...b.decks].sort((a, c) => (a.sortOrder ?? a.createdAt) - (c.sortOrder ?? c.createdAt) || a.createdAt - c.createdAt || a.id.localeCompare(c.id));
    await db.decks.bulkAdd(ordered.map((deck, sortOrder) => ({ ...deck, sortOrder }))); await db.cards.bulkAdd(b.cards.map(card => ({ ...card, notes: card.notes ?? '' }))); await db.settings.bulkAdd(b.settings);
  });
}
export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export async function exportDeck(deck: Deck) {
  const cards = (await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder'));
  const csv = Papa.unparse({ fields: ['Japanese', 'English', 'Romaji', 'Notes', 'Side 3'], data: cards.map(c => [c.japanese, c.english, c.romaji, c.notes ?? '', c.side3 ?? '']) });
  download(`${deck.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8');
}
