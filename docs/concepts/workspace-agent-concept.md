# The workspace agent

Concept from 2026-12-21, tracked in
[#1586](https://github.com/kkrafft1999/snotra/issues/1586). **Status: decided
2026-12-22.** Each decision below keeps its options and the assessment of what
they cost, what they buy and how well they fit; the owner took the
recommended option in all seven. Nothing is built here: the work is cut into
the follow-up issues at the end.

The workspace concept ([`workspace-concept.md`](./workspace-concept.md),
#1250) makes a folder a room: its data, the tools and skills that work on it,
its connections, and how freely Snotra acts there. It left one idea out on
purpose, and this concept takes it up: the room's **door**. A workspace offers
an agent, and from outside — another workspace, the phone, later a local
program — the workspace is changed **only through that agent**, which works
with exactly the workspace's own setup and rules. The side that asks gets an
answer, not the run's insides; the workspace keeps the record of what was done
to it.

![The decisions on one page: workspace A, the phone or later a local
program ask workspace B through B's door list; B answers with a chat of its
own, run with B's setup; direct writes into a closed workspace are refused;
the request is seen and stopped at both ends](./workspace-agent.svg)

The examples use two workspaces: **A**, *customer-portal*, where the user
works, and **B**, *styleguide*, which A wants to change.

## Starting point (checked 2026-12-21, `main` at `18624d84`)

Most of the pieces exist. What is missing is a way to start one of them from
outside, and a rule for who may.

| What | Today | Where |
| ---- | ----- | ----- |
| A run uses its workspace's setup | The engine resolves tools, MCP servers, skills, knowledge switches, rules and memory by the run's folder (`workspaceRoot`), not by the folder on screen (#1581, #1582) | `application/chat/chat-engine.js` |
| A run outlives a switch | A run and a background task stay bound to the folder they started in; main keeps that folder's MCP servers connected while the window shows another one (#320, #1581) | `runningWorkspaceRoots()` in the engine |
| Sub-agents | `delegate_task` runs a second loop with a history of its own in the **same** folder, with the same tools and mode. Only its closing text and the files it changed go back (#264, #1525); it can run in the background (#1475), three at a time (#1476), on the model set for tasks (#1477). Its cards wait on its card in the chat. A sub-agent cannot delegate again | `shared/contracts/delegated-task.js` |
| A chat driven from outside | The phone writes into the chats of the workspaces released to it (#1194, #1195). Its questions carry an origin (`{ kind: 'relay', client }`, #1197). Its cards go to every connection that follows the chat, the first answer wins, and the phone answers only *allow once* or *deny* ([`remote-interface.md`](../remote/remote-interface.md) §7.4). `message.send` refuses a chat whose workspace is not the one open at the desktop: the window has to switch first (`workspace.activate`) | `application/remote/remote-dispatcher.js`, `main/remote/window-workspace-switch.js` |
| Local programs | Designed in `remote-interface.md` (local transport, open decisions O1–O6), not built | — |
| Folders outside a workspace | A workspace may read or write folders outside it: on a card, for a session (#792); lasting, for one workspace or all (#1461, #1519); or asked for by its setup list (`needs.folders`, #1584). Nothing checks whether such a folder is another workspace | `tool-policy.json`, `main/services/outside-access.js` |
| Nested folders | A workspace's folder may contain another workspace's folder. Its file tools and its sandbox treat the inner one as part of their own | — |
| Other workspaces' chats | `read_chats` reads the chats of every folder (#1569); since #1582 it is a *Connection*, off in the base kit | `application/tools/read-chats-tool.js` |
| A workspace's identity | The setup list carries `id`, `name` and `purpose` (#1584); the id finds a moved workspace again (#1585) | `.agents/workspace.json` |

**The observation the concept rests on:** a chat in B already *is* B's agent.
It runs with B's effective setup, B's knowledge and B's grants. What is missing
is

1. a way to start such a run from somewhere else, without switching the window;
2. a rule for who may do that;
3. a reason for the other ways in — outside folders, a parent folder's tools —
   to stay shut;
4. a way to see and stop it.

## Decisions

| # | Question | Decision | Status |
| - | -------- | -------------- | ------ |
| 1 | What the workspace agent is | A **chat in the workspace per request**, started from outside | decided 2026-12-22: (b) |
| 2 | Who may ask a workspace | A **door list** per workspace; the first request of a new caller asks | decided 2026-12-22: (c) |
| 3 | What a request carries, and what comes back | **Text in; status, closing text and changed files out** — the steps only for the user | decided 2026-12-22: (b) |
| 4 | Which mode the agent runs in | **The stricter** of the caller's mode and the workspace's default | decided 2026-12-22: (b) |
| 5 | Where its approval cards reach the user | **Where the request came from and in the workspace's chat**; first answer wins; lasting grants only in the workspace | decided 2026-12-22: (c) |
| 6 | What "only through the agent" does to direct access | **Opt-in per workspace:** a *closed* workspace takes changes from outside only through its agent; reads stay | decided 2026-12-22: (c) |
| 7 | How the user sees and stops it | **At both ends and in the switcher**, three ways to stop | decided 2026-12-22: (c) |

## 1. What the workspace agent is

| Option | Costs | Buys | Fit |
| ------ | ----- | ---- | --- |
| **(a) A sub-agent definition per workspace.** A delegated task (#264) whose second loop runs in B's folder with B's setup; its history lives on the card in A | Least: card, steps, stop, background, slots and cost exist; the engine already resolves the setup by folder | The broad output stays out of A's context, as with any task | Low to medium: B keeps no record of what was done to it, a follow-up cannot continue the run, and the phone and local programs would need a mechanism of their own |
| **(b) A chat in B per request.** Each request opens a new chat in B, marked with its origin and run by the conversation service in B's folder; the caller gets the answer and may continue the same chat | Medium: the conversation service has to start a turn in a workspace that is not on screen — exactly what the phone's path refuses today. The card in A links to a chat in B | B's history holds every request and who sent it; one caller's text never meets another's; a follow-up continues the chat | High: one mechanism for every caller, on the runs per chat of #981 and the origin of #1197 — the phone's chats already work this way, only bound to the open workspace |
| **(c) One standing session per workspace.** A long-lived "inbox" chat in B that takes every request in turn | Medium to high: a queue, and a context that grows until it needs compacting | Context carries from one request to the next | Low: what caller A put into the context is still there when caller C asks — an injection outlives its request; requests wait for each other |
| **(d) An endpoint first.** B's agent as a method of the local protocol, or as an MCP server other tools call | High: the local transport is not built, and its open decisions O1–O3 come first | One door for every kind of caller, tools outside Snotra included | Low as the answer to this question: an endpoint is a way in, not an agent — (a), (b) or (c) still has to run behind it |

**Decided 2026-12-22: (b).** Running a chat is what a workspace already knows how to
do; the concept only adds a way to start one from outside. B keeps the record,
nothing is shared between callers, and the phone's chats are the same
mechanism. An endpoint (d) becomes a door onto the same service once the local
transport is built.

What (b) brings with it:

- **The run is in B's folder, in the background.** It does not switch the
  window. What it needs — B's MCP servers, B's sandbox profile — is resolved by
  its folder, as for a background task today (#1581), and a switch at the
  desktop does not end it (#320).
- **Exactly B's setup.** The run gets B's effective setup (base kit plus B's
  items minus what B leaves out), B's knowledge, B's grants and B's default
  model (#1582). There is no second, narrower setup "for requests from
  outside"; only the mode is capped (decision 4).
- **The run is told who asks.** Its system prompt says that the request comes
  from workspace *customer-portal* (or from the phone), not from the user at
  the desktop. B's `AGENTS.md` can say how B treats requests from outside.
- **The setup list describes the agent.** Its `name` and `purpose` (#1584)
  are what a caller sees when it picks whom to ask.

## 2. Who may ask a workspace

In *Smart* a read runs without a card. Whoever may ask B can therefore have
B's agent read B and report back — more than `read_chats` gives, which is off
in the base kit. And the caller borrows B's grants: B's kept hosts, programs
and MCP servers work for a request from A, which has none of them. The door is
where both are decided.

| Option | Costs | Buys | Fit |
| ------ | ----- | ---- | --- |
| (a) **Open.** Every workspace may ask every workspace; B's own cards are the only gate | Least | Nothing to set up | Low: every workspace reads every other one through its agent and borrows its grants |
| (b) **Every request asks the user** | Little: one card per request | The user sees each request before it runs | Low to medium: tiring for a workspace that is asked daily — a style guide, a knowledge base — and the click becomes a habit |
| (c) **A door list per workspace.** *Who may ask* on B's page, under *Earlier chats*. The first request of a caller that is not on it asks: *Once* · *Always from customer-portal* · *Deny* | Medium: a list in the signed policy, a card, a row on the page | Asked once per caller, then it runs; the list shows at a glance who can reach in | High: the phone's access per workspace (#1195) is the same kind of entry, so the door list gathers what exists instead of adding a second notion |

**Decided 2026-12-22: (c).** The owner of what changes decides who may change it,
once per caller.

- **The user grants it, a folder never does.** Door entries live with the
  user's grants in the signed `tool-policy.json`, with the native receipt
  (#980), never in a setup list: a cloned repository must not open its own
  door, nor anyone else's.
- **The caller is identified, not named.** A workspace by its folder in the
  profile, the phone by its pairing, a local program by its connection —
  never by a name in the request.
- **What A's model sees.** The tool lists the workspaces whose door admits A,
  with name and purpose. Others are not named in A's prompt: a list of every
  folder would hand the name of every customer project to A's provider. The
  user can name another workspace in the chat; the first request then goes to
  the door.
- **Removing an entry** refuses new requests from that caller and stops its
  running ones (decision 7).

## 3. What a request carries, and what comes back

| Option | Costs | Buys | Fit |
| ------ | ----- | ---- | --- |
| (a) **Text in, closing text out** — exactly `delegate_task` | Least | Familiar | Low to medium: the caller cannot tell *done* from *stopped* or *waiting for you*, and does not learn which of B's files changed |
| (b) **Text in; status, closing text and changed files out; the steps only for the user** | Little more: status and changed files are on the task card already (#1525) | The caller's model knows how it ended and what changed; the user sees every step; B's insides do not reach A's context | High |
| (c) **Text and files from A in, a typed result out** — a result schema per workspace | High: attachments across a workspace boundary, schemas to write and check | Answers a program can check | Low for now: nothing asks for it yet, and a file from A is a new way for A's data into B |

**Decided 2026-12-22: (b).**

- **In:** the request text, self-contained because B sees nothing of A's chat,
  within `delegate_task`'s limit of 20,000 characters; for a follow-up, the id
  of the request chat to continue.
- **Out:** a `status` — `done`, `stopped`, `failed`, `refused` (by the door
  or a rule) or `no-answer` (a card nobody could answer); the closing text
  within 8,000 characters; and the files B changed, relative to B (#1525).
  Cost and model show on the card in A.
- **Both ways untrusted.** In B the request is a question with an origin, not
  the user's word. In A the answer is a tool result, checked for secrets and
  injections like a `search_chats` result.

## 4. Which mode the agent runs in

A chat in B starts in B's default mode (#413, #1337). A request from outside
is not the user at the desktop: its text may carry what A's model read in an
e-mail or on a web page.

| Option | Costs | Buys | Fit |
| ------ | ----- | ---- | --- |
| (a) **B's default mode** | Least | Pure encapsulation: B's rules are B's | Low: with B on *Auto*, every caller on the door list changes B without a card, and an injection in A goes straight through |
| (b) **The stricter of the caller's mode and B's default.** A request from the phone or a local program counts as B's default | Little: the stricter of two values | A request never runs looser than where it came from, nor looser than B. Both on *Auto* is *Auto* — the user chose it twice | High: the direction of the security concept, where a front end outside the window can never loosen anything |
| (c) **Never *Auto* from outside** — *Smart* at most | Least | Safest | Medium: a chain of workspaces the user runs on *Auto* asks at every write |

**Decided 2026-12-22: (b).** As in any chat, the user at the desktop can change the
request chat's mode in B.

## 5. Where its approval cards reach the user

| Option | Costs | Buys | Fit |
| ------ | ----- | ---- | --- |
| (a) **Only in B's request chat**; a system notification leads there | Least: the card stays where its run is | — | Low: the user is in A and has to leave it to answer; the phone cannot answer at all |
| (b) **Only where the request came from** — under the task card in A, on the phone | Medium | The user answers where they are | Medium: B's chat shows a run that waits, with no card to answer |
| (c) **Both, the first answer wins.** A card shown outside B offers *Allow once*, *For this request* and *Deny*; lasting grants (*Always in this workspace*) are given in B | Medium: the card goes to every place that follows the request chat — the rule of `remote-interface.md` §7.4, applied to a caller that is a workspace | The user answers where they are; B's chat stays complete; no lasting grant to B is given by mistake from A's screen | High: the same broker as for the phone; a delegated task already marks a card that waits on its card (`awaiting`) |

**Decided 2026-12-22: (c).**

- **The card names the workspace it acts in:** "*styleguide*, asked by
  *customer-portal*, wants to write `tokens.css`".
- **Nobody to answer** — the phone asked and the window is closed, say — ends
  the request with `no-answer`, as `remote-interface.md` §7.4 has it, and the
  caller is told.
- **No card for what is off in B.** The card that lifts a block of a workspace
  (#1684) is for the conversation its user follows; `LIFT_ASKED_BY` in
  `chat-engine.js` names the ways in that may ask, and a workspace agent is
  not among them.
- The system notification for a card that is not on screen (#792) covers a
  card of a request in the background.

## 6. What "only through the agent" does to direct access

Today a workspace reaches into another one in three ways: through an outside
folder it may read or write (#792, #1461, #1519, `needs.folders`), through its
own folder when that contains the other one (a parent such as `~/Projects`),
and through `read_chats`. Besides, a workspace with the sandbox off can write
anywhere with a command.

| Option | Costs | Buys | Fit |
| ------ | ----- | ---- | --- |
| (a) **Nothing changes**: the agent is one door next to the others | Least | No migration | Low: "only through the agent" holds nowhere |
| (b) **Every known workspace** takes writes from other workspaces only through its agent | High: write grants into other workspaces stop working on update; a parent workspace can no longer write into its subfolders that are workspaces | Encapsulation everywhere, with nothing to set | Low: breaks "nothing changes on update" (workspace concept §8) |
| (c) **Opt-in per workspace.** *Changes from outside: only through this workspace's agent* — B is *closed* — on B's page under *Settings*; reads stay as today | Medium: a setting that the file tools, the outside-folder cards and grants, and the sandbox profiles of the other workspaces honour | Encapsulation where the user wants it — a customer project, a knowledge base; nothing changes on update | High |
| (d) **Like (c), and reads too**: files and chats of a closed workspace are read only through its agent | Highest: every look-up becomes a model run; `read_chats` and read folders into it stop | The strongest wall | Low for now: a read changes nothing, and reads already need a grant or a card (`read_chats` is off in the base kit) |

**Decided 2026-12-22: (c).** What *closed* does:

- **File tools** of a run in another workspace refuse a write into B, with a
  hint the model can act on: "*styleguide* is closed — ask its agent".
- **Outside folders:** a card no longer offers writing into B; a lasting write
  grant into B stops applying and shows as *paused — styleguide is closed* on
  the other workspace's page; a setup list that asks to write into B shows the
  entry under *Not taken over*. Reading stays.
- **Sandbox:** every other workspace's sandbox profile denies writes under B's
  folder — including a parent workspace whose folder contains B.
- **Not covered, and said so:** a workspace with the sandbox off can still
  write into B with a command, and B's page names those workspaces. Changes
  made outside Snotra are not in scope.
- **The phone and local programs** reach B only through a chat in B anyway, so
  *closed* changes nothing for them.

## 7. How the user sees and stops it

| Option | Costs | Buys | Fit |
| ------ | ----- | ---- | --- |
| (a) **At the caller only**: the task card in A, the phone's view | Least: the card exists | — | Low: whoever looks at B cannot tell that someone works in it |
| (b) **At both ends**: the card in A, and B's request chats with their origin and a filter *From outside* in B's chat list | Medium | Each end shows its half | Medium: the desktop shows nothing of a request the phone started in a workspace that is not on screen |
| (c) **At both ends and in the switcher, with three ways to stop** | Medium, plus a mark in the switcher and an entry in the background-tasks bar | One glance shows which workspace works for which; the user stops it from wherever they are | High: the background-tasks bar (#1475) and the switcher's readiness marks (#1579) are there to extend |

**Decided 2026-12-22: (c).**

- **Where it shows:** the task card in A — live steps, status, cost, *Open in
  styleguide*; the request chat in B, its question marked *from
  customer-portal* like a question from the phone (#1197), with a filter
  *From outside* in B's chat list; the switcher marks B as *working for
  customer-portal*; the background-tasks bar lists the running requests. The
  workspace pill, first named here too, left the composer with #1670.
- **Three ways to stop:** *Stop* on the card in A; *Stop* in B's request chat;
  *Remove* on B's door list, which also stops every running request of that
  caller. Stopping A's turn stops the requests it waits for; a request in the
  background follows the rules of a background task (#1475).
- **What a stop keeps:** what B changed so far stays changed, and the answer
  names those files.

## Security

These rules hold for every request, whatever caller it comes from.

- **Only the user grants, and only at the desktop.** A door entry, a mode, a
  lasting grant in B: nothing a request carries changes B's setup, and a
  request from outside never loosens a protection (security concept §5,
  `remote-interface.md` §7.6).
- **No chain.** A run started from outside cannot ask a workspace itself, just
  as a sub-agent cannot delegate (#264). A workspace cannot ask itself.
- **Local stays local.** A request to a workspace whose default model runs
  locally is refused, with the reason, when the caller runs on a cloud model —
  B's answer would end up with A's provider. It is the boundary `search_chats`
  keeps: a local chat only for a local turn.
- **Global blocks hold.** A deny rule holds in a request's run as everywhere
  else.
- **Bound to its folder.** A request's run acts in B and answers only to the
  turn that asked; a switch at the desktop changes nothing for it, and it
  never delivers into the workspace on screen (workspace concept §9).
- **The tool is a tool.** `ask_workspace` can be *Off here* or off in the base
  kit like any other tool, and an off tool is refused when it runs.

## Names

| English (source) | German | Meaning |
| ---------------- | ------ | ------- |
| workspace agent | Raum-Agent | what answers a request in a workspace |
| request | Anfrage | what another workspace, the phone or a program asks of a workspace |
| *Who may ask* | *Wer fragen darf* | the door list on the workspace page |
| *closed* — *Changes from outside: only through this workspace's agent* | *geschlossen* — *Änderungen von außen: nur über den Raum-Agenten* | decision 6 |
| *from customer-portal* | *von customer-portal* | the origin mark on a request |
| `ask_workspace` | — | the tool, as the model sees it |

The exact wording and the look of card, door list and marks are decided in
their implementation issues, from mockups, as
[`ux-ui-standards.md`](../../.claude/rules/ux-ui-standards.md) asks.

## What this concept leaves out

- **Tools outside Snotra as callers** — an MCP server, or the methods of the
  local transport (`remote-interface.md`, O1–O5). They are doors onto the same
  service and follow once the local transport is built.
- **The phone's own chats in a workspace that is not on screen.** Once the
  core can run a chat there, the refusal of `message.send` could fall; that is
  for the remote epic ([#1081](https://github.com/kkrafft1999/snotra/issues/1081)).
- **A setup list that asks** for a door entry or for *closed*.
- **Files passed from A to B** — option (c) of decision 3.
- **Several people in one workspace** —
  [#1357](https://github.com/kkrafft1999/snotra/issues/1357).

## Follow-up issues

Filed on 2026-12-22. Step 1 is groundwork with nothing to see; steps 2 and 3
each build on the one before; step 4 needs only step 2, for the hint it gives.

| Step | Issue | What |
| ---- | ----- | ---- |
| 1 | [#1662](https://github.com/kkrafft1999/snotra/issues/1662) | Start a turn in a chat of a workspace that is not on screen: conversation service and engine, origin `workspace`, the run bound to its folder, the window left where it is |
| 2 | [#1663](https://github.com/kkrafft1999/snotra/issues/1663) | `ask_workspace`: the tool, the task card in A, status and changed files, the door list with its first-request card, the mode cap, cards at the caller, the local-model boundary |
| 3 | [#1664](https://github.com/kkrafft1999/snotra/issues/1664) | See and stop: origin mark and filter in B, marks in the switcher, the background-tasks bar, *Remove* stops |
| 4 | [#1665](https://github.com/kkrafft1999/snotra/issues/1665) | Closed workspaces: the setting, the file tools, outside folders and setup lists, the sandbox profiles of the other workspaces |
