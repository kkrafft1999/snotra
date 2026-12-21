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
| *Read* | `list_directory`, `read_file_text`, `read_file_lines`, `view_image` ([since 1.36] shows the model an image from the folder, while the chat's model understands images — see [Let Snotra look at an image](../../chatting/look-at-images/)), `list_directory_tree`, `find_files`, `search_in_files`, `stat_path`, `outline_file`, `extract_document_text` (PDF, Word, Excel, PowerPoint), `load_skill` (the instructions of a skill that is on), `load_rule` ([since 1.30] a [rules file](../rules/) that applies at this step), `load_tools` (the full description of an MCP tool, once more than 14 are on), `get_configuration` (which skills and tools this chat has), `search_manual` and `read_manual_page` (this manual), `list_release_notes` (what the versions of Snotra changed), `search_chats` (the earlier chats of the open folder), `read_chats` ([since 1.38.1] the chats of every folder, by date — asks before every call; [since 1.41] off unless a workspace has it *On here only* on its [workspace page](../../workspace/workspace-page/), or you switch it on in the row *Read sensitive data*), `propose_config_change` (suggests switching one on or off for this chat — you decide on a card), `delegate_task` ([since 1.36] hands a broad job to a sub-agent, see [Let Snotra hand work to a sub-agent](../../chatting/delegate-tasks/)) | yes |
| *Change* | `write_file_text`, `edit_file`, `apply_patch`, `remember`, `generate_image` | yes — `generate_image` needs an OpenAI key |
| *Execute* | `shell_execute`, `run_python` | off until you switch them on |
| *External services* | `fetch_url`, `web_search` | `web_search` needs a key for Tavily or Perplexity, or [since 1.42] the sign-in of your ChatGPT plan |

Each tool can be switched off on its own under *Settings › Tools › Autonomy*, in the row of its risk class. What the classes mean is on [Why Snotra asks before it acts](../../safety/why-snotra-asks/).

**Questions about Snotra itself.** [since 1.22] Ask how to do something in Snotra, where a setting is or why something does not work, and the model looks it up in this manual with `search_manual` and reads the page with `read_manual_page` — in the language of the app — and links the page it used; the link opens in the help window. Both read only the manual that ships with your version: none of your files, nothing on the internet, so they never ask first.

**Questions about versions.** [since 1.27.2] Ask what has changed since a version, or what is new in the one you have installed, and the model reads the notes of the releases with `list_release_notes` and answers from them, grouped and with the version numbers. For that it asks GitHub for the public list of releases — the same request as the update check, with nothing of your files or of the conversation in it — so it never asks first either. See [Read the release notes](../../updating/release-notes/#ask-snotra-about-versions).

**Questions about earlier chats.** [since 1.30] Ask what you decided or how you solved something in an earlier conversation, and the model searches the earlier chats of the open folder with `search_chats` and reads the one that fits. It sees only this folder's chats, never the one you are in, and a chat that ran only on local models only from a local chat. It only reads, so it never asks first. See [Ask about earlier chats](../../chatting/chat-history/#ask-about-earlier-chats).

**Chats across all folders.** [since 1.38.1] Ask for something that spans your folders — "Summarise what I worked on this week", "Which folders did I use since Monday?" — and the model reads the chats of every folder with `read_chats`, narrowed down by date and time. Because that crosses the boundary between folders, it asks on a card before every call; on the card you can allow it for the rest of the chat. [since 1.41] It is off by default: switch it on for one workspace on its workspace page, under *Connections*, or for all of them in *Settings › Tools › Autonomy*. See [Read chats across all folders](../../chatting/chat-history/#read-chats-across-all-folders).

## Python

`run_python` runs Python code the model writes — for calculations, data and charts.

1. Switch it on under *Settings › Tools › Autonomy › Execute › Allow Python execution*, and confirm *Switch on* in the dialog that follows [since 1.27.1]. Read [Run commands in the sandbox](../../safety/sandbox/) first.
2. Snotra looks for Python 3 by itself. To use a particular interpreter — a virtual environment with `pandas`, say — enter its path under *Settings › Tools › Setup › Python interpreter* and click *Apply*.
3. [since 1.41] For one project only — its own `.venv`, say — set the interpreter on its [workspace page](../../workspace/workspace-page/#use-another-python-interpreter-here) instead: ⋯ on the row *Python interpreter*, *Use another interpreter here…*, and a path such as `./.venv/bin/python`. While that workspace is open, the field in the settings says *… uses its own interpreter* under it.

Snotra never installs packages by itself; the interpreter you choose decides which ones the model has.

## Web search

`web_search` searches the internet through a search provider you choose and returns a title, an address and a short excerpt per hit. [since 1.36] You can choose between **Tavily** and **Perplexity**; Tavily is preset. [since 1.42] If you chat on your ChatGPT plan, you can also search on it — see [Search on your ChatGPT plan](#search-on-your-chatgpt-plan).

| | Tavily | Perplexity |
| --- | --- | --- |
| Account | free plan, no payment details | paid account, about $5 per 1,000 searches |
| Get a key | [app.tavily.com](https://app.tavily.com) | [perplexity.ai/account/api](https://www.perplexity.ai/account/api) |
| Extra | a short answer next to the hits | — |
| Your queries | handled by Tavily | Perplexity may keep them and use them to improve its products |

1. Under *Settings › Tools › Setup › Web search*, pick the provider under *Search provider*.
2. Enter its key in the field below — it is labelled with the provider, *Tavily API key* or *Perplexity API key* — and click *Save key*.

![The web search card with Perplexity chosen and no key of its own; the line below says that a Tavily key is still stored. The ChatGPT plan option is greyed out, with a line on how to sign in](screenshots/web-search.webp)

Each provider keeps its own key: switching back and forth loses neither, and the line under the buttons says when the other provider still has one. `web_search` always asks the provider that is chosen; with no key for it, the tool is not offered.

The search query leaves your computer, so in *Smart* Snotra asks before every search. With Perplexity, leave personal data out of what you ask the model to search for. The Security page names the provider under *What leaves your computer?* To read a whole page, the model uses `fetch_url`, which needs no key.

### Search on your ChatGPT plan

[since 1.42] With a ChatGPT plan you need no search key: `web_search` can use the same sign-in as the model *ChatGPT (your plan)*.

**What you need:** the sign-in with ChatGPT from [Use your ChatGPT plan](../models/#use-your-chatgpt-plan). Until then, the *ChatGPT plan* option cannot be chosen, and the line below it says where to sign in.

1. Sign in with ChatGPT under *Settings › Models*, if you have not already.
2. Under *Settings › Tools › Setup › Web search*, choose *ChatGPT plan* under *Search provider*. There is no key field; the line below says which account searches.

**What happens:** every search is a request of its own to OpenAI, which searches with its web search tool and answers with the sources it found. The model gets those sources as hits — title, address and the sentence they back — and OpenAI's short answer. It works whichever model the chat runs on, and Snotra still asks before every search in *Smart*. Each search counts against your ChatGPT plan's usage, like a short chat.

If you sign out, `web_search` is no longer offered until you sign in again or choose another provider; your Tavily or Perplexity key stays where it was.

## Image generation

`generate_image` draws with your OpenAI key — see [Generate an image](../../chatting/generate-images/). Under *Settings › Tools › Setup › Image generation* you choose which of OpenAI's image models draws, then click *Apply*.

## If it doesn't work

- ***No Python 3 found.*** Install Python 3, or enter the path of your interpreter. The line under the field says where Snotra looked.
- ***Snotra could not check for Python.*** The search itself failed — it says nothing about whether Python is installed. Close the settings and open them again; Snotra then searches anew.
- **The model does not search the web.** Without a key for the chosen provider, `web_search` is not offered to the model at all. A key stored for the other provider does not count — choose that provider, or enter a key for this one.
- **The model says the Perplexity key was rejected.** Check the key under *Settings › Tools › Setup › Web search*. A new Perplexity account also needs credit before its key works.
- **The *ChatGPT plan* option cannot be chosen.** You are not signed in with ChatGPT, or your account can't use its plan in other apps — the line under the options says which. Sign in under *Settings › Models*, or choose another provider.
- **The model says the ChatGPT sign-in has expired.** Open the *ChatGPT (your plan)* entry under *Settings › Models* and sign in again.
- **The model says the ChatGPT plan's usage limit is reached.** Your plan pauses for now; *Manage usage* at ChatGPT shows when it frees up. Meanwhile, choose Tavily or Perplexity.
- **The model says the ChatGPT plan does not offer web search to this account.** Your plan doesn't include it in other apps. Choose Tavily or Perplexity.
- **The model says Perplexity is limiting the searches.** Too many searches in a short time, or no credit left on the account; try again a little later, or top up the account.
- **A tool is never used.** Click the skills pill in the chat bar: a missing tool is listed first, with the reason and a button to the setting. Under *Settings › Tools › Autonomy* its row says *Off* or names the tool as switched off.
