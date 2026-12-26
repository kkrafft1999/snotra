# Setting up a workspace: lines in the sidebar, the list in the preview

Convention from 2026-12-25 (#1691), the user's usability principle for
everything a workspace can be furnished with. A new kind of thing, or a change
to one, follows it; a departure is a design decision the user takes (see
[`decision-making.md`](./decision-making.md)).

## The principle

**The sidebar answers "what is there?", the preview is where it is managed.**

1. **Few lines per kind.** The sidebar never lists the things themselves. A
   kind unfolds into a handful of lines, divided the way the user thinks of it:
   this workspace / global (rules, skills, instructions, memory, files, commands,
   settings),
   this workspace / others (chats) or by type (create / look at images). A kind with one list only has no lines: the kind
   itself opens it. *Web* is one — searching, its provider and reading pages
   belong together (the user, 2026-12-25). The two levels are named alike in every kind:
   *Commands of this workspace*, *Global commands*. Things on both levels —
   Python and the shell, the MCP servers — are no lines of their own; they
   share the level's list, a row each (the user, 2026-12-25). In both lists
   stands every one of them, off or not: the switch in front is the one of the
   list's level. The line counts those that are on. Until 2026-12-26 the MCP
   servers were divided by access (*All tools*, *Read only*, *Off*); a server
   changed its list with its setting, which the user found confusing.
   A line has its name, a count, and a mark where something is different here.
   Beside the kind itself stand only exceptions — *Off*, *Off here*, *Sandbox
   off here* — and no counts of what is its own: they hid what holds as well.
   Pale means off, nothing else.
2. **A line opens a list in the preview:** title, one sentence that says what
   holds, *Settings*.
3. **Every entry** has its name, one short sentence, and only the controls
   that make sense for it: a switch, a click on the name to edit, a bin. How
   far an entry goes (*Read only* / *Read & write*) is a switch at the end of its
   row, with the state in words, never a list of its own. The tools behind a
   list are told in words below it (`notes`). What one entry is made of — the
   tools of an MCP server — unfolds below its row (`below`), a switch each, and
   an item stays where it is when its switch is flipped.
   An entry that is a name and a value — a variable, a program, a host — is one
   line (`compact`), without an icon where the part's title says what it is; the
   user found two and three lines each too much (2026-12-25). A program is the
   exception: its path stands beside the name and what it may do on a line below
   (`lines`), since cut off in one line it said too little (the user, 2026-12-25).
   *Add …* is the last line of the list, and it creates or picks at once. A list
   of several parts — the commands with their variables, programs and hosts — has
   one at the end of each part (`add` of a section), and an empty part says
   what would stand there. A part that reaches further than its title suggests
   — the hosts, open to every command — says so in one sentence under the title
   (`about` of a section).
   Where every entry has a switch of its own, the line in the sidebar has no
   *Off here* for all of them on top — two ways to the same end (the user on
   the rules, 2026-12-25). The memory of the workspace has none either: who does
   not want it deletes its entries (the user, 2026-12-26). A choice stored
   before keeps its way back.
4. **The workspace and every workspace are said in words**, as two sections or
   two lines. A switch in a list means this workspace wherever a choice per
   workspace exists. Where it holds everywhere, the list says so.
   What moves from one level to the other moves back as well: *Allow in every
   workspace* (the globe) in the one list, *Allow in this workspace only* (the
   house) in the other, asked about in its row (`everywhereSign`, `thisRoomSigns`).
5. **What can't be changed is shown, locked** — the workspace's own folder —
   not left out.
6. **The user sees where things lie:** full paths, in the header or the row.
7. **Nothing is lost by a click.** Removing moves to the trash or offers
   *Undo*; what reaches every workspace and can't be undone is asked about.
   Whatever widens access is confirmed natively by main.
8. **The user's words:** *room* / *global* in German and English alike in
   meaning, no tool ids as titles. English and German carry the same content.
9. **Every state speaks:** empty, off, off here, failed — each says why and
   offers the way back. Keyboard: labelled switches, focus kept across a
   redraw, `Escape` cancels a question or a form.

10. **A warning stands where it is relevant.** In the sidebar the triangle
   stands once, at the line whose list holds the reason (`alert` of a line),
   never at the kind above it, folded or open. In that list it stands at the
   entry (`alert` of an item), on top and saying what is wrong.

## How to build one

- The list is a preview view made with
  `src/renderer/file-views/list-view.js` (`createListView`); don't build a
  second list widget. Shared parts of *Tools & data* are in `reach-items.js`.
- Register its reference in `KNOWLEDGE_LISTS`
  (`src/shared/contracts/knowledge-ref.js`), give it a target in
  `knowledge-handlers.js` and texts under `fileView.<kind>.*`.
- The sidebar's lines are a section's `panelRows`; sections they stand for are
  `panelHidden` (`workspace-page-view.js`).
- DOM test for the view, manual page in both languages, and a look at it in
  the app (light, dark, narrow).

## Where it stands

Every kind of the sidebar follows it. The settings divide like the rest: what
new chats of the workspace start with, its sandbox, phone access and its
allowances and blocks in one list; the sandbox of new workspaces and the rules of every one in the
other. A value picked from a few is a segmented control in its row
(`segmentedChoice`), one picked from many a select. The complete view
(the *Kit* dialog) still lists every item.
