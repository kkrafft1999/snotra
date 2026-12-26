---
title: Find where Snotra keeps its files
description: The profile folder with your settings and chats, and the files Snotra reads or writes in a project and in your home folder.
sidebar:
  order: 2
---

Snotra keeps what belongs to you in three places: a profile folder for settings and chats, the project folder you opened, and `~/.snotra/` in your home folder. This page lists what lies where, and what you may edit yourself.

## Where Snotra looks for things

| Place | What lives there |
| --- | --- |
| The profile folder | Your models and keys, your settings, your chats, your permissions. Belongs to you, not to a project. |
| `AGENTS.md` and `.agents/` in the open folder | Instructions, memory, rules, skills and skill data of this project. Travels with the folder — and can end up in a repository. |
| `~/.snotra/` in your home folder | Instructions, memory, rules and skills for **every** folder. |
| `~/.agents/` in your home folder | The older place for global instructions, rules and skills, shared with other tools. Still read. |

## The profile folder

| System | Path |
| --- | --- |
| macOS | `~/Library/Application Support/Snotra AI` |
| Windows | `%APPDATA%\Snotra AI` |
| Linux | `~/.config/Snotra AI` |

It still carries the name of the platform, Snotra AI, although the app is called Snotra Agent. Nothing was moved when the app was renamed: see [Install Snotra Agent](../../getting-started/install/).

| File | What it holds |
| --- | --- |
| `llm-config.json` | The models in the list and how to reach them. Keys are stored encrypted. |
| `ui-preferences.json` | Your settings and the layout: language, the switches of each workspace, the width of the columns, the zoom of Markdown files, the Python interpreter, the image model, [since 1.43] the signs of the workspaces. |
| `tool-policy.json` and `tool-policy.key` | The mode, your blocks and allowances, the default mode of a folder. Signed, so a changed file is noticed. |
| `mcp-servers.json` | The MCP servers. Secret environment variables and headers are encrypted. |
| `web-search-config.json` | The keys for the web search, encrypted. |
| `chat-history/` | [since 1.25] Your chats, encrypted: `index.json` with the list, [since 1.43] including your last question in each chat and the sentence about where you stopped, and the names of the tools, MCP servers, skills, programs, hosts and folders a chat used or had at hand without using them — for the offer to [tidy up a workspace](../../workspace/workspace-page/#see-what-is-different-here-and-tidy-up) —, and one file per chat. Up to 1.24 they were in one file, `chat-history.json`; the first start of 1.25 moves them over and removes the old file once the copy has been checked. |
| `chat-attachments/` | The images that belong to your chats, one folder per chat. |
| `folder-history.json` and `last-folder.json` | The folders in the list of workspaces, up to 100, [since 1.43] with the time each was last opened, and the one that opens at the next start. |
| `window-state.json` | Size and place of the window. |
| `knowledge-journal.json` | [since 1.30] The last 50 changes Snotra made to a knowledge file, with the text before each one, for *Undo* under *Last changes* in the lists *Memory*, *Rules* and *Skills* of the kit — see [Let Snotra remember](../../customising/memory/#undo-a-change). |
| `logs/` | [since 1.25] Snotra's log file, `main.log`, and the one before it, `main.old.log`: warnings and errors, never your chats — see [Find logs and report a problem](../../troubleshooting/logs-and-reports/#the-log-file). |

Anything else in the folder — `Cache`, `Local Storage` and the like — is the framework's own and can be left alone.

### Which of them you may edit

Almost none. Everything in them is set in the app, and the app writes the files itself, so a change made behind its back can be overwritten. One setting has no place in the app, and one file must stay as it is:

- **`ui-preferences.json`** takes `historyCharLimit`, a number the settings do not show: the budget in characters for the chat history sent with each request ([since 1.40.1] 800,000 by default, the 200 K step; 4,000 to 2,000,000; a model on your own machine gets 40,000 unless you set one). Four characters stand for one token of the budget; [since 1.40] with a cloud model Snotra converts at the rate the model really counted in that chat, which for German text can be half as many characters. Older messages beyond it are condensed into a summary — [since 1.41] with a cloud model; a model on your own machine leaves them out — and large tool results of earlier rounds are cut short. [since 1.38] It is the default for every chat; a single chat sets its own at the token counter, which outranks this number — see [Write a message](../../chatting/write-a-message/). Quit Snotra before you edit the file.
- **`tool-policy.json`** is signed. Do not edit it: Snotra then falls back to *Smart* — or stays on *Always ask* — and drops your allowances; your blocks stay in force. Change permissions under *Kit › Autonomy & safety* instead.

To start from scratch, quit Snotra and move the folder somewhere else. Keys and chats are then gone from the app — keep a copy first.

### Keys and encryption

API keys, secret environment variables, the search key and your chats are encrypted with a key from the system: on macOS the keychain item *Snotra AI Safe Storage*, on Windows the user account, on Linux the keyring. A copy of the folder is therefore useless on another computer or another account, and the keys have to be entered again there. Where the system offers no encrypted storage — a Linux desktop without a keyring, say — Snotra says *Encrypted storage is not available on this system* instead of saving a key.

If the key changes, a chat history that can no longer be read is not deleted: the folder is kept as `chat-history.undecryptable-<time>` next to the new one.

## In a project

| What | Where | Written by |
| --- | --- | --- |
| Project instructions | `AGENTS.md`, at the top of the folder | you; [since 1.30] Snotra adds to its section *Added by Snotra* on your request — see [Give a project its instructions](../../customising/project-instructions/) |
| Project memory | `.agents/memory.md` | Snotra on your request, or you — see [Let Snotra remember](../../customising/memory/) |
| Setup list | `.agents/workspace.json` | you — [since 1.42] Snotra puts it to you when the folder is opened, see [Set up a workspace from its setup list](../../workspace/setup-list/) |
| Rules of the project | `.agents/rules/<name>.md` | you, or Snotra on your request — see [Give Snotra rules](../../customising/rules/) |
| Skills of the project | `.agents/skills/<name>/SKILL.md` | you, or Snotra when you ask for a skill — see [Use skills](../../customising/skills/) |
| What a skill keeps | `.agents/data/` | the skill |

When Snotra overwrites a file in a project, a copy of the old version goes to the trash first.

## In your home folder

| What | Where |
| --- | --- |
| Instructions for every folder — [since 1.43] with the text of your former system prompt | `~/.snotra/AGENTS.md`, then `~/.agents/AGENTS.md` |
| Global memory | `~/.snotra/memory.md` |
| Your own rules | `~/.snotra/rules/<name>.md`, and `~/.agents/rules/<name>.md` |
| Your own skills | `~/.snotra/skills/<name>/`, and `~/.agents/skills/<name>/` |

A sandboxed command cannot reach these files: you change your own instructions and skills yourself, in your file manager or editor, or [since 1.43] in the lists under *Kit › Global*. From a chat, Snotra writes here when you ask it to remember something for every folder — a fact into `~/.snotra/memory.md`, [since 1.30] a rule into `~/.snotra/rules/`, a procedure as a skill of one `SKILL.md` into `~/.snotra/skills/` — [since 1.36.1] to change or remove a rule, or with its file tools; every such write asks first, in every mode, on a card that shows it. `~/.agents/` belongs to the other tools and is never written.

## If it doesn't work

- **Settings are gone after a fresh install.** The profile folder is named after the platform, not the app: look for `Snotra AI`, not `Snotra Agent`. A start with `--user-data-dir` uses another folder altogether.
- **Keys are asked for again, or *enter the key again* appears.** The system key changed — a new user account, a restored backup, a new computer. Enter the keys once more.
- **A change to `ui-preferences.json` has no effect.** Snotra was probably running when you saved it and wrote its own settings over yours. Quit Snotra first.
