---
title: Find your way around the settings
description: The sections of the settings, what takes effect at once and what on Apply, what the section General holds, and where the settings of earlier versions are now.
sidebar:
  order: 1
---

The settings are about the app itself: the models and keys it works with, how it looks, speaks and reports back. They open over the window and leave your chat where it is.

[since 1.43] What Snotra knows and may do is not here but in the [kit](../../workspace/workspace-page/) above the file tree: for one workspace under *This workspace*, for every one under *Global*.

## Open the settings

*Snotra Agent › Settings…* on macOS, *View › Settings…* on Windows and Linux, or `Cmd+,` / `Ctrl+,`. [since 1.25] Or click the gear at the foot of the workspace bar on the left, by the [feedback](../../troubleshooting/send-feedback/) button; without the bar it stands at the foot of the sidebar.

## The sections

| Section | What it holds |
| --- | --- |
| *General* | The look, the language and how Snotra reports back — see [below](#the-section-general). |
| *Models* | The [models](../models/) Snotra offers in the chat, each with its key, the model for [delegated tasks](../../chatting/delegate-tasks/#choose-the-model-for-tasks), your own [prices](../../chatting/chat-cost/#prices-of-your-own) and the [image model](../built-in-tools/#image-generation). |
| *Keys* | [since 1.43] The keys for services Snotra uses besides the models: those for the [web search](../built-in-tools/#web-search). |

[since 1.19] The `?` next to the name of the section at the top opens this manual at the page about it — in the window described in [The manual inside Snotra](../../#the-manual-inside-snotra). The lists of the kit have one as well.

## When a change takes effect

- In *General*, switches, the appearance and the language take effect at once, everything else with *Apply*.
- In *Models*, a price of your own takes effect as soon as you save it. Everything else takes effect when you click *Apply*; *Close* without *Apply* leaves it as it was.
- In *Keys*, a key takes effect as soon as you click *Save key*. One you typed and did not save is kept with *Apply*.

## The section General

![Settings › General: the field Name for comments, the switches "Send environment information" and "Have a sentence written after each answer", the choice between Light, Dark and System, and the interface language.](screenshots/settings-general.webp)

- ***Name for comments*** — [since 1.32] the name every comment you add to a PDF or a Markdown file is signed with, next to the date. Empty by default: then Snotra uses the full name of your user account, which the field shows in grey. See [Comment on a Markdown file](../../workspace/comment-on-markdown/).
- ***Send environment information*** — tells the model the full path of the open folder (which contains your user name), whether it is a Git repository, your platform, the shell and today's date. Without it the model guesses the platform for commands and dates "last week" by when it was trained. On by default.
- ***Have a sentence written after each answer*** — [since 1.43] the model that answered writes one sentence about it for the [list of workspaces](../../workspace/switch-workspace/#the-sentence-about-where-you-stopped). It gets your last question and the answer, a long one only with its beginning and end; the request counts towards the chat's cost. Switched off, nothing extra is sent and the list shows your last question. On by default.
- ***Appearance*** — *Light*, *Dark*, or [since 1.26] *System*, which follows the light or dark setting of macOS, Windows or Linux and switches with it while Snotra is open. *Light* is the default. This choice stays on this computer.
- ***Interface language*** — English or German, switching at once. It covers the window and the menu bar; what goes to the model stays English.
- ***Notify me when Snotra waits for my approval*** — [since 1.18] a system notification when an approval card waits while Snotra is in the background or the card is in another chat. It names the chat and what waits; a click brings Snotra up with that chat. On by default.
- ***Check for updates at start-up*** — [since 1.24] asks GitHub for a newer version a few seconds after every start and opens the update dialog if there is one. Switched off, Snotra only looks when you ask; see [Update Snotra Agent](../../updating/update-snotra/). On by default.
- ***Skill suggestions in the chat*** — how Snotra finds the skill it suggests when you type `/`; see [Let Snotra suggest a skill](../skills/#let-snotra-suggest-a-skill).
- ***Max. tool rounds*** — how often the model may call tools in a row before the chat stops. A guard against endless loops; 14 by default, at most 500.

## Where the old settings went

[since 1.43] Until 1.42 the settings also held what applies in the workspaces. It moved into the [kit](../../workspace/workspace-page/):

| Until 1.42 in the settings | Now |
| --- | --- |
| *All workspaces › Overview* | Every workspace has its switches in its own kit. The [list of workspaces](../../workspace/switch-workspace/) shows what is different in each. |
| *All workspaces › Autonomy* | *Kit › Autonomy & safety*; the switch of a tool is in its kind, such as *Kit › Web*. The protected files are under *Kit › Global › Files*. |
| *All workspaces › Security* | The sandbox under *Kit › Autonomy & safety*; folders, programs, hosts and variables under *Files* and *Commands*, for this workspace and under *Global*. |
| *All workspaces › Knowledge* | *Kit › Memory*, *Rules* (with `AGENTS.md`) and *Skills*, for this workspace and under *Global*. |
| *Setup* | MCP servers under *Kit › Global › MCP servers*, the Python interpreter under *Kit › Global › Commands*. The keys for the web search are in the settings under *Keys*, the image model under *Models*. |
| *General › System prompt* | The global `AGENTS.md`, under *Kit › Global › Rules*. See [What happened to the system prompt](../project-instructions/#what-happened-to-the-system-prompt). |

**What was on stays on.** Every workspace you had opened keeps exactly what was on there before. What was off for all of them is now off in each. A global skill you had switched off stands under *Kit › Global › Skills*, in the part *Not used*.

The setting that let new workspaces start without the sandbox is gone: in a new workspace the sandbox is always on.

## Where settings are kept

In your profile folder, outside the app and outside your projects: `~/Library/Application Support/Snotra AI` on macOS, `%APPDATA%\Snotra AI` on Windows, `~/.config/Snotra AI` on Linux. Keys are stored there encrypted. You do not need to touch the files; everything is set in the app.

## If it doesn't work

- **A setting is not where it used to be.** See [Where the old settings went](#where-the-old-settings-went).
- **A change has no effect.** What is neither a switch nor the look, the language or a search key needs *Apply*.
- ***Settings could not be loaded.*** Close the settings and open them again. If it stays, the message names the file that could not be read.
- **No notification appears.** Check the switch above, and the system's own notification settings for Snotra Agent (on macOS *System Settings › Notifications*). The chat's row in the history says *Needs your approval* either way.
- ***System* stays light (or dark).** Snotra follows what the system reports as its preference: *System Settings › Appearance* on macOS, *Settings › Personalisation › Colours › Choose your mode* on Windows, the desktop's light or dark style on Linux (in GNOME *Settings › Appearance*). A Linux desktop that does not pass the style on to applications leaves Snotra light; pick *Light* or *Dark* there.
