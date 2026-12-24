---
title: Find your way around the settings
description: The sections of the settings, the overview of all workspaces, what takes effect at once and what on Apply, and what the section General holds.
sidebar:
  order: 1
---

Everything you set up for Snotra as a whole is in one place: the settings. They open over the window and leave your chat where it is. What one workspace has of its own — its default mode, its sandbox, the tools, programs, hosts and rules only it has — is set on its [workspace page](../../workspace/workspace-page/).

## Open the settings

*Snotra Agent › Settings…* on macOS, *View › Settings…* on Windows and Linux, or `Cmd+,` / `Ctrl+,`. [since 1.25] Or click the gear at the bottom of the sidebar, next to the [feedback](../../troubleshooting/send-feedback/) button. The menu and the shortcut stay when you hide the sidebar.

## The sections

| Section | What it holds |
| --- | --- |
| *Models* | The models Snotra offers in the chat, with their access. See [Manage your models](../models/). |
| *All workspaces › Overview* | [since 1.42] Every workspace next to the base kit: which skills, tools and MCP servers apply where. See [See every workspace at a glance](#see-every-workspace-at-a-glance). |
| *All workspaces › Autonomy* | How freely Snotra acts, and with which tools, in every workspace. See [See and change what Snotra may do](../../safety/tools-and-security/). |
| *All workspaces › Security* | [since 1.26] The sandbox of every workspace: what is open in all of them, and the default for new ones. See [Run commands in the sandbox](../../safety/sandbox/#set-up-the-sandbox). |
| *All workspaces › Knowledge* | [since 1.30] What Snotra reads in every chat: *Facts* (the memory), *Rules*, *Procedures* (the skills), *AGENTS.md*, and *Last changes* — Snotra's and the ones made from a hint — with their undo. See [Use skills](../skills/), [Give Snotra rules](../rules/#see-and-switch-off-rules), [Let Snotra remember](../memory/) and [Give a project its instructions](../project-instructions/). |
| *Setup* | The keys and connections every workspace uses: the Python interpreter, the web search key, the image model and the MCP servers. See [Set up the built-in tools](../built-in-tools/) and [Connect an MCP server](../mcp-servers/). |
| *General* | Instructions for every chat, the look, the language — see below. |

[since 1.42] *Overview*, *Autonomy*, *Security* and *Knowledge* sit together under the heading *All workspaces*: what they hold is the **base kit**, what every workspace starts with. A workspace can add to it or leave something out on its own page; the overview shows where it does. *Setup* stands on its own. Until 1.41 *Autonomy*, *Security* and *Setup* sat under a heading *Tools*, and *Autonomy* and *Security* also held the open workspace's own default mode, sandbox and rules.

[since 1.19] The `?` next to the name of the section at the top, and next to many headings inside a section, opens this manual at the page and section about it — in the window described in [The manual inside Snotra](../../#the-manual-inside-snotra).

## See every workspace at a glance

[since 1.42] *Settings › All workspaces › Overview* puts every workspace you have opened next to the base kit, so you see in one table where a skill, a tool or an MCP server applies — and switch it there.

![Settings › All workspaces › Overview: a table whose rows are grouped by kind, each with its symbol — skills under Procedures, Read & search, Write and Other tools under Files, Run Python under Commands; the grey column Base kit and the workspaces garden-planner and invoice-tool as columns, with cells such as on, only here and off here.](screenshots/settings-workspaces-overview.webp)

### What you need

At least one folder opened in Snotra. Every folder you have opened is a column, also those that are not open right now.

### Steps

1. Open *Settings › All workspaces › Overview*.
2. Read across a row: the grey column *Base kit* says whether the item is on in every workspace; each workspace column says what applies there.
3. Click a cell to switch it. In a workspace column it adds the item there or leaves it out there; in the grey column it switches the base kit, and every workspace that has not set it otherwise follows.
4. To set up a workspace in full, click its name at the top of its column: the settings close and its [workspace page](../../workspace/workspace-page/) opens.

### What happens

A cell says what applies, in words:

| Cell | Means |
| --- | --- |
| *on* | On, as in the base kit. |
| *only here* | Off in the base kit, added for this workspace. |
| *off here* | On in the base kit, left out in this workspace. |
| *reads only* | [since 1.43] An MCP server that keeps only its reading tools in this workspace. A click leaves it out; one more brings it back the same way. The [workspace page](../../workspace/workspace-page/#let-an-mcp-server-only-read-here) changes it. |
| *off* | Off, as in the base kit. |
| *2 of 3* | A tool group in which only some tools are on. A click switches all of them on. |

[since 1.43] The rows are grouped by the kinds of the [workspace page](../../workspace/workspace-page/#what-the-view-shows), in its order: your own skills and the built-in ones under *Procedures*, the tools that work on files under *Files*, commands, Python and every host kept open for them under *Commands*, then *Web*, your *MCP servers*, *Images* and *Earlier chats*. A folder's own skills from its `.agents/skills` folder belong to it alone and are not listed.

A change takes effect at once, like on the workspace page. What loosens a protection — switching on *Run* commands, keeping a host open — is confirmed in a system dialog first; if you cancel it, the cell stays as it was.

A host kept open for every workspace is open in all of them: its cells in the workspace columns say *on* and cannot be switched off for one workspace. Close it in the grey column, or keep it open only where it is needed.

The keyboard moves through the table like through a spreadsheet: `Tab` reaches it, the arrow keys go from cell to cell, `Home` and `End` to the start and end of a row, `Space` or `Enter` switch the cell.

### If it doesn't work

- **A workspace's column says *folder gone*.** The folder was moved or deleted; its settings are still stored and its cells cannot be switched. Click *Remove settings* under its name if you no longer need them, or [bring them along](../../workspace/moved-folder/) to its new place.
- **A cell does not change.** The system dialog was cancelled, or Snotra refused the change; the line above the table says why.
- **A tool is missing from its group.** A tool that is not set up yet — the web search without a key, say — is set up under *Settings › Setup* first.

## When a change takes effect

The line at the bottom of each section says it, because it differs:

- *Models* and the ticks under *All workspaces › Knowledge › Procedures* take effect when you click *Apply*. *Close* without *Apply* leaves them as they were.
- *All workspaces › Overview*, *Autonomy*, *Security* and the rest of *Knowledge* take effect at once.
- In *Setup*, a key is saved with its own button and an MCP server at once; the interpreter and the image model wait for *Apply*.
- In *General*, switches, the appearance and the language take effect at once; the text fields wait for *Apply*.

## The section General

![Settings › General: a text field for the system prompt, the switch "Send environment information", and the choice between Light, Dark and System.](screenshots/settings-general.webp)

- ***System prompt*** — your own instructions for every conversation: a role, a tone, fixed rules. Sent to the model unchanged. Empty by default; Snotra sets none of its own here.
- ***Name for comments*** — [since 1.32] the name every comment you add to a PDF or a Markdown file is signed with, next to the date. Empty by default: then Snotra uses the full name of your user account, which the field shows in grey. See [Comment on a Markdown file](../../workspace/comment-on-markdown/).
- ***Send environment information*** — tells the model the full path of the open folder (which contains your user name), whether it is a Git repository, your platform, the shell and today's date. Without it the model guesses the platform for commands and dates "last week" by when it was trained. On by default.
- ***Have a sentence written after each answer*** — [since 1.43] the model that answered writes one sentence about it for the [list of workspaces](../../workspace/switch-workspace/#the-sentence-about-where-you-stopped). It gets your last question and the answer, a long one only with its beginning and end; the request counts towards the chat's cost. Switched off, nothing extra is sent and the list shows your last question. On by default.
- ***Appearance*** — *Light*, *Dark*, or [since 1.26] *System*, which follows the light or dark setting of macOS, Windows or Linux and switches with it while Snotra is open. *Light* is the default. This choice stays on this computer.
- ***Interface language*** — English or German, switching at once. It covers the window and the menu bar; what goes to the model stays English.
- ***Notify me when Snotra waits for my approval*** — [since 1.18] a system notification when an approval card waits while Snotra is in the background or the card is in another chat. It names the chat and what waits; a click brings Snotra up with that chat. On by default.
- ***Check for updates at start-up*** — [since 1.24] asks GitHub for a newer version a few seconds after every start and opens the update dialog if there is one. Switched off, Snotra only looks when you ask; see [Update Snotra Agent](../../updating/update-snotra/). On by default.
- ***Max. tool rounds*** — how often the model may call tools in a row before the chat stops. A guard against endless loops; 14 by default, at most 500.

## Where settings are kept

In your profile folder, outside the app and outside your projects: `~/Library/Application Support/Snotra AI` on macOS, `%APPDATA%\Snotra AI` on Windows, `~/.config/Snotra AI` on Linux. Keys are stored there encrypted. You do not need to touch the files; everything is set in the app.

## If it doesn't work

- **A change has no effect.** In *Models*, *All workspaces › Knowledge › Procedures* and the text fields of *General*, click *Apply*.
- ***Settings could not be loaded.*** Close the settings and open them again. If it stays, the message names the file that could not be read.
- **No notification appears.** Check the switch above, and the system's own notification settings for Snotra Agent (on macOS *System Settings › Notifications*). The chat's row in the history says *Needs your approval* either way.
- ***System* stays light (or dark).** Snotra follows what the system reports as its preference: *System Settings › Appearance* on macOS, *Settings › Personalisation › Colours › Choose your mode* on Windows, the desktop's light or dark style on Linux (in GNOME *Settings › Appearance*). A Linux desktop that does not pass the style on to applications leaves Snotra light; pick *Light* or *Dark* there.
