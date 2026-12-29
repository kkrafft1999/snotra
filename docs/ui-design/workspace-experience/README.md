# Opening, entering and setting up a workspace: mockups and decisions

**Status 2026-12-24: all eight steps are built.** The signs (#1679), the room list
(#1680), the workspace page in one order (#1681), the field that finds everything
(#1682), the new workspace on one screen (#1683), the card in the chat (#1684), an
MCP server in one control (#1685) and tidying up (#1686) are described under
*Issues*, each with what became different from the mockup. The bar of signs
(#1689), which was drawn and had been forgotten in the steps, and the kit in the left
panel (#1690) followed on the same day, and knowledge in the preview (#1691). What was drawn and is not built stands under *Drawn, not built*,
what was taken out again under *Taken out again*.

This is the record to continue from. It keeps apart what the owner decided, what
follows from those decisions, and what is only a recommendation.

The goal, in the owner's words (translated): *"Opening, entering, setting up and
using a workspace has to be a one-of-a-kind experience."*

## The pages

Open them in a browser; every control works.

| Page | Shows |
| ---- | ----- |
| [`rooms.html`](./rooms.html) | Choosing, entering and using a room, in the looks *Zeichen* and *Postkarten*, with 5 and 40 rooms |
| [`setup.html`](./setup.html) | Setting up a room: *Kombination* and the three single ways *Zuruf*, *Fächer*, *Nebenbei*, in both looks, in three situations |
| [`symbols.html`](./symbols.html) | The symbol set: 24 objects for rooms, 19 for furnishing. Its colours are older than the alignment below. The app has twelve more objects since, for the office (`src/renderer/utils/workspace-symbols.js`) |
| [`first-directions.html`](./first-directions.html) | The first round: A *Flur*, B *Haus*, C *Faden* |

German terms are the product's: *Arbeitsraum*, short *Raum*, is a workspace.

## Decided by the owner

1 to 6 on 2026-12-22, in this order; 7 to 11 on 2026-12-23, 12 on 2026-12-24.

1. **The room list is the base (direction C, *Faden*):** a searchable list with a
   sentence about where you stopped. Reason: nobody knows how many rooms there
   will be.
2. **Rooms are recognised by symbols**, an idea from the house (B). **Each kind of
   furnishing gets its own symbol.** It may be graphically livelier. Elements of
   A and B are built into C.
3. **No filter by furnishing ("Nur Räume mit …") when choosing a room**, in no
   variant. It is irrelevant there.
4. **Zeichen and Postkarten are the two favourites.** *Stockwerke* and
   *Türschilder* are out of the race for now.
5. **Setting up needs a concept that stays easy with very many skills, tools and
   rules.** The first version, three questions in a row, was not good enough.
6. **The concepts follow
   [`agent-text-sources.svg`](../../architecture/agent-text-sources.svg)** and
   differ only where the user experience requires it.
7. **The look is *Zeichen*, in one blue** (2026-12-23). *Postkarten* is out, and so
   is colour by kind: the rule of a single accent colour stays, no new tokens.
8. **Setting up is *Kombination*** (2026-12-23). Its parts:
   1. *New room:* one screen with at most three ticked suggestions, one field, one
      main button. What lies outside the folder is never ticked.
   2. *I need X:* one field (⌘J or *Dazuholen …*) that finds things by everyday
      words. Return switches on.
   3. *I don't know what exists:* *Alles ansehen* opens the complete view.
   4. *Tidy up:* only what is different here, at most eight lines, plus a finished
      offer for what was not used.
   5. *In the chat:* a card when a tool that is needed is off here, and the third
      answer *In diesem Raum nur lesen* in an approval. Both follow a real tool
      call; Snotra does not guess from a sentence.
   6. *A big MCP server:* one control *Aus, Nur lesen, Wie überall* instead of one
      switch per tool. In a room it only goes down, and what the user switched off
      everywhere stays off.
9. **One order for everything** (2026-12-23): *Alles ansehen* becomes the workspace
   page. The kinds of the graphic replace its five areas (*Daten, Werkzeuge, Wissen,
   Verbindungen, Arbeitsweise*), decided on 2026-12-18 in
   [`workspace-concept.md`](../../concepts/workspace-concept.md). Reason: the same
   things in two orders, and *Daten* meaning two things.
10. **Where you stopped is a sentence written by the model** (2026-12-23), as the
    mockups show it: *Du hast die Sommeraussaat für Beet 3 geplant.* The owner chose
    it over the last question, which would cost nothing. The last question stands in
    where there is no sentence yet.
11. **The sentence can be switched off, and is on by default** (2026-12-23), under
    *Einstellungen › Allgemein › Wo du aufgehört hast*. Off, no extra request is
    sent and the last question is shown instead. The last question also stands in
    for older chats, for a request that failed and without a connection.
12. **The columns are called *Wissen* and *Werkzeuge & Daten*** (*Knowledge*,
    *Tools & data*; 2026-12-24), no longer *Immer dabei* and *Bei Bedarf*, and
    the line of explanation beside them is gone. The owner, trying the build,
    read the old names as on and off, while they meant when something is loaded
    — which was only half true for rules and skills. *Wissen* is already the name
    of the settings page with the same four kinds. The mockups keep the old names.

## Follows from decision 6

Applied in `rooms.html` and `setup.html` and shown to the owner, who has not
objected; not confirmed point by point.

- **One set of kinds**, with the names of *Einstellungen › Wissen*: *Fakten*
  (memory), *Regeln* (rules files), *Abläufe* (skills), *AGENTS.md* (project
  instructions), *Dateien*, *Befehle*, *Web*, *MCP-Server*, *Bilder* (data, from
  tools), *Frühere Chats* (conversation), *Einstellungen* (mode, model, sandbox).
- **The complete view is the graphic, simplified:** the column *Immer dabei*
  (facts, rules, skills, AGENTS.md), the column *Bei Bedarf* (both renamed by
  decision 12; files, commands,
  web, MCP servers, images, earlier chats), one row of settings. It replaced
  twelve compartments by purpose, a second order beside the kinds that someone
  would have had to maintain.
- **A room has no colour.** It is recognised by an object and the shape behind it,
  unique as a pair. Colour by kind was drawn as well (*Farbig* on the pages) and is
  dropped by decision 7; the kinds are told apart by symbol and name.
- **What the user allowed is the reach of a source:** folders outside belong to
  files; programs and addresses to commands.
- **A skill is text.** The app reads only its name and description
  (`src/shared/runtime/skill-frontmatter.js`), so nothing comes with a skill:
  switching it on is one click, and what it needs is asked in the chat.
- **The mode is called *Immer fragen*,** as in the app, and asks at every step,
  reading included.
- Two tags, used the same way everywhere: *fragt vorher* (asks) and *geht ins
  Netz* (network).

What still differs from the graphic, and why:

| Different | Reason |
| --------- | ------ |
| "wie überall" and "hier" instead of project and global | setting up asks what is different here, not where a file lies |
| Only the difference is shown, everything on request | a well-used installation holds a great many things |
| The effect first, the technical name second | people look for "Termine", not for the name of a skill |
| The columns say what something is, not when it is loaded | "always there" and "on demand" read like on and off (decision 12) |
| A room has a sign | the architecture has no word for recognising a room |
| Allowed things hang under their source | the graphic shows sources of text, not permissions |
| Skills and rules stand in one column only | the same thing twice would look like two switches |
| One blue instead of a colour for each kind | the app has a single accent colour; amber and red already mean something |

## Recommended, not decided

- **The door of *Flur* once,** when moving into a room that was just set up.

## Checked against the code

Checked on 2026-12-23, `main` at `3ac33fbd`. What the design needs, what is there,
and what follows.

| Point | What the code says | What follows |
| ----- | ------------------ | ------------ |
| **The sentence "where you stopped"** | A chat's index entry holds title, time, message count and cost, neither a sentence nor the last question (`sessionMetaFromSession`). The app makes no such request by itself today | One short request after a run, to the chat's own provider and counted in the chat's cost; the sentence and the last question go into the index, so the list opens no chat file. **Built (#1680)** |
| **The card "hier aus"** | It cannot come by itself: a tool that is off here is not offered to the model (`disabledNames` in `getTools`), so it is never called; `TOOL_OFF_HERE_MESSAGE` only covers a tool switched off during a run. But the model is told to call `get_configuration` before it says that something is not possible, and that lists what is off here. `propose_config_change` then refuses it | The card comes from `propose_config_change`, for what is off here too, and changes the workspace on the user's click. This follows from decision 8 and softens one sentence of the concept (§9, *Off here is a block*): the model may ask, only the user lifts it. An execution tool, a host, a program or a folder keeps the system's confirmation. **Built (#1684)** |
| **Nur lesen for an MCP server** | A workspace can already leave out single MCP tools by name (`workspaceScopes`, kind `tools`). The server's `readOnlyHint` is ignored on purpose (`mcpRiskClassesFor`) | Store the choice per server, not a list of names, so that tools added later are covered. Our own rule on the tool's name decides; what it does not recognise counts as writing. It only takes away, and every call still asks as today. **Built (#1685)** |
| **One search over all kinds** | `describeWorkspacePage` already builds a row with name and description for everything on the page, in the renderer | The index is built from these rows, no new source. Everyday words live next to the texts in `src/shared/i18n/messages`; a skill brings its own description. **Built (#1682)** |
| **Not used lately** | Chats keep their tool calls in their own file, the index does not | A list of used tools, servers and skills per chat in the index. It counts from that release on, so the offer to tidy up appears only after enough new chats. **Built (#1686)**, with allowed programs, hosts and folders where a use can be known |
| **Dates ("seit 3. November")** | Scopes are plain lists of names; only permission rules carry `createdAt` | Leave the date out. **Done (#1686):** no date is stored for it or shown |
| **New workspace, setup list, *Einrichten wie …*** | Rules for suggestions exist (`workspace-suggestions.js`: skills for Word, Excel, PowerPoint and PDF, GitLab, a folder named in `AGENTS.md`, a shared library). The dialogs share the style of a row (`setup-list-row`), each builds its own | One row for all three. The new workspace keeps the rules and gets the field. **Built (#1683)**, and all but the row taken out again: see [below](#taken-out-again) |
| **Parts of today's page the mockup does not draw** | Gaps, scope, state and a menu per row; variables, Python, hosts, permission rules, reading other chats | *What is missing* stays on top. Scope and menu go into the opened kind. Programs, Python, variables and hosts belong to *Befehle*, folders outside to *Dateien*, reading other workspaces' chats to *Frühere Chats*, permission rules to the row of settings |
| **A sign per workspace** | Nothing stores one | Given by rule and unique as a pair, to be changed by hand; it moves with the workspace. **Built (#1679)** as a preference of its own, `workspaceSigns`, and not in the workspace's settings as first noted here: an entry in `workspaceScopes` means "something differs here", so a sign in it would have kept the welcome of a new workspace from showing and turned up in *Set up like …* and in the summary of a move |
| **The graphic** | `search_chats` was drawn as planned and exists | **Done with #1681**, together with `read_chats` |

## Issues

In this order; each can be released by itself.

1. [#1679](https://github.com/kkrafft1999/snotra/issues/1679) **Signs:** the symbol
   set in the app, a sign per workspace, shown in today's switcher and header.
   **Built.** The rule is in `src/shared/contracts/workspace-signs.js`: the folder's
   name picks where to start, and the least used object is taken, so the first 24
   workspaces differ in the object alone. There are 144 pairs. Past the last one, the
   workspace that got its sign first and is not in the switcher gives it up. The
   furnishing symbols are drawn by `furnishingSymbol()`; the room list shows them.
2. [#1680](https://github.com/kkrafft1999/snotra/issues/1680) **Room list:** choosing
   and entering, with search and where you stopped. **Built.** A dialog in place of
   the folder menu. What the pages show and the app does not: the excerpt of the
   last answer (it would open a chat file), the row *Wie überall* with its symbols
   (it belongs to the complete view of step 3), and entering as a page of its own —
   the folder opens as it did, now with the chat its row was about. *Diese Woche*
   became *Letzte 7 Tage*, so that a Monday does not empty the group. How the
   sentence is asked for is in
   [`architecture.md`](../../architecture/architecture.md) and
   [`security-concept.md`](../../security/security-concept.md).
3. [#1681](https://github.com/kkrafft1999/snotra/issues/1681) **Workspace page in one
   order:** the kinds replace the five areas, what is different here comes first; the
   graphic and the manual go along. **Built.** The order is in
   `src/shared/contracts/workspace-kinds.js`; what a compartment says is worked out
   in `src/renderer/utils/workspace-kind-view.js`, from the rows
   `describeWorkspacePage()` returns as plain data — the search of step 4 reads the
   same rows. Different from the mockup: the tint lies on the words of the
   difference (*Nur hier: 2 Programme, 1 Host*), not on the whole compartment, and
   few things are named while many are counted, so a full room still says something
   in each compartment. A list of more than nine rows is divided into *Hier anders*,
   *An, wie überall* and *Aus*. Not built, because they belong to later steps: the
   search field (#1682), what was not used lately (#1686) and *seit …*.
4. [#1682](https://github.com/kkrafft1999/snotra/issues/1682) **Dazuholen (⌘J):** one
   search over all kinds, on the page and in the window. **Built.** The index and
   the ranking are in `src/renderer/utils/workspace-search.js`, without the DOM; the
   field is `src/renderer/components/WorkspaceFinder.js`. It gets the model and
   four callbacks handed in and knows no page, so step 5 can use it. Return makes
   the call of the row's own menu (`src/renderer/utils/workspace-changes.js`), and
   with it every question main asks. The small dialog and the page are one: the
   field opens alone and grows into the page. Different from the mockup: something
   that is on says so instead of being switched off by a second Return; the button
   at the bottom is *Schließen* as on the page, not *Fertig*; modes, models and
   every *… hinzufügen* are hits too; a tool without its key leads to the setting.
   Not built: *Snotra fragen* under a search without a hit — it leads to the
   complete view.
5. [#1683](https://github.com/kkrafft1999/snotra/issues/1683) **New workspace:** at
   most three suggestions, the field, one button; the same rows for the setup list and
   *Einrichten wie …*. **Built, and taken out again** on 2026-12-28 (see
   [below](#taken-out-again)); only the row is left. Which three was decided in
   `src/application/permissions/workspace-suggestions.js`: *Always ask* in a shared
   library, a GitLab server, the skill for the most files, folders outside last; the
   rest waits behind a button, without a tick. What is ticked is collected without the
   DOM in `src/renderer/utils/workspace-selection.js` and made true only by entering;
   the row is `src/renderer/components/SetupRow.js`, which the dialog of a moved
   workspace uses too. The way back (`WorkspaceWayBack.js`) is a line under the
   folder's name, not a passing message: it stays until the first message, and entering
   again takes back what lost its tick. Different from the mockup: Snotra speaks of
   itself by name, not as *ich*; something can also be left out from the field
   (*Ohne …*); *Einrichten wie …* keeps its dialog and applies at once; what the system
   was told no to is left out and named, and the rest comes along. Not built: *the door
   of the Flur, once*, which is not decided.
6. [#1684](https://github.com/kkrafft1999/snotra/issues/1684) **The card in the chat**
   for what is off here. **Built.** The model asks with `propose_config_change`;
   `src/main/services/workspace-lift.js` changes the workspace on the click and only
   then answers the card. The card is `src/renderer/components/OffHereCard.js`, its
   words `src/renderer/utils/off-here-view.js`; who may ask and who may lift the block
   is in [`security-concept.md`](../../security/security-concept.md). Different from
   the mockup: names that are not the app's stand in quotation marks, the reason of
   the model is left out, and a no to the system's question leaves the card open, so
   that *Continue without* stays the user's own answer. Decided, the card folds to
   one line like the other cards, with *Undo* beside it.
7. [#1685](https://github.com/kkrafft1999/snotra/issues/1685) **An MCP server in one
   control**, and *In diesem Raum nur lesen* as the third answer of an approval.
   **Built.** The rule on the name is `src/shared/contracts/mcp-tool-reading.js`, the
   control `src/renderer/utils/mcp-reach-view.js`, the third answer
   `src/main/services/workspace-read-only-answer.js`; what each may and may not do is in
   [`security-concept.md`](../../security/security-concept.md). Different from the
   mockup: the control is the app's segmented control, with a sentence below it that says
   what it leaves; the tools one by one are behind *Show … tools*, where one can be
   corrected; and the third answer stands below a line, apart from the two about this one
   call, with what it does in numbers. A server that is off everywhere has no control,
   since there is nothing to go down from.
8. [#1686](https://github.com/kkrafft1999/snotra/issues/1686) **Tidy up:** what was
   not used lately. **Built.** *What is different here* is one line that unfolds in
   place to at most eight (`src/renderer/utils/workspace-tidy-view.js`), on the page
   and under the empty field; the offer below it is
   `src/renderer/components/WorkspaceTidy.js`. **The rule**
   (`src/shared/contracts/chat-use.js`): a thing is offered when it was at hand in
   every one of the last 20 counted chats of the workspace and none of them used it.
   Something added recently is missing from the older of those chats, so it needs 20
   chats of its own; that takes no date. A chat from before the counting is skipped,
   but what it uses from then on counts. *Never offered*, because a use cannot be
   counted reliably: facts, rules, `AGENTS.md`, the mode, the model and variables
   (they act without a call), and hosts and folders as soon as a command or Python ran
   in one of the 20 chats (what it reached is not known for certain). Nor what could
   not come back as it was: a program with a credential, one that is not installed.
   Nor what is on everywhere, or lies in the folder itself. Different from the mockup:
   each thing has a tick, so one can stay without the others; *Keep* ends the offer
   for 20 more chats; the lines lead to their kind instead of switching something;
   there is no *seit …*.

9. [#1689](https://github.com/kkrafft1999/snotra/issues/1689) **The bar of signs**
   at the left edge (`rail()` and `drawer()` in `src/v1.js`): the list, folded up.
   **Built.** Drawn under *Zeichen › Benutzen* and missed by the owner in the first
   build he tried, because no step had named it. The bar is
   `src/renderer/components/WorkspaceBar.js`, who stands where
   `src/renderer/utils/workspace-bar-view.js`; the rooms and the switching are the
   list's. Settled while building: *A sign keeps its place* while the window is open.
   The order is the list's at the start; a workspace from outside the nine stands
   below the line while it is open and takes the place of the least used one when it
   is left, so nothing moves under the pointer. *The bar stays without the sidebar*
   and is switched off under *View › Toggle Workspace Bar*. A missing folder takes
   only a place that is left over, and a click looks for it, as in the list. ⌘1 to ⌘9
   follow the key; no other entry had them. Different from the mockup: a low window
   shows fewer signs; *31 more* carries the bubble when one of them waits; the list has
   no shortcut of its own (Escape, as drawn, refuses a card in the chat); the header of
   the sidebar leaves its sign out while the bar shows it, as drawn.

10. [#1690](https://github.com/kkrafft1999/snotra/issues/1690) **The kit in the left
   panel**, above the file tree (`head()` and `fold()` in `src/v1.js`, carried further).
   **Built** after a picture the owner agreed to on 2026-12-24. Usually he wants to see
   the files; now and then he pushes them down and has the whole panel for choosing.
   `src/renderer/components/KitPanel.js` holds the strip and the three positions, the
   kinds are the kit's own page in a narrow form. *Closed*: symbols of what differs here.
   *Open*: the kinds unfold in place, with the dialog's menus and questions. *All the way
   down*: only the line *File tree* is left, and one click brings the tree back. **Added
   by the owner:** what is done with files (filter, new file, new folder, hidden files)
   does not belong beside the name of the workspace; it moved to the line *File tree*,
   and the header has no `⋯` any more. *Settled while building*: *Add to this workspace*
   is no longer in that menu, + and ⌘J lead to the field in the panel, and with the
   sidebar hidden the field keeps its small dialog. The height is remembered, but the app
   starts with the files. A name comes before its state: what is missing or set stands on a
   second line. **Changed after trying it** (owner, 2026-12-24, from a clickable mockup):
   no grip and no half position — one of kit and tree has the height, the other is one
   line, and a click on a line swaps them. The plus is gone, the closed line carries the
   word *Kit*, and its symbols have a tooltip that comes after 0.1 s.

11. [#1691](https://github.com/kkrafft1999/snotra/issues/1691) **The kinds in their
   columns, and knowledge in the preview.** **Built** after a picture with two variants;
   the owner chose the list of entries over the bare Markdown file on 2026-12-24. In the
   panel the kinds stand under *Knowledge* and *Tools & data* as in the dialog, the
   settings below a line. Under *Memory* its sources are *This folder* and *Everywhere*,
   with their number of facts; a click opens one in the preview, to change, add and delete
   entries, with a switch to Markdown. Rules, instructions and own skills open there as
   Markdown. *Settled while building*: the arrow to the settings is gone from these rows
   in the panel, the memory carries the way there itself; deleting asks nothing and can be
   taken back; the dialog closes when a name in it is clicked. **Changed after trying
   it** (owner, 2026-12-25): the blue words beside the kinds are gone, since they counted
   only what the workspace has of its own; beside a kind stands only that it is off. A
   warning triangle stands once, at the line concerned and not at the kind above it, and
   in the preview at the entry. The head of the sidebar with the folder's name, path and
   sandbox shield is gone: the title bar names the workspace, the button on top of the
   bar opens the list, and the shield stands in the kit's settings, at *Sandbox*. The
   path is left out until somebody misses it.

1 comes before 2, 3 before 4, 4 before 5 and 8. 6 and 7 depend on nothing.

## Taken out again

Decided by the owner on 2026-12-28, after using it for four days: *a workspace is
furnished only once one is in it.* So

- the room list no longer shows the kit of the chosen room, and has no *Change kit*;
- the complete view (*Alles ansehen*, step 3) is gone as a dialog. The kit above the
  file tree with its lists in the preview (#1690, #1691, #1696) is the one place left;
- *What is different here* in at most eight lines (step 8) went with it: the kinds in
  the kit say what is off, their lists the rest;
- ⌘J (step 4) has no small dialog any more; a hidden sidebar comes back for it;
- the new workspace on one screen (step 5) is gone, with its suggestions, its field, the
  way back and *Einrichten wie …*, and with it *Show welcome* at the foot of the kit. The
  kit can do all of it but the copy from another room, and a second place to add things
  only confused. A new folder opens like any other, with its README, and starts with the
  switches of the last one (#1696).

What only the complete view had was moved while building, not decided: another sign is
chosen in the preview of the room list, and the offer to put away what was not used and
the setup list's line stand at the foot of the kit.

## Drawn, not built

- *The door of the Flur, once*, when moving into a new workspace: recommended, never
  decided, and without a screen of its own there is no place for it.
- *Snotra fragen* under a search without a hit; it leads to all kinds.
- The dates (*seit 3. November*): nothing stores one.
- The excerpt of the last answer in the room list, and its row *Wie überall*.
- Entering a room as a page of its own; the folder opens as it did.
- The look *Postkarten* and colour by kind, dropped by decision 7.

## Known weak points

- In a full room most compartments of the mockup's complete view are tinted, so the
  tint says little there. The app tints the words instead (#1681).
- Transitions were judged from single frames in a headless browser. Nobody but
  the owner has used the pages, and no screen reader was tried.
- *kundenportal* is not the same room on both pages: more things and another mode
  on `setup.html`.

## Working on the pages

Sources are in [`src/`](./src/). `v1` is *Zeichen* and `v4` *Postkarten* of the room
list; `w4` is *Kombination*, `w1` to `w3` the single ways; `looks.js` draws both
looks for the setup page; `catalog.js` holds the kinds and the example things,
`sym.js` the symbols. From the root of the repository:

```sh
D=docs/ui-design/workspace-experience
node $D/src/build.mjs $D/rooms.html v1 v4
node $D/src/setup-build.mjs $D/setup.html w4 w1 w2 w3
node $D/src/check.mjs $D/rooms.html v1 v4          # ends with "all ok"
node $D/src/setup-check.mjs $D/setup.html w4       # ends with "all ok", prints the steps per task
```

The checks and `shoot.mjs` (pictures) need `playwright-core` and a
`chromium_headless_shell` in the Playwright cache; its version is written in the
scripts. If a check fails with "leftovers in the stage", run it alone once more:
under load it can look while something is still moving.
