import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { appendCards, cardFace, hasThirdSide, nextCardSide, createDeck, db, defaults, deleteDeck, detectColumns, duplicateDeck, exportBackup, FlashcardDB, mapRows, parseTable, restoreBackup, reorderDecks, shuffle, validateBackup } from './model';

beforeEach(async () => { await db.cards.clear(); await db.decks.clear(); await db.settings.clear(); });
afterAll(() => db.close());

describe('spreadsheet import', () => {
  it('preserves BOM, Japanese punctuation, quoted commas, multiline fields, and optional Romaji', () => {
    const rows = parseTable('\uFEFFJapanese,English,Romaji\r\n"取り組む。","To tackle, address\nwith care",Torikumu\r\n統計,Statistics,');
    const { header, mapping } = detectColumns(rows);
    expect(header).toBe(true);
    expect(mapRows(rows, mapping, header).valid).toEqual([
      { japanese: '取り組む。', english: 'To tackle, address\nwith care', romaji: 'Torikumu', notes: '' },
      { japanese: '統計', english: 'Statistics', romaji: '', notes: '' },
    ]);
  });
  it('supports headerless TSV and manual mapping of extra/reordered columns', () => {
    const rows = parseTable('1\tStatistics\t統計\tToukei\n2\tTrend\t傾向\tKeikou');
    expect(detectColumns(rows).header).toBe(false);
    expect(mapRows(rows, [2, 1, 3], false).valid[0]).toEqual({ japanese: '統計', english: 'Statistics', romaji: 'Toukei', notes: '' });
    expect(mapRows(rows, [2, 1, -1], false).valid[1].romaji).toBe('');
  });
  it('maps optional notes, preserves quoted multiline text, and distinguishes notes when skipping duplicates', async () => {
    const rows = parseTable('Notes,English,Japanese,Romaji\n"Usage, example.\nSecond line.",Statistics,統計,Toukei');
    const detected = detectColumns(rows);
    expect(detected.mapping).toEqual([2, 1, 3, 0, -1]);
    const result = mapRows(rows, detected.mapping, detected.header);
    expect(result.valid[0].notes).toBe('Usage, example.\nSecond line.');
    expect(mapRows(parseTable('統計\tStatistics\tToukei\tA reminder'), [0, 1, 2, 3], false).valid[0].notes).toBe('A reminder');
    const deck = await createDeck('Notes');
    expect(await appendCards(deck.id, [result.valid[0], result.valid[0], { ...result.valid[0], notes: 'Different note' }], true)).toBe(2);
    const backup = await exportBackup();
    await restoreBackup({ ...backup, cards: backup.cards.map(({ notes, ...card }) => card) });
    expect((await db.cards.toArray()).every(card => card.notes === '')).toBe(true);
  });
  it('imports optional Side 3 text with old, reordered, and numbered headers', async () => {
    for (const text of ['Side 3,English,Japanese\n"統計を調べます。\nI check the statistics.",Statistics,統計', 'Japanese,English,Romaji,Notes,Side 3\n統計,Statistics,Toukei,Reminder,"統計を調べます。\nI check the statistics."', 'Side 1,Side 2,Side 3\n統計,Statistics,"統計を調べます。\nI check the statistics."']) {
      const rows = parseTable(text), detected = detectColumns(rows);
      expect(detected.header).toBe(true);
      const result = mapRows(rows, detected.mapping, true);
      expect(result.valid[0].side3).toBe('統計を調べます。\nI check the statistics.');
    }
    const deck = await createDeck('Examples');
    const word = { japanese: '統計', english: 'Statistics', romaji: '' };
    expect(await appendCards(deck.id, [word, { ...word, side3: '   ' }, { ...word, side3: 'Example' }, { ...word, side3: 'Another example' }], true)).toBe(3);
    expect(mapRows(parseTable('統計\tStatistics\tToukei\tNote\tExample'), [0, 1, 2, 3, 4], false).valid[0].side3).toBe('Example');
  });
  it('reports missing required fields and rejects broken quoted CSV', () => {
    expect(mapRows(parseTable('統計,Statistics\n,Missing Japanese\n日本語,'), [0, 1, -1], false).invalid).toBe(2);
    expect(() => parseTable('"unterminated,field')).toThrow();
  });
  it('imports 10,000 cards atomically and handles duplicates both within and across imports', async () => {
    const deck = await createDeck('Large deck');
    const text = 'Japanese,English,Romaji\n' + Array.from({ length: 10_000 }, (_, i) => `語彙${i},Word ${i},goi${i}`).join('\n');
    const rows = parseTable(text); const { valid } = mapRows(rows, [0, 1, 2], true);
    expect(await appendCards(deck.id, valid, true)).toBe(10_000);
    expect(await db.cards.where('deckId').equals(deck.id).count()).toBe(10_000);
    expect(await appendCards(deck.id, [...valid, valid[0]], true)).toBe(0);
    expect(await appendCards(deck.id, [valid[0], valid[0]], false)).toBe(2);
    const stored = await db.cards.where('deckId').equals(deck.id).sortBy('sortOrder');
    expect(stored[9999].japanese).toBe('語彙9999');
    expect(stored.at(-1)?.sortOrder).toBe(10_001);
  }, 20_000);
});

describe('study semantics', () => {
  const card = { japanese: '統計', english: 'Statistics', romaji: 'Toukei', notes: 'An example or reminder.' };
  it('renders both directions and shows supplied Romaji on either answer side, never questions', () => {
    for (const direction of ['JE', 'EJ'] as const) for (const flipped of [false, true]) for (const romaji of [false, true]) {
      const face = cardFace(card, direction, flipped, romaji);
      const japanese = (direction === 'JE') !== flipped;
      expect(face.text).toBe(japanese ? '統計' : 'Statistics');
      expect(face.romaji).toBe(flipped && romaji ? 'Toukei' : '');
      expect(face.notes).toBe(flipped ? card.notes : '');
    }
  });
  it('cycles through Side 3 only when text or a picture exists', () => {
    for (const optional of [{}, { side3: '' }, { side3: '  \n ' }]) {
      const two = { ...card, ...optional };
      expect(hasThirdSide(two)).toBe(false);
      expect(nextCardSide(0, two)).toBe(1);
      expect(nextCardSide(1, two)).toBe(0);
    }
    for (const optional of [{ side3: 'Example' }, { side3Image: 'data:image/png;base64,YQ==' }]) {
      const three = { ...card, ...optional };
      expect(hasThirdSide(three)).toBe(true);
      expect(nextCardSide(0, three)).toBe(1);
      expect(nextCardSide(1, three)).toBe(2);
      expect(nextCardSide(2, three)).toBe(0);
    }
  });
  it('shuffles a complete permutation, keeps input order intact, and handles empty/single decks', () => {
    const ordered = Array.from({ length: 1000 }, (_, i) => i);
    const random = shuffle(ordered, () => 0.25);
    expect(new Set(random).size).toBe(1000);
    expect([...random].sort((a, b) => a - b)).toEqual(ordered);
    expect(random).not.toEqual(ordered);
    expect(ordered[0]).toBe(0);
    expect(shuffle([])).toEqual([]); expect(shuffle([1])).toEqual([1]);
  });
});

describe('database and backups', () => {
  it('preserves vocabulary during schema migration', async () => {
    const old = new Dexie('kotoba-migration-test');
    old.version(1).stores({ decks: 'id,name,updatedAt', cards: 'id,deckId,[deckId+sortOrder]', settings: 'id' });
    await old.table('decks').bulkPut([{ id: 'old-deck', name: 'Existing words', createdAt: 1, updatedAt: 1 }, { id: 'other-deck', name: 'Later words', createdAt: 2, updatedAt: 2 }]);
    await old.table('cards').put({ id: 'old-card', deckId: 'old-deck', japanese: '言葉', english: 'Words', romaji: '', sortOrder: 0, createdAt: 1, updatedAt: 1 });
    old.close();
    const upgraded = new FlashcardDB('kotoba-migration-test');
    expect((await upgraded.decks.orderBy('createdAt').toArray())[0].name).toBe('Existing words');
    expect((await upgraded.cards.get('old-card'))?.japanese).toBe('言葉');
    expect((await upgraded.cards.get('old-card'))?.notes).toBe('');
    expect((await upgraded.decks.orderBy('sortOrder').toArray()).map(deck => [deck.id, deck.sortOrder])).toEqual([['old-deck', 0], ['other-deck', 1]]);
    await upgraded.delete();
  });
  it('persists across connections, duplicates independently, and cascades deck deletion', async () => {
    const original = await createDeck('Original');
    await appendCards(original.id, [{ japanese: '言葉', english: 'Words', romaji: '' }], false);
    const anotherConnection = new FlashcardDB();
    expect(await anotherConnection.cards.count()).toBe(1); anotherConnection.close();
    expect((await db.decks.orderBy('createdAt').toArray())[0].name).toBe('Original');
    const copy = await duplicateDeck(original);
    expect(await db.cards.count()).toBe(2);
    await deleteDeck(original.id);
    expect(await db.cards.where('deckId').equals(original.id).count()).toBe(0);
    expect(await db.cards.where('deckId').equals(copy.id).count()).toBe(1);
  });
  it('keeps a custom deck order across editing, new decks, duplication, filtered moves, and backups', async () => {
    const a = await createDeck('A'), b = await createDeck('B'), c = await createDeck('C');
    await reorderDecks([c.id, a.id, b.id]);
    await db.decks.update(a.id, { name: 'Renamed A', updatedAt: Date.now() });
    await appendCards(c.id, [{ japanese: '言葉', english: 'Words', romaji: '' }], false);
    const d = await createDeck('D');
    const copy = await duplicateDeck(a);
    const order = async () => (await db.decks.orderBy('sortOrder').toArray()).map(deck => deck.id);
    expect(await order()).toEqual([c.id, a.id, b.id, d.id, copy.id]);
    await reorderDecks([b.id, c.id]);
    expect(await order()).toEqual([b.id, a.id, c.id, d.id, copy.id]);
    const backup = await exportBackup();
    await reorderDecks([copy.id, d.id, c.id, a.id, b.id]);
    await restoreBackup(JSON.parse(JSON.stringify(backup)));
    const connection = new FlashcardDB();
    expect((await connection.decks.orderBy('sortOrder').toArray()).map(deck => deck.id)).toEqual([b.id, a.id, c.id, d.id, copy.id]);
    connection.close();
    await expect(reorderDecks([a.id, a.id])).rejects.toThrow();
    await expect(reorderDecks(['missing', a.id])).rejects.toThrow();
    expect(await order()).toEqual([b.id, a.id, c.id, d.id, copy.id]);
  });
  it('restores old backups in their original creation order and rejects invalid ranks', async () => {
    const earlier = await createDeck('Earlier'), later = await createDeck('Later');
    await db.decks.update(earlier.id, { createdAt: 1 }); await db.decks.update(later.id, { createdAt: 2 });
    const backup = await exportBackup();
    const legacy = { ...backup, decks: backup.decks.map(({ sortOrder, ...deck }) => deck) };
    await restoreBackup(legacy);
    expect((await db.decks.orderBy('sortOrder').toArray()).map(deck => deck.name)).toEqual(['Earlier', 'Later']);
    for (const sortOrder of [-1, 1.5, NaN, Infinity, '0']) {
      await expect(restoreBackup({ ...backup, decks: [{ ...backup.decks[0], sortOrder }, ...backup.decks.slice(1)] })).rejects.toThrow();
    }
    expect(await db.decks.count()).toBe(2);
  });
  it('round-trips decks, cards, drafts, and preferences', async () => {
    const deck = await createDeck('日本語');
    await appendCards(deck.id, [{ japanese: '傾向', english: 'Trend', romaji: 'Keikou', notes: 'A tendency, pattern.\nAnother line.' }], false);
    await db.cards.add({ id: 'draft', deckId: deck.id, japanese: '', english: 'A saved draft', romaji: '', sortOrder: 1, createdAt: 1, updatedAt: 1 });
    await db.settings.put({ ...defaults, showRomaji: true, theme: 'dark', deckView: 'list' });
    const backup = await exportBackup();
    await createDeck('Will be replaced');
    await restoreBackup(JSON.parse(JSON.stringify(backup)));
    expect(await exportBackup()).toEqual(backup);
  });
  it('preserves third-side text and local pictures in duplication and backups, accepting old cards', async () => {
    const deck = await createDeck('Pictures');
    const word = { japanese: '猫', english: 'Cat', romaji: 'Neko', side3: '猫がいます。', side3Image: 'data:image/png;base64,YQ==' };
    await appendCards(deck.id, [word], false);
    const copy = await duplicateDeck(deck);
    expect(await db.cards.where('deckId').equals(copy.id).first()).toMatchObject(word);
    const backup = await exportBackup();
    await restoreBackup(JSON.parse(JSON.stringify(backup)));
    expect(await exportBackup()).toEqual(backup);
    for (const invalid of [{ side3: 42 }, { side3Image: 'https://example.com/image.jpg' }, { side3Image: 'data:image/svg+xml;base64,YQ==' }, { side3Image: 'data:image/png;base64,?' }]) {
      await expect(restoreBackup({ ...backup, cards: [{ ...backup.cards[0], ...invalid }] })).rejects.toThrow('Invalid backup');
      expect(await exportBackup()).toEqual(backup);
    }
    await restoreBackup({ ...backup, cards: backup.cards.map(({ side3, side3Image, ...card }) => card) });
    expect((await db.cards.toArray()).every(card => !hasThirdSide(card))).toBe(true);
  });
  it('rejects invalid references, IDs, settings, and malformed backups without changing stored data', async () => {
    const deck = await createDeck('Keep me');
    await appendCards(deck.id, [{ japanese: '守る', english: 'Keep', romaji: '' }], false);
    const backup = await exportBackup();
    expect(validateBackup(backup)).toEqual(backup); // Older settings without deckView remain valid.
    const corruptions = [null, {}, { ...backup, version: 2 }, { ...backup, decks: [...backup.decks, backup.decks[0]] }, { ...backup, cards: [{ ...backup.cards[0], deckId: 'missing' }] }, { ...backup, cards: [{ ...backup.cards[0], sortOrder: -1 }] }, { ...backup, settings: [{ ...defaults, japaneseFontSize: 500 }] }, { ...backup, cards: [{ ...backup.cards[0], notes: 42 }] }, { ...backup, settings: [] }, { ...backup, settings: [{ ...defaults, deckView: 'invalid' }] }];
    for (const invalid of corruptions) {
      expect(() => validateBackup(invalid)).toThrow();
      await expect(restoreBackup(invalid)).rejects.toThrow();
      expect(await exportBackup()).toEqual(backup);
    }
  });
  it('rolls back a new destination when an import fails', async () => {
    await expect(db.transaction('rw', db.decks, db.cards, async () => {
      await createDeck('Should roll back'); await appendCards('nonexistent', [], false);
    })).rejects.toThrow();
    expect(await db.decks.count()).toBe(0);
  });
});
