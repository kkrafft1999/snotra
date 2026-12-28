# Workspaces

Concept from 2026-12-18, tracked in
[#1250](https://github.com/kkrafft1999/snotra/issues/1250). The decisions
below were made by the owner, one question at a time; the implementation is
split into the follow-up issues listed at the end. The screens are drawn in
[`../ui-design/workspace-mockups.html`](../ui-design/workspace-mockups.html).

A **workspace is a folder with everything you need to work in it**: the data,
the tools and skills that work on it, the connections to the outside it needs,
and how freely Snotra acts there. You set a workspace up once and then work in
it. What you need in every folder is **global**.

The picture is a room. It has to carry through the whole experience: you open
a folder and you are *in* a workspace, you see what it has and what it lacks,
and you set it up where you see it — not in a dialog somewhere else.

![The workspace idea on one page: the folder states what it needs, the user
grants what it may do, and every workspace stands on the same base
kit](./workspace-philosophy.svg)

## Starting point (checked 2026-12-18, `main` at `580c0b78`)

Half of a workspace exists already; the other half is global, and nothing
shows the whole.

| Setting | Scope today | Where it lives | Set in |
| ------- | ----------- | -------------- | ------ |
| Default mode | per workspace (#413) | `tool-policy.json` `workspaceModes` (signed) | *Tools › Autonomy*, mode pill |
| Sandbox off | per workspace (#357), default for new ones (#1119) | `tool-policy.json` `unsandboxedWorkspaces` | *Tools › Security* |
| Kept hosts | per workspace and all (#946) | `tool-policy.json` `workspaceHosts`, `globalHosts` | *Tools › Security*, approval card |
| Program allowances | per workspace and all (#1119) | `tool-policy.json` `workspaceProgramAllowances`, `programAllowances` | *Tools › Security* |
| Outside folders, read or write | per workspace and all (#1461, #1519) | `tool-policy.json` `workspaceReadFolders`, `globalReadFolders` | *Tools › Security*, approval card |
| Environment variables | on a program allowance only (#1554) | inside the allowance | allowance dialog |
| Allow and deny rules | global and per workspace, deny wins | `tool-policy.json` `globalRules`, `workspaceRules` | *Tools › Autonomy* |
| Sensitive path patterns | global | `tool-policy.json` | *Tools › Autonomy* |
| Tool switches, incl. MCP tools and `read_chats` | **global only** | `ui-preferences.json` `disabledTools` | *Tools › Autonomy* |
| MCP servers | **global only**, never read from the folder | `mcp-servers.json` | *Tools › Setup* |
| Python interpreter | **global only** | `ui-preferences.json` `pythonInterpreterPath` | *Tools › Setup* |
| Web search, image model | global | `web-search-config.json`, `ui-preferences.json` | *Tools › Setup* |
| Phone access | per workspace (#1195) | `remote-release.json` (encrypted) | *Tools › Security* |
| Skills on/off | global list for own skills, per folder for folder skills (#576) | `ui-preferences.json` `activeSkills`, `activeWorkspaceSkills` | *Knowledge › Procedures* |
| Memory, rules, `AGENTS.md` | files per folder, **switches global** | `ui-preferences.json` `memoryWorkspaceEnabled` … | *Knowledge* |
| Default model | per chat, last choice carries on | chat history | model pill |
| System prompt, tool rounds, look | global | `ui-preferences.json` | *General* |

What this adds up to:

- **Four places, no answer.** A workspace's setup is spread over *Tools ›
  Autonomy*, *› Security*, *› Setup* and *Knowledge*. Only *Security* has a
  workspace selector; several rows on the others show a global value.
- **Three German names.** *Ordner* in the menu, *Workspace* in the settings,
  *Arbeitsbereich* as the manual chapter.
- **Nothing travels.** Everything is keyed by the folder's path in the
  profile. A moved folder shows up as *folder missing*; a colleague opening the
  same OneDrive or Git folder starts from zero.
- **A hole in the wall.** `read_chats` (#1569) reads the chats of every folder
  behind one global switch.
- **No per-folder brake on knowledge.** A folder whose `AGENTS.md` you don't
  want leaves only the switch for all folders.

Inside the folder Snotra only ever reads instructions — `AGENTS.md` and
`.agents/` (skills, rules, memory) — never permissions. `.mcp.json` and
`.claude/` are not read. This concept keeps that rule.

## Decisions

| # | Question | Decision |
| - | -------- | -------- |
| 1 | Where a workspace's setup lives | **What it needs** in the folder, **what it may** with the user |
| 2 | How global and workspace combine | **Look after things globally, switch them in the workspace** (since #1696; before, a base kit with switches of its own); no tri-state, no named profiles |
| 3 | Where the workspace lives in the window | A **workspace page** — in the centre pane until 1.41, in a **dialog** over the window from #1640 on (user decision of 2026-12-21), and since #1677 only as the **kit in the sidebar** (user decision of 2026-12-28) |
| 4 | The German name | **Arbeitsraum**, short **Raum**; *Ordner* stays for the folder on disk |
| 5 | What happens on first open | **Nothing extra**: the folder opens like any other, and what is missing is added in the kit (user decision of 2026-12-28; until then a **welcome with suggestions**, always skippable) |
| 6 | What else becomes per workspace | **All four**: Python interpreter, default model, knowledge switches, reading other workspaces' chats |
| 7 | Where the setup list lives | **`.agents/workspace.json`** |
| 8 | The order of building | **Visibility first**: the page shows everything before behaviour changes |

The sections below spell each one out, with the options that were turned
down.

## 1. One order for everything

Everything a workspace has is described by its **kind**, in one order — the one
of [`agent-text-sources.svg`](../architecture/agent-text-sources.svg), which
sorts what reaches the model by when it is loaded. The kit in the sidebar, its
dialog and the list of workspaces follow it; it is written down once, in `src/shared/contracts/workspace-kinds.js`.

| | Kind | German | Holds |
| - | ---- | ------ | ----- |
| *Knowledge* | *Memory* | *Gedächtnis* | The memory: the user's and the folder's |
| | *Rules* | *Regeln* | `AGENTS.md` and the rules files |
| | *Skills* | *Skills* | What Snotra can do step by step |
| *Tools & data* | *Files* | *Dateien* | The folder and the tools that work on files; folders outside it that may be read or written |
| | *Commands* | *Befehle* | Commands and Python with its interpreter, programs with more leeway, hosts commands may reach, environment variables |
| | *Web* | *Web* | Searching the web, reading pages |
| | *MCP servers* | *MCP-Server* | The servers and their tools |
| | *Images* | *Bilder* | Creating and viewing images |
| | *Earlier chats* | *Frühere Chats* | Searching this workspace's chats; reading other workspaces' chats |
| *Autonomy & safety* | | *Autonomie & Sicherheit* | Default mode, default model, sandbox, phone access, allowances and blocks |

> **Decided on 2026-12-23** (#1677, decision 9 of
> [the design record](../ui-design/workspace-experience/README.md)), **built
> with #1681.** Up to 1.42 the page had five areas, decided on 2026-12-18:
> *Data*, *Tools*, *Knowledge*, *Connections*, *Working mode*. They showed the
> same things in a second order next to the graphic's, and *Daten* meant two
> things. The [mockups](../ui-design/workspace-mockups.html) from then still show them.
>
> **Changed on 2026-12-24:** the columns are called *Knowledge* (*Wissen*) and
> *Tools & data* (*Werkzeuge & Daten*) instead of *Always there* and *On
> demand*; what stands in them is unchanged.

## 2. Two layers: base kit and workspace

> **Changed in #1696 (2026-12-26).** Until 1.42 the base kit had switches of
> its own, and a workspace a second set on top: *on everywhere*, *only here*,
> *off here*. Nobody could tell any more which switch did what. Since then there
> is one rule: **under *Global* you look after things, in a workspace you switch
> them.**

Every thing has exactly one home: **global**, or one **workspace**.

- **Global** — *Kit › Global*. What the user has for all of their workspaces:
  memory, rules, skills, grants, MCP servers. There is no on and off: what
  stands in a list holds in every workspace that uses it, and what is new does
  so at once.
- **Workspace** — *Kit › This workspace*. The switches of this workspace on
  top, its own things below them without a switch.
- **Effective** — what this workspace switched on, plus its own. That is what
  the model is offered **and** what is checked when a call runs.

The rules:

1. **Knowledge as a whole, tools one by one.** A workspace uses the global
   memory, the global rules and the global skills each as a whole or not at
   all. Tools and MCP servers have a switch each. A single global rule or skill
   that does not suit a workspace is no global one: it moves into the
   workspaces that want it.
2. **Switch, don't change.** Keys, command and settings of a tool stay in one
   place. An MCP server is set up once, and there says which of its tools it
   offers at all; a workspace switches it, or lets it only read.
3. **Blocks and protected files apply everywhere.** A global deny rule holds in
   every workspace.
4. **Grants add up; for values the narrower layer wins.** Hosts, folders and
   programs from both layers apply together, and the workspace says so in one
   line with a lock. For environment variables the order is allowance over
   workspace over global (#1560).
5. **What runs commands is granted.** Python, the shell and the chats of other
   workspaces are off until a workspace switches them on, and are never passed
   on. Off but needed, Snotra asks on a card (#1684).
6. **A new workspace starts like the last one.** It takes over the switches of
   the workspace used before it and says so; never a grant, a sandbox that is
   off, a model or a mode. Without a folder, the last one's switches hold.
7. **New things belong to the workspace.** What you set up in a workspace, or
   grant on a card "for this workspace", stays there, until you make it global.

The switches moved once, at the first start with this version
(`contracts/workspace-kit.js`): in every known workspace the same things are on
as before.

**Turned down:** a tri-state switch per row (*As everywhere / On / Off*) —
powerful, but every row has three states and reads like a puzzle; and named
profiles assigned to workspaces ("Coding", "Writing") — a third layer where
one change moves many workspaces at once. A new workspace starts with the
switches of the last one instead (#1696).

## 3. What the folder carries, and what the user carries

"Everything hangs on the folder" holds as long as the folder only says **what
it needs**. Whether it **may** have it is the user's decision, stored in the
profile.

| In the folder: the setup list | With the user: the grants |
| ----------------------------- | ------------------------- |
| `.agents/workspace.json`, travels with Git, OneDrive and every copy | signed `tool-policy.json` and the key store, stays on this computer |
| Workspace id, name, purpose | Which entries of the list were accepted, with a hash of the list |
| Tools, MCP servers and skills it needs — **by name** | Hosts, programs, outside folders, variables |
| Hosts, programs and outside folders it needs — **each with a reason** | Sandbox off, Auto mode, phone access — only here, never in a list |
| A suggested default mode (never *Auto*) | MCP connections, keys and tokens |
| Next to it, as today: skills, rules, memory, `AGENTS.md` | What the workspace leaves out |

**Why not everything in the folder?** A folder can come from anywhere: a Git
clone, a share, a download. A grant inside it would let a foreign repository
give itself network access. So the list asks; only the user grants, and only
what they have seen. **Why not everything in the profile, as today?** Then a
workspace cannot be shared, and moving a folder loses its setup.

The format, settled in
[#1584](https://github.com/kkrafft1999/snotra/issues/1584) and read by
`src/shared/contracts/workspace-setup-list.js`:

```json
{
  "version": 1,
  "id": "ws_3f9c2a71b0e4d5c6",
  "name": "customer-portal",
  "purpose": "Frontend and merge requests in GitLab",
  "needs": {
    "tools": ["shell_execute", "run_python"],
    "mcpServers": [{ "name": "GitLab", "reason": "Issues and merge requests" }],
    "skills": ["meeting-protocol", "mr-review"],
    "hosts": [{ "host": "gitlab.example.com", "reason": "glab and git push" }],
    "programs": [{ "program": "glab", "hosts": ["gitlab.example.com"], "reason": "Create merge requests" }],
    "folders": [{ "path": "../shared/styleguide", "access": "read", "reason": "Colours and fonts" }],
    "defaultMode": "smart"
  }
}
```

| Key | What it holds | Rules |
| --- | ------------- | ----- |
| `version` | `1` | Required. A higher one is reported as written for a newer Snotra; nothing is taken over |
| `id` | `ws_` and 8–64 hex digits | Optional in a list written by hand; Snotra adds one when it writes the list. #1585 finds a moved workspace by it |
| `name`, `purpose` | Text, at most 80 and 300 characters | Optional; shown in the dialog |
| `needs.tools` | Names of built-in tools | At most 100. MCP tools come with their server |
| `needs.mcpServers` | `{ name, reason? }` | At most 50, matched by name, case aside. Never a command, arguments, environment, URL or headers |
| `needs.skills` | Skill names | At most 100 |
| `needs.hosts` | `{ host, reason? }` | At most 10, the forms a connection card keeps: a name, `*.` one level above a host, an address, each with or without a port — never a shared domain |
| `needs.programs` | `{ program, hosts?, reason? }` | At most 20. `program` is a name found on the PATH of each computer, never a path; `hosts` at most 20, without ports. A program without hosts only says it has to be installed |
| `needs.folders` | `{ path, access?, reason? }` | At most 20. `path` relative to the folder (`../shared`) or under the home folder (`~/…`), never absolute; `access` is `read` (the default) or `write` |
| `needs.defaultMode` | `ask-all` or `smart` | `auto` is never taken over |

- **Read strictly, refused visibly.** A list that is not JSON, has a field
  of the wrong type, too many entries or a value that is no host, name or
  path is reported with the field and applies nothing — a list is never half
  taken over. What a list may never ask for — `needs.sandbox`,
  `needs.phoneAccess`, environment variables, `defaultMode: "auto"`, an MCP
  server's command or keys, a program's credentials, folders or certificate
  check — and any key this Snotra does not know are read but shown under
  *Not taken over*; the rest of the list stands.
- **What the user has seen.** Accepting stores, next to the grants and in the
  same signed write, a record per workspace: the list's id, the SHA-256 of
  the file and the key of every *ask* it held. An entry asks under one or
  more keys — a program once for itself and once per host, a folder to write
  for reading and writing — so "only what is new" is "only asks with a key
  not seen": an added entry, another host for a program, writing where it
  read. Less than before asks nothing. What the user left unticked is seen
  too and not asked again; the workspace page still shows it as not granted.
  A failed signature and a reset of the workspace drop the record with the
  grants, and the list asks again.
- **Accepting.** Opening a folder with a new or changed list shows the
  acceptance dialog (section 5). Accepted entries become ordinary grants in
  the signed policy, with the native receipt (#980).
- **Changes.** After a `git pull` that changes the list, the dialog shows only
  what was added or widened.
- **No list, no change.** A folder without `workspace.json` is a workspace
  with the base kit, exactly as today. The list comes into being when the user
  ticks *Also add to the setup list* (section 6).
- **Moving.** The id lets Snotra recognise a workspace under a new path and
  *offer* to carry its grants over. It asks, because an id can be copied.
  Settled in #1585: the offer is a dialog when the folder opens, before the
  setup list's own (variant A of two mockups, the other a bar over the centre
  pane). It comes only when the old folder is gone; *Find…* in the switcher
  leads to the same dialog for a folder without a list. The workspace's own
  items, settings and chats move with the grants; phone access stays behind.
- **Location.** `.agents/` already holds everything a folder hands to Snotra
  (skills, rules, memory, the planned hooks). **Turned down:** a separate
  `.snotra/` folder (a second hidden folder) and a visible
  `workspace.snotra.json` at the top (clutters foreign repositories).

**Turned down:** everything in the profile (today; nothing travels) and
everything in the folder (incompatible with the security model).

## 4. The workspace page

Clicking the workspace's name at the top of the tree opens its page in the
centre pane, where a file would otherwise be shown. The chat stays beside it,
so you can ask while you set up ("What is this workspace still missing?").

> **Changed in #1640 (2026-12-21).** The page opens in a dialog over the
> window instead: it is looked at and adjusted, then closed, and in the centre
> pane it took the place of the file on show. The chat is behind the dialog
> while it is open. The user chose the dialog over a window of its own.

- **Header:** name, path, the setup list it came from and when it was
  accepted.
- **What is missing comes first** — one line per gap, with the way to close
  it ("`glab` is not installed on this computer — how to install it").
- **The kinds** (§1), all in one view: two columns of compartments and a row of
  settings. A compartment says what is different here and counts the rest *as
  everywhere*; opened, its rows stand beside the view (#1681).
- **A row** shows icon, name and a short description, the scope chip
  (*As everywhere*, *Only here*, *Off here*), the state (*on*, *off*, *ready*,
  *not installed*, *key missing*) and a menu (*Off here*, *Remove*, *Make
  available everywhere*). A list that can grow has its *Add …* at the top.
- **The composer** does not name the workspace. It carried a workspace pill
  next to model and mode in 1.41; the user had it removed on 2026-12-22 (#1670):
  the workspace is chosen and set up on the left, in the switcher.
- **The switcher** becomes the workspace switcher: each workspace with its
  path and whether it is *ready*, has something *missing*, or its *folder is
  missing* (with *Find …*). Below: *Open a folder as a workspace …*, the open
  workspace's page, and *All workspaces at a glance*. Since #1680 it is a
  searchable list with a sentence about where each one stopped and a preview (see
  [`workspace-experience/`](../ui-design/workspace-experience/README.md)).
- **Settings shrink** to the app itself: *Models and keys* and *General*.
  Everything else is in the kit (#1696).

> **Changed in #1690, #1691 and #1696.** The kit stands above the file tree, and
> each kind opens its list in the preview, next to the chat; how such a list is
> built is in [`kit-lists.md`](../../.claude/rules/kit-lists.md). A switch on
> top, *This workspace | Global*, says whose kit is shown.

> **Changed in #1677 (2026-12-28).** The dialog is gone, and so are the kit in
> the preview of the list of workspaces and the button *Change kit* there: a
> workspace is set up only once one is in it, and its lists are the place for
> that. What only the dialog had moved: the choice of a sign to the preview of
> the list, the offer to put away what was not used and the setup list to the
> foot of the kit. The overview *What is different here* was
> dropped. ⌘J brings a hidden sidebar back instead of opening a small dialog.

**Turned down:** Settings with a *This workspace | All workspaces* switch on
every page — the least to build, but the workspace stays split over four pages
behind a dialog, and the picture of being *in* a room does not carry; and a
dedicated workspace dialog over the window — focused, but it hides folder and
chat.

## 5. Arriving

Nothing blocks: what is missing can be added later.

> **Changed in #1677 (2026-12-28).** The welcome is gone, with its suggestions,
> its field and *Set up like …*. The kit is the place where a workspace gets
> more, and a second one only confused. A folder without a setup list opens like
> any other, with its README, and starts with the switches of the last workspace
> (section 2). What follows about the welcome is the record of what was built in
> 1.42 and why.

**A folder without a setup list** opened with a **welcome** in the centre pane,
once:

- *Already there* — what is on from the start, and whose switches it took over.
- *Suggested for this folder* — from simple rules, **not from the model** (no
  cost, nothing leaves the computer): file types (Word files → a docx skill
  the user has), `AGENTS.md` naming a folder outside, `.gitlab-ci.yml` →
  GitLab, a shared OneDrive library → suggest *Ask every time*. Each with a
  reason, nothing taken over without a click.
- *Set up like …* — copies another workspace's own items; grants are not
  copied silently but come up one by one.
- Buttons: *Take over N suggestions*, *Set up myself …*, *Just start*.

> **Settled in #1585 (2026-12-21).** The welcome takes the whole centre pane
> (variant A of two mockups, the other a strip above the README), in place of
> the README a folder opens with otherwise. *New* is a folder that was not in
> the switcher's history, brings no setup list and has nothing kept for it.
> The suggestions are ticked, except a folder outside. *Set up like…* opens a
> dialog like the setup list's: what comes over is ticked, each allowance is
> not, and one system confirmation covers what the user ticked. What loosens a
> whole workspace — sandbox off, *Auto*, allow rules, variables — is not copied
> and said so.

> **Revised in #1683 (2026-12-24).** One screen, one click. At most three
> suggestions show, by a fixed order (*Always ask* in a shared library, GitLab,
> the skill for the most files, folders outside last); the rest is one click
> away and not ticked. *Already there* is one line. The field of the workspace
> page (#1682) adds what is missing. Nothing changes until the one button, which
> counts the ticks (*Enter with 3 things*); *Just start* stands next to it. A no
> to the system's question leaves out that one thing and is said. After
> entering, a line leads back to the same selection until the first message.

**A folder with a setup list** — from a colleague, or after a `git pull` —
opens the **acceptance dialog**, in four groups and in this order:

1. *Already there* — nothing to do.
2. *Needs your approval* — hosts, programs, outside folders; each with the
   list's reason and what the grant allows. Entries outside the folder are not
   preselected.
3. *Needs you* — e.g. an MCP server the user has not set up; the list names
   it, the user sets it up.
4. *Not taken over* — what no list may ask for: sandbox off, *Auto*, phone
   access. Shown, so nothing is silently dropped.

*Later* keeps the folder usable; approvals then come as cards in the chat.

> **Settled in #1584 (2026-12-21).** The user chose the compact list
> (variant B of three mockups) over boxes per group and over a notice that
> leads to a section of the workspace page. The questions come first: *To
> grant* with a tick per row, then *Needs you* (with *Set up…* where a click
> in the settings solves it) and *Not taken over*; *Already there* folds into
> one line at the bottom. Opened by itself the dialog shows only what is new
> since the user last answered; *Later* leaves the list for this run of the
> app. The workspace page shows where the workspace was set up from and
> when, and opens the dialog with every open request again. One system
> confirmation covers everything ticked.

**Turned down:** a mandatory step-by-step assistant (thorough, but in the way
when you only want to look something up) and nothing at all (no friction, but
the room never becomes visible).

## 6. Setting up on the way

Most workspaces grow in the chat, not in a dialog. The approval card's
*Always for this workspace* (#1471) becomes *Always in this workspace*, and
afterwards the chat says where the grant went: "`glab` with
`gitlab.example.com` is now part of *customer-portal* — *Show workspace page*
· *Undo*". Below it a tick: *Also add to the setup list* — then everyone who
opens the folder is asked whether to grant it. Granting and sharing stay two
separate decisions.

> **Settled in #1584 (2026-12-21).** The tick sits under the duration on
> every card that offers *For this workspace* or *Always for this
> workspace*, shown while that duration is picked, unticked by default. It
> writes only after the grant was confirmed natively and stored, and only
> what a list can name: hosts, a program with the hosts it may reach, and
> folders — relative to the workspace when they lie next to it, else under
> `~`. A program's folders and helper scripts stay on this computer, a
> single file cannot be named (the tick waits until its folder is picked),
> and a program card without a connection offers no tick. The file keeps
> every key it has; a missing one is created with an `id`. The author's
> record takes the new hash and the added keys, so the list does not ask
> them about their own entry. A list that cannot take the grant — not a
> valid list, past its limits — is left alone; the card says so and the
> grant stands. The chat line with *Show workspace page · Undo* is not part
> of #1584.

## 7. All workspaces at a glance

The list of workspaces (#1680) shows for each one where it stopped, and in its
preview what it has of its own.

> **Changed in #1696 (2026-12-26).** From 1.41 to 1.42 *Settings › All
> workspaces* also had an overview: tools, servers, skills and connections as
> rows, every workspace as a column. It went with the switches it was a table
> of; a workspace that is not open is switched by opening it.

## 8. Four more settings per workspace

| Setting | Per workspace | Notes |
| ------- | ------------- | ----- |
| Python interpreter | a path, `./` for one inside the folder | a project's `.venv` runs with its own packages |
| Default model | used for a new chat in the workspace | a choice in the chat still wins |
| Global memory, global rules with the global `AGENTS.md`, global skills | used or not, each as a whole | the workspace's own have no switch: what is in their list holds (2026-12-26, #1696) |
| Remembering on its own | on or off, for both memories | without the global memory nothing global is written from here (#1696) |
| Reading other workspaces' chats | a *Connection*, off unless the workspace has it | `search_chats` stays inside the open folder |

**Migration:** existing workspaces take today's global value, so nothing
changes on update. The same holds for every per-workspace setting this
concept adds: today's global values become the base kit, and nothing a user
switched off comes back on.

**One exception, decided on 2026-12-20 (#1582):** reading other workspaces'
chats (`read_chats`) does not keep its old default. It becomes off in the base
kit for everyone, existing installations included — on only where a workspace
has it *Only here*, or everywhere once the user switches it on again under
*Settings › Tools*. The preferences remember that this was applied
(`toolDefaultsApplied`), so a later switch-on stays on.

**Where the values live (#1582):** the knowledge switches, the interpreter and
the default model sit in the workspace's entry of `workspaceScopes`, under
`settings`, next to its tool, MCP server and skill lists; they are set through
`settings:setWorkspaceSetting` (desktop only). An interpreter path `./…` is
resolved against the folder and may not climb out of it.

**The sign (#1679)** is not one of these values. It says which workspace this is, not
what differs in it, so it sits in a preference of its own, `workspaceSigns`, keyed by
the folder. Every folder in the switcher has one, set up or not.

## 9. Security

The rules are mostly in the code already; the concept makes them explicit for
workspaces and adds the invariants from #1250.

- **A setup list grants nothing.** It asks. Every grant is a click by the
  user, with a receipt, stored in the signed policy.
- **Sandbox off, *Auto* and phone access are never in a list.** If a list
  contains them, the dialog shows them under *Not taken over*.
- **Keys and MCP commands are never in the folder.** A list names an MCP
  server by name only.
- **The list is protected like knowledge files.** When Snotra wants to change
  `.agents/workspace.json` it asks in every mode (#1319); the sandbox keeps it
  unwritable for commands.
- **Global blocks hold in every workspace.** Deny wins.
- **Off here is a block, not a hiding place.** A tool that is off in a
  workspace is refused when it runs, not only left out of the list the model
  sees. Permissions are evaluated immediately before execution.
  **The model may ask, only the user lifts the block** (#1684, decided on
  2026-12-23). Where the work needs a tool, a skill or an MCP server that is
  off here and on everywhere else, the conversation with the user may ask for
  it, and the chat shows a card: *Switch on here* or *Continue without*. The
  click changes the workspace, for all of its chats, the way the workspace
  page does. A sub-agent, a workspace agent (#1586) and a phone cannot lift
  it; neither can a mode, a stored rule or a text in the folder. What is off
  everywhere is no question for this card. The rules in detail, each with its
  test, are in [`security-concept.md`](../security/security-concept.md),
  *a card that lifts a block of the workspace*.
- **A workspace can let an MCP server only read** (#1685, decided on 2026-12-23).
  One control per server, *Off*, *Read only*, *As everywhere*, instead of one
  switch per tool. In a workspace it only goes down. What is stored is the choice
  per server, so a tool added later is covered; Snotra's own rule on the tool's
  name decides what reads, and what it does not recognise is off. Every call that
  is left still asks as before. The user can correct a single tool on the
  workspace page; the model cannot ask for one. See *an MCP server that only reads
  in a workspace* in [`security-concept.md`](../security/security-concept.md).
- **A workspace switch separates cleanly.** Pending approvals expire; an
  approval from workspace A never authorises a call in workspace B. Running
  calls get a cancellation request where supported, stay bound to their
  workspace and session, and never deliver a result into the new workspace.
  MCP servers not available in the new workspace are disconnected. Each case
  gets a test: switching during approval, while queued, while running.
- **A copied id carries nothing.** Grants move to a new path only after the
  user confirms.

## 10. Names

| English (source) | German | Meaning |
| ---------------- | ------ | ------- |
| workspace | Arbeitsraum, short Raum | a folder with its setup |
| folder | Ordner | the thing on disk |
| *Global* | *Global* | what the user has for all workspaces |
| kit | Ausstattung | everything a workspace has, and where it is seen and set up |
| setup list | Einrichtungsliste | `.agents/workspace.json` |
| *Always in this workspace* | *Immer in diesem Raum* | the approval card's lasting grant |

English stays *workspace* everywhere. In German *Workspace* and
*Arbeitsbereich* disappear from the UI and the manual
([#1580](https://github.com/kkrafft1999/snotra/issues/1580)).

## What this concept leaves out

- **The workspace agent.** A workspace offering an agent, through which alone
  it can be changed from outside, builds on this concept and is a concept of
  its own: [`workspace-agent-concept.md`](./workspace-agent-concept.md),
  [#1586](https://github.com/kkrafft1999/snotra/issues/1586).
- **Several people in one workspace at the same time** —
  [#1357](https://github.com/kkrafft1999/snotra/issues/1357).
- **The phone** shows the open workspace's name today; whether it shows or
  changes any of the setup is left to the remote epic (#1081).

## Follow-up issues

Built in this order — visibility first, each step releasable on its own:

| Step | Issue | What |
| ---- | ----- | ---- |
| 1 | [#1579](https://github.com/kkrafft1999/snotra/issues/1579) | Workspace page, read-only; workspace pill (removed again in [#1670](https://github.com/kkrafft1999/snotra/issues/1670)); readiness in the switcher |
| 1 | [#1580](https://github.com/kkrafft1999/snotra/issues/1580) | German name *Arbeitsraum* in UI and manual |
| 2 | [#1581](https://github.com/kkrafft1999/snotra/issues/1581) | Tools, MCP servers and skills per workspace; switch invariants |
| 2 | [#1582](https://github.com/kkrafft1999/snotra/issues/1582) | Interpreter, default model, knowledge switches, other workspaces' chats per workspace |
| 3 | [#1583](https://github.com/kkrafft1999/snotra/issues/1583) | Set up on the workspace page; Settings shrink; overview |
| 4 | [#1584](https://github.com/kkrafft1999/snotra/issues/1584) | Setup list `.agents/workspace.json` and acceptance dialog |
| 5 | [#1585](https://github.com/kkrafft1999/snotra/issues/1585) | Welcome and *Set up like …* (both removed again in [#1677](https://github.com/kkrafft1999/snotra/issues/1677)), moved folders |
| — | [#1586](https://github.com/kkrafft1999/snotra/issues/1586) | Concept: the workspace agent |

Related and already open: [#1560](https://github.com/kkrafft1999/snotra/issues/1560)
(environment variables per workspace) follows the precedence in section 2;
[#928](https://github.com/kkrafft1999/snotra/issues/928) (trust for workspace
hooks) uses the same rule that a folder asks and the user grants.
