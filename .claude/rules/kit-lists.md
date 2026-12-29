# Setting up a workspace: kinds in the sidebar, the list in the preview

Convention from 2026-12-25 (#1691), rebuilt on 2026-12-26 (#1696): the user's
usability principle for everything a workspace can be furnished with. A new
kind of thing, or a change to one, follows it; a departure is a design decision
the user takes (see [`decision-making.md`](./decision-making.md)).

## The principle

**Under *Global* you look after things, in a workspace you switch them.**

The kit above the file tree has a switch, *This workspace | Global*, and below
it the kinds, one line each. A kind opens its one list in the preview.

1. **Global has no on and off.** What stands in a global list holds in every
   workspace that uses it, what is new does so at once. There one sees, adds,
   changes and removes. A kind with nothing to look after globally (*Web*,
   *Images*, *Earlier chats*) is not shown there.
2. **Every list of a workspace has the same order:** *Switches for this
   workspace*, then what is its own. No list differs, and none ends with a log
   of what Snotra changed: the user found no use for it (2026-12-26). What
   someone takes out in a list has its *Undo* right there.
3. **Few switches.** Knowledge is used as a whole or not: one switch for the
   global memory, one for the global rules, one for the global skills. Tools
   and MCP servers have one each. Never two switches for the same thing, and
   never a global list a second time in the workspace: one line says how many
   there are, *View* leads there. What always holds — grants, blocks, protected
   files — has a lock instead of a switch, and stands in the part it is about:
   the global programs above the workspace's own, not among the switches.
4. **A skill of the workspace has one switch, on or off** (user decision,
   2026-12-29, #1708): on means Snotra may use it on its own. All of them stand
   in one list, without *Not used* and without *Add* for what is there already;
   the trash is separate, and what came with the folder starts switched off.
   The chat has no switch of its own: `/name` is an order and runs at once,
   and offers to switch the skill on; Snotra asks only where it wants one that
   is off itself.
5. **Everything else in a list holds.** An own rule or grant, and a global skill, has no switch. It is
   taken out: *No longer use*, or the trash. What only lies there stands below
   under *Not used*, with *Add*.
6. **What runs commands or looks into other workspaces is granted**, never
   inherited: Python, the shell, `read_chats`. Off but needed, the card in the
   chat asks (`approval.here.*`).
7. **Every entry** has its name, one short sentence, and only the controls that
   make sense for it. How far an entry goes (*Read only* / *Read & write*) is a
   switch at the end of its row, with the state in words. What one entry is made
   of — the tools of an MCP server — unfolds below its row (`below`).
   An entry that is a name and a value — a variable, a host — is one line
   (`compact`); a program keeps its path beside the name and what it may do on a
   line below (`lines`).
8. **`Add …` is the last line** of the section it adds to, and it creates or
   picks at once. An empty part says what would stand there; a part that reaches
   further than its title suggests says so under it (`about`).
9. **The user sees where things lie:** full paths, in the header or the row.
10. **Nothing is lost by a click.** Removing moves to the trash or offers *Undo*;
   what reaches every workspace and can't be undone is asked about in its row.
   Whatever widens access is confirmed natively by main. What moves from one
   level to the other moves back as well: *Allow in every workspace* (the globe),
   *Allow in this workspace only* (the house).
11. **The user's words**, no tool ids as titles. English and German carry the
    same content.
12. **Every state speaks:** empty, off, failed — each says why and offers the way
    back. Keyboard: labelled switches, focus kept across a redraw, `Escape`
    cancels a question or a form.
13. **A warning stands where it is relevant:** once in the sidebar, at the kind
    whose list holds the reason (at the switch, where that is the global one),
    and in the list at the entry (`alert` of an item), on top, saying what is
    wrong.

**The settings dialog is about the app itself** — how it looks, speaks and
reports back, the models, and the keys for everything besides them. Nothing a
workspace has is set there.

## How to build one

- The list is a preview view made with
  `src/renderer/file-views/list-view.js` (`createListView`); don't build a
  second list widget. The switches on top are in `room-switches.js`, what rules
  and skills share in `knowledge-items.js`, the hints in
  `knowledge-review.js`, the parts of *Tools & data* in `reach-items.js`.
- Register its reference in `KNOWLEDGE_LISTS` and `LIST_OF_KIND`
  (`src/shared/contracts/knowledge-ref.js`), give it a target in
  `knowledge-handlers.js` and texts under `fileView.<kind>.*`.
- Something that leads there names a place of `src/shared/contracts/places.js`
  (`kitPlace(kind, level)`): the same entry gives the words, the link and what
  opens.
- Its `?` leads to the manual: `list.<kind>` in
  `src/renderer/manual/settings-help-links.js`.
- DOM test for the view, manual page in both languages, and a look at it in
  the app (light, dark, narrow): `node e2e/manual-global-kit.mjs`.

## Where it stands

Every kind follows it, and there is no second place: the dialog that listed
everything of a workspace at once is gone since 2026-12-28 (#1677). The user's
reason holds for whatever comes next: **a workspace is furnished only once one
is in it.** The list of workspaces is for choosing one — it neither shows nor
changes a kit.
