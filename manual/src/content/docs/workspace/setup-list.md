---
title: Set up a workspace from its setup list
description: A folder can bring a setup list that says what it needs — tools, MCP servers, hosts, programs, folders outside it. Snotra puts it to you when the folder is opened; you grant what you want, and nothing else happens.
sidebar:
  order: 12
---

[since 1.42] A folder can say what it needs to work with Snotra: in the file `.agents/workspace.json`, its *setup list*. It travels with the folder — through Git, a shared drive or a download — so a colleague who opens the folder after you sees what you set up. The list only asks. Nothing in it is granted until you tick it.

![The dialog Set up garden-planner? over the window, under the line Setup list with the name of its file and the quote Sowing calendar with the local weather. To grant · 3: Connection to api.open-meteo.com and Program curl with api.open-meteo.com, both ticked, each with the list's reason in quotes and what the grant allows; Read ../garden-photos, not ticked, Outside this folder, so not ticked. Needs you · 1: MCP server Weather station, Not set up on this computer, with the button Set up…. Not taken over · 1: Sandbox off, No list may ask for this. Only you can switch it off. Below the line 1 more is already there; at the bottom the note What you don't grant, Snotra asks about in the chat, and the buttons Later and Grant 2.](screenshots/setup-list.webp)

## What you need

A folder with `.agents/workspace.json` in it. A folder without one opens as before.

## Steps

1. Open the folder. When its setup list asks for something you have not answered yet, Snotra shows it in a dialog over the window.
2. Read the list from the top:
   - ***To grant*** — what a tick gives: a connection for commands and Python, a program with the hosts it may reach, a folder outside this one to read or to write, a tool, an MCP server or a skill switched on for this workspace, a default mode. Each row shows the list's reason in quotes and what the grant allows. Folders outside the open one are never ticked for you.
   - ***Needs you*** — what no tick can give: a program that is not installed on this computer, an MCP server that is not set up here, a tool that needs a key. *Set up…* opens the place where you do that and closes the dialog.
   - ***Not taken over*** — what no list may ask for. It is shown so that nothing is dropped without a word.
   - ***… more are already there*** — what the workspace has already. Click the line to see it.
3. Tick what you want this workspace to have, and untick what you don't.
4. Click ***Grant***. The system dialog names every host, program and folder once more; confirm it there. When nothing is ticked, the button says *Done*: the list counts as answered, and nothing is granted.

*Later* — or `Esc` — closes the dialog without an answer. The list asks again the next time Snotra starts.

## What happens

- What you granted applies to this workspace only, from now on, in every chat and mode. Every other workspace keeps asking.
- What you left unticked is not asked about again by the list. A card in the chat asks when a command needs it — as for any folder without a list.
- When the list changes — after a `git pull`, say — the dialog comes back with only what is new: an entry that was added, or one that wants more than before, such as another host for a program. Less than before asks nothing.
- The [workspace's kit](../workspace-page/) says where the workspace was set up from and when, and how many requests you did not grant. *Show list…* opens the dialog with every open request again, so you can still grant one. After a change it says *Review…* instead.
- You remove a grant in the workspace's kit, like any other: hosts and programs under *Commands*, folders under *Files*.

## Add a grant to the list

What you allow on a card can go into the list as well, so that the next person who opens the folder is asked about it too.

![The lower part of an approval card before reading a file in garden-photos, the folder next to the project. Under Allow for, the folder garden-photos is picked, and under How long, Always for this workspace. Below it the box Also add to the setup list is ticked, with the words whoever opens this folder is asked whether to grant it too.](screenshots/setup-list-tick.webp)

1. On a card about a connection, a program that reaches a host, or a folder outside this one, pick *Always for this workspace* or *For this workspace*.
2. Tick *Also add to the setup list*. It starts unticked: allowing something for yourself and asking everyone else are two decisions.
3. Allow, and confirm the system dialog.

Snotra adds the grant to `.agents/workspace.json` — and creates the file, with an `id`, when there is none — and leaves everything else in it as it was. The card then says *Added to the setup list of this folder*. You are not asked about your own entry when the folder opens again. Commit the file, and the others get it with their next `git pull`.

A list holds hosts, a program by its name with the hosts it may reach, and folders: next to the workspace relative to it (`../garden-photos`), elsewhere in your home folder from there (`~/Documents/…`). A program's folders or a helper script stay on this computer, and a single file cannot go into the list: with the file picked above, the box waits until you pick its folder. When the list cannot take the grant — the file is not a valid list, or it is full — the card says *Not added to the setup list*; the grant itself stands.

## What a list may never ask for

Some things stay yours to decide, whatever a list says. They show under *Not taken over*:

- switching the [sandbox](../../safety/sandbox/) off,
- *Auto* as the default mode,
- environment variables and credentials,
- how an MCP server starts — its command, arguments, keys,
- a program's folders, path, script or certificate check,
- a folder no grant may open, such as `~/.ssh`.

Snotra never runs anything to read a list, and a chat cannot rewrite one behind your back: a change to `.agents/workspace.json` always asks first, in *Auto* too — see [Approve a request](../../safety/approve-a-request/#a-file-snotra-reads-in-every-chat).

## The file

`.agents/workspace.json` is plain JSON. Every key is optional except `version`:

```json
{
  "version": 1,
  "id": "ws_5b2e9d41c7a03f68",
  "name": "garden-planner",
  "purpose": "Sowing calendar with the local weather",
  "needs": {
    "tools": ["shell_execute"],
    "mcpServers": [{ "name": "Weather station", "reason": "Readings from the greenhouse" }],
    "skills": ["sowing-advice"],
    "hosts": [{ "host": "api.open-meteo.com", "reason": "Frost warnings for the calendar" }],
    "programs": [{ "program": "curl", "hosts": ["api.open-meteo.com"], "reason": "Fetch the forecast" }],
    "folders": [{ "path": "../garden-photos", "access": "read", "reason": "Photos of the beds" }],
    "defaultMode": "smart"
  }
}
```

| Key | What it holds |
| --- | --- |
| `id` | `ws_` and hex digits. Snotra recognises a moved workspace by it |
| `name`, `purpose` | Shown at the top of the dialog |
| `needs.tools` | Names of built-in tools |
| `needs.mcpServers` | MCP servers by the name they have under *Kit › Global › MCP servers* |
| `needs.skills` | Skill names |
| `needs.hosts` | Hosts commands and Python may reach, as on a connection card: `api.example.com`, `*.example.com`, with or without a port |
| `needs.programs` | A program by its name — found on each computer, never a path — and the hosts it may reach |
| `needs.folders` | A folder relative to this one (`../shared`) or in your home folder (`~/Templates`), never an absolute path; `access` is `read` or `write` |
| `needs.defaultMode` | `ask-all` or `smart` |

A `reason` is optional everywhere; it is what the dialog quotes.

## If it doesn't work

- **The dialog says *This setup list can't be used*.** The file is not valid JSON, a value has the wrong type, or a list is too long. The dialog names the field. Nothing of the list is taken over until it is corrected.
- ***Not added to the setup list*.** The file cannot be read as a list — the dialog says which field, open it from the workspace's kit — or the grant is something no list can name, such as a single file. Your grant applies all the same.
- **The dialog does not come back.** You answered this version of the list. Open it from the workspace's kit with *Show list…*.
- ***Nothing granted: … encrypted storage*.** Grants are stored signed, and this system offers no encrypted storage for the key — a Linux desktop without a keyring, say. See [Files and folders](../../reference/files-and-folders/).
- ***The setup list changed while you looked at it*.** The file changed between opening the dialog and *Grant* — a `git pull` in between. The dialog shows what it asks now; grant again.
