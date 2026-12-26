---
title: Connect an MCP server
description: Bring in tools from other systems — an issue tracker, a wiki, a database — through the Model Context Protocol.
sidebar:
  order: 7
---

Through the **Model Context Protocol (MCP)** Snotra gets tools from other systems: Jira and Confluence, GitHub, a database, an internal service. An MCP server offers such tools, and Snotra passes them on to the model. It is either a small program that Snotra starts on your computer, or a service somewhere else that Snotra reaches by its address.

## What you need

For a **local server** — one that runs as a process on your computer:

- The start command of the server, from its documentation — for example `npx -y @modelcontextprotocol/server-github`.
- Whatever it needs to log in, usually a token as an environment variable.
- The program behind the command on your computer, such as Node.js for `npx` or Docker for `docker`.

[since 1.25] For a **remote server** — one that is only reachable over the network:

- Its address, usually ending in `/mcp` — for example `https://mcp.example.com/mcp`.
- Whatever it needs to log in, usually an API key or a token that goes into a header such as `Authorization`.

Snotra speaks the current remote transport of MCP, *Streamable HTTP*. The older one, *HTTP+SSE*, and a sign-in through OAuth are not supported; a service that offers an API key or a token works.

An MCP server is someone else's code. [since 1.36] On macOS and Linux a local one runs in the [sandbox](../../safety/sandbox/): it reaches only the hosts you allow and writes only to its own folder — see [Where a local server runs](#where-a-local-server-runs). In a container, on Windows, or with the sandbox switched off for it, it runs with your full rights and can read and change anything you can. A remote one receives whatever the model sends it. Only add servers you trust.

## Add a server

1. [since 1.43] Click *MCP servers* in the [kit](../../workspace/workspace-page/#use-the-kit-in-the-sidebar) and choose *Global* for a server every workspace may use, or *This workspace* for one only the open folder uses. Then click *Set up a server*.
2. Under *Connection*, choose *Local process (stdio)* or *Remote (HTTP)*, and fill in the form; the fields are explained below.
3. Click *Save*. [since 1.27.1] For a local server, a dialog of your operating system asks *Allow Snotra to start this program?* and shows the command line, the working directory and the names of the environment variables — never their values. [since 1.36] It also names the hosts and folders the server may reach in the sandbox. Choose *Allow program*; *Cancel* saves nothing.
4. Click *Test connection*. It connects once and shows the tools the server offers — or the error, with what the server sent along.

A global server is on in every workspace at once. Where you don't want it, [switch it off there](#use-a-server-in-one-workspace-only).

![The dialog of an MCP server: identifier github, display name GitHub, the connection choice set to "Local process (stdio)", command npx, arguments "-y @modelcontextprotocol/server-github", an empty working directory, the button "Add variable", and at the bottom "Remove server", "Test connection", "Cancel" and "Save".](screenshots/mcp-server.webp)

| Field | What goes in |
| --- | --- |
| *Identifier* | Lower-case letters, digits, `.`, `-` and `_`. It becomes part of the tool names and cannot be changed later. |
| *Display name* | Any name, for the list. |
| *Connection* | *Local process (stdio)* for a server Snotra starts, *Remote (HTTP)* for one it reaches by its address. |
| *Command* and *Arguments* | Local only. What is started, for example `npx` and `-y @modelcontextprotocol/server-github`. |
| *Working directory* | Local only, and optional; empty means your home folder. |
| *Environment variables* | Local only. *Add variable* for each one. |
| *Server URL* | Remote only. The address of the server. It has to start with `https://`; plain `http://` works only for a server on your own computer (`localhost`). |
| *Headers* | Remote only. *Add header* for each one, for example `Authorization` with the value `Bearer` and your token, or `X-API-Key` with a key. |

![The dialog of a remote MCP server: identifier wiki, display name Wiki, the connection choice set to "Remote (HTTP)", server URL https://mcp.example.com/mcp, a header Authorization whose stored value shows only as dots with "secret" ticked, the button "Add header", and at the bottom "Remove server", "Test connection", "Cancel" and "Save".](screenshots/mcp-server-remote.webp)

**Environment variables and headers are secret by default:** stored encrypted, and not shown again once saved — only replaced or deleted. Untick *secret* for a value that may stay readable, such as `LANG=en_GB` or a team name.

Headers go only to the address you entered. If the server sends Snotra on to another address, Snotra stops and says so instead of taking your token along.

## Where a local server runs

[since 1.36] On macOS and Linux a local server runs in the [sandbox](../../safety/sandbox/), much like a shell command — but with a network of its own. It reaches only the hosts in its dialog, writes only to a folder of its own and to the folders you add, and cannot read what the sandbox keeps closed: your SSH keys, your cloud credentials, Snotra's own storage. It runs unattended, so it never asks: a host that is not on its list is refused, and its entry in the list of servers says so.

A server that is not isolated says so in the list, with the reason.

![The list of global MCP servers, each with the command that starts it: GitHub with npx; Legacy tool with the pill "Not isolated · switched off for this server" and a struck-through shield; Postgres with docker and the pill "Not isolated · runs in a container". Each has a house and a bin at its end; below them "Set up a server", "Import servers" and "Reload the servers".](screenshots/mcp-servers.webp)

The section *Sandbox* of the dialog holds what the server may reach:

![The Sandbox section of the dialog: the switch "Run in the sandbox" switched on, the hint that the server reaches only the hosts below and writes only to its own folder and the folders below, the allowed hosts registry.npmjs.org "for npx" and api.github.com with "Remove", a field with "Add host", the extra folders with "None — the server writes only to its own folder." and "Add folder…", and the hint that adding a host or a folder asks for confirmation.](screenshots/mcp-server-sandbox.webp)

- **Allowed hosts.** The package registry of the launcher comes along by itself — `registry.npmjs.org` for `npx`, PyPI for `uvx` — so the server can be fetched and started. Add every host the server itself talks to, such as `api.github.com`; a pattern such as `*.atlassian.net` covers its subdomains. With no host at all the server has no network.
- **Extra folders.** The server writes to its own folder, where its downloads and caches go. *Add folder…* lets it write to one more, picked in your system's folder dialog; your home folder, the root and Snotra's own storage are refused, as for a [program](../../safety/sandbox/).
- **Run in the sandbox.** Switch it off only for a server that cannot work inside, after you have checked where it comes from. It then runs with your full rights, and the list says *Not isolated*.

Adding a host or a folder, or switching the sandbox off, asks in the dialog of your operating system when you save, which names the hosts and folders. Removing one, or switching the sandbox back on, never asks.

Some servers are never isolated, and the list says why:

- A server started with `docker` or `podman` runs in a container, which the sandbox cannot hold — *runs in a container*.
- On Windows there is no sandbox yet, and on Linux it needs its packages — *no sandbox on this system*.

## Change the address of a remote server

When you save a new *Server URL* — or switch a server between *Local process* and *Remote* — Snotra forgets its list of tools and **takes the server out of use**, also in a workspace that alone used it. The dialog says so before you save. Whatever you allowed for the old address does not carry over to a new one. Click *Test connection* to see what the new address offers. A global server then stands under *Kit › Global › MCP servers* in the part *Set up, not in every workspace*; *Add* puts it back into use. In the list of a workspace the part is called *Set up, not used here*, and *Add* puts the server into use there alone.

## When Snotra asks again before saving

[since 1.27.1] A local server asks again whenever what it starts changes: the command, an argument, the working directory or an environment variable — one added, one removed, or a new value. [since 1.36] So does a change that gives it more room in the sandbox: a new host, a new folder, or the sandbox switched off. Switching the server on or off, a new display name, its tools, removing a host or a folder and switching the sandbox back on never ask. A remote server never asks either: it starts nothing on your computer, and each of its tool calls is approved on a card.

## Import from another app

If you use MCP servers in Claude Desktop, Claude Code or Cursor already, click *Import servers* under *Kit › Global › MCP servers* and paste their `mcpServers` block. Snotra shows what it recognised: each server with its start command or its address, the values it will keep secret, placeholders not filled in yet, and servers that would replace one you have. [since 1.25] Entries with a `url` are imported as remote servers, together with their `headers`; a value such as `${GITHUB_TOKEN}` counts as a placeholder, because Snotra does not fill it in. Entries that cannot work — an *HTTP+SSE* server, say — are listed with the reason. Untick what you do not want, then import.

Imported servers are set up but **not used yet**: they stand under *Set up, not in every workspace*, until you click *Add*. [since 1.27.1] Each local one still asks in the dialog of your operating system before it is saved, one after another; one you cancel is named after *Not imported*, with the reason. Snotra reads only what you paste, never another app's configuration files.

## What happens

- *Show … tools* under the server lists what it brings. Under *Kit › Global › MCP servers* you say which tools it offers at all: one you switch off there is off in every workspace. Under *Kit › MCP servers* the same switches hold for this workspace only.
- The list says how a server is doing: *Connected*, not connected yet, or failed, with the reason and a warning triangle beside *MCP servers* in the kit. *Reload the servers* at the end of the global list connects them anew.
- [since 1.27.5] With **more than 14 MCP tools** switched on, the full description of every one of them would cost more tokens in every message than it is worth. Snotra then sends one line per tool, and the model loads the full description of the tools it needs for the task — in the chat that shows as *MCP tool descriptions loaded*. This only saves tokens: the model can load any tool that is switched on, so to keep a tool away from it, switch the tool off.
- In the chat, a tool shows where it comes from: `mcp__github__create_issue`. A tool of a remote server looks and behaves the same as one of a local server.
- An MCP tool always counts as running a program **and** reaching an external service, so in *Smart* Snotra asks before every call. A server that marks a tool as destructive makes it stricter still: the tool then also counts as *Overwrite with no way back*.
- A server is connected only when it is needed. It remembers the tools it reported last time, so you can switch one off before the model is ever offered it.
- A remote server that has forgotten its session — after a restart of the service, say — is connected again on its own, and the tool call goes through.

A server that does not start, cannot be reached or crashes does not break the chat; the error is reported and everything else carries on.

## Use a server in one workspace only

[since 1.43] *Global* is where servers are set up. Whether a workspace uses one, you switch in the workspace, under *Kit › MCP servers*:

- **The switch in front** — on or off in this workspace, with all of its tools. Every other workspace keeps its own choice. When the work needs a server that is off, Snotra [asks you on a card](../../workspace/workspace-page/#when-snotra-needs-something-that-is-off-here).
- ***Read only* or *Read & write*** at the end of the row — whether only its tools that read are left. See [Let an MCP server only read here](../../workspace/workspace-page/#let-an-mcp-server-only-read-here).
- ***MCP servers of this workspace*** — servers only this workspace uses. *Set up a server* there adds one, and it stays away from all the others. The globe, *Allow in every workspace*, makes it global.

In the global list, the house, *Allow in this workspace only*, takes a server away from all the others. The bin asks what you mean: *Stop using it* keeps it set up, *Remove* deletes it with its command or address and its credentials.

Only availability differs per workspace: the command, the address, the environment variables and the headers are set up once and stay the same everywhere. When you switch to another workspace, a server that is not used there is disconnected, unless a chat in a workspace that uses it is still running.

## If it doesn't work

- ***Not saved: you did not allow the program to start.*** — you chose *Cancel* in the dialog of your operating system. Check the command, then save again and choose *Allow program*.
- ***… could not be started …*** — the command of a local server is not found or exits at once. *Test connection* shows what the server printed; often the program behind the command (Node.js, Docker) is missing, or a token is.
- **The list says *The sandbox refused a connection to …*** [since 1.36] — the server tried to reach a host that is not on its list. If it needs that host, click *Allow host…*: the dialog opens with the host added, and *Save* asks for your confirmation.
- **The list says *The sandbox refused access to …*** — the server tried to read or write outside what the sandbox lets it. A folder it has to write to goes under *Extra folders*; a protected location such as `~/.ssh` stays closed.
- **A server that worked before 1.36 fails to start.** It now runs in the sandbox. Look at its entry for a refused host or folder first; only if it cannot work inside at all, switch *Run in the sandbox* off in its dialog.
- ***… not authorised (401) …*** — the token in the headers is missing, wrong or expired. Enter it again under *Headers*.
- ***… asks for a sign-in (OAuth) …*** — the service wants an OAuth sign-in, which Snotra does not support yet. Look in its documentation for an API key or a personal token.
- ***… refused access (403) …*** — the token is valid but lacks the rights, or the service does not accept requests from your network.
- ***… not as an MCP server …*** or ***There is no MCP endpoint at … (404)*** — the address points at a web page, not at the MCP endpoint. It usually ends in `/mcp`.
- ***… does not accept MCP requests (405)*** — often an older *HTTP+SSE* server. Look for its Streamable HTTP address.
- ***The secure connection to … failed …*** — the certificate is self-signed, expired or issued for another name. A service inside a company network may need its certificate installed by your IT.
- ***The host … was not found*** or ***… could not be reached in time*** — check the address, and whether the service is only reachable over a VPN.
- ***The server URL has to use https …*** — plain `http://` is only allowed on your own computer, because a token sent over it could be read on the way.
- ***Test connection uses the saved configuration — save your changes first.*** Click *Save*, then test.
- **A tool is missing.** Tool names longer than 64 characters together with the server's identifier are left out; a line below the global list names them. A shorter identifier helps.
