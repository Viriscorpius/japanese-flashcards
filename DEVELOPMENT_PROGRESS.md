# Development progress

## Plan
1. Foundation: React, TypeScript, Vite, responsive navigation, Dexie database.
2. Deck management: CRUD, spreadsheet editor, paste, ordering, automatic save.
3. Import/export: CSV/TSV parsing, column mapping, preview, duplicate handling.
4. Study: directions, flip, stable shuffle, navigation, keyboard controls.
5. Settings/backup: persistent preferences, themes, fonts, validated restore.
6. PWA/deployment: icons, caching, updates, Pages workflow, documentation.
7. Verification: automated tests, 10,000-card import, production build, browser checks.

## Environment
- Empty existing Git repository; Node v22.11.0, npm 10.9.0.
- No public deployment authorized. No iPhone hardware testing performed.

## Phase status
1. Foundation complete: React/TypeScript/Vite, responsive navigation, indexed Dexie tables and transactional writes. TypeScript and production build pass.
2. Deck management complete: create, rename, duplicate, confirmed delete, search, editing, rectangular paste, row selection/deletion/reordering, draft preservation, automatic save after a 350 ms typing pause and immediately on cell exit. Browser lifecycle and persistence checks pass in Edge and WebKit.
3. Import/export complete: CSV/TSV, UTF-8/BOM, quotes/multiline fields, mapping, preview, duplicate policy, transactional import, CSV download. Data tests pass, including 10,000-card import; file-picker, manual mapping, and exported CSV content checks pass in both browsers.
4. Study complete: both directions, Romaji, stable full-deck shuffle, previous/next, keyboard, restart/reshuffle, completion. Edge browser study checks pass.
5. Settings/backup complete: themes, fonts, persisted defaults, JSON download, full validation, confirmed atomic replacement. Edge backup and restore checks pass.
6. PWA/deployment complete: PNG icons, Apple touch icon, manifest, offline precache, update banner, manual-only Pages workflow, README. Edge offline reload and local deck creation/editing pass.
7. Cross-browser verification complete: 11 Vitest tests and 10 Playwright cases (5 each in Edge and WebKit) pass. TypeScript and production builds pass. Runtime dependency audit reports zero known vulnerabilities.

## Issues found and fixed
- Browser testing found the deck list queried `createdAt` without an index. Added database version 2 with the index and a migration test preserving existing vocabulary.
- Study shortcuts now work when buttons have focus while continuing to ignore text inputs, selects, and dialogs.
- Narrow-screen vocabulary editing uses stacked labeled fields instead of requiring horizontal table scrolling.
- WebKit testing found that clicking plain text can leave a cell focused. Added debounced autosave alongside saving on cell exit, with pending-save feedback and protection from stale database acknowledgements. Regression checks cover saving without leaving focus and edits that return to the original value.

## Verification results
- Automated data checks: CSV/TSV parsing, BOM/Japanese punctuation, quotes/commas/multiline fields, header detection and manual mapping, invalid-row reporting, malformed CSV, 10,000-card import, duplicate policy, all direction/flip/Romaji combinations, shuffle permutation, database persistence, independent duplication, cascading deletion, schema migration, complete backup including drafts, invalid backup rejection, and transaction rollback.
- Browser checks in installed Edge and desktop WebKit: deck lifecycle/search/rename; editor saves, persistence, multirow paste, reordering, selection and bulk deletion; native file inputs; manual mapping; CSV export content; study directions/Romaji/shuffle/keyboard/completion/restart; dark theme; backup download/validation/restore; service worker activation; cached offline reload; offline deck creation and cell editing.
- Layout checks: 390 × 844 portrait and 844 × 390 landscape with no page horizontal overflow; ordinary portrait study controls fit above bottom navigation. Desktop, mobile decks, editor, and study screenshots inspected.
- Production PWA caches 11 asset entries, approximately 409 KiB before compression. No external fonts or runtime network services are used.
- A second production build with `/Flashcards/` as the base path passed. Verified generated HTML asset links, Apple touch icon, manifest start URL, and manifest scope use the repository subpath.

## Deployment and device status
- Initial source upload completed, and the user published the app through the manual Pages workflow.
- Actual iPhone hardware testing has not been performed. Desktop browser mobile viewports are emulation only.

## Answer-only Romaji update
- Updated study rendering so Romaji is visible only when enabled on Japanese answers (the back in E → J). It is hidden on every front/question side, including the Japanese question in J → E, and remains hidden on English sides.
- Updated the Settings description, README, and regression assertions for all direction/side/toggle combinations.
- Browser checks exposed a timing issue in order changes: a pending sequence reset could override a quick keyboard flip. Sequence and direction resets now finish in a layout effect before interaction with the updated view.
- Validation: 11 Vitest tests, all 10 Edge/WebKit browser checks, TypeScript, and production build passed.
- User approved publication. Commit `2a0166f` deployed successfully in GitHub Actions run `47821496114`; both build and deploy jobs passed. Verified the public page responds with HTTP 200 and serves the updated answer-only Romaji application bundle at the correct Pages base path.

## Romaji correction for both answer languages
- The clarified rule is answer-only in both study directions: show supplied Romaji below English answers in J → E and Japanese answers in E → J when enabled; never show it on either question/front side.
- Removed the Japanese-side condition from Romaji visibility and updated the settings label and README.
- Regression checks cover both directions and every side/toggle combination, including toggling on English and Japanese answers without flipping the card.
- Validation: 11 Vitest tests, the affected study browser check in both Edge and WebKit, TypeScript, and production build passed.
- Published correction commit `cfb5bc6` in GitHub Actions run `47822768385`. Build and deploy jobs succeeded; verified the public site's HTTP 200 response and updated application bundle containing the corrected both-directions setting.

## Compact study preference buttons
- Replaced the paired direction and order selectors and the wide Romaji toggle with three equally sized 44 × 44 pixel stateful buttons in a single 148-pixel row.
- Direction displays only J→E or E→J; order displays the numbered-list or shuffle icon; Romaji displays Aa with a small ON/OFF indicator. Each button switches to its other state when tapped.
- Kept accessible current-state labels, pressed states, descriptive tooltips, persistent preferences, and existing study behavior, including answer-only Romaji in both directions.
- Updated the browser checks for the new buttons and verified equal dimensions and a single row at 320-pixel and 390-pixel portrait widths and 844 × 390 landscape. Inspected the mobile study screenshot.
- Validation: all 11 Vitest tests, all 10 Edge/WebKit browser checks, TypeScript, and the production build passed.
- User approved publication. Commit `6d990d6` deployed successfully in GitHub Actions run `48658498311`. Both build and deploy jobs passed; verified the live page responds with HTTP 200 and serves the compact-button JavaScript and three-column 44-pixel CSS layout.

## Touch swipe navigation
- Added right swipes for Next and left swipes for Previous across the flashcard, following the user's requested directions in both ordered and shuffled decks. New cards start on their front; swiping right from the last card opens completion. A left swipe on the first card keeps the current item and side.
- Kept taps for flipping and guarded against a touch-generated compatibility click flipping the newly displayed card. Navigation requires a deliberate horizontal gesture; vertical, short, diagonal, cancelled, and multi-finger gestures do not navigate.
- Preserved vertical scrolling of long cards and pinch zoom, and added a small swipe hint for touch screens.
- Validation: all 11 Vitest tests, all 14 Edge/WebKit browser cases, TypeScript, production build, and Git whitespace checks pass. Gesture checks include native Chromium touch injection and synthesized touch/compatibility-click sequences; actual iPhone hardware testing is not claimed.
- User approved publication. Commit `939f3dc` deployed successfully in GitHub Actions run `52048188559`. Build and deploy jobs passed; verified the public page responds with HTTP 200 and serves the swipe-navigation JavaScript, touch-scrolling CSS, and swipe hint.

## Focused study screen
- Moved direction, ordered/random mode, and Romaji into a three-dot Study options menu at the top right. Menu rows show their current values, save changes automatically, and support Escape or outside-tap dismissal without flipping the card. Study shortcuts pause while the menu is open.
- Removed visible Previous/Next controls, front/back and language labels, restart/reshuffle controls during study, and all flip/swipe/keyboard hints. Kept tap-to-flip, swipe navigation, desktop keyboard navigation, and the end-of-deck completion choices.
- Replaced the separate back link and large header with a compact back arrow, title, count, and menu button. Hid the decorative top bar during study. The card now fills the remaining viewport while respecting the existing bottom/side navigation and safe-area padding.
- Long cards scroll from the start without clipped text; changing vocabulary item, direction, or card side resets the card's scroll position.
- Validation: 11 Vitest tests, all 18 Edge/WebKit browser cases (including targeted reruns after correcting the layout test's side-navigation allowance), TypeScript, production build, and whitespace checks passed. Verified 320/390-pixel portrait and 844 × 390 landscape layouts, menu keyboard/touch dismissal, persisted preferences, long Japanese/English sentences, swipes, and offline use. Inspected mobile study and open-menu screenshots.
- User approved publication. Commit `306c7cf` deployed successfully in GitHub Actions run `52049748025`. Build and deploy jobs passed; verified the public page's HTTP 200 response, three-dot menu code, larger-card CSS, and absence of the removed restart, keyboard-hint, and front/back status text.

## Functional Decks page
- Removed the promotional headline and subtitle, Your collection eyebrow, top slogan/status bar, redundant import promotion, and decorative sidebar/footer taglines. Kept the functional local-storage indicator.
- Replaced the hero area with a compact Import/New deck toolbar above the deck list and search. Empty collections now show only No decks yet instead of decorative copy and an extra import call to action.
- Removed the corresponding unused styles and collapsed the spacing on desktop and mobile.
- Validation: TypeScript and production build passed; all six relevant Edge/WebKit browser checks for deck lifecycle, file import/export/search, and mobile/offline layouts passed. Inspected desktop and mobile deck screenshots. No new tests were added for this text/layout cleanup.
- User approved publication. Commit `14170e4` deployed successfully in GitHub Actions run `52050955901`. Both build and deploy jobs passed; verified the public page's HTTP 200 response, compact Decks toolbar and spacing, and absence of the removed promotional headings, slogan bar, import promotion, and taglines in the live bundle.

## Reversed swipe directions
- Changed touch navigation to swipe left for Next and right for Previous, including moving left from the last card to completion. Updated accessible instructions and the README.
- Updated gesture regressions for both ordered and shuffled decks, the first-card boundary, answer-side reset, compatibility-click suppression, and ignored/cancelled gestures using the new forward direction.
- Validation: TypeScript and production build passed; all four affected Edge/WebKit gesture checks passed.
- User approved publication. Commit `5b8b4a6` deployed successfully in GitHub Actions run `52051671883`. Build and deploy jobs passed; verified the deployed commit matches the tested correction and the public page responds with HTTP 200 and serves the new left-next/right-previous instructions without the old direction text.

## Fixed study viewport and solid top area
- Locked the document/body and study app to the viewport while an active deck is open, preventing whole-page scrolling and overscroll chaining. Added overscroll containment to the card, completion view, and study menu; long text can still scroll inside its card.
- Gave the header and top safe area an opaque background and removed the remaining application backdrop blur. This targets the app's scroll/edge behavior; no physical iPhone or native Safari chrome testing is claimed.
- Captured page scroll before entering study, then restored it after Decks renders on return. Verified normal Decks scrolling resumes after the lock is removed.
- Validation: TypeScript and production build pass. All existing browser flows passed in the initial run; after fixing the newly exposed scroll-restoration timing, all eight affected viewport/study/long-text/mobile checks passed in Edge and WebKit. Desktop WebKit lacks some overscroll CSS support, so the fixed-body lock also serves as the fallback. Inspected the stable mobile study screenshot.
- User approved publication. Commit `21e63c5` deployed successfully in GitHub Actions run `52052784155`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, viewport-lock JavaScript, overscroll-prevention and solid-top CSS, and absence of application backdrop blur in the live stylesheet.

## Finger-following swipe animation
- Added an interactive horizontal card track with adjacent question previews. The current card follows the finger; releasing a deliberate left/right swipe slides the next/previous question into place. Short, cancelled, diagonal, vertical, or multi-finger drags do not navigate; a right drag on the first card has resistance and settles back.
- Kept the viewport fixed, long-card scrolling, answer-only Romaji, ordered/shuffled sequences, and tap-to-flip behavior. Neighbor previews are hidden from assistive technology and never show answer-side Romaji. Preserved a visible keyboard focus ring inside the clipped track.
- Transition completion and an interruption fallback keep the card aligned and advance only once. Opening options, resizing, leaving study, or changing the item/preferences cancels stale gesture/animation work. Reduced-motion preferences skip automatic slide transitions.
- Validation: all 11 Vitest tests and all 24 Edge/WebKit browser cases passed, including finger-position tracking, short-drag snap-back, incoming questions, menu interruption, reduced motion, native Chromium touch input, shuffle/backtracking, and the fixed viewport. TypeScript, production build, and whitespace checks passed. Physical iPhone testing is not claimed.
- User approved publication. Commit `a002ccb` deployed successfully in GitHub Actions run `52107325909`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, finger-following card-track JavaScript, adjacent question previews, and minified 220 ms slide transition in the live stylesheet.

## Smoother swipe tracking and settling
- Moved finger-position painting to requestAnimationFrame updates on the card track. React now updates only swipe phase changes rather than redrawing the study view for every touch sample. Bursts of touch events paint their latest position in the next frame.
- Flush the last drag position once on release before starting the transition, and cancel queued frames on reset, interruption, and cleanup to prevent stale position writes.
- Softened settling to a 280 ms easing curve and added back-face compositing hints. Reduced-motion handling and the fixed page remain intact.
- Validation: TypeScript and production build passed; all 14 affected Edge/WebKit gesture, study, viewport, long-text, and reduced-motion checks passed. Extended finger-tracking coverage with a burst of touch samples. No physical iPhone frame-rate measurement or hardware testing is claimed.
- User approved publication. Commit `21dc4f5` deployed successfully in GitHub Actions run `52108346393`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, live swipe-animation bundle, and minified 280 ms softer easing in the public stylesheet.


## Compact, stationary Decks header
- Moved New deck and Import vocabulary into a three-dot Deck actions menu at the top right. Removed the separate creation tile and toolbar; the header now contains the title/count, search, and menu.
- Kept the header and navigation stationary while only the deck list scrolls. Returning from study or editing restores the list position; searching resets it to the top. Other screens retain their normal scrolling.
- The menu supports Escape and outside-tap dismissal with focus returned to its trigger. Updated creation/import browser flows and added menu and fixed-header coverage.
- Validation: TypeScript and production build passed. All 24 existing Edge/WebKit browser cases passed; the two new menu cases passed after correcting their test selector for the import dialog heading. Inspected desktop/mobile Decks and mobile menu screenshots. Physical iPhone testing is not claimed.
- User approved publication. Commit `3438950` deployed successfully in GitHub Actions run `52109644911`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, Deck actions menu with New deck and Import vocabulary, fixed Decks header, scrollable collection, and viewport-lock CSS in the live assets.


## Open study from deck names
- Deck names now act as accessible buttons that open the selected deck for study. Removed the deck tile's Study deck/Edit button row and its divider, reducing tile height.
- Moved Edit to the first item in each deck's three-dot options menu, alongside Rename, Duplicate, Import into deck, Export CSV, and Delete deck.
- Updated browser flows to study via deck names and edit via options. Added checks for hidden Edit, removal of the Study deck control from Decks, and keyboard activation of the deck name. Updated README instructions.
- Validation: TypeScript and production build passed; all 26 Edge/WebKit browser cases passed, including study, editing, menus, scrolling, and offline use. Inspected desktop and mobile Decks screenshots. Physical iPhone testing is not claimed.
- User approved publication. Commit `69198bc` deployed successfully in GitHub Actions run `52110605325`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, deck-name study handlers, Edit in each deck options menu, deck-name styling, and absence of the old tile button classes in the live assets.


## Compact decks with List and Grid views
- Removed the Japanese symbols from deck tiles and placed the deck name/count beside its options menu, with reduced padding and spacing.
- Added a Deck view icon menu beside the top-right actions menu, offering List view and Grid view with the active choice indicated. The title/search and both menu buttons stay stationary.
- Saved the view preference in existing local settings and backups. Existing settings/backups without the new field continue to use Grid view; invalid saved view values are rejected on restore.
- Added browser coverage for view switching, persistence, menu dismissal and mutual exclusion, narrow layouts, and study/edit/search in List view. Increased the long-list scroll fixture to suit the smaller tiles and extended backup checks.
- Validation: TypeScript and production build passed; all 11 unit tests passed. All 26 existing Edge/WebKit browser cases passed, and the two new view-selection cases passed after correcting their editor Back button selector. Verified List/Grid persistence, search, study/edit navigation, menu dismissal/switching, and 320-pixel layout. Inspected mobile List and Grid screenshots. Physical iPhone testing is not claimed.
- User approved publication. Commit `a905477` deployed successfully in GitHub Actions run `52111783371`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, Deck view menu, List/Grid choices and saved preference, compact/list CSS, and absence of Japanese deck tile icons in the live assets.


## Keep grid deck menus on-screen
- Anchored each deck options panel to the deck tile and constrained its width to the available tile space. Left-column compact cards no longer position their right-aligned menu beyond the visible list.
- Added regression coverage for both cards at 320, 390, 760, and 1440 pixels, checking menu horizontal bounds and hit-testing all actions for usability.
- Validation: TypeScript and production build passed; all 10 affected Edge/WebKit checks passed, covering the new bounds regression, List/Grid switching, deck lifecycle/editing, import/export, and mobile/offline use. Inspected the left-column mobile menu screenshot. Physical iPhone testing is not claimed.
- User approved publication. Commit `57d7e4e` deployed successfully in GitHub Actions run `52180464585`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, card-relative menu anchoring, and tile-width-constrained panel CSS in the live stylesheet.


## Dismiss deck menus with outside taps
- Added a document pointer handler on Decks that closes open deck options when tapping outside them, without preventing the tapped control's normal action. Tapping another deck menu closes the previous one.
- Kept clicks inside a deck menu available for its actions. Escape also dismisses an open deck menu and returns focus to its trigger; handlers are removed when leaving Decks.
- Added touch regression coverage in Grid and List views for blank space, Search focus, switching menus, Escape, Rename, and opening another deck.
- Validation: TypeScript and production build passed. All 12 existing affected Edge/WebKit browser checks passed; the two new touch-dismissal cases passed after adjusting the test to switch menus using visible triggers in List view. Verified outside taps, preserved Search focus/navigation, actions inside the menu, Escape focus return, List/Grid views, bounds, and offline use. Physical iPhone testing is not claimed.
- User approved publication. Commit `2f9e12f` deployed successfully in GitHub Actions run `52181241754`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, outside-menu containment check, pointer dismissal listener, and listener cleanup in the live JavaScript bundle.


## Dismiss deck menus after selecting an option
- Close the containing deck options menu after a button is selected. Edit, Rename, Duplicate, Import into deck, Export CSV, and Delete deck retain their existing actions.
- Added touch coverage for all six options in Grid and List views, checking dialog actions, downloads, duplication, and editor navigation. Updated existing workflows to reopen the menu between actions.
- Validation: TypeScript and production build passed; all 16 affected Edge/WebKit browser checks passed, including every menu action in both layouts, outside taps, bounds, search, scrolling, and offline use. Physical iPhone testing is not claimed.
- User approved publication. Commit `f99e739` deployed successfully in GitHub Actions run `52181875070`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, and deck menu button-selection handler that closes the containing details element in the live JavaScript bundle.


## Hold-and-drag deck ordering
- Added a 450 ms hold gesture on deck tiles/names in Grid and List views. A lifted preview follows the finger, the destination is highlighted, and edge dragging auto-scrolls the deck list. Releasing saves the move; short taps still open decks and ordinary swipes still scroll.
- Cancelled drags, early movement, multi-touch, Escape, window resizing, and leaving the page do not reorder. Menu controls are excluded from dragging, and drag compatibility clicks are suppressed. Desktop mouse holds and Alt+Up/Down on a focused deck name also reorder without adding visible controls.
- Added a stored deck rank and database version 3 migration that preserves the existing creation order. Reorders save atomically; editing/studying/reloading keep the order. New/import-created/duplicated decks append at the end. Filtered reordering replaces only visible decks' original slots.
- JSON backups include the custom order. Old backups restore in their original creation order; invalid ranks are rejected before replacing stored data. Updated README instructions.
- Validation: TypeScript, production build, all 13 unit tests, and all 38 Edge/WebKit browser cases passed. Coverage includes database migration and legacy backups, full/filtered ordering, reload/edit/backup persistence, appending new decks, native Chromium touch dragging and normal scrolling, WebKit gesture events, cancellation/multi-touch, edge auto-scroll, keyboard ordering, existing menu/study/backup/offline flows, and drag preview screenshots. Initial gesture-test timing was corrected to wait for asynchronous view/deck updates before measuring coordinates. Physical iPhone testing is not claimed.
- User approved publication. Commit `034dafc` deployed successfully in GitHub Actions run `52183611728`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, hold-and-drag controls/preview, version 3 deck rank migration and ordering query, and destination-highlight/preview styles in the live assets.


## Live insertion gap while dragging decks
- Render the tentative deck order during a drag so neighboring decks slide aside and the lifted deck leaves a dashed, empty landing slot. The slot retains the deck's space and adapts to Grid and List layouts.
- Animate neighbors from their current screen positions to the new layout, including interrupted moves. Hit-test stable layout slots rather than animated deck identities to avoid feedback loops. Reduced-motion preferences skip the slide animations while preserving the live gap.
- Keep the tentative placement visible while the saved order reaches the database query, preventing a flash back to the original order after release. Cancelled drags restore the original layout; failed saves revert the preview and report the error. Mark the collection busy for assistive technology during saving and disable scroll anchoring during dragging.
- Extended drag checks to verify the reordered layout before release, hidden placeholder contents, stable placement after animations, cancellation rollback, reduced motion, and persistence after save completion. Wait for native fling motion to settle before synthetic drag checks. Updated README instructions.
- Validation: TypeScript, production build, all 13 unit tests, and all 40 Edge/WebKit browser cases passed. Checks verify live neighbor movement before release, stable insertion layout, the empty placeholder, cancellation and reduced motion, persistence after save completion, native Chromium touch input/scrolling, WebKit gesture events, and existing menus/study/import/backup/offline flows. Inspected the mobile moving-gap screenshot. Physical iPhone testing is not claimed.
- User approved publication. Commit `bdc98ef` deployed successfully in GitHub Actions run `52185080884`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, neighbor slide animation, hidden placeholder contents, dashed landing-gap CSS, and save-state handling in the live assets.


## Fourth vocabulary column: Notes
- Added an optional Notes column after Romaji, including cell editing/autosave, four-column spreadsheet paste, new rows, and vocabulary search. The mobile editor stacks all four labeled fields; desktop keeps four vocabulary columns.
- Show supplied notes in small print below Romaji on the answer side in both study directions. Notes remain visible when Romaji is off, preserve line breaks, and never appear on questions or adjacent question previews. Long notes scroll inside the study card.
- Added Notes CSV/TSV detection, optional manual mapping, import previews, and CSV export. Three-column inputs remain supported. Duplicate detection includes Notes to preserve cards that carry different reminders.
- Added a version 4 database migration for blank notes on existing cards. JSON backups preserve notes; legacy backups restore blank notes, and malformed note values are rejected before replacing data. Updated README and spreadsheet examples.
- Validation: TypeScript, production build, all 14 unit tests, and all 42 Edge/WebKit browser cases passed. Coverage includes migration and legacy backups, optional/custom column mapping, quoted multiline notes, duplicate handling, autosave/reload, four-column paste/search/export, answer-only notes in both directions with Romaji on/off, JSON backup contents, long-note internal scrolling, and existing deck/study/offline flows. Inspected phone answer screenshots with and without Romaji. Physical iPhone testing is not claimed.
- User approved publication. Commit `267100e` deployed successfully in GitHub Actions run `52186571855`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, fourth Notes editor/export field, answer-side note rendering and small-print stylesheet, and version 4 legacy-card migration in the live assets.


## Compact Settings page
- Removed the promotional eyebrow, introductory subtitle, large font sample, repeated preference explanation, and long backup-page paragraphs.
- Grouped controls into compact Appearance, Study, and Backup panels. Theme and study preferences use concise rows; font sizes share inline sliders with numeric values. Replaced the long Romaji checkbox sentence with a labeled switch.
- Added restrained section/action icons and shortened visible backup actions to Back up and Restore, while preserving descriptive accessible names, file validation, and the existing restore confirmation. Kept one brief local-storage reminder.
- Validation: TypeScript and production build passed; all six relevant Edge/WebKit browser checks passed. Checked preference persistence, keyboard slider/switch use, light/dark themes, 320/390/1440-pixel layouts, 44-pixel touch targets, backup download/invalid-file handling/confirmed restore, and Notes backup use. Inspected mobile and desktop settings screenshots. Physical iPhone testing is not claimed.
- User approved publication. Commit `7f9aa59` deployed successfully in GitHub Actions run `52401946118`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, compact Settings page/row styles, Romaji switch, and absence of the removed introductory copy and font-preview block in the live assets.


## Stationary Settings viewport
- Locked Settings, the document/body, and the app to one viewport, matching the Decks screen. The Settings heading and navigation stay in place, with solid safe-area padding and overscroll prevention.
- Only the controls area scrolls when the screen is too short to display every setting. Kept Backup/Restore and other controls reachable in narrow portrait and landscape layouts; banners reduce the available controls area without creating document scrolling.
- Remove the Settings viewport lock when navigating away, preserving the fixed Decks/Study screens and normal editor scrolling. Updated README instructions and viewport/navigation regressions.
- Validation: TypeScript and production build passed; all 10 relevant Edge/WebKit browser cases passed. Verified fixed document/header/navigation bounds at 390×844, 320×640, 844×390, and 1440×900; internal control scrolling on short screens; reachable backup controls; preference persistence; Notes backup use; confirmed restore; and viewport-lock cleanup when entering the editor. Inspected the stationary mobile Settings screenshot. Physical iPhone testing is not claimed.
- User approved publication. Commit `03e9a1b` deployed successfully in GitHub Actions run `52404517025`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, Settings document/body viewport lock, fixed header, and internal controls scrolling in the live assets. The production stylesheet expands inset into equivalent top/right/bottom/left properties; verification accepts that generated form.


## Stationary card editor and column headings
- Locked the editor to the viewport and kept its compact back/title/save-status/import/study header plus search/add/delete toolbar outside the row scroller. Removed the oversized editor intro to leave more space for cards.
- Card rows now scroll inside a bounded table, with sticky column headings that remain aligned during horizontal scrolling. Narrow screens use the same four-column table with horizontal scrolling, rather than stacking each card's fields.
- Kept load-more and draft controls outside the row pane, and positioned status toasts above the footer controls. Added visual-viewport sizing/offset tracking while editing and cleaned it up when leaving the editor. Existing autosave, paste, search, row actions, import, and study navigation remain available.
- Added a 105-card regression for fixed headers, row/column alignment, portrait/landscape bounds, loading more rows, editing after scrolling, reload persistence, and leaving the editor. Updated README instructions and navigation viewport checks.
- Validation: TypeScript and production build passed; all 48 Edge/WebKit browser cases passed. After stabilizing the narrow-screen save-status line, all four affected editor/Notes cases passed again. Verified sticky heading geometry and horizontal alignment at desktop, phone, and landscape sizes; 105-row loading/editing/reload persistence; header stability during autosave; viewport-lock transitions; and existing import/study/backup/offline flows. Inspected desktop and phone editor screenshots. Physical iPhone/keyboard hardware testing is not claimed.
- User approved publication. Commit `1d83a90` deployed successfully in GitHub Actions run `52407979514`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, editor viewport lock, fixed editor header, sticky column headings, and scrollable row pane in the live assets.


## Minimal study options menu
- Removed the separate Direction, Order, and Romaji captions from the study menu. Direction and order rows show only J → E / E → J and Ordered / Random.
- Romaji now shows its name normally when enabled and crossed out when disabled, with a Show/Hide tooltip rather than visible ON/OFF text. Kept full accessible state labels and toggle semantics.
- Narrowed the menu while retaining 48-pixel action rows, keyboard operation, saved preferences, and outside-tap/Escape dismissal. Updated README instructions and menu appearance checks.
- Validation: TypeScript and production build passed; all eight affected Edge/WebKit browser checks passed, including visible state-only menu text, Romaji strikethrough/normal styling, keyboard toggles, preference persistence, dismissal, answer-only Romaji/Notes, and swipe interruption. Inspected the mobile menu screenshot. Physical iPhone testing is not claimed.
- User approved publication. Commit `84ad2a8` deployed successfully in GitHub Actions run `52411575782`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, state-only study menu rows without duplicate captions, crossed-out Romaji styling, and compact menu width in the live assets.


## Add a card directly from Study
- Added a 44-pixel + control beside the Study options menu. It opens a focused form for Japanese and English (required), plus optional Romaji and Notes, and appends the saved card to the current deck.
- Preserved the current card, position, answer side, and existing random sequence when adding cards. New cards append to the active study sequence; adding from completion makes the new card available without restarting the deck.
- Cancel/Escape discard the unsaved form and return focus to +. The form pauses study shortcuts and cancels stale swipe work; native keyboard activation of header buttons no longer flips the study card. Failed saves keep the form and its values available for retry.
- The dialog tracks the available visual viewport, scrolls on short screens, and supports offline saving. Added coverage for ordered/random continuation, validation, optional fields, completion, cancellation/focus, viewport sizes, empty decks, reload persistence, and offline use. Updated README instructions.
- Validation: TypeScript and production build passed. All 52 Edge/WebKit browser cases passed, including the focused rerun after correcting an innerText/textContent comparison for preserved answers with Notes. Verified required/optional fields, autofocus and focus restoration, ordered/random continuation and history, adding from completion, empty decks, portrait/landscape dialog bounds, offline save/reload, and existing editing/menu/swipe/backup flows. Inspected the phone Add card dialog screenshot. Physical iPhone/keyboard hardware testing is not claimed.
- User approved publication. Commit `fbdb16e` deployed successfully in GitHub Actions run `52665175278`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, Study + control, Add card form/save feedback, and responsive dialog sizing in the live assets.


## Edit the current card directly from Study
- Added Edit card with a pencil icon to the Study options menu. The same compact dialog used for adding cards now opens with the current card’s Japanese, English, Romaji, and Notes filled in.
- Saving updates the existing card and deck timestamp in one transaction, preserves card identity and ordering, and checks that the card and deck still exist. Failed saves keep the form available for retry.
- Kept the current position, card side, and random sequence/history after edits. Cancel/Escape discard changes and return focus to Study options; study shortcuts pause during editing. The option is hidden when no current card exists.
- Added browser coverage for required fields, all four edited values, immediate answer/question display, navigation, cancellation/focus, random E→J study, offline save/reload, and preserving the card count. Updated shared-form and menu regressions and README instructions.
- Validation: TypeScript and production build passed; all 14 model tests and all 56 Edge/WebKit browser cases passed. Verified ordered and random continuation, both study directions, four-field persistence, answer-only Romaji/Notes, required validation, cancellation/focus, offline save/reload, unchanged card count, and existing add/menu/swipe/editor/backup flows. Inspected the phone Edit card dialog screenshot. Physical iPhone/keyboard hardware testing is not claimed.
- User approved publication. Commit `2c0e026` deployed successfully in GitHub Actions run `52666784107`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, Edit card menu/form, Save changes control, save feedback, guarded existing-card update, and edit menu styling in the live assets.


## Optional third card side
- Added optional Side 3 text and one local picture, with a compact expandable section in the Add/Edit card form. Labeled the primary fields Side 1 · Japanese and Side 2 · English; direction still controls the first study language.
- Study taps/Space cycle through Side 1, Side 2, and populated Side 3; empty/whitespace-only third sides are skipped. Notes and Romaji remain on Side 2 only. Swipes start the adjacent card on Side 1, and editing a third side preserves the current card/side; clearing its contents returns to Side 2.
- Added a fifth text column to the editor, paste/import mapping, previews, search, and CSV export. Existing spreadsheets work unchanged; headers Side 1/Side 2/Side 3 are recognized. Added row pencil controls for full editing and picture attachments.
- Pictures are optional local raster files up to 3 MB, with file-type/size/decode checks, preview/removal, read/save state, and cancellation. JSON backup/restore and deck duplication preserve pictures and text. CSV stays text-only; exporting a deck containing pictures explains how to keep them in a JSON backup. Existing database rows/backups remain compatible through optional fields, without a destructive migration.
- Added unit/browser coverage for third-side cycling, both language directions, empty-side skipping, editing/removing the current third side, five-column imports/paste/search/export/reimport, raster validation, picture-only cards, cancelled removal, portrait/landscape layout, offline saving/reload, duplication, and backup/restore. Updated README instructions.
- Validation: TypeScript/production builds and all 17 unit tests passed. The 62-case Edge/WebKit run passed 60 cases and identified a manual-mapping conflict where the new optional Side 3 guess shared the Notes column. Fixed optional mapping selections to clear conflicting optional guesses; all 18 affected import/editor/add/edit/third-side cases then passed in both engines. Verified existing imports, side cycling, picture validation, offline save/reload, JSON picture backup/restore, text CSV round-trip, cancellation, and fixed portrait/landscape layouts. After adding the disclosure chevron, rebuilt and reran both Add card cases successfully. Inspected phone Study picture/text and final Add card screenshots. Physical iPhone/keyboard hardware testing is not claimed.
- User approved publication. Commit `9247905` deployed successfully in GitHub Actions run `52670147160`. Build and deploy jobs passed; verified the deployed commit, public HTTP 200 response, Side 3/picture controls and storage fields, picture removal, text-only CSV/JSON-picture guidance, third-side/picture layout, and disclosure indicator in the live assets.


## Slower, softer card slide
- Increased card slide/snap-back duration from 280 ms to 360 ms and softened the initial easing with cubic-bezier(.22,.7,.3,1). Updated the interrupted-transition fallback to match the longer animation.
- Finger tracking remains direct and frame-scheduled; reduced-motion preferences still settle without an automatic slide.
- Validation: TypeScript and production build passed; all 12 affected Edge/WebKit touch-navigation cases passed. Verified direct finger tracking, snap-back, ordered/random next/previous navigation, interrupted gestures, menu interruption, reduced motion, scrollable long cards, and fixed study layout. Physical iPhone hardware testing is not claimed.
- User approved publication. Commit `f19c18d` deployed successfully in GitHub Actions run `52676211577`. Build and deploy jobs passed; verified the deployed commit, public page/script HTTP 200 responses, and the live settling rule using a 360 ms transition with cubic-bezier(.22,.7,.3,1).
