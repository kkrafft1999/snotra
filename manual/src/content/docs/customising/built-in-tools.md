---
title: Set up the built-in tools
description: The tools Snotra brings along, which of them need setting up, and where — Python, web search and image generation.
sidebar:
  order: 8
---

Snotra comes with its own tools for reading, changing, running and searching. Most work right away; three need something from you first.

## The built-in tools

| Risk class | Tools | Ready? |
| --- | --- | --- |
| *Read* | `list_directory`, `read_file_text`, `read_file_lines`, `view_image` ([since 1.36] shows the model an image from the folder, while the chat's model understands images — see [Let Snotra look at an image](../../chatting/look-at-images/)), `list_directory_tree`, `find_files`, `search_in_files`, `stat_path`, `outline_file`, `extract_document_text` (PDF, Word, Excel, PowerPoint), `load_skill` (the instructions of a skill that is on), `load_rule` ([since 1.30] a [rules file](../rules/) that applies at this step), `load_tools` (the full description of an MCP tool, once more than 14 are on), `get_configuration` (which skills and tools this chat has), `search_manual` and `read_manual_page` (this manual), `list_release_notes` (what the versions of Snotra changed), `search_chats` (the earlier chats of the open folder), `read_chats` ([since 1.38.1] the chats of every folder, by date — asks before every call; off until you switch it on for a workspace, under *Kit › Earlier chats*), `propose_config_change` (suggests switching one on or off for this chat, [since 1.43] or on in a workspace where it is off — you decide on a card), `delegate_task` ([since 1.36] hands a broad job to a sub-agent, see [Let Snotra hand work to a sub-agent](../../chatting/delegate-tasks/)) | yes |
| *Change* | `write_file_text`, `edit_file`, `apply_patch`, `remember`, `generate_image` | yes — `generate_image` needs an OpenAI key |
| *Execute* | `shell_execute`, `run_python` | off until you switch them on for a workspace |
| *External services* | `fetch_url`, `web_search` | `web_search` needs a key for Tavily or Perplexity |

[since 1.43] You switch them in the [kit](../../workspace/workspace-page/) of a workspace, each in its kind: *Commands*, *Web*, *Images* and *Earlier chats* have a switch per tool, and below the list of *Files* a group of file tools is switched off with *Switch off here*. The switches hold for this workspace only. What the classes mean is on [Why Snotra asks before it acts](../../safety/why-snotra-asks/).

**Questions about Snotra itself.** [since 1.22] Ask how to do something in Snotra, where a setting is or why something does not work, and the model looks it up in this manual with `search_manual` and reads the page with `read_manual_page` — in the language of the app — and links the page it used; the link opens in the help window. Both read only the manual that ships with your version: none of your files, nothing on the internet, so they never ask first.

**Questions about versions.** [since 1.27.2] Ask what has changed since a version, or what is new in the one you have installed, and the model reads the notes of the releases with `list_release_notes` and answers from them, grouped and with the version numbers. For that it asks GitHub for the public list of releases — the same request as the update check, with nothing of your files or of the conversation in it — so it never asks first either. See [Read the release notes](../../updating/release-notes/#ask-snotra-about-versions).

**Questions about earlier chats.** [since 1.30] Ask what you decided or how you solved something in an earlier conversation, and the model searches the earlier chats of the open folder with `search_chats` and reads the one that fits. It sees only this folder's chats, never the one you are in, and a chat that ran only on local models only from a local chat. It only reads, so it never asks first. See [Ask about earlier chats](../../chatting/chat-history/#ask-about-earlier-chats).

**Chats across all folders.** [since 1.38.1] Ask for something that spans your folders — "Summarise what I worked on this week", "Which folders did I use since Monday?" — and the model reads the chats of every folder with `read_chats`, narrowed down by date and time. Because that crosses the boundary between folders, it asks on a card before every call; on the card you can allow it for the rest of the chat. It is off until you switch it on for a workspace, with *Read chats of other workspaces* under *Kit › Earlier chats*, or on the card with which Snotra asks for it. See [Read chats across all folders](../../chatting/chat-history/#read-chats-across-all-folders).

## Python

`run_python` runs Python code the model writes — for calculations, data and charts.

1. [since 1.43] Switch it on for a workspace: open *Kit › Commands*, click the switch at *Python* and confirm *Switch on* in the system dialog. Or just ask for something that needs it; Snotra then [asks you on a card](../../workspace/workspace-page/#when-snotra-needs-something-that-is-off-here). Read [Run commands in the sandbox](../../safety/sandbox/) first.
2. Snotra looks for Python 3 by itself. To use a particular interpreter — a virtual environment with `pandas`, say — open *Kit › Global › Commands*, click *Choose another interpreter…* at *Python version* and enter its path.
3. [since 1.41] For one project only — its own `.venv`, say — choose it in the kit of that workspace instead: see [Use another Python interpreter here](../../workspace/workspace-page/#use-another-python-interpreter-here).

Snotra never installs packages by itself; the interpreter you choose decides which ones the model has.

## Web search

`web_search` searches the internet through a search provider you choose and returns a title, an address and a short excerpt per hit. [since 1.36] You can choose between **Tavily** and **Perplexity**; the key of one is enough.

| | Tavily | Perplexity |
| --- | --- | --- |
| Account | free plan, no payment details | paid account, about $5 per 1,000 searches |
| Get a key | [app.tavily.com](https://app.tavily.com) | [perplexity.ai/account/api](https://www.perplexity.ai/account/api) |
| Extra | a short answer next to the hits | — |
| Your queries | handled by Tavily | Perplexity may keep them and use them to improve its products |

1. Under *Settings › Models and keys*, go to *Keys for the web search*, enter the key at its provider and click *Save key*.
2. [since 1.43] With keys for both, choose per workspace which one it asks: *Kit › Web › Search provider*.

![The part Keys for the web search in the settings: a field each for the Tavily API key and the Perplexity API key, with Save key. For Tavily a key is stored, shown as dots, with Remove key next to it; for Perplexity none is.](screenshots/web-search.webp)

Until you choose, a workspace asks the provider that has a key; with keys for both, Tavily, or the one you had picked in the settings before 1.43. `web_search` always asks the provider that is chosen; without a key for it, the tool is not offered.

*Kit › Web* also holds the switch for the search itself and the one for reading web pages.

The search query leaves your computer, so in *Smart* Snotra asks before every search. With Perplexity, leave personal data out of what you ask the model to search for. To read a whole page, the model uses `fetch_url`, which needs no key.

## Image generation

`generate_image` draws with your OpenAI key — see [Generate an image](../../chatting/generate-images/). Under *Settings › Models and keys › Image generation* you choose which of OpenAI's image models draws, then click *Apply*. Whether Snotra may create images in a workspace, and look at them, you switch under *Kit › Images*.

## If it doesn't work

- ***No Python found on this computer*, or a path *cannot be started*.** Install Python 3, or choose the right interpreter with *Choose another interpreter…*.
- **The model does not search the web.** Without a key for the chosen provider, `web_search` is not offered to the model at all. Look under *Kit › Web*: it says which key is missing, and whether the search is on in this workspace.
- **The model says the Perplexity key was rejected.** Check the key under *Settings › Models and keys*. A new Perplexity account also needs credit before its key works.
- **The model says Perplexity is limiting the searches.** Too many searches in a short time, or no credit left on the account; try again a little later, or top up the account.
- **A tool is never used.** Click the skills pill in the chat bar: a missing tool is listed first, with the reason and a button that leads to where you change it.
