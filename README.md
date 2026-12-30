# Kotoba — Japanese flashcards

A simple React + TypeScript PWA for preparing vocabulary on a computer and studying on an iPhone. No account, server, cloud database, analytics, or paid service. Vocabulary stays in IndexedDB in the current browser. There is no automatic device synchronization.

## Setup and development

Use Node.js 22 or newer and npm.

```sh
npm install
npm run dev
```

Open the URL printed by Vite. Development mode does not register the production service worker.

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

For the optional browser suite on Windows with Microsoft Edge installed:

```sh
npx playwright install webkit
npm run build
npm run test:e2e
```

The browser suite runs in installed Edge and Playwright WebKit. WebKit provides Safari-engine coverage on desktop; it does not replace testing on a physical iPhone. Tests start and stop their own production preview server. Use `npx playwright test --project=edge` to run Edge alone.

The production preview is available at `http://localhost:4173`. Use this build to check service worker caching. The PWA requires HTTPS except on localhost. An iPhone opening an HTTP LAN development URL cannot install a working offline service worker.

## Decks and editing

Open the three-dot **Deck actions** menu at the top right and choose **New deck**, then open the deck’s three-dot menu and choose **Edit**. Tap a deck name to study it. To reorder decks, hold a deck for a moment until it lifts, drag it over the desired position, then release. Other decks slide aside while you drag, leaving a dashed empty slot where the lifted deck will land; hold near the list’s top or bottom edge to scroll while dragging. Normal swipes still scroll, and short taps still open decks. The order saves automatically on this device and is included in backups. Editing, studying, switching views, and reloading keep that order; new and duplicated decks go at the end. In a filtered search, moving decks changes only the matching decks’ positions. Keyboard users can focus a deck name and press Alt+Up or Alt+Down to reorder; Escape cancels an active drag. Use **Deck view** beside the top three-dot menu to choose compact **List view** or **Grid view**; the choice is saved on this device. The title, search, and menu stay in place while the deck list scrolls. The editor stays fixed to the viewport: the title, toolbar, and column headings remain in place while card rows scroll. On narrow screens, scroll horizontally inside the table to reach all five vocabulary columns. Edit cells directly; changes save after a short typing pause and immediately when you leave the cell. Wait for **All changes saved** before closing or reloading the app. Add a row and paste a rectangular selection from Excel or Google Sheets into its Japanese cell. Pasting fills across and down and creates rows as needed. You can paste starting in any column. Search vocabulary, select rows to delete, and use the arrows to reorder cards. The editor renders 100 matching rows at a time; **Show next 100 rows** reveals more without limiting storage.

Japanese and English are required for study. Incomplete editor rows remain saved as drafts until completed; Romaji, Notes, and Side 3 are optional. Use the pencil button on a row to open the full card form and attach a Side 3 picture. Notes are editable in the fourth vocabulary column and searchable with the other fields. Deck options provide edit, rename, duplicate, import, CSV export, and confirmed deletion.

## Import from Excel, Google Sheets, or iPhone Files

Default column order:

```csv
Japanese,English,Romaji,Notes,Side 3
少子化,Declining birth rate,Shoushika,,
統計,Statistics,Toukei,Used in reports,統計を調べます。
取り組む,To tackle,Torikumu,,
```

1. On Windows, prepare your spreadsheet and choose **CSV UTF-8** when saving from Excel. Save to iCloud Drive or transfer the file to your iPhone.
2. In Kotoba open **Deck actions (⋯)** and choose **Import vocabulary**, and select a destination deck or enter a new deck name.
3. Choose the file. On iPhone the native picker provides access to Files, including iCloud Drive. Alternatively paste copied spreadsheet cells and choose **Preview vocabulary**.
4. Confirm whether the first row contains headers. Recognized Japanese/English/Romaji/Notes/Side 3 headers are detected automatically; Side 1 and Side 2 are also accepted for Japanese and English. Other headers and column orders can be mapped manually. Choose **Not included** for absent optional fields. Existing two-, three-, and four-column files still work. With headers, Side 3 can be placed anywhere; without headers it is the fifth column after Notes.
5. Review the preview and number of valid rows. Rows without Japanese or English are excluded, with the skipped count displayed.
6. Choose whether to skip or keep duplicates, then **Confirm import**. The imported card count is displayed.

CSV and TSV support UTF-8, BOM, quoted fields, embedded commas, and multiline quoted fields. Duplicates are exact matches of Japanese, English, Romaji, Notes, Side 3 text, and any stored picture after trimming surrounding whitespace, including repeated rows within the incoming file. No Romaji is generated.

CSV imports and exports carry text only, including Side 3 example sentences. Add pictures inside the app; JSON backups preserve them when transferring between PC and iPhone. Exported CSV has a UTF-8 BOM for Excel compatibility. Export preserves vocabulary verbatim: treat untrusted spreadsheet content with the same care as any imported spreadsheet.

## Study

The study screen has a small header with a back arrow, deck title, card count, a **+ Add card** button, and the three-dot **Study options** button at the top right. Choose **+** to add Japanese and English, with optional Romaji, Notes, and Side 3, directly to the current deck. Saving appends the card while keeping the current study card and answer side; random mode keeps its existing sequence. Cancel or Escape discards the unsaved form. The flashcard fills the remaining space, with no visible front/back labels, navigation buttons, restart controls, or shortcut hints.

While a deck is open, the study viewport stays fixed and does not scroll or pass overscroll to the underlying page. Long sentences can still scroll inside the card. The header and top safe area use a solid background, with no application blur. Returning to Decks restores the previous position in the scrollable deck list.

Tap the card to cycle **Side 1 → Side 2 → Side 3 → Side 1**. Side 3 appears only when its text or picture is present; otherwise cards keep the usual two-side flip. The direction setting determines which language appears first. On a touch screen, swipe left across the card for Next and right for Previous. Swipes follow the current ordered or shuffled sequence and reveal each new card's question. Vertical gestures scroll long cards; small movements, diagonal/vertical drags, cancelled gestures, and multi-finger gestures do not navigate. The last left swipe opens the completion screen. Space flips, and left/right arrows navigate on desktop. Shortcuts pause while editing text, using a select, or a dialog or study menu is open. Enter also flips a focused flashcard.

The card follows your finger during a horizontal drag, revealing the adjacent question. Release a deliberate swipe to slide that question into place; short or cancelled drags settle back onto the current card. Swiping right at the first card gives gentle resistance and returns it to place. The page stays fixed throughout. If your device requests reduced motion, automatic slide transitions are skipped.

Open **Study options → Edit card** to edit the current card’s Japanese, English, Romaji, Notes, and optional Side 3 without leaving Study. Expand **Side 3** for an example sentence, a picture, or both. Pictures use PNG, JPEG, WebP, or GIF files up to 3 MB; they are saved locally and work offline. Remove the text and picture to return to two sides. Save changes keeps your position, card side, and shuffled order. Cancel or Escape leaves the card unchanged.

Open **Study options** to change direction, ordered/random mode, or Romaji visibility. Each menu row shows only the current direction, Ordered/Random, or Romaji, and switches it when tapped. Romaji is crossed out when off. Tap outside the menu or press Escape to dismiss it; dismissing the menu does not flip the card. Preferences are saved automatically.

J → E and E → J change direction without changing the item or sequence. When enabled, supplied Romaji appears only on the back/answer in both directions: below the English answer in J → E and below the Japanese answer in E → J. It never appears on a front/question side. Supplied Notes appear in small print below Romaji on the answer side in both directions, or below the main answer when Romaji is off. Notes never appear on questions or neighboring swipe previews, and preserve line breaks. Notes are included in CSV exports and JSON backups; older cards and backups open with blank notes. Toggling Romaji changes visibility immediately without flipping the card. Random mode shuffles a complete sequence without replacement; Previous retraces it. Ordered restores the original deck order. The completion screen offers **Study again** to repeat the same sequence, **Reshuffle and study again** for a new sequence, or return to decks. No scores or study tracking are recorded.

## Backup and restore

Settings groups controls into **Appearance**, **Study**, and **Backup**. The Settings header and navigation stay fixed; on short screens only the controls area scrolls. In **Settings → Backup**, choose **Back up** to download a JSON backup of all decks, cards (including drafts, Side 3 text, and pictures), and preferences. On iPhone, open the downloaded file and use Share / Save to Files to keep it in iCloud Drive where supported by Safari. Individual decks can also be exported as CSV.

Restore validates the JSON structure, identifiers, relationships, and settings before asking for confirmation. It replaces the entire local database atomically. Back up current data first. Clearing browser data, uninstalling the PWA, storage eviction, or losing the device can remove locally stored vocabulary. Storage is browser/device-specific; Safari and an installed Home Screen app may have separate storage, so back up and restore when switching contexts. There is no imposed card/deck limit; available device storage and memory still apply.

## GitHub Pages deployment

Nothing has been published. Public deployment requires your approval.

After approval:

1. Create a GitHub repository and push the app source and lockfile. Do not commit personal vocabulary or backups; ignored `private-vocabulary/` and `backups/` folders are available for local files.
2. In repository **Settings → Pages**, select **GitHub Actions** as the build source.
3. Run **Deploy GitHub Pages (manual)** from the Actions tab. The workflow only runs on manual dispatch, never automatically on push.
4. The workflow checks types and tests, builds, uploads `dist`, and deploys through GitHub Pages with HTTPS.

Vite defaults to `/` for local use. The workflow sets `VITE_BASE_PATH=/<repository-name>/` for a project Pages site. For a root `<username>.github.io` repository or a custom domain, change that workflow value to `/`. For local builds under a subpath in PowerShell:

```powershell
$env:VITE_BASE_PATH = '/your-repository/'
npm run build
```

No client-side URL router is needed; navigation stays on the same document, avoiding Pages refresh/404 issues. Service worker and manifest scope follow Vite's base path. Version updates only refresh cached app assets; the Dexie database is preserved. When an update banner appears, finish editing, then choose **Update app**.

## Install on iPhone

1. Open the published HTTPS URL in **Safari**.
2. Tap **Share**.
3. Select **Add to Home Screen**, then confirm.
4. Launch Kotoba from the Home Screen. Let the first visit finish loading online before testing offline.

After app assets have been cached, deck management, studying, settings, import from locally available files, CSV export, and backups work offline. Files only stored remotely in iCloud must first be downloaded through Files while online.

## Verification scope

Vitest covers parsing and encoding, manual mapping, 10,000-card import, duplicate handling, stable shuffle properties, card directions and Romaji, IndexedDB persistence and cascading deletion, backup validation, and atomic restore. See `DEVELOPMENT_PROGRESS.md` for executed checks and limitations. Actual iPhone hardware testing must be performed separately; it is not claimed here.
