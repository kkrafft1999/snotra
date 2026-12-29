# Architecture

The layered and port/adapter structure of Snotra Agent as the code has it,
checked against `main` on 2026-10-17 (v1.24.0,
[#1009](https://github.com/kkrafft1999/snotra/issues/1009)). Where the code
falls short of the structure this document is meant to describe, the text says
so and names the issue that closes the gap. Diagrams:
[`architecture-containers.svg`](./architecture-containers.svg),
[`architecture-layers.svg`](./architecture-layers.svg),
[`architecture-hexagonal.svg`](./architecture-hexagonal.svg),
[`architecture.svg`](./architecture.svg).

What this architecture has to achieve is written down in
[`quality-requirements.md`](./quality-requirements.md) — constraints, ranked
quality goals, checkable scenarios and non-goals. How well it does is evaluated
in [`architecture-review.md`](./architecture-review.md) (#752), with one issue
per finding.

What keeps this document honest: `test/architecture-doc.test.js` checks that
every path it names exists, that the layer table names every directory under
`src/`, and that the port lists match the two `ports/` folders. Everything else
here is prose, and prose drifts — a claim about what a layer "does only" or
"never" does is worth re-reading against the code whenever it is relied on.

## Containers (C4 level 2)

One level above the layers: which processes and data stores Snotra Agent is
made of, and what it talks to ([#974](https://github.com/kkrafft1999/snotra/issues/974),
as of 2026-10-16). "Container" is meant in the sense of the C4 model — a unit
that runs on its own or holds data — not a Docker container. Everything from
[Direction of dependencies](#direction-of-dependencies) downwards is the
component level *inside* the main process.

![Containers of Snotra Agent: main process, renderer, HTML preview, manual window, execution sandbox and local store, with the external systems around them](architecture-containers.svg)

| Container | Technology | Responsibility |
| --------- | ---------- | -------------- |
| **Main process** | Electron main, Node.js | Composition root, IPC handlers, the chat engine and its tool loop (`src/application/`), the tool registry and planner, provider adapters, the services behind them (storage, file system, sandbox, MCP, updates, skills …), approvals, persistence. The only container that holds secrets, and the one that decides every access to the outside. |
| **Renderer** (app window) | Chromium; `marked` + DOMPurify, pdf.js, Prism; served from `snotra-app://app/` (`src/main/app-protocol.js`, [#1012](https://github.com/kkrafft1999/snotra/issues/1012)); the `GrantFileProtocolExtraPrivileges` fuse is off ([#1086](https://github.com/kkrafft1999/snotra/issues/1086)) | Chat, file tree, file views, settings — and what a running turn looks like on screen. The conversation itself — history, saves, cost, title — is the core's since [#981](https://github.com/kkrafft1999/snotra/issues/981); the renderer sends a question and a chat id. Sees nothing but `window.electronAPI` from the preload and the contracts. |
| **HTML preview** | `WebContentsView` with its own session (`snotra-html-preview`), the `snotra-html:` scheme and `sandbox: true` | Shows HTML pages from the workspace apart from the app's own UI ([#479](https://github.com/kkrafft1999/snotra/issues/479), see [HTML pages](#html-pages-479)). |
| **Manual window** | `BrowserWindow` with its own preload and channels | The user manual that ships with the app (#790): the page is `src/renderer/manual.html`, from the same `snotra-app:` origin, the content a bundle that `scripts/bundle-manual.js` builds into `src/manual/` from `manual/`. The app window's channels refuse it as a sender. |
| **Execution sandbox** | Child processes through `@anthropic-ai/sandbox-runtime`: Seatbelt on macOS, bubblewrap on Linux; unisolated on Windows | `shell_execute` and `run_python` (#329): write only inside the workspace, network only through the proxy in main and only to approved domains. See [`security-concept.md`](../security/security-concept.md), section 9. |
| **Local store** | JSON files in the userData folder; secrets encrypted with `safeStorage` | `llm-config.json`, `chat-history/` (an index and one file per chat), `ui-preferences.json`, `mcp-servers.json`, `tool-policy.json`, `web-search-config.json`, chat attachments, `memory.md`. |

Two things look like containers and are not:

- **The preload** is the bridge inside the renderer process (`contextBridge`),
  not a process of its own.
- **The worker threads** (`document-text-worker`, `regex-search-worker`) are
  threads inside main — components that keep heavy work off its event loop.

**External systems** — outside the system boundary, reached only from main:

| System | What for | Protocol |
| ------ | -------- | -------- |
| LLM providers — OpenAI, Anthropic, Google, Ollama, OpenAI-compatible endpoints | Chat rounds, model lists | HTTPS + SSE; Ollama native with NDJSON |
| OpenAI services | Image generation; transcription (Whisper) and live voice input | HTTPS; WebSocket for the realtime transcription |
| Tavily, any URL | Web search, URL fetch | HTTPS |
| MCP servers | Tools configured by the user | JSON-RPC over stdio, as local child processes; or over Streamable HTTP (HTTPS, JSON or SSE answers) to a remote endpoint (#341) |
| GitHub Releases | Update check and download | HTTPS |
| LiteLLM price table | Model prices for the cost estimate (#949), only on the user's click | HTTPS |
| Operating system | Workspace folder, keychain behind `safeStorage` (on Windows DPAPI, with the key in Chromium's `Local State`, #1060), `sandbox-exec` / bubblewrap | File system, OS APIs |

MCP servers are started or reached by Snotra but are third-party software, so
they count as an external system rather than a container.

**Relationships between the containers:**

- Renderer ↔ main: IPC through the preload — `invoke` for requests, events
  pushed back for streaming and state changes.
- Main → execution sandbox: `spawn` with stdio; the run's network traffic
  comes back through the domain proxy in main.
- Main → HTML preview: files served through the `snotra-html:` scheme handler
  on the preview's own session.
- Manual window ↔ main: IPC on the manual's own channels.
- Main ↔ local store: file reads and writes, secrets through `safeStorage`.

**Front ends other than the window** — a CLI, a headless mode, the phone of
the mobile remote — do not exist yet. How they will reach the main process is
decided in [`remote-interface.md`](../remote/remote-interface.md)
([#989](https://github.com/kkrafft1999/snotra/issues/989)): one protocol over
two transports, a listener on loopback and the blind relay; a small catalogue
of methods instead of the IPC channels; and a *connection* with a kind in
place of the `webContents` id as the session that runs, events and approvals
are keyed by. The first pieces of it are built: the desktop's half of pairing a
phone ([#1114](https://github.com/kkrafft1999/snotra/issues/1114)), of the
encrypted channel to it ([#1192](https://github.com/kkrafft1999/snotra/issues/1192)),
and the read-only methods behind it — the dispatcher and the release list
([#1194](https://github.com/kkrafft1999/snotra/issues/1194), step 1),
see [The remote bridge: pairing a phone](#the-remote-bridge-pairing-a-phone).
It talks to the relay only once the user starts a pairing, or at start when a
phone is paired.

## Direction of dependencies

Dependencies point **inwards** — from the outer edge (UI, IPC, infrastructure)
towards the transport-agnostic core and the shared modules:

```
Renderer ⇄ preload ⇄ IPC handlers (src/main/ipc/)
        ↓
Main: composition (src/main/composition/) wires adapters, services, tools,
      providers (src/main/adapters/, services/, tools/, providers/)
        ↓
Application core (src/application/: chat, permissions, ports)
        ↓
Shared (src/shared/: contracts, runtime, i18n, manual, presentation)
```

**What is enforced.** `src/application/` imports only modules under
`src/application/` and `src/shared/`, and no package or Node built-in
(`test/application-layer-imports.test.js`). So the core knows neither Electron
nor the file system nor any provider *implementation*. The composition root is
held to wiring by `test/composition-root-wiring.test.js` (see
[Composition root](#composition-root)). Nothing else in this picture is checked
by a test: not the direction between the main layers, not the renderer's
imports.

**Where the picture is rounder than the code:**

- The core knows two provider **IDs**: `ollama` in `application/chat/chat-history-trim.js`
  and `openai-compatible` in `application/chat/chat-engine.js`, and shared
  contracts such as `cost.js` and `context-breakdown.js` branch on IDs as well.
  The capability of a provider is one flag plus special cases, not a register
  ([#996](https://github.com/kkrafft1999/snotra/issues/996)).
- The core is small. It runs one turn: engine, history trimming, prompt blocks
  and the permission decision — about 5.3k lines, against some 22k in
  `src/main/services/` alone. The tool registry, the planner, the tool
  descriptors, the skill selection and the chat session settings moved in with
  [#982](https://github.com/kkrafft1999/snotra/issues/982), the chat
  configuration, the program-allowance matching, the policy rules and what the
  security page reads with
  [#1172](https://github.com/kkrafft1999/snotra/issues/1172) — the list is in
  [Business rules outside the core](#business-rules-outside-the-core-982).
- The conversation is the core's since
  [#981](https://github.com/kkrafft1999/snotra/issues/981): the conversation
  service keeps a chat's history, saves its turns and sums its cost — by
  model and, since [#1258](https://github.com/kkrafft1999/snotra/issues/1258),
  by the day it was spent, which the usage report adds up from the history's
  index without opening a chat file; the renderer sends a question and draws
  what it is told, see
  [Renderer](#renderer-what-was-moved-what-stays).
- A second front end (a CLI, say) would therefore have to take most of
  `src/main/` with it, not only add adapters and a composition root. That is
  scenario CORE-1 of [`quality-requirements.md`](./quality-requirements.md), and
  the review rates it *at risk*.

### Business rules outside the core (#982)

What a second front end needs but finds in `src/main/`, each with the place it
moves to ([#982](https://github.com/kkrafft1999/snotra/issues/982), one pull
request per module). A module moves when it can do without Node built-ins and
packages — `test/application-layer-imports.test.js` holds that — and takes
what touches the machine as an injected port. Inventory of 2026-10-19; the
last rows moved with
[#1172](https://github.com/kkrafft1999/snotra/issues/1172):

| Rule | Current place | Target | State |
| ---- | ------------- | ------ | ----- |
| What a tool is: category, risk class, preview kind, the line in the log, the content scans and file events | `src/application/tools/tool-descriptor.js` | — | moved |
| The plan of a call: arguments checked, targets resolved and classified, plan key, sandbox plan, the preview on the card | `src/application/tools/tool-call-planner.js` | — | moved; takes the file service and the outside access as typedefs of its own (`FsService`, `OutsideAccess`) |
| How far a model's arguments fit the schema | `src/application/tools/argument-conformance.js` | — | moved |
| The roots a card's grant opens outside the folder | `src/application/tools/outside-roots.js` | — | moved; which grants a card may offer — the home folder, Snotra's own storage, the skill roots — stays in `services/outside-access.js`, which knows this machine's paths |
| Why a command runs without the sandbox | `src/shared/contracts/sandbox-reasons.js` | — | moved out of `services/sandbox-service.js` |
| The tool registry: the built-in definitions, which tools are offered and why not (`whyNotOffered`), the MCP tools merged in — above `LAZY_MCP_TOOLS_THRESHOLD` as catalog lines that `load_tools` turns into schemas (`resolveOffer`, #188) —, the system prompt's tool part, `generate_image`, `search_chats` (#1315), `read_chats` (#1569) | `src/application/tools/workspace-tool-registry.js`, `src/application/tools/generate-image-tool.js`, `src/application/tools/search-chats-tool.js`, `src/application/tools/read-chats-tool.js` | — | moved; the file tools reach the file service through `file-tools-port` (`adapters/file-tools-adapter.js`), the others through the ports that were there for it (web search, URL fetch, code and shell execution, MCP, image generation) |
| Which skills are on, what the prompt gets of them, what a tick becomes when stored and what making a skill global does to its switch | `src/application/skills/skill-selection.js` | — | moved; `services/skills-service.js` scans the folders, resolves the folder's key and hands the scanned skills in |
| The model's skill suggestion | `src/application/skills/skill-suggestion-service.js` | — | moved (#1172); reads the catalogue through `application/skills/skill-catalog.js`, a typedef it shares with the chat configuration |
| A chat's model, mode, reasoning level and switched skills and tools; the fallback to "Smart" when "Auto" is refused | `src/application/chat/chat-session-settings.js` | — | moved; keeps them in the chat history through a typedef of its own (`ChatSettingsStore`); the stored fields are normalized in `shared/contracts/chat-session-fields.js` for it and for the history |
| Which skills and tools a chat has, and the check of a proposal to change them (#773, #774, #1684) | `src/application/chat/chat-configuration-service.js`, with `src/application/tools/mcp-remembered-tools.js` | — | moved (#1172); reads the skill catalogue through a typedef of its own (`SkillCatalog`) |
| Whether a program allowance covers a command (#408) | `src/application/permissions/program-allowance-match.js` | — | moved (#1172); finding a program on the PATH, real paths and checking folders stay in `services/program-allowances-service.js`, which hands them in; `quoteArgv` moved to `shared/runtime/quote-argv.js` |
| What the policy holds and what survives a failed check: its shape, the normalising of a file, the fail-safe that keeps only what tightens, the version approvals bind to | `src/application/permissions/tool-policy-rules.js` | — | moved (#1172); which hosts a card may open moved with it to `shared/runtime/granted-hosts.js`. The signed file, the key and the changes — each loosening redeemed against a receipt of the user-confirmation port — stay in `services/tool-policy-store.js` |
| What the list *Autonomy & safety* and the mode pill read | `src/application/permissions/security-page-data.js` | — | moved (#1172); reads the chat list, the recent folders and the sandbox state through typedefs of its own |

## Layers

Sizes are lines of JavaScript on 2026-10-17 and only there to show where the
code is.

| Layer | Path | Role |
| ------- | ---- | ----- |
| **Contracts** | `src/shared/contracts/` | 32 modules (~8k lines): DTOs, events, enums and validators for the IPC boundary and persistence, plus the pure arithmetic of a feature (`cost.js`, `usage-report.js`, `chat-configuration.js`). Used by core, main and — as a generated ESM bundle — the renderer |
| **Shared runtime** | `src/shared/runtime/` | 18 small modules (~2k lines) without Electron: path and pattern checks, sensitive paths and content, URL safety, the shell command guard, partial JSON, hidden entries |
| **Shared i18n** | `src/shared/i18n/` | The English and German catalogues and the translator, one copy for all three sides, see [Interface language](#interface-language) |
| **Shared manual** | `src/shared/manual/` | Addressing and searching the pages of the user manual, for main and the manual window |
| **Shared presentation** | `src/shared/presentation/` | `tool-display.js`: the lines of the tool log, by the key and target a tool's descriptor names. For main adapters and tests; not imported by the core |
| **Shared files** | `src/shared/ipc-channels.js`, `src/shared/manual-channels.js`, `src/shared/limits.js` | Channel names of both windows and the limits that several sides need |
| **Application core** | `src/application/chat/` | Chat engine (round and tool loop, abort, usage and cost), history trimming, the prompt blocks for environment, memory and project instructions, and the best-effort injection flags on tool results (`injection-detector.js` behind `ports/injection-flag-port.js`, #1011), and a chat's own settings — model, mode, reasoning level, switched skills and tools (`chat-session-settings.js`, #982). Only through injected ports |
| **Remote decisions** | `src/application/remote/` | Pairing a phone as the mobile remote (#1114): when the relay is asked, what a wrong `MAC_P`, expiry, cancel or *Deny* lead to, which phone is kept. The channel to it (#1192): when to connect, which handshake to answer, what happens to an envelope, when a connection stands. The dispatcher (#1194): which method a kind may call, what a connection may see, which events it hears. Only through injected ports, see [The remote bridge](#the-remote-bridge-pairing-a-phone) |
| **Application tools** | `src/application/tools/` | The tools (#982): the registry (definitions, handlers, risk classes; ~2k lines) — each definition is the tool's descriptor, see [One descriptor per tool](#one-descriptor-per-tool) —, `generate_image`, the call planner (arguments, targets, plan key, sandbox plan, preview), argument conformance and the roots a grant opens. Called through the tool adapter. Only through injected services, see [Business rules outside the core](#business-rules-outside-the-core-982) |
| **Application skills** | `src/application/skills/` | Which skills are switched on and where a switch is bound (#576, #982), and the model's skill suggestion (#125, #1172); the scan that finds them is `services/skills-service.js` |
| **Permissions** | `src/application/permissions/` | The decision a call needs (`tool-policy.js`), building an approval request, session grants, redaction of sensitive content, the policy's own rules (`tool-policy-rules.js`, #1172), whether a program allowance covers a command (`program-allowance-match.js`, #1172), the overview the Security page reads and what it reads from (`security-page-data.js`, #1172), how the entries of a workspace's setup list are sorted for the user to grant (`setup-list-review.js`, #1584). No Electron, no file system of its own; the heart of [`security-concept.md`](../security/security-concept.md) |
| **Application ports** | `src/application/ports/` | 23 typedef files, the contracts between the core and main — see [Ports](#ports) |
| **Main adapters** | `src/main/adapters/` | 21 modules (~3k lines): port implementations (LLM, tools, storage, speech, updates, …) and the narrow store surfaces |
| **Electron adapters** | `src/main/electron/` | What talks to Electron's APIs below the shell (#983): the secret store over `safeStorage`, system notifications, the push to the window, the native confirmation, the application and file context menus, the HTML preview's views, diagnostics and the crash dialog. `test/electron-free-main.test.js` keeps these names out of `services/` and `adapters/` |
| **Remote bridge** | `src/main/remote/` | The adapters of the mobile remote (#1114, #1192): the protocol's bytes (`pairing-protocol.js`, `channel-protocol.js`), the keys and the release list kept through `safeStorage`, the relay over Firebase's REST interfaces and in memory, the desktop's reads for the dispatcher, the native sheet's wording. Type-checked like `adapters/` |
| **Main ports** | `src/main/ports/` | 12 interface types for infrastructure (narrow surfaces, no leaks) |
| **Platforms** | `src/main/platforms/` | What each operating system and packaging variant can do, resolved once at start, see [Platform capabilities](#platform-capabilities) |
| **Providers** | `src/main/providers/` | Five provider modules and the two shared OpenAI transports behind `providers/index.js`, see [Provider adapters](#provider-adapters) |
| **Services** | `src/main/services/` | 76 modules (~22k lines) and by far the largest layer: storage, file system, sandbox, MCP, updates, skills, watchers, the signed policy store, outside access, program allowances, document text. Most of the backend's logic lives here |
| **Composition root** | `src/main/composition/` | `createCore()` builds services, adapters and engine from ports, without Electron; `createApplication()` wraps it for the desktop and registers the IPC handlers — see [Composition root](#composition-root) |
| **IPC** | `src/main/ipc/` | The handlers behind every channel, event push to the renderer, and `trusted-sender.js`, which refuses any sender that is not the app's own page. They parse, validate and delegate; what the settings, the chat history and the tool permissions decide lives in services since [#1006](https://github.com/kkrafft1999/snotra/issues/1006) |
| **Main shell** | `src/main/index.js`, `src/main/window.js`, `src/main/window-state.js`, `src/main/app-lifecycle.js`, `src/main/app-identity.js`, `src/main/permissions.js`, `src/main/app-protocol.js`, `src/main/workspace-state.js`, `src/main/manual-window.js`, `src/main/data/` | The Electron start-up and its windows, the single-instance lock, the `snotra-app:` scheme the windows load from, the media permissions, the active workspace root, the manual window; `data/` holds the bundled model price table |
| **Preload** | `src/preload/` | `index.js` builds `window.electronAPI` for the app window, `manual.js` the manual window's. Both are bundled by esbuild into one file each, because a sandboxed preload cannot load siblings |
| **Renderer** | `src/renderer/` | DOM, CSS and native ES modules: chat, file tree, file views, settings, the manual page. What a running turn looks like on screen is its own; the conversation is the core's ([#981](https://github.com/kkrafft1999/snotra/issues/981)). Apart from that it sees only `window.electronAPI` and the contracts |

Main imports the chat core from `src/application/chat/` directly; the former
re-exports under `src/main/` are gone (#531).

### One descriptor per tool

Since [#1008](https://github.com/kkrafft1999/snotra/issues/1008) everything the
app knows about a built-in tool sits on its registry definition, in
`src/application/tools/workspace-tool-registry.js` or a module of its own such as
`generate-image-tool.js`. Besides schema, texts, handler and risk class, the
definition carries the tool's **descriptor**: its category in the log, its group
in the composer indicator, its line (`display`: a catalogue key and a target
kind), its preview kind on the card, the card's verb and warning, the process it
starts, the outside service it talks to, where it is set up, and what the
adapter does with its output. `src/application/tools/tool-descriptor.js` lists the
fields and holds a built-in definition to them; a tool with an incomplete
descriptor does not register. MCP tools get the defaults: category `other`, a
line that names server and tool.

Who reads what:

| Reader | Reads | Instead of |
| --- | --- | --- |
| Registry | `configGroup`, `externalService`, `setupPage`, `execution` | a set of tool names per setup page |
| Planner (`tool-call-planner.js`) | `preview`, `execution`, `approval` | an `if` per tool name in `buildPreview`, a set of execution tools |
| Tool adapter (`workspace-tool-adapter.js`) | `category`, `display`, `contentScan`, `broadListing`, `fileEvents`, `mayOverwrite` | six sets of tool names |
| Line formatter (`shared/presentation/tool-display.js`) | `display` | an `if` per tool name |
| Renderer | DTO fields only | comparing tool names |

The renderer never names a tool. It gets what it shows as fields of payloads it
already receives (`src/shared/contracts/tool-presentation.js`): `category` on
every trace entry and tool line, `presentation` (`verb`, `warning`) on the
approval request, `externalService` on the tool rows of the Security page, and
`execution` on the rows of the tool catalogue, by which the settings find the
tool behind each execution switch. The skill a call touched is
combined with the category only where the entry is shown, because the engine
may learn it from the plan after the entry was made (#427). A chat stored
before #1008 has trace entries without a category; main fills them in from the
descriptor when the chat is loaded (`normalizeSessionForLoad` with
`toolCategoryOf`), so their icons stay what they were.

`test/tool-descriptor.test.js` fails on a built-in tool without a complete
descriptor and on a tool name in a string literal anywhere in `src/renderer`.
Adding a tool means one definition, its catalogue keys and its tests; a second
front end reads the same DTO fields and needs no table of tool names.

## Ports

**Application ports** (`src/application/ports/`) — the contracts between the
application layer and main. There are 26. Twelve are consumed by the chat
engine (`llm`, `tool`, `chat-preferences`, `workspace-path`, `skill`,
`environment`, `project-instructions`, `memory`, `own-secrets`, `tool-policy`,
`tool-approval`, `config-proposal`); seven — `file-tools`, `web-search`, `url-fetch`,
`code-execution`, `shell-execution`, `mcp` and `image-generation` — are what
the tool registry calls, in the core since
[#982](https://github.com/kkrafft1999/snotra/issues/982); and
`user-confirmation` is what main's IPC handlers ask before anything loosens
([#980](https://github.com/kkrafft1999/snotra/issues/980)); the five
`remote-*` ports are what the pairing and the channel of the mobile remote
decide over ([#1114](https://github.com/kkrafft1999/snotra/issues/1114),
[#1192](https://github.com/kkrafft1999/snotra/issues/1192)); and `secret-store`,
`notification` and `event-push` are what a host hands main's services instead
of Electron — the keychain, the system's notifications, the push to the window
([#983](https://github.com/kkrafft1999/snotra/issues/983)). `memory`'s
`remember`/`forget`/`paths` serve the tools and the settings as well. The
typedefs are checked: the engine takes its ports typed
(`ChatEngineDependencies` in `chat/chat-engine.js`), and every adapter names
the port it returns, so `npm run typecheck` fails when the two disagree — see
[Plain JS, checked by JSDoc](#plain-js-checked-by-jsdoc). The ports:

- `llm-port` — streaming rounds against a provider
- `tool-port` — tool registry and execution
- `tool-policy-port` — the permission state a run is decided against: mode, the
  rules of all scopes, the sensitive path patterns, the versions that approvals
  bind to, the integrity of the policy file and the hosts kept open for the
  workspace (#946). `main/adapters/tool-policy-adapter.js` reads
  `services/tool-policy-store.js` (the signed policy file) and works out the
  mode for that chat. A file that cannot be read makes it throw, and the engine
  stops tools (concept section 3, #512)
- `tool-approval-port` — a card and the user's answer, without the core knowing
  how it is shown (#66). `main/adapters/tool-approval-adapter.js` binds every
  request to a random id, the window, the run, the call, the plan and the
  policy version; an answer can carry a decision and nothing else, and without
  an interface the request is refused (`no_approval_ui`). The checkpoints
  `access`, `output`, `sandbox` and `config` all travel through it
- `user-confirmation-port` — a person at the machine confirms what loosens a
  protection (#980): "Auto", an allow rule, a block or a sensitive pattern
  taken away, the sandbox off, a program allowance, hosts kept for a
  workspace, a reset — and an import or a skill made global. Its guarantee is
  **presence**: only `main/electron/native-confirmation-adapter.js`, the native
  message box over the window, can confirm; every other front end gets
  `createRefusingConfirmation` from `application/permissions/user-confirmation.js`
  and confirms nothing. A confirmation hands out a **receipt** — an object the
  registry knows by identity, good once, for its action and subject, for a
  minute — and `services/tool-policy-store.js` refuses every loosening without
  one (`permissions.error.notConfirmed`), so a path around the port loosens
  nothing. The composition root gives the registry's `issue` to the adapter
  and its `redeem` to the store. Taking a protection back needs no receipt.
  Letting a phone in as the mobile remote is an action of its own
  (`remote-pairing`, #1114): its prompt can be closed unanswered through an
  `AbortSignal` when the pairing expires or is cancelled meanwhile. Opening
  a workspace to the phone is one as well (`remote-workspace`, subject the
  root, #1194): `main/remote/release-store-adapter.js` refuses a release
  without it; the switch that asks is #1195, in
  `main/services/remote-release-settings.js` behind `remote:release:get|set`. Two
  settings redeem receipts in `services/storage-service.js` (#1104):
  `shell_execute` or `run_python` switched on (`shell-execution`,
  `python-execution`) — `updateUIPrefs` leaves a switch off that comes
  without one — and a local MCP server stored with a command that is new or
  changed (`mcp-launch`, subject from `services/mcp-launch-confirmation.js`)
  — `saveMcpServer` refuses it. `services/settings-service.js` (execution
  tools) and `ipc/settings-handlers.js` (MCP) ask, with the
  prompts of `services/settings-confirmation-dialogs.js`
- `config-proposal-port` — what a chat switched for itself, and how the model
  asks for a change (#774). The core asks the user on a card through the
  approval port and records the answer here; where the overrides are kept and
  how a proposal is checked sit behind the port
  (`application/chat/chat-session-settings.js`, `application/chat/chat-configuration-service.js`,
  in the core since #982 and #1172), which `main/adapters/config-proposal-adapter.js` hands on.
  Something that is off in the workspace (#1684) is asked for the same way, but the
  yes changes the workspace: `main/services/workspace-lift.js` does so before the
  card counts as answered, and the core only notes that it was asked (`settleHere`)
- `remote-relay-port` — the blind relay of the mobile remote as the desktop
  sees it: for pairing (#1114) open a pairing, follow the channel, confirm,
  cancel, delete; for the channel (#1192) `openChannel`, which fetches and
  renews the token, follows the four nodes of part 2 and writes handshake 2,
  envelopes and presence. Channels and pairings are named by id only; tokens,
  challenges and proofs stay in the adapter, which signs through a function
  the core hands in. `main/remote/firebase-relay-adapter.js` speaks Firebase's
  REST interfaces, `main/remote/in-memory-relay-adapter.js` keeps the relay's
  rules in memory for the tests
- `remote-identity-port` — the desktop's long-term P-256 keys and the one
  paired phone, kept through `safeStorage` by
  `main/remote/identity-store-adapter.js`. The core gets the public points, a
  signer and the channel's long-term agreement (`ss`), never a private key
- `remote-pairing-crypto-port` — the pairing code, `MAC_P` and `MAC_D` and the
  safety phrase of `remote-protocol.md` part 1, computed by
  `main/remote/pairing-protocol.js` and proven against its test vectors
- `remote-channel-crypto-port` — the answer to a handshake, the session keys
  and the envelopes of `remote-protocol.md` part 2 (#1192), computed by
  `main/remote/channel-protocol.js` and proven against
  `docs/remote/remote-protocol/channel-v1.json`. The session keys stay inside the session
  object it hands out
- `remote-message-layer-port` — where the channel hands every request after
  `session.hello`: `application/remote/remote-dispatcher.js`, the methods of
  `remote-interface.md` §10 steps 1 to 3 (#1194). Without a desktop wired,
  `application/remote/remote-message-stand-in.js` answers every request with
  `unavailable`
- `remote-release-port` — which workspaces a remote may see, each under a
  random `workspaceId` (#1194). `main/remote/release-store-adapter.js` keeps
  them in one `safeStorage` ciphertext and opens a workspace only with a
  receipt for `remote-workspace`
- `remote-desktop-port` — what the dispatcher reads of the desktop: known
  and open workspaces, stored chats, running chats, open cards, and the
  turns' events by chat (#1194) — and what it asks of it: a turn through the
  conversation service under a session `remote:<connection>`, a stop of a
  chat's turn whoever started it, a chat's configuration.
  `main/remote/desktop-adapter.js`, fed by `main/services/remote-activity.js`,
  which `ipc/chat-handlers.js`, the remote turns and the workspace switch
  publish to. A remote session has no cards of its own yet: the tool approval
  adapter offers its requests to the window (`answeredByWindow`), and the
  window follows its turns through `main/remote/window-follow.js`
  (`chat:turn-started`, then the turn's events) and opens the folder a
  phone asks for through `main/remote/window-workspace-switch.js`, with the
  notice `remote-workspace-switched`
- `secret-store-port` — the one root of every secret kept at rest (#983):
  provider keys and the other own secrets, the chat history, the key that signs
  the tool policy, the remote's keys. `services/storage-service.js`,
  `services/chat-history-store.js` and `services/tool-policy-store.js` take it
  as `secretStore`. On the desktop it is `safeStorage` behind
  `requireRealEncryption` (`main/electron/safe-storage-backend.js`), which
  refuses Linux's plain-text backend (#1012); a host without a keyring hands in
  one that is never available, and the stores keep what they can without it
- `notification-port` — a system notification shown and taken away (#983).
  The rules — the switch, one per card, the limits — stay in
  `services/approval-notifier.js`; `main/electron/system-notification-adapter.js`
  shows Electron's and brings the window up on a click
- `power-save-port` — keeps the computer awake while the paired phone
  follows a run that works (#1196). When it holds is decided in
  `application/remote/remote-presence.js`; `main/electron/power-save-adapter.js`
  is Electron's `powerSaveBlocker` with `prevent-app-suspension`
- `event-push-port` — an event main sends the front end unasked (#983): the
  tree, the skills, an update, the permission state. `main/electron/window-push.js`
  sends it to the app window and drops it while there is none. Its
  `EventPushTarget` is one receiver — the window an approval card goes back to
  (`main/adapters/tool-approval-adapter.js`); Electron's `webContents` is one
- `chat-preferences-port` — UI prefs, system prompt, tool round limit
- `chat-history-port` — the stored conversation as the conversation service
  (`application/chat/conversation-service.js`) reads and changes it: a chat
  with its messages, the cost added per turn, the title (#981). Implemented by
  `main/adapters/chat-history-adapter.js` over `main/services/chat-history-service.js`
- `chat-search-port` — the earlier chats of the open workspace as the tool
  `search_chats` reads them (#1315): a keyword search with excerpts, and more
  of one chat within a size limit. Behind it sit the boundaries the tool cannot
  check itself — only the run's folder (no folder: the chats without one),
  never the asking chat, and a local chat only for a local turn, without a
  count of what was left out. `read_chats` (#1569) uses the same port to list
  the folders with their last chat, list chats of every folder by time and read
  one — past the folder boundary, which its card asks about; the other two
  boundaries hold. Implemented by `main/services/chat-search-service.js`
- `workspace-path-port` — path helpers (e.g. `basename`)
- `own-secrets-port` — the app's own secrets, compared against the text the
  prompt embeds by itself (#528); `main/adapters/own-secrets-adapter.js` wires
  it to the list in `main/services/own-secrets.js` that the tool results are
  checked against
- `skill-port` — bodies of the enabled skills for the system prompt
- `environment-port` — environment details for the environment block in the
  system prompt (issue #138): working directory, git yes/no, platform, system
  version, shell and today's date. They are determined in
  `main/adapters/environment-adapter.js` — the core itself sees neither
  `process.platform` nor the file system
- `memory-port` — the two `memory.md` files and the appending of individual
  entries (#166). Adapter: `main/adapters/memory-adapter.js`. **The paths are
  formed exclusively there**: the `remember` tool names only the level
  (`workspace` | `user`), never a path — which is why writing to `~/.snotra`
  does not soften the workspace boundary of the file tools. The adapter writes
  serially per file, so that two windows on the same folder do not overwrite
  each other. *Forget* names an entry by its line **and** its text, so a line
  that moved since the list was drawn cannot take another entry with it (#577).
- Both adapters below and the memory adapter read and write through
  `main/services/embedded-text-file.js` (#534): the folder's `AGENTS.md` and
  `.agents/memory.md` count only when their real path is a regular file inside
  the folder — a symlink that leads out is treated as absent and refused on
  write; the global files in the home folder only have to be regular files,
  because a dotfiles manager links them elsewhere. A read stops at its limit,
  a write goes to a temporary file next to the real target and is renamed onto
  it, and a read for a write that fails for any reason but a missing file
  writes nothing.
- `project-instructions-port` — the `AGENTS.md` files that were found, for the
  block with the project instructions (issue #212). Where they live is known
  only to `main/adapters/project-instructions-adapter.js`; the core sees neither
  `os.homedir()` nor the file system. Deliberately **without a cache and
  without a watcher**: these are three files that are read afresh per request —
  unlike the skill catalogue, which scans entire directories and parses front
  matter, and therefore needs both
- `knowledge-writer-port` — where `remember` writes (#1276):
  `main/adapters/knowledge-writer-adapter.js` puts a fact into the level's
  `memory.md` (through the memory port), a rule into
  `<workspace>/.agents/rules/<topic>.md` or `~/.snotra/rules/<topic>.md`, and the
  reader `team` into Snotra's own section at the end of the folder's
  `AGENTS.md` — never `~/.agents/` and never the global `AGENTS.md`. Its
  `describe` tells the card beforehand what will happen: the target, the rules
  file as it is, the entry `replaces` would remove, the targets the pills
  switch to, and what the open folder brings; a request it cannot write is
  refused there, before anyone is asked. A whole rules file it removes goes to
  the trash (`trashItem` of the core, #1696), never away for good: where there
  is no trash, or it refuses, the file stays
- `knowledge-files-port` — snapshots of the knowledge files around a shell or
  Python command (#1319): `main/adapters/knowledge-files-adapter.js` reads
  `AGENTS.md`, `.agents/memory.md`, `.agents/rules/**`, `.agents/skills/**` and
  the global ones under `~/.snotra` and `~/.agents` within limits, compares two
  snapshots into changes and a diff for the card, and puts a snapshot back on
  *Reset*. A folder that links out of the open folder is not followed
- `knowledge-journal-port` — the way back from what a hint did (#1278, #1279):
  `main/services/knowledge-journal.js` records every change Snotra made to a
  knowledge file — through `remember`, a file tool, or a shell or Python
  command the user kept — with the text before and after, keeps the last 50 in
  `<userData>/knowledge-journal.json`, and undoes changes only while every
  file still holds what they left. No list shows them (#1696): the renderer gets
  the ids of what a hint's action wrote, for its *Undo*
- `rules-port` — the rules files of the three sources, for the rules block and
  `load_rule` (#1275). `main/adapters/rules-adapter.js` lists the flat
  `*.md` files of `<workspace>/.agents/rules/`, `~/.snotra/rules/` and
  `~/.agents/rules/`, parses their front matter, contains the folder's files
  like `AGENTS.md` (#534), marks a `~/.agents` file that a `~/.snotra` file of
  the same name shadows, and reports what it did not read — files in
  subfolders, files past the limit of 50 a source. Like the `AGENTS.md` port,
  without a cache and without a watcher
- `file-tools-port` — the file tools as the tool registry calls them (#982):
  list, read, search, write, patch, load a skill, and writing a generated image.
  Each run answers with the JSON the model gets. `main/adapters/file-tools-adapter.js`
  hands on exactly these members of `main/services/fs-service.js`, which
  resolves every path and writes safely
- `image-generation-port` — an image from a prompt (#85); the service sits in
  `main/adapters/openai-image-generation-adapter.js` and the port stays narrow
  on purpose, because the services differ more than they look. Consumed by
  `application/tools/generate-image-tool.js`
- `image-processing-port` — cutting and scaling an image (#1478) for
  `view_image`; Electron's `nativeImage` does it in
  `main/electron/image-processing-adapter.js`, the core decides what to cut
  and how far to scale. Consumed by `application/tools/view-image-tool.js`
- `tool-image-store-port` — keeps the image `view_image` showed the model
  with the chat (#1478), so the tool line can show it again; the chat
  attachment store of #94 sits behind `main/adapters/tool-image-store-adapter.js`
- `web-search-port` — searching the internet (issue #63); the provider sits in
  the adapter alone (`main/adapters/tavily-web-search-adapter.js`), and the tool
  handler does not know it
- `url-fetch-port` — reading a web page as text (issue #95); address rules,
  redirects and limits live in the adapter
  (`main/adapters/http-url-fetch-adapter.js`), the address check itself in
  `shared/runtime/url-safety.js`
- `injection-flag-port` — a source that may flag a tool result as a likely
  prompt injection (#1011). After a call ran, the engine asks every source
  (`chat/injection-flagging.js`) and puts what they found on the tool row and
  nowhere else: neither the model, the policy nor a card reads it, and a source
  that throws contributes nothing. The built-in source is
  `chat/injection-detector.js`, which implements the port itself and is the
  engine's default; a `PostToolUse` hook (#927) is meant to become a second one
- `code-execution-port` — running a Python program (issue #86); interpreter
  detection, time limit and process-tree kill live in
  `main/services/python-runner-service.js`, which implements the port itself;
  its limits are in `shared/contracts/code-execution.js`. The PATH used for lookup and
  execution is not raised by the service itself: it comes in from outside as
  `readShellPath` (issue #111)
- `mcp-port` — listing and calling tools of external MCP servers (issue #106,
  part of #62). The core sees neither processes nor JSON-RPC: connection
  management (handshake, `tools/list`, `tools/call`, timeouts, cancellation,
  clean shutdown) lives in `main/services/mcp-service.js`, the line framing over
  stdin/stdout in `main/services/mcp-stdio-transport.js`, and the exchange with
  a remote server in `main/services/mcp-http-transport.js` (#341). Both
  transports offer the same interface — `start`, `request`, `notify`, `close`,
  `kill`, `stderrText`, `isAlive`, `onExit` — written down with the error
  helpers they share in `main/services/mcp-transport-errors.js`; the service
  picks one by the server's `transport` and reads the same above it. The
  separation is deliberate: consciously no `@modelcontextprotocol/sdk` as long
  as only `tools` are in play — the transport is the place where an SDK could
  dock later without port or core changing. Validation of the server
  configuration in `shared/contracts/mcp.js`.

  The HTTP transport follows Streamable HTTP of the 2025-06-18 specification
  with the built-in `fetch`: every message is a `POST` accepting JSON and SSE,
  the answer to a request comes as a JSON body or inside an SSE stream (which
  is cancelled as soon as the answer is in), a notification gets `202`. The
  `Mcp-Session-Id` handed out with the answer to `initialize` and the
  negotiated `MCP-Protocol-Version` ride along on every later message, and
  closing sends `DELETE`. A `404` on a known session ends the connection with
  `sessionExpired`: the service records it as stopped, not failed, runs a
  fresh `initialize` on the next need and retries a `tools/call` once, since
  the server refused it before running it. Redirects are followed by hand and
  only on the same origin, so the configured headers never travel to another
  host. Network and HTTP failures — TLS, DNS, refused, timeouts, `401`/`403`,
  an OAuth challenge, a non-MCP answer, a `405` from an older HTTP+SSE server —
  each get a catalogue message of their own, and the start of a refused JSON or
  text body stands in for the stderr excerpt. Not implemented: the optional
  `GET` stream, resuming with `Last-Event-ID`, the HTTP+SSE transport and OAuth.

  The transport stays free of MCP's meaning in both directions (CR-B16-02,
  -04): a request the server sends goes to an `onRequest` handler of the
  service, which answers `ping` and refuses everything else with "method not
  found"; a request we give up on — aborted or timed out — is reported through
  `onCancel`, and the service tells the server with `notifications/cancelled`
  (never for `initialize`). A server starts in its configured working
  directory, relative to the home folder, or in the home folder itself
  (CR-B16-06). On Windows `main/services/windows-command.js` finds a bare
  command over `PATH` and `PATHEXT` and starts a `.cmd`/`.bat` through
  `cmd.exe` with its arguments escaped for both of cmd's reads, so `npx` works
  (CR-B16-01).

  These tools reach the model through `main/adapters/mcp-adapter.js`, which
  translates them into registry definitions (issue #107). Four rules apply:

  * **Namespace** `mcp__<serverId>__<toolName>` — a foreign `read_file` can
    never shadow the built-in one. The double underscore is reserved as a
    separator, so server identifiers must not contain it.
  * **Risk classes**: always `execute` **and** `external`. An MCP tool is
    foreign code with unknown effect — planning does not know its target paths,
    so `targets` stays empty. The server's annotations may only tighten
    (`destructiveHint` adds `delete`); `readOnlyHint` is deliberately ignored,
    because otherwise the foreign server would decide how strictly we treat it.
    A consequence of that class choice: MCP calls can be approved neither for a
    session nor permanently — every single one is asked about.
  * **Errors are results**: a dead or unstartable server returns an error
    message as a tool result, not a throw. The chat keeps running.
  * **`title` is stripped from the schema** (issue #185): Pydantic servers
    attach a label to every property that merely repeats the field name
    (`session_id` → `"title": "Session Id"`). It tells the model nothing and
    costs in every round — on the heimat server, 72 of 204 schema tokens, a good
    third. `stripSchemaTitles` in `shared/contracts/mcp.js` clears them away
    when the catalogue is taken over. The walk is **schema-aware**, and that is
    the whole point: inside `properties`, `$defs` & co. the key is a *name*, not
    a keyword — a parameter actually called `title` (four of them at Atlassian,
    among them `confluence_get_page`) is left untouched. A naive walk over all
    objects would delete it and break the tool. `description` always stays; that
    is where what the model needs to know lives.

  Because MCP tools are only known at runtime, the `tool-port` has the optional
  `prepare()`: the engine calls it once per run, before the system prompt and
  the tool list are built. After that the list is fixed for that run.

  The server list lives in `mcp-servers.json` in the userData directory (issue
  #108), its own file as with the search service. Environment variables — and
  the headers of a remote server (#341), which go through the same code with
  their own names and limits — are stored there per key either as `{ enc }`
  (encrypted via `safeStorage`) or as `{ value }` (plain text) — **encrypted is
  the default**, plain text the deliberate exception per key. Whoever does not touch the checkbox has their
  token protected; forgetting must not be the expensive case. If encryption is
  not possible (Linux without a keyring), the server is **not** stored rather
  than putting a token down in plain text; the plain values alone could still be
  saved.

  A remote server's address needs `https`, except on loopback; private
  addresses are allowed because the user typed them, and credentials in the
  URL are refused in favour of an encrypted header. A save without a
  `transport` keeps the stored one with its address and headers (B16 review),
  so an older form cannot turn a remote server into a local one. A save that
  changes the endpoint — another address or another transport — switches the
  server off and empties `knownTools`: nothing accepted for one endpoint
  carries over to another (security concept §11). *Test connection* therefore
  works on a switched-off server too; `connect` closes it again right after,
  and `listTools` only lists enabled servers.

  This is operated from the kit's lists of MCP servers
  (`renderer/file-views/mcp-view.js`, #1691, #1696): the global one sets servers
  up, a workspace's switches them. Creating, editing and importing happen in the
  dialogs of `renderer/components/McpServerDialogs.js` (issue #109). Changes take
  effect **immediately** — the list belongs to main, that is where the secrets
  live, and a connection test needs the stored state anyway.

  A stored secret appears in the form only as a placeholder; whoever does not
  touch it sends `{ keep: true }` instead of a value the renderer does not even
  know. Focus alone changes nothing, and while the value is kept its name and
  its "secret" box stay locked — renaming it or storing it in plain text needs
  the value again. Main checks the same: a `keep` with nothing stored under its
  name, or one that would flip between secret and plain text, is refused rather
  than dropped, and an empty secret value counts as "no value" unless it would
  replace a stored secret (CR-B14-02).

  Two read paths, deliberately separate and nailed down in
  `test/infrastructure-boundaries.test.js`: `createMcpConfigStorePort` returns
  the display form without secrets and is what handlers and renderer reach;
  `createMcpSecretsPort` decrypts and is read only by `reload` in
  `main/services/mcp-settings.js`, which hands the result to the service that
  starts the processes. MCP secrets additionally feed into `readOwnSecrets`
  (`main/services/own-secrets.js`) — an MCP server could otherwise return its
  own token via a tool result — and are masked out of error messages and stderr
  excerpts (`main/services/mcp-status-masking.js`) before a status leaves the
  main process.
- `shell-execution-port` — running a command in the operating system's shell
  (issue #102); shell detection (POSIX as a login shell, so that the PATH from
  the user profile applies), time limit and process-tree kill live in
  `main/services/shell-runner-service.js`, which implements the port itself
  (limits in `shared/contracts/shell-execution.js`), the blocked effects as a pure check
  in `shared/runtime/shell-command-guard.js`

The shell service is at the same time the only place that starts a login shell
(issue #111). Its detection runs interactively on POSIX (`-ilc`), because zsh
reads `.zshrc` only for interactive shells and most PATH lines sit exactly
there; it reads the PATH along the way and remembers the result for the lifetime
of the app. Both execution services pass this PATH on to their child processes —
an Electron app started from Finder otherwise inherits only the sparse PATH of
the window server. Commands still run non-interactively, so that prompt output
does not end up in the result. On Windows the profile run is dropped: the PATH
there comes from the registry and the user environment. Composition wires this
in `main/composition/create-application.js` — the shell service is built before
the Python service, because the latter draws its PATH from it.

Both execution ports are deliberately cut equally narrow — one program or one
command in, output and exit code out, no state between two calls — and carry the
class `execute` in the registry: an approval before every run and switched off
as shipped (see `docs/security/security-concept.md`, section 9).

**Isolation** ([#329](https://github.com/kkrafft1999/snotra/issues/329)) lives
below the ports, in `main/services/sandbox-service.js`, and neither the core nor
the tool registry knows how it works. Both runners take the service as a
dependency and hand the argv they would spawn anyway to
`main/services/sandboxed-spawn.js`; with isolation it comes back as
`/bin/sh -c <wrapped>` (Seatbelt on macOS, bubblewrap on Linux, via
`@anthropic-ai/sandbox-runtime`), without it unchanged plus the reason. Three
things cross the boundary upwards: the request carries `workspaceRoot` and
`networkDomains`, the result carries `isolation`, and the planner asks
`describeSandbox()` so that the approval card shows the same state the run gets.
The domains of a call are derived once, in `shared/runtime/sandbox-domains.js`,
for card and run alike. The service decides availability by a self-test on
first need and serialises runs whose domain sets differ, because the proxy's
allowlist is process-wide.

**What the sandbox refused** ([#792](https://github.com/kkrafft1999/snotra/issues/792))
travels the other way. The runtime is started with its violation monitor
(Seatbelt's log on macOS, the seccomp observer on Linux; the proxy records
refused connections in either case), and each prepared run listens to the
runtime's violation store for its own `commandId` — the store keeps only the
last hundred of all runs. `main/services/sandbox-violations.js` parses the
three line dialects, drops the system queries every Seatbelt run makes, and
folds a cache's many writes into their folder. Linux reports write *attempts*,
checked against the rules the runtime had at start — before any workspace — so
each run checks them again against its own writable and protected folders.
Seatbelt's lines come through `log stream` and can trail the process by a few
hundred milliseconds under load; a failed run waits up to 600 ms for them, a
successful one 100 ms. Only a line that is a refusal ends that wait early: the
system queries reach the log first, and when any line counted, the refusal
behind them missed the run and no card came ([#906](https://github.com/kkrafft1999/snotra/issues/906)).
When the program itself reported a refused permission, no fixed time is long
enough: on a loaded machine `log stream` stalls for seconds and then hands over
everything at once ([#1633](https://github.com/kkrafft1999/snotra/issues/1633)).
Such a run waits for the monitor instead: the service has Seatbelt refuse a
write of its own, under a key of its own, and once that refusal has come
through, the run's have too — the kernel reported them first, and the stream
keeps that order. The same check runs at detection, so no command starts before
the monitor is seen to deliver; a run waits up to 10 s for a monitor seen to
work, 2 s for one that is not (yet). A stalled `log stream` also *drops*
messages once its buffer is full, and since the runtime's predicate was
evaluated by `log stream` itself, every message of every process filled it; the
patch narrows it to the kernel's messages (`processIdentifier == 0`), which the
system filters before handing anything over.
Waiting is not the whole story, though: the runtime's monitor read only the
first entry of every chunk `log stream` handed over, and under load several
arrive in one chunk — the rest were lost, often the very refusal a run was
about, however long it waited ([#881](https://github.com/kkrafft1999/snotra/issues/881)).
`scripts/patch-sandbox-runtime.js` therefore puts `snotraOnLogEntry` in front of
the monitor, which hands it one entry at a time, each deny line with the
command line under it; `test/sandbox-log-monitor.test.js` drives the installed
monitor with entries that arrive together and fails when an update of the
runtime moves the patched line. The runner puts the summary on
the result as `sandboxBlocked` and `annotate()` replaces the runtime's raw
`<sandbox_violations>` block in stderr with a short `<sandbox_blocked>` list for
the model. From there it takes the same road as the file changes of #348: the
handler reports it through `onSandboxBlocked`, the adapter returns it, the
engine sets it on the trace entry before the done line, and
`normalizeSandboxBlocked` in `shared/contracts/chat.js` cuts it to size wherever
it is stored. The renderer draws it as a box under the tool log
(`renderer/chat/sandboxBlocked.js`).

For a refused write or protected read the service also says what a card may
open (`allow` on each entry: the path itself and one folder up, never the home
folder, Snotra's storage, the protected or global-skill folders, or what the
runtime keeps unwritable anyway). The engine then asks after the run, at the
checkpoint `sandbox` of the ordinary approval port — `askUser` has no mode
check, so the card comes in *Auto* too — and on "allow" calls `tools.execute`
a second time with `sandboxGrants: { writePaths, readPaths }`, which the
handler, the runner and `planSpawn` hand to `prepare()` as extra `allowWrite`
and `allowRead` entries; `buildConfig` checks them once more. On Linux a
granted folder that does not exist yet is made first, because bubblewrap skips
missing paths. "For this session" is a session grant with a `sandbox` path:
`sessionGrants.sandboxPaths(scopeKey)` feeds every later run of the chat, the
Security page lists and revokes it like any other, and `find()` never matches
it, so it allows no tool call. The answer carries the chosen path per
resource; the adapter and the engine accept only what the card offered. What
was decided goes on the trace as `sandboxDecision` and into the box. A denial
is remembered under `${planKey}#sandbox`: the same command again ends the run.

A **connection** to a host outside the run's domains is asked about while the
command waits for it (#792, step 3). The service passes `askNetwork` to
`SandboxManager.initialize()` as the runtime's ask callback; the proxy holds
the connection until it resolves. Which command opened the connection is known
inside the runtime (`encodedCommand`, from the proxy credentials) but was not
handed to the callback — `scripts/patch-sandbox-runtime.js` adds it after every
install, and a test in `test/sandbox-live-network.test.js`
fails when an update moves the line. `askNetwork` looks the key up among the
runs between `prepare()` and `release()`; a connection without a key, or of a
command that has ended, is refused without asking. Each run has a small state
of its own (`createLiveRun`): one question at a time, the same host asked once,
an allowed `*.domain` covering the hosts queued behind it, nothing asked after a
denial. The question goes to the handler the runner got as
`onSandboxNetworkAsk` — the engine's `askLiveConnection`, which shows the card
at the same `sandbox` checkpoint with `live: true` (how long it waited, the
hosts open already, what the command printed so far through child-run's
`exposeOutput`). "For this session" is a session grant of kind `network`, and
`sandboxPaths()` hands its hosts on as `grants.hosts`, which `runDomains()`
adds to the run's `allowedDomains` — and so to the gate key. When the process
ends while a question is open, `blocked()` aborts it first: the card expires
with `sandbox_run_ended`, the runtime records the refusal under the command
key (as "permission prompt failed", read as "not on the allow list"), and the
card after the run offers the host with a retry like a write. What was decided
while the command ran goes on the trace as `sandboxLive` and to the model as
`sandbox_connections`; after a denial there is no card after the run.

Both cards are driven end to end in `e2e/sandbox-approval.test.mjs`, with the
real app, the real sandbox and its proxy: a write outside the folder allowed
after the run and run again, a connection allowed while curl waits, one denied
with Esc. They run in "Auto", or in "Smart" where there is no encrypted
storage for "Auto" (a Linux runner without a keyring). The test is skipped on
Windows; a missing sandbox elsewhere skips it only off CI.

The **file tools outside the open folder** (#792, step 4) ask on the same
kind of card, before the call. `fs-service.resolveToolPath` expands `~/`
(`homeDir`) and, for a path outside the workspace, either maps it to a root
the user opened (`outsideRoots`: a folder, or a file as its folder plus that
one name, compared as given and by realpath, so a link out of it stays
closed) or reports it with `code: 'outside_workspace'` and the absolute path.
The planner turns such a report into a target with `outside.offers` — what
`main/services/outside-access.js` allows: exactly the file or folder and the
folder around it (`widerFolder`), never a disk's root, the home folder or
above, Snotra's storage, a folder around a place with credentials, and for
writing no place with credentials, global skill folder or shell start-up file,
all checked by realpath too. What may not be offered stays the hard limit it
was. The engine checks the policy first (a block rule still blocks), then
`openOutsidePaths` shows the card with `before: true`; it is the call's
approval in every mode, with the access card's preview. On allow it plans
again with the grant (`outsideGrants` in the plan and execute context, which
the planner and the adapter check again and turn into roots) and runs only if
the classes and the targets' versions are what the card showed. "For this
session" is a session grant of kind `outsideRead` / `outsideWrite`, handed on
by `sandboxPaths().outside`. Paths through a granted root are reported with
the root as prefix, so the model reads absolute paths and no rule of the open
folder matches them (`rulePaths` stay absolute). The decision goes on the
trace as `sandboxOutside` — with `folder` and `sensitive` when the card said
so — and into the box under the tool log; a denial is remembered under
`${planKey}#sandbox` like the other sandbox cards. A box that holds only such
answers folds to one line (`sandboxBlocked.js`) and carries, open, what the
decided card said: the sentence it asked, the consequence and the reason.
The same holds for the other sandbox cards: a box whose every refusal was
answered — `sandboxDecision` allowed or denied without a refusal on the
retry, a connection turned down or let through while it waited — folds too,
and names what the card opened (`sandboxDecision.paths`). Once the trace holds
a card's answer (`sandboxAnswerRecorded`), `ToolApprovalCard.retireRecorded`
takes the card away, so the box is the one record — drawn from the stored
trace, it also outlives the next turn and a restart. An expired card, or one
the command gave up on, is no answer and stays. Decided cards of every other kind
keep the message they arrived in (`entry.owner`) across later runs and leave
only with their chat.

Any approval card that arrives **out of sight** (#792, step 5) — Snotra not
focused (`document.hasFocus()`), or the card's chat not the one on screen —
makes `ToolApprovalCard` ask main for a system notification
(`approvalNotification:show`): the chat as title (its stored title, or the
first message as the history shows it), the card's headline as text, in the
interface language. `main/services/approval-notifier.js` shows it with
Electron's `Notification` unless *Notify me when Snotra waits for my approval*
(`approvalNotificationsEnabled`, on by default) is off, keeps one per card and
at most 50, and on a click restores and focuses the window and sends
`approvalNotification:open` with the chat, which `app.js` opens through the
history panel. A card that is decided or expires closes its notification. The
history row's *Needs your approval* mark (#320) is unchanged and stays the
signal inside the window.

The **per-workspace opt-out** ([#357](https://github.com/kkrafft1999/snotra/issues/357))
is policy, not isolation, and lives in the signed policy file next to the rules
(`main/services/tool-policy-store.js`, a list of canonical roots). The planner
reads it through `isSandboxDisabled(root)`, puts it on the plan
(`plan.sandbox`, part of the plan key) and checks it again in `verifyTargets`,
so a switch flipped between card and run voids the call. The handler passes
`sandboxDisabled` from the approved plan to the runner, where `planSpawn` then
does not ask the service at all and reports the reason `workspace`. The
tool-permission state tells the renderer whether an offered execution tool
would run unisolated (`executionIsolation`, with `pending` while the detection
has not answered yet). The mode pill warns on it in "Auto" (#396), in the words
of `describeModePill`. In any mode the row *Sandbox* of the kit's settings shows
it with a shield (`sandboxStatus` in `workspace-page-view.js`); until #1691 that
shield stood next to the folder's name at the top of the sidebar (#398).

**Program allowances** ([#408](https://github.com/kkrafft1999/snotra/issues/408))
widen the sandbox for one program — in one workspace or, since
[#1119](https://github.com/kkrafft1999/snotra/issues/1119), in every workspace:
domains, writable folders and, on macOS, the trust service
(`enableWeakerNetworkIsolation`). The
entry format is shared (`shared/contracts/program-allowances.js`) and stored in
the signed policy file. `main/services/program-allowances-service.js` resolves
programs through the shell's PATH, checks folders against Snotra's storage and
the sandbox's unreadable paths, and matches a command: one simple command
(`shared/runtime/simple-command.js`) whose program is the same real file. The
planner calls it through `matchProgramAllowance`, puts the result on
`plan.sandbox.allowance` (with the line rewritten to the absolute path, part of
the plan key) or `plan.sandbox.allowanceSkipped`, and re-checks the stored
entry in `verifyTargets`. The `shell_execute` handler hands the plan's
allowance to the runner; `planSpawn` passes folders and trustd to
`sandbox.prepare`, whose `buildConfig` adds them. The list lives in
`renderer/file-views/commands-view.js`, the dialog in
`renderer/components/ProgramAllowanceDialog.js`; widening goes through a
native confirmation in `main/services/tool-permission-service.js`.

An allowance can carry **credentials**
([#1262](https://github.com/kkrafft1999/snotra/issues/1262)): variable names
with an id each. The values sit encrypted in the policy file's
`allowanceSecrets`, by id, pruned with the allowances in
`normalizePolicyPayload`; `prepareEntry` gives a new value a new id and hands
it to `toolPolicyStore.setProgramAllowance` apart from the entry, which
encrypts it. The plan carries names and ids; the shell runner reads the values
through `toolPolicyStore.readAllowanceCredentials` for an isolated run only,
adds them to the run's environment (plus an empty `GH_CONFIG_DIR` /
`GLAB_CONFIG_DIR`, `lockedConfigDirVariable`) and masks them in what it
returns with `redactOwnSecrets`. `readAllowanceSecretValues` adds them to the
own secrets (`services/own-secrets.js`).

**Scopes of the sandbox grants**
([#1119](https://github.com/kkrafft1999/snotra/issues/1119)). The policy file
holds the sandbox switch, the hosts kept open and the program allowances per
workspace (`unsandboxedWorkspaces`, `workspaceHosts`,
`workspaceProgramAllowances`), program allowances and hosts for every
workspace (`programAllowances` — the list every allowance was in before, so an
older file needs no rewrite — and `globalHosts`). A global and a workspace allowance
for the same program add up in that workspace
(`combineProgramAllowances`); the store refuses a pair that would hold more
than one allowance's worth. `readProgramAllowances(root)` gives a run what
applies in its workspace. The kit's lists read `getSandboxOverview`; main
accepts a change only for a root it already holds a sandbox setting for, or the
open one.

Both network tools are marked in the registry as `requiresWorkspace: false`
(issue #96): the engine no longer builds the tool list wholesale only with an
open project folder, but filters per tool.

**Infrastructure ports** (`src/main/ports/`) — implemented by adapters,
injected via composition:

- Storage: `llm-config-store-port`, `ui-prefs-store-port`,
  `chat-history-store-port`, `workspace-folder-store-port`,
  `provider-secrets-port`
- Runtime: `provider-runtime-port`, `provider-catalog-port`,
  `provider-model-listing-port`, `credential-port`, `filesystem-port`,
  `speech-port`, `update-port`

The web search key and the MCP stores are narrowed in
`adapters/persistence-store-adapters.js` (`createWebSearchStorePort`,
`createMcpConfigStorePort`, `createMcpSecretsPort`) without a typedef of their
own in `ports/`. A typedef lists every member its adapter provides; the type
check holds every adapter in `src/main/adapters/` to that, and
`test/filesystem-port-typedef.test.js` holds `filesystem-port` to it in both
directions.

### Self-update: three steps, three modules

The `update-port` is deliberately not a single "update yourself", but
`checkForUpdate` / `downloadUpdate` / `installUpdate` plus cancellation. The
reason is the requirement itself (issue #232): the user confirms downloading and
installing separately and can step out in between — a combined call could not
express that.

Behind it sit three modules in `services/`, separated by what can go wrong in
each:

- `update-targets.js` — **pure**, without file system and processes. Answers
  "what kind of installation is running here" (macOS bundle, a Mac bundle
  running read-only from the disk image or under App Translocation, Windows
  directory, AppImage, extracted Linux directory, system package, development
  build) and
  "which release asset fits it". This decision comes out differently on every
  platform and can be tried out safely on none, which is why it stands on its own
  as a pure function.
- `update-download.js` — stream to disk, with progress and real cancellation.
  Downloads only from `github.com` or `*.githubusercontent.com` over HTTPS —
  the address it asks for and the one GitHub redirects it to — and discards a
  file whose length does not match the announced one, or whose SHA-256 differs
  from the `digest` GitHub lists for the asset (#569, #573); a torso must not
  pass as a finished download on the next attempt. Cancellation covers the
  whole step from the click on, including the fresh check of the release that
  precedes the transfer (#568).
- `update-installer.js` — the replacement. The new version is fully unpacked
  **next to** the old one and, where it has an inside to look at, verified
  there — on macOS the DMG's own checksum, the bundle identifier and the
  version in `Info.plist`; in a Windows or Linux folder the product name and
  version in the `package.json` inside `resources/app.asar` (#569). A single
  AppImage has no inside: it is checked by the SHA-256 of the download alone
  and swapped in without a look at its content. Then the swap, and here the
  platforms differ:
  * **macOS** — this process itself renames the old bundle aside and the new
    one into place before it quits; the rename is undone if the second step
    fails. The detached shell script then waits for this process to end and
    opens the new bundle.
  * **Windows, a Linux folder and the AppImage** — a detached helper script
    waits for this process to end, renames and restarts. It would not work
    inside the running process: on Windows the `.exe` is locked, on Linux the
    AppImage is mounted as a file system inside its own process. On Windows the
    helper starts in two stages (#654): a child that Node spawns without
    `detached` is killed together with the app, so that child only starts the
    swap script with `Start-Process` and waits until the script reports that it
    runs. The app quits only then, and can still report a helper that did not
    start.

  Every helper reports to the user data folder, which no update replaces
  (#442, #1003): it logs each step to `update-install.log`, and when the
  update fails it leaves `update-install-failed.json` — version, reason, log
  path and the `stage` (`swap` or `start`) — puts the old version back and
  starts it. The next start reads that file and shows the
  reason next to the same update, which is offered again.

  On every platform the backup also outlives the start of the new version
  (#1003, on Windows #1067). Before it launches the new version, the helper
  writes `update-install-pending.json`; the new version removes it once its
  main window is open (`confirmInstallStarted`). Only then does the helper
  delete the backup. If the new process ends first, or nothing happens within
  two minutes, the helper ends it, puts the old version back and starts that
  one. On Windows the entries the user kept in the app folder (the downloaded
  ZIP, say) move into the new folder only after that confirmation, so a
  rollback finds them where they were.

  The scripts themselves are built as plain strings and tested as such; the
  POSIX helpers additionally run for real against stand-ins for the app
  (`test/update-installer-posix.test.js`), the Windows swap on the Windows
  runner against a small compiled stand-in `.exe` that confirms, ends early or
  hangs (`test/update-installer-windows.test.js`).

The address of the package never leaves the main process: from `checkForUpdate`
the renderer learns only name and size, and triggers the download without
parameters.

The **skill service** (`services/skills-service.js`) scans the four skill
sources — the built-in system skills from `system-skills/` in the app bundle,
`.agents/skills/` in the workspace, and in the home directory `~/.snotra/skills/`
and `~/.agents/skills/`; directories belonging to other tools such as `.claude/`
stay unread — and is passed into the chat engine through
`adapters/skills-adapter.js` as a narrow `skill-port`.

`~/.snotra/` is Snotra's **own user directory**: the root for user-wide data that
belongs to Snotra and for which no vendor-neutral standard exists (issue #251).
`.agents/` stays reserved for what tools have agreed on. Since #251,
`~/.snotra/skills/` is the standard location for global skills and takes
precedence over the legacy location `~/.agents/skills/`; the workspace remains
the strongest folder source. Nothing is created and nothing is migrated — a
missing directory is no more an error than anything else.

**A switch-on is bound to where it was made** (#576). The UI preferences keep
two lists: `activeSkills` for system and global skills, and
`activeWorkspaceSkills` with one entry per workspace root for that folder's own
skills. The renderer only sends the names it shows ticked; the settings handler
binds each to the skill that is usable in the open folder
(`skillsService.bindSelection`) and keeps what that catalogue cannot see —
another folder's list, a global name whose skill is shadowed there. A name in
the global list therefore never switches on a workspace skill: a cloned
repository with `.agents/skills/<name>` would otherwise inherit the user's
choice of their own skill of that name. Where a folder skill shadows a
switched-on global one, neither is on in that folder until its own skill is
ticked there. It is strictly
separated from the `userData` folder: that is Electron-managed app state and off
limits for tools. Parsing the front matter lives as a pure function in
`shared/runtime/skill-frontmatter.js`, the enums and DTOs in
`shared/contracts/skills.js`.

**Snotra writes skills into the open folder only** (#160). No tool gets a new
root for it: `.agents/skills/<name>/` lies inside the workspace, so the
ordinary write tools reach it under the ordinary approval, while `skill:` paths
and the global skill folders stay refused for every write (#548). A skill
becomes global when the user moves it to `~/.snotra/skills/` — a step outside
the model's reach on purpose, because a global skill sits in the prompt of every
folder. Two pieces make this usable rather than merely possible:
`checkSkillDocument` in `skill-frontmatter.js` is the one validity check, used
by the catalogue scan and by `workspace-tool-adapter.js`, which re-reads every
`.agents/skills/<name>/SKILL.md` a successful write touched and adds a
`skill_check` to the tool result; and the system skill `snotra-skill-authoring`
tells the model where and how to write. The log labels such a write as part of
the skill (`shared/presentation/tool-display.js`) and counts it in a category
of its own, `skill-write` (`entryToolCategory` in
`shared/contracts/tool-categories.js`, from the descriptor's `write`), so the
collapsed summary reads "1 skill file written" rather than hiding the skill
behind "1 file written".

### One watcher, two consumers

That the app notices what happens **next to** it in the file system is the work
of a single service: `services/directory-watcher.js`. It encapsulates the
dearly-paid quirks of `fs.watch` — missing target directories, a disappearing
watch root (macOS goes silent, Windows fires endlessly), event avalanches
(debouncing with a maximum window), `error` events without listeners, and
re-arming after a lost event (issues
[#126](https://github.com/kkrafft1999/snotra/issues/126),
[#155](https://github.com/kkrafft1999/snotra/issues/155)). A folder switch drops
whatever was still waiting to be reported for the folder just left
([#650](https://github.com/kkrafft1999/snotra/issues/650)).

What it does on each platform
([#648](https://github.com/kkrafft1999/snotra/issues/648)):

- **macOS and Windows** — one native `fs.watch(…, { recursive: true })` per
  target (FSEvents, `ReadDirectoryChangesW`). It costs one handle whatever the
  size of the folder, and it reports by path, so a file replaced by rename is
  reported like any other.
- **Linux** — watched folder by folder. Node's `recursive: true` is an emulation
  there: it puts an inotify watch on every file and every folder, `node_modules/`
  included, loses every file once it has been replaced by rename (an atomic
  write, an editor save, git's `HEAD.lock` → `HEAD`), and returns a partial
  watcher without a word when the kernel's watch budget runs out. Instead, every
  folder gets one plain watch — inotify reports a change to a child by its name,
  whatever happens to the child's inode. A folder that a rename brings in gets a
  watch, and its content is reported, since it may have filled up before the
  watch was set; one that goes loses its watch and those below it. The walk is
  asynchronous and breadth first, follows no symbolic links, keeps out of the
  folders the consumer names (`folderPolicy`), and stops at
  `LIMITS.MAX_WATCHED_DIRECTORIES` folders per target. At that cap, or when the
  kernel has no watch left (`ENOSPC`, `EMFILE`), the service says so through
  `onError` and reports `complete: false`, so the tree reloads coarsely and
  shows what is there at that moment. That is as far as it goes: the folders
  skipped at the limit stay without a watch until the watch is set up afresh,
  the next time the folder is opened, and what changes in them until then is
  not reported. A folder that goes frees its watch for the next new one. A
  folder's own events — a chmod, its removal, its move — arrive at its watch
  under its own name, as if a child of that name had changed; unless such a
  child exists, they count as an event on the folder itself.

`onError` always names the folder whose watch failed. `services/watcher-warning.js`
writes it to the log, at most one line per watcher and minute, with a count of
what it held back since.

On top of it sit two thin shells that only say *what* is being watched:

- `services/skills-watcher.js` — `.agents/skills` in the workspace as well as
  `~/.snotra/skills` and `~/.agents/skills` in the home directory, each with an
  ancestor chain (the directories are usually missing). Reports without a
  payload; the skill catalogue is read completely afresh anyway. It follows
  only the open folder, so a folder switch also drops the cached scans — a
  folder that comes back is read afresh instead of from a scan nothing watched
  (#578).
- `services/workspace-watcher.js` — the project folder, recursively and without a
  chain upwards. It reports the affected **folders**, so that the file tree does
  not have to reload everything on every event (issue
  [#158](https://github.com/kkrafft1999/snotra/issues/158)). An ignore list keeps
  the events from the contents of `node_modules/` and `.git/` out, whatever the
  case of the folder name, as the listing hides `.GIT` too — on Linux it
  also keeps the watches out of those folders, so a `node_modules/` of 20,000
  files costs none, and `.git` gets one watch of its own without its subfolders.
  Beyond that it ignores exactly the entries the listing never shows (`.git`,
  `.DS_Store`, `Thumbs.db`, `desktop.ini`), from the one definition in
  `shared/runtime/hidden-entries.js`; an editor's `notes.md~` is listed, so it
  is reported too (#650). `.git/HEAD`, `.git/index` and `.git/ORIG_HEAD`
  deliberately get through — they are the sign of a branch switch, a merge or a
  rebase and report as `complete: false`, whereupon the renderer reloads once,
  more coarsely, instead of a hundred times individually.

The path to the tree: `fs:tree-changed`
(`shared/contracts/workspace-tree.js`) → `FileTree.js` reloads the reported
folders, but only the currently visible ones, and only if their content has
actually changed. Selection, keyboard focus and scroll position are saved before
the redraw and restored afterwards. A folder that was open before and has been
closed since keeps its rows and hears none of these reports, so opening it
again shows those rows at once and then compares them with the disk, in the
same queue, redrawing only when the listing moved on
([#1017](https://github.com/kkrafft1999/snotra/issues/1017)). A file merged in
from a worktree while its folder was closed is the case that showed the gap.
The file on show in the preview does not wait for that: when a report concerns
its collapsed folder, the tree lists that folder by path, closes the preview if
the file is gone and reads it again otherwise
([#1018](https://github.com/kkrafft1999/snotra/issues/1018)).

Every other rebuild of rows takes the same road
([#636](https://github.com/kkrafft1999/snotra/issues/636)): an agent's write, a
delete from the context menu, a move, an import, a folder's first expansion and
the folder switch itself all run through one queue in `FileTree.js`, the
redraws through the one that keeps the view. Two rebuilds side by side would
both clear a container before either appends, and every row would show twice.
A folder switch that a newer one overtakes stops after its next await and
draws and reports nothing
([#633](https://github.com/kkrafft1999/snotra/issues/633)). Main's side of a
switch runs one step at a time — an activation and the announcement to the
chat never overlap — and the number that decides who is current is taken in
the activation's step, so no older call announces a folder main has already
left. The folder left is cleared at once, and a listing still running for it
is no longer waited for, so a share that does not answer holds up no folder
picked after it. A folder whose listing takes longer than 150 ms shows that it is loading —
a ring in its arrow's slot, or for the project folder a note in the tree's
place. A folder that cannot
be listed is not drawn empty: `readDirectory` returns `unreadable` with a reason
(`permission`, `missing`, `refused`, `failed`), and the tree puts a note from the
catalogue in its place
([#639](https://github.com/kkrafft1999/snotra/issues/639)).

## Workspace images in the chat

An image produced by the model (`![Diagram](diagram.png)`) lives in the project
folder and thus outside the app origin. The renderer's CSP allows
`img-src 'self' data:` — so it is loaded **not** through a custom protocol, but
over IPC as a `data:` URI (issue
[#244](https://github.com/kkrafft1999/snotra/issues/244)). That saves both a CSP
relaxation and a `protocol.handle` registration; the price is base64 in memory
and no browser caching, against which stand a 10 MB size limit and a small cache
in the renderer.

The path: after sanitizing, `ChatStream.js` calls `applyWorkspaceImages`
(`renderer/chat/workspaceImages.js`) on the finished `<img>` nodes in the DOM —
never by string replacement in the HTML; DOMPurify runs first, unchanged. The
`src` there is a **URL, not a file path**: `marked` percent-encodes what must not
stand raw in a URL, so `C:\ws\plot.png` becomes `C:%5Cws%5Cplot.png` and
`images/grün.png` becomes `images/gr%C3%BCn.png`. Without the reversal in
`decodeWorkspaceImageSource`, the main process would find no file containing a
space, an umlaut or a Windows separator. From there `fs:readWorkspaceImage` goes
to `fs-service.readWorkspaceImage`, which resolves the path (relative or
absolute) against the active workspace, checks it lexically **and** via
`realpath`, determines the type from the file content (PNG, JPEG, GIF, WebP by
their signature; SVG, since [#345](https://github.com/kkrafft1999/snotra/issues/345),
by its root element) and limits the size. An SVG is only ever shown through
`<img>`, where no script in it runs and no reference in it is fetched. Back comes `{ mime, base64 }` or a reason from
`shared/contracts/workspace-image.js`, out of which the renderer builds a
designed placeholder.

**One exception in the sanitizer**, the only one at this point: DOMPurify allows
only known URL schemes and throws everything else away. A Windows path
`D:\ws\plot.png` looks to that check like a scheme `d:` — the `src` disappears,
while `/Users/…` passes without complaint on macOS and Linux. An
`uponSanitizeAttribute` hook in `renderer/utils/helpers.js` therefore holds on to
exactly this one case: only `<img src>`, only a real drive path
(`isWindowsDrivePath`). It opens nothing — the value is never loaded but replaced
by a `data:` URI or a placeholder; and even if that did not happen,
`img-src 'self' data:` does not permit a `d:`, and the path is checked in the
main process anyway. Without it there would never be an image via an absolute
path on Windows.

**`<img>` is the only element that keeps a URL** ([#423](https://github.com/kkrafft1999/snotra/issues/423)).
The HTML profile allows more that loads on its own: `<video>`/`<audio>` with
`<source>` and `<track>`, a `poster`, `<input type="image">`, a table's
`background`. Each of them would read a local file past the main process
while the page came from `file:`, where `'self'` covered the disk. Since
[#1012](https://github.com/kkrafft1999/snotra/issues/1012) the page comes from
`snotra-app://app/` and Chromium refuses it a `file:` URL anyway; the sanitizer
stays the first barrier. So it forbids the media tags and `picture`,
drops `poster` and `background`, and the same hook
removes `src` from every element but `<img>`; `<input>` itself has to stay, the
task lists render their checkboxes with it. The CSP says `media-src 'none'`:
the voice recording records a stream and never plays one back.

Two quirks hang on streaming: while the answer is running, `scheduleStreamRender`
draws it anew on every animation frame — which is why images get only a calm
placeholder until the end. And completion cancels the still pending frame
(`cancelStreamRender`), because it would otherwise write the intermediate state
back over the image that was just loaded.

**What a frame and a switch render**
([#998](https://github.com/kkrafft1999/snotra/issues/998)). A frame of a
streaming answer renders only its open block: `closedMarkdownLength` in
`renderer/utils/helpers.js` says how much of the answer no further text can
change, those blocks go on screen once and stay, and the rest goes through
`marked` and DOMPurify again. Before, every frame rendered the whole answer so
far, so the cost per frame grew with its length. A cut counts only after a blank
line and once the next block's first line is complete; raw HTML and link
definitions render the answer whole on every frame, as before, because cut
apart they would come out differently. Each piece is sanitized on its own and
appended as nodes, never as a string glued to the next one. When the run
settles, the whole answer is rendered once more. Finished answers are rendered
once and kept in a cache keyed by their Markdown (`renderFinishedAnswer` in
`ChatStream.js`, up to 2 MB of Markdown, oldest out first): a chat switch, which
draws every message again, copies their nodes with `importNode` instead of
parsing and sanitizing them again. The images are resolved on the copy, against
the folder open at the time.

## Workspace management in the main process

The **active workspace** is the trust boundary of the file system: all file tools
and the IPC file accesses resolve relative paths against it. It therefore lives
exclusively in the main process (`main/workspace-state.js`) and is set only by
`services/workspace-activation.js` (issue
[#68](https://github.com/kkrafft1999/snotra/issues/68)):

- `activateChosenFolder` — after a real selection in the native folder dialog.
  Only this path accepts a previously unknown path; it checks that it is an
  existing folder, writes `last-folder.json` and the history, and activates it.
  Only afterwards does the dialog handler (`ipc/dialog-handlers.js`) return the
  activated path to the renderer.
- `activateKnownFolder` — for the history menu, the welcome chips and the restore
  at startup (`SETTINGS_ACTIVATE_FOLDER`). The path that is passed in must be
  stored in the re-validated history or as the last opened folder, otherwise the
  previous root stays in place.

### Import from outside: the one deliberately asymmetric check

The drop from Finder/Explorer into the file tree (issue
[#101](https://github.com/kkrafft1999/snotra/issues/101)) is the first route on
which a path from **outside** the workspace has an effect. It therefore gets its
own channels instead of an extension of `fs:moveItem` — there
`adapters/filesystem-ipc-adapter.js` checks source *and* target via `boundPath()`,
and that is meant to stay:

- `fs:inspectImport` — counts folders, files and bytes, without writing.
- `fs:importItems` — confirms natively and copies.

**Where the source comes from** (issue
[#646](https://github.com/kkrafft1999/snotra/issues/646)): the page cannot name
one. `FileTree.js` hands the preload the dropped `File` objects, and the preload
resolves each path itself with `webUtils.getPathForFile` — Electron's documented
pattern for a sandboxed preload behind `contextBridge`. A string, an object that
only looks like a `File`, or a `File` the page made has no path there and is
dropped; a drop with nothing from the file system in it does not reach main at
all. Between preload and main the channel still carries path strings, so main
keeps every check below: page script cannot choose those strings, but a
renderer process compromised below the page could.

In the adapter only the **target** goes through `boundPath()` (realpath-checked).
The **source** is deliberately not checked against the workspace — that is
exactly what the channel is for — but it must be absolute, and neither its
written nor its real path (`fs.realpath`) may match
`shared/runtime/sensitive-paths.js`; a hit rejects the drop, so `~/k8s → ~/.kube`
does not pass as `k8s/config`. The rest lives in `services/fs-service.js`:
`inspectImportSources` counts recursively (symlinks, sensitive names and
anything that is neither a regular file nor a folder — pipes, sockets, devices —
are counted and skipped, not followed), `importExternalItems` copies with
`fs.cp` — copies, not moves, because `fs.rename` only works within one file
system, and deleting the source outside would not be recoverable. Both routes
share the collision scheme `name (2).ext` via `findFreeTargetPath`; within one
drop the names handed out compare case-insensitively on macOS and Windows, where
`README.md` and `readme.md` are the same file. The copy is all or nothing: a
folder target is created exclusively before it is filled, files are copied with
`COPYFILE_EXCL`, and when one target fails, what this import created is removed
again — never what was there before. The limits (`MAX_IMPORT_ENTRIES`,
`MAX_IMPORT_TOTAL_BYTES`) live in `shared/limits.js`; exceeding one rejects the
whole drop instead of copying half of it. Confirmation happens natively in
`ipc/fs-handlers.js` via `dialog.showMessageBox`, with the skipped entries named
in it — the renderer only triggers it, see `docs/security/security-concept.md` §5.

### Context menu of the file tree

`electron/file-context-menu.js` builds the native menu (open, new file, new
folder, reveal, information, rename, delete). The renderer only triggers it via `fs:showFileContextMenu`
and sends nothing but the path; the handler checks it with the adapter's
`resolveCheckedWorkspacePath()` (realpath-checked, not fs-service's lexical
`resolveWorkspacePath`), exactly as sent — a name may end in a space, and only
paths the model types are trimmed. Whether the path is a folder the handler
looks up itself with `lstat` (issue
[#649](https://github.com/kkrafft1999/snotra/issues/649)): it decides whether
"Open" is offered and how the delete confirmation words it, and that
confirmation is a safeguard against a compromised renderer. A symlink counts as
a link — "Open" is offered, and the trash takes the link, not its target.

**"Open"** hands the path to `shell.openPath`. For a document that means "show
it in its app"; for a program or script it means "run it", with the user's full
rights and outside the shell switch (#102) and the sandbox (#329). So before
`openPath` the menu checks the target — by extension per platform
(`LAUNCHABLE_EXTENSIONS`: `.exe`, `.bat`, `.ps1`, `.lnk`, `.url`, `.py` … on
Windows, plus `PATHEXT`; `.app`, `.command`, `.sh`, `.pkg`, `.scpt`, `.py` … on
macOS; `.desktop`, `.sh`, `.AppImage` … on Linux), following a link to what it
points to, and on macOS and Linux a regular file *without* an extension that has
an execute bit (a `report.pdf` from an exFAT stick, where everything is 0777,
opens by its type and does not ask) — and asks natively first,
"Cancel" as default and Escape answer. Files Snotra writes carry no
Mark-of-the-Web and no quarantine attribute, so SmartScreen and Gatekeeper would
not ask. A failed `openPath` (no app for the type) shows an error box. Every
click that opens a dialog is guarded against a rejection, which would otherwise
take down the main process when the window closes while the dialog is up.

**New file, new folder, rename** (issue
[#349](https://github.com/kkrafft1999/snotra/issues/349)) are split between the
two sides. The menu entries do nothing on disk: they push `fs:begin-create`
(`{ path, kind }` — the folder itself, or a file's folder) or `fs:begin-rename`
(`{ path }`) to the renderer, which opens a name field in the tree. The name
comes back over `fs:createItem` / `fs:renameItem`; the adapter binds the folder
or the entry to the workspace like every other path and refuses the workspace
folder itself (`reason: 'root'`), and fs-service checks the name with
`shared/contracts/item-name.js` — the same rule the renderer applies while the
user types, the strictest of the three platforms on all three (no separators,
no `.`/`..`, nothing Windows refuses, at most 255 bytes). A file is created with
`wx` and a folder with a non-recursive `mkdir`, so an existing name fails in the
same call that would create it. A rename refuses an existing name unless it is
the same inode — a case-only rename on APFS or NTFS —, which goes through a
temporary name so the new spelling shows on every platform. Failures carry a
`reason` code for the renderer to word, next to the system's message. While the
field is open it holds the tree's queue (#636), so a watcher report cannot
redraw the field away; the open folder's own menu, from the empty space below
the rows, offers "New" but neither rename nor delete.

The information behind it lives in `services/file-info.js` (issue
[#123](https://github.com/kkrafft1999/snotra/issues/123)) and returns the
facts already worded in the interface language. Since
[#849](https://github.com/kkrafft1999/snotra/issues/849) the menu pushes them as
`fs:show-info` (`{ itemPath, name, path, kind, type, summary, details,
revealLabel }`) and the renderer draws Snotra's own dialog
(`components/FileInfoDialog.js`): a header card with name, type and size, the
path with a copy button, the rest as a list. Copying goes over
`shell:writeClipboardText`; "Reveal" comes back as `fs:revealItem`, which binds
the path to the workspace like every other fs channel before it reaches
`shell.showItemInFolder`. Only when no window can take the push does the old
`dialog.showMessageBox` with the flat field list stand in. Three decisions in
the information itself are deliberate:

- **Folders are not counted recursively.** What is shown is the number of
  *direct* entries; summing up everything below can become arbitrarily expensive
  on `node_modules`, and a dialog must not wait for that.
- **Formatting without `Intl`.** Thousands separators and `21.09.2026, 14:32` are
  produced by hand, so that the output does not depend on the ICU equipment of
  the respective Node version. Values that do not exist or that sit on the epoch
  — `birthtime` is often 0 on Linux/ext4 — become "unbekannt" (unknown) instead of
  "01.01.1970".
- **"Open with" is best effort.** Electron does not know the default application;
  it costs a child process with a hard timeout on each platform, every failure
  ends as "unknown", and the rest of the display never depends on it. On macOS a
  JXA one-liner asks `NSWorkspace.URLForApplicationToOpenURL:`, **not** the
  Finder: an Apple event to the Finder would require the automation permission and
  runs into the timeout waiting for an answer. On Windows `AssocQueryString`
  resolves via the extension (normalising CRLF), on Linux `xdg-mime` plus `Name=`
  from the `.desktop` entry.

This means the renderer cannot move the boundary: it no longer names the
workspace in any call. `CHAT_SEND`, the skill catalogue and the chat history get
the root injected via `getActiveWorkspaceRoot()` in the respective handler; a path
sent along in the payload is discarded. At startup `main/index.js` does not set
anything in advance either — the root comes into being only with the activation by
the renderer, so that interface and trust boundary mean the same folder.

The chat history has a single, narrowly drawn exception (issue #131): a
conversation belongs to the folder it was held in, and a save may come after the
new root is already active in main. A save is therefore allowed to name its chat's
own root (the conversation service names the root the chat is stored under) — it is accepted
only if `workspaceActivation.isKnownFolder()` confirms it as an already opened
folder, otherwise the active root applies again. The path thus ends up solely as
a key in the history bucket and opens no file access; the trust boundary remains
`getActiveWorkspaceRoot()`. Which bucket `CHAT_HISTORY_SET_ACTIVE` hits is
decided, for the same reason, by the session itself and not by the currently
active folder.

### The chat history store (issue #985)

`services/chat-history-store.js` keeps the history as a folder in userData,
not as one file:

```
chat-history/
  index.json    what the list needs of every chat — folder, title, time,
                message count, cost, the last question and the sentence
                about where it stopped (#1680), the chat's own model, mode,
                level and overrides, what it used (#1686) — and which chat
                each folder opens with
  <hash>.json   one chat with its messages; the name is the first 32 hex
                digits of the SHA-256 of its id
```

Every file is encrypted with `safeStorage` as the single file was, and plain
JSON where encrypted storage is missing. Until #985 every list, save, delete
and pointer change read, decrypted and parsed all chats, and every save
encrypted all of them again on the main thread (AR-10).

- **The index is read once and answered from memory.** `CHAT_HISTORY_GET`
  sends the folder's chats as rows without messages
  (`normalizeSessionMetaForList`: id, folder, the title to show — a message
  descriptor for a chat without one —, time, message count, cost). A chat's
  messages come with `CHAT_HISTORY_GET_SESSION` when it is opened; the last
  eight chats read stay in memory in main. That call answers only for chats of
  the active folder, the same ones the list hands out (#68).
- **A save writes that chat's file and the index**, nothing else, and a save
  whose chat is unchanged writes no chat file. A chat's own settings
  (`patchSession`, from `chat-session-settings`) go into the index alone; the
  index is the record for everything but the messages.
- **What a chat used is in the index, not worked out from the files** (#1686).
  `use` holds flat names (`skill:release-notes`) in bounded lists: used, at hand
  but idle, and the kinds the run could not see. The engine counts per turn
  (`application/chat/chat-use-counter.js`), sub-agents included, and
  `conversation-service.js` books it with `addUse`; a turn that brings nothing new
  writes nothing. The rule (`unusedInChats` in `shared/contracts/chat-use.js`)
  reads the rows in memory and opens no chat file. Only the 40 newest counted
  chats of a workspace keep what they did not use. With 2,000 chats of ordinary
  use, reading the index at the start takes about 2.5 ms longer (5.6 to 8.1 ms),
  the list of a folder the same 0.8 ms, the question for the offer 0.5 ms
  (measured on 2026-12-24, without encryption).
- **The index is written behind the state in memory**: one write in flight,
  and whatever changes meanwhile goes into the next. Every caller still waits
  for the write that carries its change, so a failed save reaches the chat's
  banner (#977). The chat's own file is written before the save returns.
  Changes run one after the other inside the store, apart from
  `withChatHistoryLock`, which `services/chat-history-service.js` holds for its read-modify-write
  and which the store never waits for. `whenWritesSettled` — what the quit
  waits for (#679) — includes the store's queue and its index write.
- **The index is a cache of the files.** Each load checks it against the
  folder: an entry whose file is gone is dropped, a file without an entry is
  read and taken in. A lost or broken index is rebuilt that way; a delete
  removes the chat's file before it touches the index, so a delete that fails
  leaves the chat in the list (#582) and one that half succeeded does not
  bring it back.
- **Migration** from `chat-history.json` (releases up to 1.24) happens on the
  first load: its chats are written as files, read back and compared, then the
  index is written, and only then is the old file removed. Anything that fails
  on the way leaves it as it was, the store refuses writes for that run, and
  the next start begins again. The index notes the SHA-256 of the file it took
  in: a copy that outlives its removal is not taken in a second time, which
  would bring back chats deleted since; one with another digest — an older
  release run after the update — is merged, the newer copy of a chat winning.
  An older release started after the migration sees an empty history; nothing
  of the folder is touched by it.

`MAX_CHAT_SESSIONS` (200) still applies across all folders; the oldest chats
beyond it go with their files on the next save.

### Image attachments in the history (issue #94)

Images live **next to** the history, not inside it:
`services/chat-attachment-store.js` writes them to
`chat-attachments/<chat-id>/<SHA-256>.<ext>` in the userData folder, and the
session carries only `{ kind, mediaType, file }`. Four screenshots in one message
thus cost the session JSON a few dozen characters instead of megabytes of base64.
The file name is the content hash — the same screenshot lands under the same name
every time it is saved, so writing is repeatable.

Normalisation (`chat-history-normalization.js`) accepts **only** references via
`normalizeStoredAttachments()`. Base64 therefore cannot get into the history file
even if the store is missing or a write attempt fails. File names from the history
file are checked against `ATTACHMENT_FILE_RE` before every path assembly, and chat
IDs that are unusable as a folder name run via their hash — nothing leads out of
the attachment folder.

On loading, the renderer receives only the reference and fetches the image data
only when displaying, via `CHAT_ATTACHMENT_READ`; a folder with many sessions thus
does not send its entire image stock over IPC. A missing file is `{ ok: false }`
and is shown as a placeholder, not as an error. Cleanup happens under the history
lock: `CHAT_HISTORY_DELETE` removes the chat's folder, and a save
(`saveSession` in `services/chat-history-service.js`) removes the folders of the sessions it drops out of
`MAX_CHAT_SESSIONS`. After that it sweeps everything for which there is no longer a
session — but only while no history lies moved aside next to the live one
(`chat-history.json.undecryptable-*` or `.unreadable-*` from before #985, a
whole `chat-history.undecryptable-*` folder, or a single chat file moved aside
inside it). Those folders may belong
to the chats in that copy, and the copy is kept so that it can be recovered, images
included (#565). Once the copy is gone, the next save sweeps them.

### Model and permission mode belong to the chat (issue #211)

Both used to be app-wide only: `activePresetId` in the LLM configuration, the
permission mode in the signed `tool-policy.json`. An entry from the history
therefore came back with its messages, but ran on with the currently configured
model and mode.

`application/chat/chat-session-settings.js` is the counterpart to that. It remembers
`modelPresetId` and `toolPermissionMode` per chat, writes both into the chat's row
in the history and applies them again on a switch. The values come exclusively
from main: `CHAT_HISTORY_ACTIVATE` names only the chat identifier and whether the
switch was explicit, and a save takes these two fields from main alone, never from
the chat it is handed (concept §5).

Two deliberately different rules for a new chat:

- **Model**: the entry last explicitly chosen continues to apply. It sits as
  `defaultPresetId` in the LLM configuration and is only advanced by a real
  choice in the pill — restoring an old chat sets only `activePresetId`, and
  saving the settings dialog leaves the default alone unless that entry was
  removed there or the first working model joins a fresh profile (#1693). If
  the field is missing in an older configuration, `readLLMConfig` fills it in once
  from `activePresetId`; without this step the default would wander along on the
  first chat switch.
- **Permission mode**: `smart` again every time. `auto` comes back only on an
  explicit switch in the history; on an automatic restore (app start, folder
  change) it falls back to `smart` — details in
  [`security-concept.md`](../security/security-concept.md) §8. Even then the store's
  `restoreMode` gives `auto` only to a chat it holds, signed, as confirmed for
  `auto`, or whose workspace has `auto` as its confirmed default (#980); the
  history file alone is not enough.

An entry that no longer exists, or whose access is incomplete, falls back to the
default (`isPresetUsable`) instead of opening the chat with a dead model.

The service keeps what changed in this session in memory, on top of what the
history file holds — never in place of it: a chat whose model was changed keeps
its stored mode, and the other way round (#558). Switches run one after
another, and the mode is applied before the model, so the chat on screen never
runs under the mode of the one before it — not after two quick clicks, not
after a failed model switch (#559).

### The reasoning level belongs to the chat ([#725](https://github.com/kkrafft1999/snotra/issues/725))

The third value per chat, part of epic #723. A provider declares the levels it
knows and which of its models take one — `reasoning: { levels, defaultLevel,
appliesTo }`, for OpenAI the seven from #718 for GPT-5 and newer (#724).
`levels` and `defaultLevel` may also be functions of the model, for providers
whose models differ (#994): Anthropic (adaptive thinking with
`output_config.effort`, or a `budget_tokens` budget for the older models),
Google (`thinkingConfig.thinkingLevel` from Gemini 3 on, `thinkingBudget` for
2.5) and Ollama (`think`: a word for gpt-oss, `none`/`on` for the other
thinking models). `shared/contracts/reasoning.js` holds the rules both sides
use (`reasoningLevelsFor`, `reasoningDefaultFor`).

Anthropic's thinking blocks are carried on the round's assistant message
(`anthropicThinking: { model, blocks }`) and go back, unchanged, only within
the running turn and only to the model that wrote them. Newer Claude models
bind a block to the history before it; when the engine shortens an old tool
output mid-turn, the API refuses the block, and the round goes out once more
without thinking. Ollama's thinking travels the same way as `ollamaThinking`.

- **Stored:** `chat-session-settings` keeps `reasoningEffort` next to model and
  mode, in memory and in the chat's history row. Only main writes it:
  `SETTINGS_SET_REASONING_EFFORT` checks the level against the model of the chat
  on screen, and a save takes it from main alone.
  Unlike the mode, nothing is applied when a chat comes on screen.
- **Read:** a round asks for it. `resolveChatTarget({ chatId })` in the LLM
  adapter takes the chat's own level, else the model's default (usually
  `medium`) — the first the model takes — and puts it into the target
  as `reasoningEffort`, outside `providerOptions`. A model that takes no level
  gets none, also not one left in the stored configuration. The engine
  resolves the target once per send, so every round of a run, also one going
  on in the background, keeps the level it started with. `reasoningEffortFor`
  reads the history once per chat and keeps the answer, since every round asks.
- **Shown:** `llmState.reasoning` carries the level of the chat on screen and
  the levels its model takes; an empty list means no choice. The model menu
  (`ChatModelPicker`, #727) draws them as a radio group below the model list
  — outside the listbox — and sets one through `SETTINGS_SET_REASONING_EFFORT`
  without closing. The pill reads `model · level`; entries are named by their
  model, with the entry's name (`entryName`) only for two with the same model.
- **New chats:** the first save of a chat writes its row with `medium`
  unless a level was chosen, so a row without a level is always one from
  before #726.
- **Entries carry none** since #726 (`llm-config.json` version 6). The
  migration merged entries that differed only in their level — the first in
  the list survives and takes over the default and active role — and wrote
  `presetAliases`: for every old entry with a level, the entry it stands for
  now and the level it had. The history is not rewritten. When a chat from
  before comes on screen, `chat-session-settings` points it at that entry and
  writes the old level into its row, unless it has one of its own.

### Runs per chat ([#320](https://github.com/kkrafft1999/snotra/issues/320))

A run belongs to the chat it was started in, not to the screen. Until 1.8.1 the
engine held one run per window (`sessionId = sender.id`), and the renderer
threw a run's result away as soon as another chat was opened.

- **Engine:** `activeRuns` is keyed by window *and* chat. A new turn in the same
  chat replaces its run; another chat's run goes on. `abort(sessionId, chatId)`
  stops one chat, without a chat every run of the window.
  `runningChatIds()` tells main which chats are still working.
- **Events:** `chat-handlers.js` adds `chatId` and the renderer's `runId` to
  every `chat:delta`, `chat:tool-line` and `chat:progress`. The renderer
  registers its listeners once and routes each event to its run; a late event
  of an earlier turn finds nothing.
- **End of a run (#721):** the result travels back as the reply to the
  `chat:send` invoke, the events as pushes, and the two have no order between
  them — under load the reply can arrive first. So `chat-handlers.js` sends a
  `chat:progress` of type `run-end` behind the last event, also when the run
  throws, and the renderer settles a run only once it has the reply *and* that
  marker (or after a grace of 10 s, should the marker never come).
- **Renderer:** `appStore.chatRuns` holds what the screen needs of the runs:
  which chat streams, the answer drawn as its events come in, the cards. While
  its chat is on screen the chat's data lives in `appStore` as before; when
  another chat takes the screen, the run takes its chat along (`run.chat`) and
  keeps drawing into those messages without touching the list. Opening the
  chat again puts it back (`ChatStream.runs.attach`). It writes nothing: the
  run itself is the core's (#981), keyed by window and chat in the
  conversation service and the engine. Deleting a running chat stops the run
  first, and main does not write a chat deleted in this run of the app.
- **Saved while it runs (#979):** the conversation service writes a running
  turn after every finished step, one write at a time per run, without the
  step still running (`application/chat/turn-messages.js`). A message that is
  still streaming when it is written is stored with `interrupted: true`; the
  write after the run settles drops the mark. A crash, a quit or a reload
  therefore leaves the turn up to its last finished step, and the restored
  chat shows it with an *Interrupted* note.
- **Where a turn came from (#1197):** a question the phone wrote is stored
  with `origin: { kind: 'relay', client }`, and a step whose card the phone
  answered with `answeredBy` of the same shape
  (`shared/contracts/remote/message-origin.js`). The window marks both with a
  phone glyph — a line under the question, the glyph and the name after the
  step and the decided card (`renderer/chat/messageOrigin.js`). Nothing is
  stored for the window, so a chat from before loads as it was; the model
  never sees the field.
- **A window that reloads or dies (#979):** `chat-handlers.js` watches a
  window from its first send on and abandons all of its runs on a main-frame
  `did-start-navigation`, on `render-process-gone` and on `destroyed`
  (`conversation.abandon`): they stop, and nothing more of them is written, so
  the last checkpoint stays. The reloaded page cannot pick a run up again, so
  none goes on unseen.
- **Saves the user sees (#977):** after every save the conversation service
  sends `chat-saved` (`ok`, `problem`); the banner follows it and the history
  column redraws. A chat whose save did not go through is kept in memory, and
  its next turn goes on from there, so the first save that does go through
  takes all of it along.
- **Mode:** the policy file holds the mode of the chat on screen.
  `chat-session-settings` remembers the mode a chat had when it left the screen
  (`modeFor`), and the policy port answers a run with its own chat's mode.
- **Approvals:** cards and session approvals live as long as their chat is on
  screen or running (`pruneChatScopedPermissions` in the composition root); a
  mode change only affects its own chat. Details in
  [`security-concept.md`](../security/security-concept.md) §7.
- **History:** a running row shows "Working…" or "Needs your approval" in place
  of its time (`ChatHistoryPanel.syncRunMarkers`).

### Delegated tasks ([#264](https://github.com/kkrafft1999/snotra/issues/264))

The model can hand a self-contained job to a sub-agent with the built-in tool
`delegate_task` (`{ title, prompt, background? }`). The chat's run waits for
its tasks like for any other tool call, unless a task runs in the background.

- **In the background ([#1475](https://github.com/kkrafft1999/snotra/issues/1475)):**
  with `background: true` and an `onBackgroundTask` listener in main,
  `runDelegatedTask` returns at once (`{ started, task_id }`) and runs the
  task detached. Its life is its own `AbortController`, not the turn's:
  a new turn, the chat's stop or `engine.abort` leave it alone; only its
  card's stop and `stopBackgroundTasks(sessionId)` — called by
  `conversation.abandon` when the window reloads or closes (decision 3) —
  end it. Its chat counts in `runningChatIds`, so its cards survive
  `pruneChatScopedPermissions`; `onRunStarted`/`onRunSettled` fire for it.
  Tasks in the background share three slots per window and are numbered per
  chat. Every change goes to `onBackgroundTask` (`update`), and its end
  (`end`, with the model's text, the cost, `abandoned`).
  `src/main/services/background-task-follower.js` pushes changes to the window
  (`chat:task`), books the cost, writes the card's last state with
  `conversation.patchTask` (applied to every later save of the chat, so a
  turn that ran meanwhile cannot bring the running task back) and — for a
  task that finished or failed, whose window is there and whose chat is in
  the open folder — starts the hand-over turn (decision 1): `runTurn` with
  `waitForPrevious`, a user message with `origin: { kind: 'task' }` that says
  it is not from the user, followed in the window like a phone's turn
  (`turn-started`, then the turn's events, `run-end`). The renderer keeps
  the live states (`setLiveTask` in `taskCards.js`), draws cards from them
  over what a turn saved, and shows the bar above the input
  (`BackgroundTasksBar.js`, decision 2).

- **Several at once ([#1476](https://github.com/kkrafft1999/snotra/issues/1476)):**
  the tool-call loop is split into `prepareCall` (trace row, start line,
  refusals), `executeCall` and `finishCall` (budget cut, tool message). A run
  of consecutive `delegate_task` calls in one round is one batch: all start
  lines go out first, the calls run concurrently through `task-slots.js`
  (`DELEGATED_TASK_LIMITS.PARALLEL`, 3; a fourth task is `queued` until a slot
  frees, and a stop or the chat's abort ends the wait), and the tool messages
  are appended in the model's order once all are settled. Every other call
  runs alone, in order. Each task of a batch carries `number`; its sub-run
  passes `taskId` and `taskNumber` onto its approval requests (`requestCard`)
  and sets `awaiting` on the task while a card waits. The renderer files
  done lines and task events by call index (`callRows` in `ChatStream.js`)
  instead of taking the last row, and the approval card carries
  `data-task-id`, which the task card's *Go to approval* looks up.

- **Engine:** `runToolCall` answers the call itself, like
  `propose_config_change`, and starts a second `runSend` with the prompt as
  the only message. The sub-run is not a run of the chat: it is not in
  `activeRuns`, fires no `onRunStarted`/`onRunSettled`, and its abort
  follows the parent's signal and a stop of its own (`taskStops`,
  `stopTask(sessionId, taskId)`). It uses the chat's tools, mode, rules and
  cards, so it never has more rights than the chat; `delegate_task` is taken out of its tool list and refused inside it,
  so there is one level only.
- **Model ([#1477](https://github.com/kkrafft1999/snotra/issues/1477)):** the
  UI preference `delegatePresetId` names an entry of the model menu
  (`LlmPort.listMenuModels`, entries with `menuVisible`); empty, or an entry
  no longer switched on, means the chat's target. With `delegateModelChoice`
  on, `delegate_task` carries an optional `model` enum of the menu's model
  names (`OfferOptions.delegateModels`), and a named one wins; a name outside
  the list is refused. The sub-run resolves its target with
  `resolveChatTarget({ chatId, presetId })`, which leaves out the chat's own
  reasoning level. A sub-run on another entry fires `onCloudTurn` when that
  entry is not local, so a local chat is marked once a task leaves the
  computer. The task carries `model` for its card; its cost entries are priced
  for that model as usual.
- **Result:** only the sub-agent's closing text comes back as the tool
  result, cut to `DELEGATED_TASK_LIMITS.RESULT_CHARS`. A stop, a failure or a
  bad call come back as a JSON `error`/`stopped` the model can read. The
  task's cost and usage are merged into the turn's.
- **Display:** the task travels on its tool row as `task`
  (`shared/contracts/delegated-task.js`: status, steps, current step, result,
  error, cost). While it runs, `chat:progress` events of type `task` carry the
  whole task; the done line carries it as it ended, and the history keeps it
  (a task stored as running loads as stopped). `renderer/chat/taskCards.js`
  draws one card per task under the tool log and updates it in place; its
  stop sends `chat:stop-task`. A card of the sub-agent names the task in its
  facts (`task` on the approval DTO).

### Recording what the agent changed (#348)

The three writing tools (`write_file_text`, `edit_file`, `apply_patch`) hand
every finished write to an `onWritten` callback in their options: the content
before (a Buffer, `null` for a new file) and after. `write_file_text` reads the
old content for that, within the read limit; `apply_patch` reports only once
every file of the patch is written, so a rollback leaves nothing behind.

`workspace-tool-adapter.js` collects those writes and, once the call has come
back without an error, passes them to `services/file-change-recorder.js`. The
recorder keeps both sides **in memory only** (2 MiB per file, 32 MiB in all,
oldest first out) and returns a summary without content —
`{ id, relativePath, status, created, added, removed }`. The summary travels
on the `fileWritten` progress event (for the tree) and on the done line of the
call (`entry.changes`, for the chat); the chat history stores it, never the
content. Ids carry a boot id, so one from before a restart is told apart from
an unknown one.

The renderer asks for the lines with `chat:file-changes` and the ids it was
given — never a path. `services/line-diff.js` compares lines without their
endings (Myers, with a bound on the edit distance), so a CRLF file edited with
LF lines shows the edit, and a pure line-ending change is reported as such.
Several ids of one file are combined: before the first against after the last.


## Composition root

Two layers since [#983](https://github.com/kkrafft1999/snotra/issues/983):

- **`src/main/composition/create-core.js`** — `createCore()` builds the
  application without Electron and without IPC: the stores
  (`storage-service`, the signed policy, the history), the file system and
  sandbox services, the tool registry, MCP, skills, speech, the remote bridge
  and the chat engine via `create-chat-application.js`. It takes ports and
  plain values only — a `secretStore`, a `userDataPath`, `getAppVersion`,
  `confirmations`, `notifications`, an `eventPush`, a `trashItem` — typed in
  `core-options.js`, and returns the services a front end registers its
  handlers on. Each missing port has a safe default: no confirmation
  (`createRefusingConfirmation`, nothing loosens), no notifications, pushes
  dropped. `test/create-core.test.js` builds it under plain Node with a host
  that has no keyring and runs a chat turn with a tool call through it.
- **`src/main/composition/create-application.js`** — `createApplication()` is
  the desktop's composition. It turns Electron's objects into those ports —
  `Notification` into notifications, the window into the event push, the
  native message box into the user confirmation, `shell.trashItem` into the
  trash —, takes the secret store that `src/main/index.js` built from
  `safeStorage` (`electron/safe-storage-backend.js`) and asked once whether it
  can encrypt (#1406), calls `createCore()`, builds the few pieces that are the desktop's
  alone (the update service, the file context menu, the HTML preview) and
  registers every IPC handler. Its options, the ones `src/main/index.js` hands
  in, are typed in `application-options.js`.

A second host — a CLI, a headless server — writes its own second layer and
reuses the first. What it still has to take from `src/main/` beyond that is
the subject of [#982](https://github.com/kkrafft1999/snotra/issues/982).

The rule of #508 is that the composition holds wiring and nothing else. #510
cut it from 983 to 831 lines; it grew back to about 1,120 with decisions in it again, and
#1005 cut it to about 940. Whatever makes a decision or shapes data lives next
to its topic and is tested there; the composition root creates it and passes
it on.

`test/composition-root-wiring.test.js` keeps it that way, for both files. It
reads the source without comments and strings and fails on a branch whose condition is anything
but "was this optional dependency handed in" (`Menu`, `shell`, `watchFile`,
`manual` …, an explicit list), on a loop, `switch`, `try`/`catch`, `.catch(`,
`else`, comparison, clock or timer, and on more than 1,000 lines per file. Falling back
with `||` or `??` and optional calls stay allowed — they wire a default, they
do not decide. A test in the same file feeds it the pieces #1005 moved out, so
the guard itself is checked to catch them.

Neither file imports logic from a handler module. `create-core.js` builds the
services the settings, the chat history and the tool permissions decide in —
`services/settings-service.js` with `services/llm-settings.js`,
`services/chat-history-service.js`, `services/tool-permission-service.js` —
and returns them; `create-application.js` registers the handlers on them
([#1006](https://github.com/kkrafft1999/snotra/issues/1006)).

These are the topics that did move out:

| Topic | Module |
| ----- | ------ |
| The tool permissions (#1006): their state and the overviews of the Security pages, every change with the confirmation it asks and what it voids, the answers to approval cards; the prompts | `services/tool-permission-service.js`, `services/tool-permission-dialogs.js`; channels and the native folder picker: `ipc/tool-permission-handlers.js` |
| The chat history's rules (#1006): which folder a chat is kept under, model, mode and level as main's word, where its turns ran (`locality`: `local` from the first save, `cloud` for good from the first cloud turn, #1315), the time stamp, the oldest chats beyond `MAX_CHAT_SESSIONS` with their images | `services/chat-history-service.js`; channels: `ipc/chat-history-handlers.js` |
| The model settings (#1006): merging and encrypting a provider's or an entry's connection, when an entry is usable, the active entry; the dialog's save with its rollback, the reasoning level, the interface preferences with their confirmations | rules: `services/llm-settings.js`; flow: `services/settings-service.js`; channels: `ipc/settings-handlers.js` |
| Own secrets (concept §5): which values a tool result must never carry | `services/own-secrets.js` |
| Masking the status of an MCP server | `services/mcp-status-masking.js` |
| The model's skill suggestion (`SKILLS_SUGGEST`) | `ipc/skill-suggestion-handlers.js` |
| What the kit's *Autonomy & safety* and the mode pill read | `application/permissions/security-page-data.js` |
| Which skills and tools a chat has — the composer pill (`CHAT_GET_CONFIGURATION`) and the model's `get_configuration` (#773) | `application/chat/chat-configuration-service.js`, `ipc/chat-configuration-handlers.js`; why a tool is not offered: `whyNotOffered` in `tools/workspace-tool-registry.js` |
| The model's proposal to switch a skill or tool for one chat (`propose_config_change`, #774): checked behind the port, asked on a card (approval checkpoint `config`), kept in the chat's row | engine: `proposeConfigChange` / `refreshCapabilities` in `application/chat/chat-engine.js`, port `application/ports/config-proposal-port.js`; check: `prepareProposal` in `application/chat/chat-configuration-service.js`; storage: `configOverridesFor` in `application/chat/chat-session-settings.js`; arithmetic: `contracts/chat-configuration.js`; card: `renderer/utils/config-proposal-view.js`; *Switch on for this workspace* for a skill of the folder, there and below a `/name` message (#1708): `renderer/utils/skill-switch.js`, `renderer/chat/skillOffer.js` |
| The model asks for something that is off in this workspace (#1684): a card in the chat, and only a click in the window lifts the block | check: `offHereCard` in `application/chat/chat-configuration-service.js`; who may ask: `LIFT_ASKED_BY` in `application/chat/chat-engine.js`, which goes on in `goOnWithLifted`; the click: `main/services/workspace-lift.js`, called by `respondToApproval` in `main/services/tool-permission-service.js`, over `main/services/workspace-scope-service.js`; which answers count: `main/adapters/tool-approval-adapter.js` (`windowOnly`); card: `renderer/utils/off-here-view.js`, `renderer/components/OffHereCard.js`; rules: [`security-concept.md`](../security/security-concept.md) |
| An MCP server that only reads in a workspace (#1685) | the rule on the name: `contracts/mcp-tool-reading.js`; the arithmetic: `mcpReadOnly` in `contracts/workspace-scopes.js`; what is offered and refused: `runDisabledNames` and `takeInNewTools` in `application/chat/chat-engine.js`, and once more right before the call in `main/services/mcp-service.js`; the third answer of an approval: `main/services/workspace-read-only-answer.js`; the control: `renderer/utils/mcp-reach-view.js`, drawn by `renderer/file-views/mcp-view.js` and `renderer/components/McpReach.js`; rules: [`security-concept.md`](../security/security-concept.md) |
| What a workspace has not used lately, and putting it away (#1686) | the names, the bounds and the rule: `contracts/chat-use.js`; counted by `application/chat/chat-use-counter.js` in `application/chat/chat-engine.js`; kept by `main/services/chat-history-service.js` (`addUse`, `unusedIn`, `settleUnused`); the offer in the kit: `renderer/utils/workspace-tidy-view.js`, `renderer/components/WorkspaceTidy.js`, the calls in `renderer/utils/workspace-changes.js` (`putAway`, `bringBack`); *Undo* for folders: `main/services/removed-read-folders.js`; rules: [`security-concept.md`](../security/security-concept.md) |
| The update check after the start and from the menu | `createUpdateCheck` in `adapters/update-adapter.js` |
| A chat whose "Auto" the policy store refuses runs at "Smart" (#419) | `applyModeOrDefault` in `application/chat/chat-session-settings.js` |
| MCP servers: the saved ones taken over into the service, the test of one server (reload, connect, mask), the start-up move of deselected tools (#449) | `services/mcp-settings.js` |
| One log line per watcher and minute for a failing watch (#648) | `services/watcher-warning.js` |
| The switch in front of `run_python` and `shell_execute`: offered only when found and switched on, the sandbox self-test only when on, and what is missing (#773) | `services/execution-tool-settings.js` |
| The remembered interface language and hidden-files switch the menus read synchronously; preferences that are on until switched off | `services/remembered-ui-prefs.js`, `services/ui-pref-switches.js` |
| A folder switch that changed the root: approvals pruned, watchers moved, skill scans dropped | `onWorkspaceChanged` of `services/workspace-activation.js`; the reactions stay wiring |
| A push to the window only while it exists; the approval notification channels | `electron/window-push.js`, `ipc/approval-notification-handlers.js` |
| Where the bundled system skills are; the OS version for the feedback form | `bundledSystemSkillsDir` in `services/skills-service.js`, `osVersionReader` in `services/feedback-service.js` |
| The estimated chat cost (#949): prices per model — override, local, table — and the price-table update, the only request it makes, on the user's click | service: `services/model-price-service.js` (snapshot `data/model-prices.json`, renewed by `scripts/update-model-prices.js`); a round priced in `adapters/provider-llm-adapter.js`, the turn summed in `application/chat/chat-engine.js`, the chat's sum added and kept by `application/chat/conversation-service.js` (#981); arithmetic: `contracts/cost.js`; display: `renderer/components/CostPanel.js`, `renderer/components/ModelPricesSettings.js` |

What legitimately stays in the module is the one state holder that has no
rule of its own — whether a web search key is present — and the callbacks that
tie services to one another (pruning chat-scoped permissions, telling the
renderer to read again, moving the watchers along on a folder switch). They
exist because two services meet there, not because of a rule of their own.

`src/main/index.js` is the Electron bootstrap, and it does more than call
`createApplication()`. Before it, it registers the privileges of the preview
scheme `snotra-html:`, claims the single-instance lock (`claimSingleInstance`
in `app-lifecycle.js`, #507: a second launch on the same userData folder
brings the existing window to the front and quits before it has started
anything), registers the media-capture permissions (`permissions.js`) and runs
the one-time userData migration (`services/userdata-migration.js`, taking over
from the folder of the predecessor identity "Weyouze Anything"; skipped when
the userData folder was given with `--user-data-dir`, #688). Around it, it
builds the application menu (see below), creates the manual service and the
manual window and registers the channel that opens it (`manual-window.js`),
opens the app window, starts the tool runtimes, schedules the silent update
check four seconds after the start and ties up the quit (`will-quit`, and
`holdQuitForPendingWrites` so that a save in flight is not cut off). A
start-up that throws ends in an error box and `app.exit(1)`
(`createStartupFailureHandler`, #509) instead of leaving a process without a
window behind.

### Files the store cannot use

`storage-service` keeps one JSON file per topic in the userData folder and
writes each atomically (temporary file, rename with the Windows retry of #472).
What it does with a file it finds but cannot use is one rule for all of them:

- **Missing** — start from the defaults; a first read may write them.
- **Not readable** (a read error after the retry) — shown as defaults, never
  written over; a save throws instead (#473).
- **Not understood** (broken JSON, or a version newer than this build, as after
  installing an older release over a newer one) — shown as defaults; before
  the next save it is moved aside as `<name>.unreadable-<stamp>`, byte for
  byte, and the store starts from its defaults. A move that fails throws, so
  nothing is written (#557).

The chat history follows the same idea with its own names, now per file
(#985). An index or a chat file that cannot be read now — or an encrypted one
while encrypted storage is missing (#658) — is left as it is: for the index the
whole store shows empty and refuses every write, for a chat file that chat
cannot be opened or saved. A file that cannot be decrypted or parsed is moved
aside as `<name>.undecryptable-<stamp>`, one written by a newer release
(`version` above this build's) as `<name>.unreadable-<stamp>` (#566), and when
that move fails, nothing may write over it (#561). When nothing in the folder
opens with this key — the key changed, not a file — the folder goes aside as
one, `chat-history.undecryptable-<stamp>`, as the single file did; a broken
index alone is moved aside without a notice and rebuilt from the chats, since
no chat is lost. The single file of releases before #985 keeps its old names
(`chat-history.json.undecryptable-<stamp>`, `.unreadable-<stamp>`). While any
of these copies lies there, the images of their chats are not swept (#565).

**Only the asynchronous `safeStorage` API**
([#1406](https://github.com/kkrafft1999/snotra/issues/1406)). Electron 45
deprecated `isEncryptionAvailable`, `encryptString` and `decryptString`, and
Electron 46 removes them with Chromium's synchronous OSCrypt backend. The secret
store (`electron/safe-storage-backend.js`) uses `isAsyncEncryptionAvailable`,
`encryptStringAsync` and `decryptStringAsync` only; they use the same key
stores, so what the synchronous API wrote still decrypts. Encrypting and
decrypting are promises on the port. Whether encryption is available is asked
in places that cannot wait — the platform register, the guards before a save —
so the store holds the answer: `src/main/index.js` awaits `whenReady()` once
before it builds the stores, and every later `isEncryptionAvailable()` answers
from what is held and asks again behind it. When `decryptStringAsync` says a
ciphertext should be encrypted again (a rotated key, or one of another security
level), `decryptWithStatus` passes that on: `tool-policy.key` is then written
again, the same key under the new encryption. The chat history is encrypted
afresh on every save anyway; provider keys, MCP secrets and the remote stores
are on their next change. `e2e/safe-storage.test.mjs` fails when main prints
the deprecation warning.

**Ciphertext waits for its key**
([#1060](https://github.com/kkrafft1999/snotra/issues/1060)). On macOS the key
behind `safeStorage` is in the Keychain and on Linux in libsecret or kwallet as
soon as it exists. On Windows no keystore of the operating system holds it:
Chromium wraps it with DPAPI and keeps it as `os_crypt.encrypted_key` in the
`Local State` file of the profile folder. A fresh profile — the first start, or
the first after `Local State` was deleted — gets that file on disk only about
ten seconds after the start, or on an orderly quit, while encrypting
works at once. Ciphertext written in between could never be read again after a
crash. `services/safe-storage-key-durability.js` watches for the key, and
every encrypted write waits for it: the chat history, the web search key and
MCP secrets in `storage-service`, provider keys and headers in
`services/settings-service.js` (before the config lock, so nothing else waits with
them), and a new `tool-policy.key` in `tool-policy-store`. What only reads does
not wait: a plain history is taken in as plain as it was and encrypted in the
background once the key is there, a missing policy is
read as the defaults without writing a file yet, a stored signature whose key
is gone fails its check without a new key being made for it, and the
active-chat pointer is written only when it changes — otherwise every new chat
would wait before its mode is applied (#564). On macOS,
Linux and every later start nothing waits at all. The wait ends after 20 s
with a warning, and on an orderly quit, which writes `Local State` after the
writes it waits for (#679). `index.js` makes the watcher and hands it to
`createApplication`; without one, as in the unit tests, nothing waits.

The **menu bar** lives as a pure template in `electron/application-menu.js`:
`createApplicationMenuTemplate()` receives platform, app name, `getMainWindow`,
`shell` and the update check, and returns the menu structure.
`Menu.buildFromTemplate()` stays in `index.js` — that way it is possible to check
what is in which menu without starting Electron (`test/application-menu.test.js`).

## Provider adapters

`src/main/providers/` holds one module per provider that fulfils the contract
`ProviderAdapter` (`listModels`, `streamChatRound`, plus `fields`,
`presentation`, `capabilities`, `traits`, `reasoning`). Its typedef lives in
`ports/provider-runtime-port.js`, the port the provider modules are reached
through; until [#1004](https://github.com/kkrafft1999/snotra/issues/1004) it
sat in `providers/index.js`, unchecked. Seven are registered: `openai`,
`chatgpt` (since [#1449](https://github.com/kkrafft1999/snotra/issues/1449)),
`anthropic`, `google`, `ollama`, `openai-compatible` and, since
[#428](https://github.com/kkrafft1999/snotra/issues/428), `claude-code`. MLX-LM had a module of its own
until issue #194; it is now a template of `openai-compatible`, and the
`llm-config.json` migration to version 5 moves existing entries over.

The two OpenAI protocols exist **once** and are shared, instead of being copied
per provider:

| Module | Protocol | Used by |
| ----- | --------- | ----------- |
| `openai-chat-transport.js` | Chat Completions (`POST {base}/chat/completions`), SSE | `openai-compatible` |
| `openai-responses-transport.js` | Responses (`POST {base}/responses`), SSE | `openai`, `chatgpt`, `openai-compatible` |

The transports know neither provider IDs nor stored configuration: they receive
finished headers, a base URL and the messages. Everything provider-specific —
which headers, whether images, whether tools, which style — is decided by the
provider module. `ollama` stays out of it: it speaks the native API (`/api/tags`,
`/api/chat` with NDJSON) and not the OpenAI layer under `/v1`.

### A provider that signs in: `chatgpt`

`chatgpt` (#1449, "ChatGPT (your plan)") runs chats on the user's ChatGPT plan
through *Sign in with ChatGPT*, OpenAI's flow for open-source, locally run
apps. It is a provider of its own rather than an option of `openai`: it has no
key, its own model list and no per-token cost (`billedByPlan`), and an API key
entry and a plan entry can stand side by side on the preference list
(decision of 2026-12-18, from a mockup with both variants).

The account lives in `services/chatgpt-account-service.js`, in the main
process: the authorization code flow with PKCE through the system browser and a
short-lived listener on `127.0.0.1`, the check of the ID token against OpenAI's
JWKS, the tokens encrypted through the secret-store port in
`chatgpt-account.json`, refresh with rotation (one at a time, the newest
refresh token kept) and sign-out with revocation. The composition root hands
the account to the provider through `configureHost`; the window reaches it
through `chatgptAccount:*` IPC (`ipc/chatgpt-account-handlers.js`) and learns
its status only — `ChatGptAccountRow.js` draws the account row of the dialog
*Add model* from it.

Requests go through `openai-responses-transport.js` to the normal Responses
API with the plan's access token, with what OpenAI's preview rules ask for:
`store: false`, the system prompt as `instructions`, no `max_output_tokens`.
`/v1/models` answers a plan token in a shape of its own (`models[].slug`,
`visibility`, `supported_reasoning_levels`); the provider reads the levels per
model from it. OpenAI's plan errors (`subscription_sharing_*`) come back as
`apiCode` from the transport and are put into the app's words by the provider;
an invalid user drops the sign-in, so the next attempt asks for a new one.

### A provider that runs an agent: `claude-code`

`claude-code` (#428) speaks no HTTP API. It starts the `claude`
binary the user installed and signed in to, as `claude -p` with stream-json in
and out, and the chat runs on the user's own Claude plan. The provider is split
into five modules:

| Module | Job |
| ----- | --------- |
| `claude-code.js` | the adapter: one process per chat (`cacheKey`), reuse, idle timeout, errors |
| `claude-code-session.js` | one running process: its stream-json output, held tool calls, round ends |
| `claude-code-mcp-endpoint.js` | a Streamable-HTTP MCP server on `127.0.0.1` with a bearer token per process |
| `claude-code-cli.js` | finding the binary (login-shell PATH, install folders, `SNOTRA_CLAUDE_CLI`), `--version`, `auth status`, start and stop |
| `claude-code-history.js` | pure helpers: history key, transcript, tool-name aliases |

Claude Code runs its own agent loop, the chat engine runs rounds. The provider
joins the two without changing the engine: Claude Code starts with its built-in
tools off (`--tools ""`) and Snotra's tools as its only MCP server. When it
calls one, the endpoint holds the call open and the session ends the current
round with that call as an ordinary `tool_calls` entry — Claude Code's
`_meta["claudecode/toolUseId"]` is the call id. The engine runs it like any
other call, approvals and sandbox included, and opens the next round with the
result; the provider sees the result for a call it holds and answers the
waiting CLI with it. To the engine, Claude Code is a provider like the others.

A process lives as long as its chat goes on: the next question goes to the same
process when the setup (model, effort, system prompt, tool names) and the
history it has seen are unchanged. Anything else — an edited history, a new
system prompt, an app restart — starts a new process that gets the earlier turns
as a transcript in its first message (decision of 2026-12-08). Claude Code keeps
no sessions of its own (`--no-session-persistence`). The system prompt and the
MCP configuration go in through files in a private temporary folder, which is
also the process's working directory, so nothing of a workspace's Claude Code
setup is picked up. A finished chat keeps its process for 15 minutes; a stop, an
error or quitting the app ends it.

What reaches the model was measured on 2026-12-09 with Claude Code 2.1.334
(#1454), in a clean environment, by token counts and plain questions to the
model. Snotra's system prompt replaces Claude Code's (`--system-prompt-file`);
`CLAUDE.md`, auto memory, skills and subagents stay out, and switching them off
explicitly (`CLAUDE_CODE_DISABLE_CLAUDE_MDS`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY`)
does not change the count. Claude Code still adds a context block of about 600
tokens that no flag removes — date, model and knowledge cutoff, OS, shell,
working directory and whether it is a Git repository, the account's email
address, two general safety notes — plus about 400 tokens of tool-use notes when
tools are offered. Tool descriptions arrive unchanged. The manual tells users
the same; repeat the measurement when Claude Code changes.

The provider declares the trait `billedByPlan`: its rounds are priced through
the price source `plan`, at zero, instead of the LiteLLM table.

### What a provider says about its fields

`fields` steers form, persistence and validation together — the renderer shows
exactly the fields a provider declares (`buildProviderFormView` in
`shared/contracts/settings.js`), the storage service reads exactly those
(`getEffectiveProviderConfig`), and the settings handler writes exactly those
(`mergeProviderPatchIntoConfigImpl`). Besides `apiKey`, `baseUrl` and
`insecureTls`, there have been `displayName`, `apiStyle`, `extraHeaders`,
`supportsImages` and `sendTools` since issue #193, and `maxOutputTokens` since
[#931](https://github.com/kkrafft1999/snotra/issues/931): the entry's own output
limit, sent as `max_tokens` / `max_output_tokens`, `null` for the server's
default. A provider with that field is also told so in the engine's sentence for
a cut-off answer — through its trait `outputLimitSetting`, see below.

A provider additionally declares two special cases on the module:

- `optionalApiKey: true` — an empty key is a **valid** state. Otherwise a
  provider with `fields.apiKey` and no key counts as incompletely configured and
  refuses both model listing and sending.
- `connectionPerPreset: true` — the connection belongs to the **entry**, not to
  the provider (issue #202). See below.

`reasoning` names the levels a chat can choose
([#725](https://github.com/kkrafft1999/snotra/issues/725),
[#994](https://github.com/kkrafft1999/snotra/issues/994)): `levels` — a list,
or a function of the model where the provider's models differ —, `defaultLevel`
and `appliesTo(model)`. `shared/contracts/reasoning.js` reads it
(`reasoningLevelsFor`, `reasoningDefaultFor`); the level belongs to the chat,
not to the entry (#726). A provider without `reasoning` offers no level, and
declares that as a gap in the register.

### The capability register

What a provider can do is declared in one vocabulary
([#996](https://github.com/kkrafft1999/snotra/issues/996), AR-21),
`shared/contracts/provider-capabilities.js`. Each adapter declares its block
next to its code; `providers/index.js` assembles them
(`listCapabilityRegister`). Nothing outside the adapters asks *which* provider
it talks to — adding a provider touches its adapter and the catalogue, not the
engine and not the settings modal (CORE-3).

Two kinds of entry:

- **`capabilities`** are features a user can miss — today `images` and
  `reasoningLevels`. Every provider declares every one of them, as
  `{ supported: true }`, `{ supported: false, reason, issue }` or
  `{ supported: 'per-connection', setting, reason }`. A gap carries the message
  key the UI can show and the issue that tracks it — the parity rule of
  `docs/architecture/quality-requirements.md` §3. `images` may name `mediaTypes` where a
  provider takes fewer than all formats (Gemini: no GIF, #91).
  `per-connection` follows a boolean setting of the entry's own connection
  (*Allow image attachments* and *Offer reasoning levels* on an
  OpenAI-compatible entry). For reasoning levels `reasoningLevelsFor` reads
  the same setting, so an entry whose switch is off offers no level and its
  rounds carry none (#1148).
- **`traits`** are facts that steer behaviour without being a feature:
  `runsLocally`, `tokenizerProfile` (`local` or `o200k`, only what was
  measured, #178), `priceTable` (`litellmProviders`, `keyPrefixes` in LiteLLM's
  price file, #949). `outputLimitSetting` is not declared — it follows
  `fields.maxOutputTokens`.

| Provider | `images` | `reasoningLevels` | Traits |
| --- | --- | --- | --- |
| `openai` | yes | yes | `o200k`; LiteLLM `openai` |
| `anthropic` | yes | yes | LiteLLM `anthropic` |
| `google` | yes, no GIF | yes | LiteLLM `gemini`, prefix `gemini/` |
| `ollama` | yes | yes | runs locally, `local` |
| `openai-compatible` | per connection | per connection (#1148) | LiteLLM `openrouter`, prefix `openrouter/`; output limit setting |

The declaration is resolved against one entry's configuration where it travels
on, never re-derived after that:

- **To the renderer** as a DTO: `settings-presentation-service` puts
  `capabilities` — `{ images, imageMediaTypes?, reasoningLevels, gaps? }` — on
  every provider view and on every entry view; an entry with its own connection
  is resolved against that connection. `ChatModelPicker` reads the active
  entry's DTO; `gaps.images.limitedBy` (`provider` or `connection`) tells the
  composer whose limit it is (#995).
- **To the core** in the send bundle (`LlmSendBundle` in
  `application/ports/llm-port.js`): `provider-llm-adapter` resolves
  `capabilities` and `traits` for the round's connection. The engine checks
  attachments against the capabilities and steers by the traits — the history
  budget (`runsLocally`), the context estimate (`tokenizerProfile`), the
  cut-off sentence (`outputLimitSetting`).
- **To the contracts** as parameters: `cost.js` takes the key prefixes and the
  LiteLLM providers instead of a provider ID; `model-price-service` and
  `scripts/update-model-prices.js` get them from the register.

`test/provider-capabilities.test.js` fails on an undeclared or unknown
capability, on a gap without a reason key from the catalogue or without an
issue, on a `reasoningLevels` that disagrees with `reasoning`, and on a
provider-ID literal anywhere in `src/application/` or `src/shared/contracts/`.

Platforms have a register of the same shape — see
[Platform capabilities](#platform-capabilities).

Secrets do not leave the main process: the API key and the extra headers are
stored `safeStorage`-encrypted (`apiKeyEnc`, `extraHeadersEnc`), and the view
reports only `hasKey` or `hasExtraHeaders` to the renderer — never the content.

### Connection per entry

With `connectionPerPreset`, the connection sits not under `providers[id]` but as
`connection` on the preset:

```jsonc
{
  "version": 4,
  "providers": { /* the other five providers */ },
  "presets": [
    { "id": "…", "providerId": "openai-compatible", "model": "qwen2.5",
      "connection": { "baseUrl": "…", "apiKeyEnc": "…", "displayName": "LM Studio", … } }
  ]
}
```

The reason is a use case that was previously impossible: a local server **and** a
corporate gateway side by side. The price is that a key appears in the file as
often as there are entries pointing at the same server; which is why the rule
applies only to the generic provider and not to the five fixed ones.

Four things follow from it that are easily overlooked:

- **The chat target carries `presetId`.** Without the identifier the connection
  can no longer be resolved; `getEffectiveProviderConfig(providerId,
  { presetId })` needs it. Deliberately only the identifier — the target travels
  as a DTO all the way into the renderer.
- **`configured` is a property of the entry**, not of the provider:
  `buildPresetView` decides it, not `buildProviderView`.
- **The redaction of own keys** (`readOwnSecrets` in `services/own-secrets.js`)
  runs over `providers` *and* over the entries — otherwise exactly the gateway
  token would slip through.
- **The provider entry must not come back.** The renderer and
  `mergeProviderPatchIntoConfigImpl` leave out `providers[id]` for such
  providers; otherwise there would be a second, competing truth next to the
  connection on the entry.

The schema version sits as `LLM_CONFIG_VERSION` in
`shared/contracts/settings.js` — the main process and the settings handler read
the same number. The migration v3 → v4 copies `providers['openai-compatible']`
into every entry of that provider and removes the provider entry; it is
idempotent and leaves an already existing connection in place.

### Local or remote: by host, not by ID

Four places treat local providers differently from cloud providers: the timeout
of the model listing (`modelsTimeoutFor` in `providers/openai-compatible.js`, with
the limits from `services/request-timeout.js`), the character budget of the
history (`application/chat/chat-history-trim.js`), the characters→tokens
divisor of the context breakdown (`shared/contracts/context-breakdown.js`) and
the price — a local model costs nothing (`services/model-price-service.js`).

Up to issue #193 this hung on a fixed list of provider IDs. The generic provider
fits into no such list — the same ID serves LM Studio on `localhost` and a
gateway on the network. The question is therefore answered by
`shared/contracts/provider-endpoint.js` at the **host of the base URL**; `ollama`
declares `runsLocally` in the register, and the host rule applies in addition.
`resolveProviderTraits` combines both, so the history budget and the context
breakdown get a finished `runsLocally` and `tokenizerProfile` and know no
provider (#996). (`mlx-lm` left the list with issue #194 — a MLX-LM server on
`127.0.0.1` is local through its URL.)

## Platform capabilities

The twin of the provider register
([#1149](https://github.com/kkrafft1999/snotra/issues/1149), AR-21):
what Snotra can do on an operating system is declared in one vocabulary,
`shared/contracts/platform-capabilities.js`, and once per platform in
`main/platforms/index.js` — `darwin`, `win32`, `linux`, plus the packaging
variants that change something. A variant declares only what differs from its
platform; today that is `linux-package`, a `.deb`, `.rpm` or Snap under `/opt`,
`/usr` or `/snap`. The AppImage and the extracted folder are plain `linux`.

Every platform declares every capability, as `{ supported: true }`,
`{ supported: false, reason, issue }` or, for a gap kept on purpose,
`{ supported: false, reason, permanent: true, rationale }`. An entry that a
fact of the running system decides says `supported: 'at-start'` and names the
fact. `reason` is a message key the UI can show.

| Capability | macOS | Windows | Linux | Linux package |
| --- | --- | --- | --- | --- |
| `executionSandbox` — shell and Python run isolated (#329) | yes | no — [#990](https://github.com/kkrafft1999/snotra/issues/990) | yes | yes |
| `sandboxGitSsh` — Git over SSH signs in inside the sandbox (#932, #1155) | yes | no — #990 | yes | yes |
| `selfUpdate` — the app replaces itself (#353) | yes | yes | yes | no, permanent: the package manager owns it |
| `secureStorage` — keys, Auto and allow rules (#1012) | at start | at start | at start | at start |

`secureStorage` follows the secret store's `isEncryptionAvailable()`; its gap is
permanent on every platform, since keys and permanent permissions never fall
back to plain text — Linux without a keyring and a *Deny* on macOS both end
there.

**Whether, not how.** Code that decides whether a feature exists reads the
register: `sandbox-service` (no sandbox off the register; the agent socket and
the expected SSH reads only where `sandboxGitSsh` holds),
`program-allowances-service`, the switch-on prompt for an execution tool
(`settings-confirmation-dialogs.js`), the Security page's overview
(`tool-permission-service.js`) and the installation target of the updater
(`update-targets.js`). Checks that only pick *how* a platform does something
stay where they are: paths and case folding, shell and interpreter choice,
the Windows Job Object and `taskkill`, `rename` retries, menus, key bindings,
the folder watcher, the default program of a file, the macOS-only `trustd`
and SSH tunnel of the sandbox.

**Resolved once.** `main/platforms/running-platform.js` resolves the register
at start, after `app` is ready: the install path picks the variant, the
secret store gives the fact. The result, `{ executionSandbox, sandboxGitSsh, selfUpdate,
secureStorage, gaps? }` with `gaps[name] = { reason, issue? | permanent }`,
travels to the renderer next to the provider capabilities — as
`platformCapabilities` on the LLM state DTO and on the Security page's
overview, where `hasNoSandbox()` reads it. Entries the platform alone decides
can also be asked directly with `platformSupports(platform, name)`; an
`at-start` entry has no answer there and throws.

What changes while the app runs is a state, not a platform capability: the
sandbox's self-test, missing Linux packages or blocked user namespaces stay in
the sandbox status, with their own wording.

**Encrypted storage: the window reads the register, main asks live**
([#1156](https://github.com/kkrafft1999/snotra/issues/1156)). Every notice
that says there is no encrypted storage reads `platformCapabilities.secureStorage`
— the key warning and the web search card in the settings, the chat hint,
"Auto" in the mode menu and as a workspace default, the sandbox switch on
Tools › Security. The tool permission state carries `platformCapabilities` for
that, next to the LLM state and the sandbox overview; none of the DTOs has an
`encryptionAvailable` field any more. Each notice keeps its own wording, which
says more than the gap's generic reason key (`settings.error.encryptionUnavailable`,
the text main's refusals use). What main *allows* is decided elsewhere: the
policy store, the chat engine's offers, the key and header writes, the web
search key, the history and the remote identity all call the secret store's
`isEncryptionAvailable()` themselves, each time, and fail closed.

Whether the fact can change while the app runs depends on the platform. On
Windows it cannot: DPAPI is there once the app is ready. On Linux the backend
is picked once, when the app is ready, and kept for the process. On macOS it
follows whether the Keychain hands out the key, and that is not settled once
at start — a *Deny* can be followed by an *Allow*, a keychain can be locked —
so there it is not ruled out. The
register is a snapshot either way, and that is acceptable because it only
steers what the window offers: storage that appears later shows up after a
restart, and storage that disappears later meets main's guards, which refuse
before any confirmation dialog opens (`test/tool-security-handlers.test.js`).
A test or script that needs a system without encrypted storage switches it off
before main starts (`e2e/helpers/no-encryption-preload.cjs`, via `launchApp`'s
`mainPreload`), not after the start.

`test/platform-capabilities.test.js` fails on an undeclared or unknown
capability, on a gap without a reason key from the catalogue, on a gap with
neither an issue nor `permanent` and a rationale, and on a `win32` comparison
in the renderer.

## Renderer: what was moved, what stays

**Removed from the renderer** (now main or `shared/`):

- Provider/preset form semantics → `settings-presentation-service` +
  `shared/contracts/settings.js`
- Tool display lines → `shared/presentation/tool-display.js` (via the tool port adapter)
- History normalisation (title, sanitizing, usage) →
  `chat-history-normalization.js`

**Legitimate in the renderer** (presentation, no domain knowledge):

- Markdown rendering and HTML sanitizing (`marked`, `DOMPurify`)
- DOM construction for chat, tool lines, modals
- Local time/date formatting (`messageUtils.formatHistoryTime`)
- Display of pre-built DTO fields (`entry.line`, `providers[].presetFields`)

The renderer **may** *display* provider IDs and preset fields from IPC DTOs, as
long as it parses no provider wire formats and duplicates no tool or provider
logic.

**Moved to the core (#981).** `application/chat/conversation-service.js` keeps
the conversation, through the chat-history port. `chat:send` carries the
question, the chat id and the renderer's run id; `runTurn` loads the chat,
appends the question and saves it (the chat becomes its folder's active one),
sends the model the stored history — images of earlier turns read back from
the attachment store, as the renderer sent them from memory —, saves after
every finished step, and saves the settled turn
(`application/chat/turn-messages.js`: stopped, failed, answered) with its
usage. It adds the turn's cost to the chat's sum (#949) and answers with it as
`chatCost`, and names the chat after its first answer, announced with
`chat-named` after the run has ended. `stop` keeps a stopped turn as far as it
had come, the running step included; `abandon` writes nothing more. The
renderer has no channel to write a chat: `chatHistory:upsert` and `chat:title`
are gone.

**Where a chat stopped (#1680).** The list of workspaces shows one sentence per
workspace about what happened there last. A model writes it: after a turn that
ended with an answer — and after the chat got its name — the conversation
service calls `describeLastTurn`. It sends a short prompt of its own, the
question (at most 1,200 characters) and the answer (the first 800 and the last
400), without tools, memory or `AGENTS.md`, and asks for one sentence in the
language of the interface.

- **It goes to the model that gave the answer**, over the same connection, with
  the least reasoning that model offers — not to the active model, which may be
  another provider's by then. That holds for every provider alike.
- **The run does not know about it.** The request starts after `run-end`; a slow
  or failed one is logged and changes nothing. The chat's next question takes it
  back. A model on this computer answers one request at a time, so any new turn
  takes a request there back, and none starts while another turn runs.
- **None is sent** for a turn that was stopped, failed or ended without text,
  for a chat that did not change, for a sub-agent (its answer lands in the turn
  that delegated it), or with *Settings › General › Where you stopped* off
  (`chatRecapEnabled`, on by default).
- **Its cost is the chat's** (`addCost`), so the chat's figure and the usage
  report include it; `chat-recap` tells the window.
- **It is kept in the index entry**, next to `lastQuestion`, which main works out
  at every save. A new question clears the sentence, so it never describes an
  older turn than the last one. `sanitizeChatRecap`
  (`shared/contracts/chat-recap.js`) makes one line of plain text of it, without
  Markdown or a link, and the renderer sets it as text.
- **The last question stands in** where there is no sentence, and the chat's own
  title for a question of up to three words such as *yes*. A chat from before
  has neither sentence nor question in the index: the list says so (`pending`),
  and the second request below reads that one chat's file and keeps the question.

**The list itself** comes in two answers (`main/services/workspace-list-service.js`).
`workspaces:list` is what is known in memory or read in one go: the folder
history with the time each folder was opened, the chats of the index, what runs
and what waits. `workspaces:details` adds what each folder has of its own
(`workspace-own-service.js`): the names of its skills and rules files, whether it
has an `AGENTS.md`, how many facts its memory holds, and what the settings and
permissions keep for that path — names only, no value of a variable and no
credential. It also names the kinds that are off in every workspace. The preview
puts both together into the whole kit (`roomKit`), by the kinds of the workspace
page. A folder that does not answer within two seconds costs its own files
and nothing else. The search runs in the renderer over both answers.

**The bar at the left edge (#1689)** is the same list folded up
(`renderer/components/WorkspaceBar.js`). It has no reading and no switching of its
own: `WorkspaceList.js` holds the rooms, tells the bar when they changed
(`subscribe`), and enters one (`enter`), with the chat its row is about. While the
bar is there, the rooms are read again when a run starts, ends or waits, at most
once in 250 ms. Which nine stand in it is decided without the DOM
(`renderer/utils/workspace-bar-view.js`): the order is the list's at the start, and
from then on a sign keeps its place. The bar stands beside `#app`, not in it, so
everything that measures `#app` — the column widths first of all — measures the
room without it. An HTML page in the preview is drawn over the window; it steps
back while the bar's drawer is open, as it does for a dialog.

**The kit above the file tree (#1690)** is where a workspace is looked at and set up,
and the only place: `renderer/components/KitPanel.js` mounts the workspace page
(`WorkspacePage.js`) while it is open. The page is the field that finds everything and
the kinds, a line each; a kind opens its list in the preview (#1696, `file-views/`), and
every change there and from the field takes the same way to main, with the same system
questions. At its foot stands what comes up now and then: what was not used lately
(#1686), the setup list. Until 2026-12-28 the page also opened in a dialog over the
window, with every row of every kind, and a folder opened for the first time got a
welcome with suggestions, the same field and *Set up like …*; the user had both removed,
since a workspace is set up only once one is in it, and in one place (#1677). Closed, nothing is mounted; the strip then
needs only what the open folder has of its own, which `workspaces:openKit` answers for
the active folder — the request carries no path. The panel is closed or open
(`#sidebar[data-kit]`): one of kit and tree has the height, the other is one line, and
nothing of it is remembered. How many symbols fit the closed line is worked out without
the DOM in `renderer/utils/kit-panel-view.js`; their quick tooltip is
`renderer/utils/hover-tip.js`. What the field adds opens a dialog of
`renderer/components/WorkspaceAddDialogs.js`.

**Knowledge files in the preview (#1691).** The name of a memory, a rule, an
`AGENTS.md` or an own skill opens the file in the content pane. Half of them lie in the
home folder, where neither the preview nor the file tools may write, and that boundary
stays: `fs:readFile` and `fs:writeFile` are unchanged. The renderer names such a file by
what it is — `{ kind, source, name }`, `shared/contracts/knowledge-ref.js` — and
`ipc/knowledge-handlers.js` works out the path from its own listings, so there is nothing
a path could be put into; a skill that comes with the app is not among them.
`services/knowledge-file-access.js` reads and writes: a file of the open folder must stay
inside it, links included, a text changed meanwhile answers with a conflict, and a memory
that is not there yet counts as empty. The host (`file-views/host.js`) treats the item
like any other, only through these two channels; the tree has no row for it, so the
history finds the way back by the reference. Nothing watches `~/.snotra/`: the file on
show is read again when a run ends. What the user changes here is their own edit and is
not in the journal of the agent's changes.

**What the model gets back of earlier turns (#1496).** Earlier turns go out as
plain messages, never as replayed tool calls: arguments and results are not
stored, and providers differ in how they take old tool messages. An answer's
stored text is only what it wrote after its last step, so on its own a later
turn would not know which tools it ran or which tasks it delegated.
`messagesForModel` therefore puts a note in front of every earlier answer
that ran steps (`application/chat/history-steps.js`): the text written before
each step (its `lead`, #1488), one line per step (tool name and display
line), and for a delegated task its title, its outcome and the first 500
characters of its answer, marked as data. A task answer flagged as a likely
injection (#1011) stays out. A note is at most 2,000 characters; further
steps are counted, not listed. It goes into the message's content, so the
history budget (`trimHistoryMessages`) and the context view count it like the
rest. The stored chat is not changed; the note exists only on the way out.

**Condensing the beginning** (#1621). When the history no longer fits its
budget, the engine does not only cut it from the old end: it asks the chat's
own model to condense the part that falls out into a summary
(`application/chat/chat-history-compaction.js`), sends that summary as a user
message marked `[Summary of the earlier conversation]` ahead of the messages
that still fit, and trims only what is left. The plan is pure — when to
condense, up to which question, in how many requests — and the engine runs
the requests with the run's abort signal and a time limit of their own,
counting their usage and cost into the turn. The summary is the chat's: the
conversation service passes the stored one in (`payload.compaction`), keeps a
new one the moment the engine announces it (`history-compaction` progress
event, `done`), and the chat-history service stores it in the chat's file next
to the breakdown — never taken from the renderer. A summary covers the first
`through` messages; a fingerprint of their roles and the user's words tells
whether it still describes the chat, so a later turn reuses it, extends it
from where it ended, or starts over. After condensing, the newest messages
fill at most 60 % of the room, so a full chat does not condense on every turn.
Sub-agents, local models and rooms under 20,000 characters keep the plain
trim; a failed summary falls back to it. The renderer draws a marker after
the `through`-th message and shows the summary behind it.

**Still here, and why.** The renderer draws a run: it builds the answer on
screen from the events (`onChatDelta`, `onChatToolLine`), settles what it shows
(`settleRunMessages`) once the reply *and* the run-end marker are in (#721),
holds the runs it draws in `appStore.chatRuns`, and seeds the greeting of a
new chat, which is never stored. These are the screen's state; the rules of
what a turn leaves in the chat exist once, in the core. A second registry of
runs in main next to the conversation service's and the engine's would add
nothing a front end needs (#981, step 4).

### Splitting inside the renderer ([#81](https://github.com/kkrafft1999/snotra/issues/81))

The components under `renderer/components/` are the wiring: they attach handlers
to elements and draw. Everything that can be *decided* without touching a node
sits next to them — and is thereby testable on its own, instead of only being
reachable through the whole component:

| Module | What lives there | Test |
| ----- | -------------- | ---- |
| `renderer/tree/treePaths.js` | Path and tree logic of the file tree: sorting folders top to bottom, indentation → tree depth, external drop and its target folder, comparing folder contents, what has to be re-expanded after a redraw | `test/tree-paths.test.js` |
| `renderer/tree/workspacePaths.js` | The workspace's flat path list for the `@` menu and the tree's filter ([#350](https://github.com/kkrafft1999/snotra/issues/350)): one cache, keyed by folder and hidden files, dropped on a folder switch, an agent write or a watcher report. Ranking and highlighting live in `renderer/chat/mentionAutocomplete.js` (`rankMentionCandidates`, `mentionMatchRanges`), so both find the same files in the same order | `test/file-tree-filter-dom.test.js`, `test/mention-autocomplete.test.js` |
| `renderer/chat/toolLogView.js` | The tool log in the chat as a DOM layer: lines with state and permission audit, the expandable `<details>` block, the one-liner in the `<summary>`, finishing off an aborted run | `test/tool-log-view-dom.test.js` |
| `renderer/chat/toolLogDebug.js` | The diagnostic buffer of the tool log ([#87](https://github.com/kkrafft1999/snotra/issues/87)) as one instance per renderer — the view and `ChatStream` share it instead of passing it through every signature | `test/tool-log-debug.test.js` |
| `renderer/utils/tool-log-summary.js` | What the one-liner *says* — DOM-free, older than the split | `test/tool-log-summary.test.js` |

`FileTree.js` and `ChatStream.js` stay large, because wiring simply takes space —
but the path and tool-log logic is no longer inside them. The remaining chunks
(`styles.css`, `fs-service.js`, `SettingsModal.js`) were to be split up
together with the issues that touch them anyway. That did not happen: measured
on 2026-10-17, `fs-service.js` has 3.7k lines (2.6k when this was written),
`SettingsModal.js` 3.0k (2.4k) and `styles.css` 11.6k (8.2k), and `ChatStream.js`
is at 2.0k; [`architecture-review.md`](./architecture-review.md) lists it under
"Modules that keep growing". They kept growing until 2026-12-29. Since then
`test/file-size.test.js` holds them where they are
([#1712](https://github.com/kkrafft1999/snotra/issues/1712)), and
[#1711](https://github.com/kkrafft1999/snotra/issues/1711) takes them apart slice
by slice.

**Module boundary:** `src/renderer/package.json` declares `{ "type": "module" }`.
The main process is CommonJS, the renderer loads native ES modules without a
bundler; without this one file Node would have to parse every renderer file twice
during the test run and would warn on every run
(`MODULE_TYPELESS_PACKAGE_JSON`). The root package deliberately stays without a
`type`. The file has no effect on packaging: the allowlist in
`config.forge.packagerConfig.ignore` lets everything under `src/` through, and
`scripts/check-asar-contents.js` verifies that after every build.

### File views: what the content pane shows ([#225](https://github.com/kkrafft1999/snotra/issues/225))

The content pane shows a file through a **file view** — either a *viewer*,
which only shows, or an *editor*, which can also hold changes that are not on
disk yet. Which view takes a file is decided by a registry, not by a chain of
`if` branches in `FileTree.js`. This is the extension point for every new file
type: a new view is one module and one line in the registry.

| Module | What lives there | Test |
| ----- | -------------- | ---- |
| `renderer/file-views/registry.js` | The descriptor, context and instance interface (documented in the module header), the registry and its order. DOM-free. | `test/file-view-registry.test.js` |
| `renderer/file-views/host.js` | The pane as host: reading the file, choosing the view, the header (name, size, tool area), the file info card as the last fallback, mount/update/unmount, and the one gate for unsaved changes | `test/file-view-host-dom.test.js` |
| `renderer/file-views/plain-text-view.js` | The default view: the text as it is, in `<pre id="preview-content">`, coloured by its file name ([#745](https://github.com/kkrafft1999/snotra/issues/745)) | both of the above, `test/syntax-highlight-dom.test.js` |
| `renderer/file-views/syntax-language.js` | File name → Prism grammar, or plain text. DOM-free, never by content | `test/syntax-language.test.js` |
| `renderer/file-views/syntax-highlight.js` | Prism's tokens → text nodes and `<span class="syntax-…">` in nine roles; code blocks in Markdown in their own language | `test/syntax-highlight-dom.test.js`, `e2e/smoke.test.mjs` |
| `renderer/file-views/markdown-view.js` | `md`, `markdown`, `mdx`: rendered, with a "Preview \| Source" switch; images, links, notices ([#344](https://github.com/kkrafft1999/snotra/issues/344)) | `test/markdown-view-dom.test.js`, `e2e/smoke.test.mjs` |
| `renderer/file-views/markdown-comments.js` | CriticMarkup rendering, block ranges, a selection traced back to the source, the comment text ([#1388](https://github.com/kkrafft1999/snotra/issues/1388)) | `test/markdown-comments.test.js` |
| `renderer/file-views/markdown-comment-ui.js` | The comment button, form, markers and popover in the Markdown preview ([#1388](https://github.com/kkrafft1999/snotra/issues/1388)) | `test/markdown-comment-dom.test.js`, `e2e/smoke.test.mjs` |
| `renderer/file-views/markdown-document.js` | What needs no mounted view: front matter, paths relative to the file, link kinds, the inert fragment | `test/markdown-document.test.js` |
| `renderer/file-views/memory-view.js` | A memory opened as such: its entries, changed, added and deleted one line at a time, with an "Entries \| Markdown" switch to the plain-text editor ([#1691](https://github.com/kkrafft1999/snotra/issues/1691)) | `test/memory-view-dom.test.js`, `e2e/knowledge-preview.test.mjs` |
| `renderer/file-views/image-view.js` | `png`, `jpg`/`jpeg`, `gif`, `webp`, `svg`: fitted, zoom in the header, drag to pan, checkerboard, pixel dimensions, a reason instead of an empty column; SVG with a "Preview \| Source" switch ([#345](https://github.com/kkrafft1999/snotra/issues/345)) | `test/image-view-dom.test.js`, `e2e/smoke.test.mjs` |
| `renderer/file-views/mode-switch.js` | The "Preview \| Source" control, shared by Markdown and SVG | both view tests |
| `renderer/file-views/read-failures.js` | Why a file is not shown as text: main's reason codes of `fs:readFile` and their catalogue sentences, for the info card and the SVG source ([#641](https://github.com/kkrafft1999/snotra/issues/641)) | `test/file-view-host-dom.test.js`, `test/image-view-dom.test.js` |
| `renderer/file-views/pdf-view.js` | `pdf`: continuous pages drawn near the viewport, page and zoom in the header, password field, a reason instead of an empty column ([#346](https://github.com/kkrafft1999/snotra/issues/346)) | `test/pdf-view-dom.test.js`, `e2e/smoke.test.mjs` |
| `renderer/file-views/zoom-tools.js` | Zoom steps and header icon buttons shared by the PDF and the image view ([#803](https://github.com/kkrafft1999/snotra/issues/803)) | both view tests |
| `renderer/file-views/pdf-engine.js` | Loading the vendored pdf.js, its options, the BinaryDataFactory that asks the main process for data files; the text layer and the save of a new highlight ([#1386](https://github.com/kkrafft1999/snotra/issues/1386)) | `e2e/smoke.test.mjs`, `test/pdf-annotate.test.js` |
| `renderer/file-views/pdf-annotate.js` | A new comment ([#1386](https://github.com/kkrafft1999/snotra/issues/1386)): selection geometry, the highlight annotation, the chip and the composer | `test/pdf-annotate.test.js`, `test/pdf-view-dom.test.js` |
| `renderer/file-views/html-view.js` | `html`, `htm`: the page as it runs, in a view the main process lays over the stage; "Preview \| Source", Reload, Open in browser, the notice of what was blocked, a reason instead of an empty column ([#479](https://github.com/kkrafft1999/snotra/issues/479)) | `test/html-view-dom.test.js`, `e2e/html-preview.test.mjs`, `e2e/smoke.test.mjs` |
| `main/electron/html-preview-service.js` | The page's side: its `WebContentsView`, the in-memory session, the `snotra-html:` scheme, what the page may load and where its links lead | `test/html-preview-service.test.js`, `test/html-preview-isolation.test.js` |
| `renderer/file-views/changes-view.js` | "Show changes": the diff of one or more writes to a file, its states and notes. Not in the registry — no file *is* a diff; the host mounts it on request and adds "Content \| Changes" to any file the conversation on screen changed ([#348](https://github.com/kkrafft1999/snotra/issues/348)) | `test/file-changes-dom.test.js`, `e2e/file-changes.test.mjs` |
| `renderer/file-views/diff-model.js` | Main's runs to rows: three lines of context, the rest folded into gaps. DOM-free | `test/file-changes-dom.test.js` |

```
FileTree.js ──"show X" / "X changed" / "X is gone"──▶ host.js
                                                      │ registry.resolve(file)
                                                      ▼
                          first view whose canHandle() says yes ─ none ─▶ info card
                                                      │ api.readFile — error ─▶ info card, with the reason
                                                      ▼
                          mount(fresh element, context) → instance
```

The rules the host guarantees:

- **The first view that can handle a file wins**, in the explicit order of the
  registry; specialised views go before `plain-text`. `resolve(file, id)` can
  pick another candidate — the hook for a later "rendered | source" or
  "view | edit" switch, which a type with more than one view will need.
- **The header belongs to the pane**, not to the view: name and size look the
  same for every type. A view may put controls into the tool area next to the
  size (`context.setTools`); it is hidden while empty. What the size pill says
  can be extended by the view (`context.setMeta`) — the image view puts the
  pixel dimensions after the size.
- **Every mount gets a fresh element.** Nothing is inherited from the previous
  view, including the scroll position.
- **`update()` only comes when the text on disk changed.** A watcher report for
  a neighbouring file, or the echo of the editor's own save, does not reach the
  view — a viewer keeps its scroll position and text selection. A refresh that
  finds the same text calls the optional `revalidate()` instead: the Markdown
  view checks its images again there, without rendering anew. A watcher report
  for other folders than the document's reaches the view as
  `revalidate({ directories })`, so an image in `docs/img/` follows its file
  too ([#640](https://github.com/kkrafft1999/snotra/issues/640)).
- **A read error is shown, not swallowed.** A file over the 1 MB preview limit
  goes to the info card — also when it grows past the limit while it is open,
  where the old text used to simply stay. `fs:readFile` answers a failure with a
  reason code next to the system's message (`refused`, `missing`, `permission`,
  `too-large`, `failed` — `refused` only for a path that really lies outside,
  a dangling link is `missing`, a closed folder on the way `permission`, the
  same codes the tree's listing uses); the card keeps the size in its Size row and says the
  reason below it, as a catalogue sentence in the interface language. A view
  that fails to mount logs the cause and gets a generic sentence
  ([#641](https://github.com/kkrafft1999/snotra/issues/641)).

**Editors.** An editor reports unsaved changes via `context.setDirty()`. Every
path that would replace or close it — another file, another folder, the file
deleted — goes through one gate in the host; there the editor can keep the pane
(`confirmLeave` answers `save`, `discard` or `cancel`). `selectFile()` only moves
the tree selection once the pane actually shows the new file, and
`openProject()` settles unsaved changes before it asks main to switch folders.
An editor with unsaved changes survives an external change (it gets `update()`
and decides) and a file it can no longer read. The dialog itself and the write
channel would come with the first editor; there is none, because editing in the
preview was dropped on 2026-09-26
([#226](https://github.com/kkrafft1999/snotra/issues/226)). The default answer
is `cancel`, because a lost edit is worse than a pane that stays where it is.
`setDirty()` is ignored for viewers, so a viewer can never trap the user.

The pane follows the open file, not the tree selection: clicking a folder
moves the selection, but the file on show keeps reloading when the watcher
reports its folder, and closes when it disappears.

**Commands and links.** A view may implement `command(name)`; the host passes
menu commands through `runCommand()` — today only `toggle-source`, the
Cmd/Ctrl+Shift+M shortcut of the Markdown view and of an SVG. A view that points
at another file calls `context.openFile(path)`, which the host hands to the file tree:
only the tree knows the workspace (`'outside'`), can unfold the folders and
select the row, and can tell a missing file (`'not-found'`) from one its
listing left out. A view that has been replaced gets `'stale'` and reaches
nothing. `context.openFile(path, { fragment })` keeps the `#section` in the
host, and the next open of that path hands it to the view it mounts as
`context.fragment` — the tree only ever opens the file
([#641](https://github.com/kkrafft1999/snotra/issues/641)).

#### Markdown ([#344](https://github.com/kkrafft1999/snotra/issues/344))

```
text ─ splitDocument ─▶ front matter ─▶ key/value block (raw YAML if unreadable)
                     └▶ body ─ markdownToSafeHtml(breaks: false, keepRelativeLinks)
                                 │  the one sanitizer, shared with the chat
                                 ▼
                          <template> (inert: nothing loads)
                                 │ img src → data-md-src, heading anchors,
                                 │ tables framed, links classified
                                 ▼
                          the view ─ images: fs:readWorkspaceImage → data: URI
                                   │         or a placeholder with the reason
                                   └ links:  external → shell, file#section → tree,
                                             #anchor → scroll and focus,
                                             else plain text
```

- **One sanitizer.** The chat and the preview both go through
  `markdownToSafeHtml()`. A file differs in two options only: `breaks: false`
  (a hard-wrapped paragraph is one paragraph, as on GitHub) and
  `keepRelativeLinks` (a link without a scheme leaves DOMPurify as
  `data-workspace-href` instead of disappearing). Both land in the app window,
  so nothing may reach beyond its own box: `id`, `name`, `role`, `tabindex`,
  `popover`, `popovertarget` and `popovertargetaction` are forbidden — a second
  `#chat-panel`, a `role="dialog"` that claims Escape, a first Tab stop or a
  box in the top layer would otherwise come from a README. So is everything
  that points at an element of the app by its id — `for`, `form`, `list`,
  `headers`, `command`, `commandfor`, `interestfor` — and every `aria-*`
  attribute (`ALLOW_ARIA_ATTR: false`): a `<label for="input-shell-enabled">`
  in a README would switch shell commands on with one click on its text
  ([#635](https://github.com/kkrafft1999/snotra/issues/635)).
- **Nothing loads on its own.** The HTML is parsed into a `<template>` and every
  `src` moves to `data-md-src` before a node reaches the window. Under the CSP
  `img-src 'self' data:` an `<img>` with an absolute path would otherwise have
  loaded straight from the disk while the page was on `file:` (until #1012,
  `'self'` covered it), past the main process's
  check whether the path lies inside the workspace. An image from the web is
  never requested: it becomes a placeholder with its address; the smoke test
  proves the absence with a CSP violation listener.
- **Paths start at the file.** `![](img/a.png)` in `docs/guide.md` means
  `docs/img/a.png`; a leading `/` means the root of the open folder, as on
  GitHub. The main process checks every image path again. Query and fragment
  are split off before the path is decoded, so `plot%231.png` is
  `plot#1.png`; tooltips and notices show the decoded path.
- **Images are checked again.** An overwritten image does not carry its new
  content in its path, so every render and every refresh checks each image:
  a cached one against size and date from a listing of its folder
  (`fs:readDirectory`, one call per folder), and only one that differs is read
  again — at most four reads at a time, each up to 10 MB of base64. A symbolic
  link lists its own date and is always read. A language switch renders the
  text anew and keeps every image as it was. The cache holds 24 images, like
  the chat's. An image that passes main's signature check but does not decode
  ends in the same placeholder as one that cannot be read
  ([#640](https://github.com/kkrafft1999/snotra/issues/640)).
- **Headings get anchors, not ids** (`data-md-anchor`, GitHub's slug, set after
  the sanitizer and only on headings): a heading called "Chat input" must not
  become a second `#chat-input`. Following an anchor scrolls to the heading and
  moves the focus there (`tabindex="-1"`, the ring only under
  `:focus-visible`); `guide.md#setup` does the same in the other file.
- **The mode belongs to the open file.** Every file opens in the preview; the
  source (the plain-text view, mounted on first use) and the preview both
  follow an external change, so switching back shows the current text.

#### Comments in Markdown ([#1388](https://github.com/kkrafft1999/snotra/issues/1388))

```
selection in .md-doc ─ resolve: one paragraph / item / cell, not code
        │   block = closest [data-md-range] (start:end of its marked token)
        ▼
locateSelection: the selected text as a pattern that lets Markdown syntax
        │        sit between its characters, matched in the block's source;
        │        the occurrence the reader picked; grown over delimiters and
        │        link tails until a rendered probe highlights exactly it
        ▼
insertComment → {==passage==}{>>Name, YYYY-MM-DD: text<<}
        │
        ▼
context.writeFile(text, { baseHash }) — the source editor's checked write
```

- **The comment lives in the file**, as CriticMarkup, so that it travels with
  it and the agent reads it with the file. The tool prompt says once what the
  markup means and that an addressed comment is removed
  (`workspace-tool-registry.js`, only when `edit_file` or `apply_patch` is on).
  No tool of its own, no sidecar file, nothing in app data.
- **A separate `marked` instance.** `previewMarked()` adds the inline
  extension; the chat keeps rendering with the shared one, so an answer that
  quotes `{==x==}` shows it as written. The comment text goes into
  `data-md-comment` escaped, and reaches the screen only as `textContent`.
- **Blocks point at their source.** After rendering, the top-level elements
  get `data-md-range` from `marked`'s top-level tokens (`\r\n` counted back
  in). Only when tokens and elements pair up one to one; otherwise — raw HTML
  the sanitizer drops — the whole body is searched.
- **Refuse rather than guess.** No match, two matches the reader cannot be
  told apart by, a range that overlaps a comment, or a probe that does not
  highlight exactly the selected text: the view says why and writes nothing.
- **Same write path as editing.** The base hash makes main refuse a file that
  changed since it was rendered; the view reads it again. While a chat run is
  active (`setEditingBlocked`) the button is off.
- **What the reader sees.** `markdown-comment-ui.js`: the button at the
  selection (only in the document while it is shown), ⌥⌘M / Ctrl+Alt+M, the
  form, and after each comment a `<button>` marker — after the link, when the
  passage is a link's text — tied to its last word by a word joiner. The name
  comes from the UI prefs (`commentAuthor`, *Settings › General*), or while
  that is empty from the account name — as for a PDF comment (#1391).

#### Images ([#345](https://github.com/kkrafft1999/snotra/issues/345))

```
host ─ reads: 'none' ─▶ the host does not read the file
                         │
image view ─ fs:readWorkspaceImage(path) ─▶ main: lexical + realpath check,
                         │                  type from the content, 10 MB limit
                         ▼
          { mime, base64 } ─▶ <img src="data:…"> ─ decoded ─▶ fit, header W × H
          { reason }       ─▶ the reason as a sentence, in the column
```

- **The view reads, not the host.** A descriptor with `reads: 'none'` gets no
  text; `update({})` comes on every watcher report for the file, and the view
  compares size and modification time before it replaces anything — a click
  on the open image does not make it flash.
- **The same channel as the chat.** No `file://` URL, no CSP change; the main
  process stays the trust boundary. A symlink out of the workspace ends as
  "outside the open folder".
- **Opens fitted, never upscaled.** Zoom lives in the header only, the same
  "− % + Fit" group and steps as the PDF view (`file-views/zoom-tools.js`),
  plus `Cmd/Ctrl` `+`/`−`/`0` on the focused image; the middle of the column
  stays in place. A click does not zoom: an image larger than the column is
  dragged with the left button under a hand cursor, or scrolled with the arrow
  keys ([#803](https://github.com/kkrafft1999/snotra/issues/803); until then a
  click toggled between fit and actual size).
- **SVG stays a document.** It is shown through `<img>` only and never inlined;
  its markup is parsed with `DOMParser`, unattached, for the size it declares —
  Chromium would report 300 × 150 for an SVG with only a `viewBox`. Its source
  is the plain-text view behind the shared "Preview | Source" switch. A source
  that cannot be read as text — an SVG between the 1 MB text and the 10 MB
  image limit, a deleted file — is a message of its own in that pane, never the
  error as the file's content; the newest read wins
  ([#641](https://github.com/kkrafft1999/snotra/issues/641)).
- **Transparency shows.** A checkerboard sits behind the image only, in its own
  tokens (`--ds-checker-light`, `--ds-checker-dark`) for light and dark.

#### Syntax highlighting ([#745](https://github.com/kkrafft1999/snotra/issues/745))

Source text in the plain-text view — the default view and the Source mode of
Markdown, HTML and SVG — is coloured by **Prism** 1.30 (MIT), vendored from
`prismjs` (a devDependency). `scripts/sync-renderer-vendor.js` bundles the core
and the grammars `syntax-language.js` can name into one ESM file under
`src/renderer/vendor/prism/`, with Prism's licence next to it.

Chosen on 2026-10-06 over highlight.js, Lezer and Shiki, measured with the
grammars `TEXT_EXTENSIONS` needs. Prism was the smallest (92 KB minified) and
the fastest (1 MB of JavaScript in about 140 ms); its token list turns into
text nodes without going through an HTML string. Shiki recognised more —
TypeScript types, code embedded in Markdown or Vue, grammars for Vue, Svelte
and Astro — but took 20–40 times as long and would have needed a worker; speed
came first.

- **The language comes from the name**, never from the content
  (`syntax-language.js`). Text, logs, `lock`, `csv`, `conf` and unknown types
  stay plain.
- **Nothing of the file becomes markup.** `Prism.highlight` and its HTML
  output are not used. `syntax-highlight.js` runs Prism's tokenize steps —
  including the hooks some grammars depend on, such as PHP inside HTML — and
  builds text nodes and `<span class="syntax-<role>">`. The text content of the
  `<pre>` is the file, character for character, so selecting and copying are
  unchanged. A fenced code block in Markdown is tokenised in its own language
  the same way.
- **Prism runs in manual mode.** The bundle sets `Prism.manual` before the core
  loads; otherwise Prism would colour every `code.language-*` in the document,
  including the code blocks marked writes into the Markdown preview.
- **Colours are tokens.** `--ds-syntax-*` in `tokens.css`, palette "C" from the
  mockup, each with at least 5:1 on `--ds-surface` in both themes. Amber and
  red stay out; they mean "not isolated" and "error".
- **Size limits**, from a measurement in Electron (tokens and fragment, then
  insert and layout): 64 KB take about 12 ms, 512 KB about 110 ms, 1 MB about
  245 ms. Up to 64 KB a file is shown coloured at once; up to 512 KB it is
  shown as plain text first and coloured after the first paint; beyond that it
  stays plain. Colours still due are dropped when the view goes or newer text
  arrives.

#### PDFs ([#346](https://github.com/kkrafft1999/snotra/issues/346))

Rendered by **pdf.js**, vendored from `pdfjs-dist` (a devDependency — only the
copy under `src/renderer/vendor/pdfjs/`, made by `scripts/sync-renderer-vendor.js`,
ships). The alternatives were Chromium's own PDF viewer, which needs
`plugins: true`, a looser CSP and cannot be themed, and a first-page thumbnail,
which Electron only offers on macOS and Windows.

```
pdf view ─ fs:readWorkspacePdf(path) ─▶ main: lexical + realpath check,
                │                       %PDF- in the first KB, 50 MB limit
                ▼
     { bytes: Uint8Array } ─▶ pdf.js (worker: vendor/pdfjs/pdf.worker.min.mjs)
                                 │ asks for CMaps, fonts, decoders
                                 ▼
                   BinaryDataFactory ─ pdf:readAsset(kind, name) ─▶ main:
                                 one of three fixed folders, a plain file name
```

**CSP and `webPreferences` are unchanged.** `sandbox`, `contextIsolation`,
no `nodeIntegration`, no `plugins`; `default-src 'none'`, `script-src 'self'`,
`connect-src 'none'`. The library and its worker are scripts from the app
itself — a worker falls back to `script-src`, and so does the decoders'
JavaScript fallback, which the worker `import()`s when WebAssembly is
refused. The data files are the part pdf.js would `fetch`; opening
`connect-src` for them would have let the renderer read any file on the disk
while it was on `file:`, and still gives it nothing it needs. They come through `pdf:readAsset` instead
(`main/services/pdf-assets.js`): `cmaps/`, `standard_fonts/`, `wasm/`, a plain
name, nothing else.

- **Nothing in a PDF acts.** No scripting sandbox is vendored or created, so
  PDF JavaScript never runs; `enableXfa: false`; no annotation layer, so a
  link is drawn but there is nothing to click. The smoke test opens a PDF
  with an OpenAction script and two link annotations and checks that nothing
  ran, opened or was requested.
- **No code from strings.** pdf.js 6 has no path that compiles code at run
  time any more and dropped its `isEvalSupported` option with it, so the
  option is not passed — an option pdf.js does not know protects nothing
  ([#641](https://github.com/kkrafft1999/snotra/issues/641)). In the page the
  CSP would refuse it: `script-src 'self'` without `'unsafe-eval'`. The
  worker does not get that CSP — it is loaded from a `snotra-app:` URL (a
  `file:` one until #1012), whose response carries no policy, and a string timer runs there (checked on
  2026-10-02) — so in the worker what holds is the vendored code itself;
  `test/workspace-pdf.test.js` fails if a pdf.js update brings `eval` or
  `new Function` back.
- **Only pages near the viewport are drawn.** Every page gets a placeholder at
  once, sized like page 1: reading every page's size up front would load each
  page, thousands in a long scan
  ([#634](https://github.com/kkrafft1999/snotra/issues/634)). In a PDF of
  mixed sizes the scroll bar is therefore approximate until a page of another
  size comes near the viewport and takes its own. An IntersectionObserver
  draws pages within one screen of the viewport; further away a page loses
  its canvas and, through `page.cleanup()`, what pdf.js decoded for it — for
  the screen pdf.js only cleans up by itself after printing, so a scanned
  manual would otherwise keep 7–9 MB of every page ever drawn. A zoom change
  releases every drawn page the same way before it draws them again. A canvas
  is capped at 16 MP and drawn at a lower resolution above that.
- **Zoom** is relative to 96 dpi (100 % = one point as 1/72 inch); "Width"
  follows the column through a ResizeObserver. A zoom change keeps the same
  spot of the same page at the top. The value in the header is not a live
  region: a visually hidden status says the new zoom after the user zoomed,
  and stays silent when "Width" follows a divider drag or a window resize.
- **Password**: pdf.js asks through `onPassword`; the view shows a field in
  the column. The password lives in the view's closure until it unmounts — it
  is never stored — and is tried once more after a change on disk.
- **A load is never left behind** ([#634](https://github.com/kkrafft1999/snotra/issues/634)).
  pdf.js settles a load that waits for a password only in `destroy()`, so
  the view keeps the load under way and destroys it, with its worker, when
  the view is left or a newer open for changed bytes takes over. `update()` —
  the tree's refresh, which runs in the tree's sync chain — settles once the
  document or a reason is on show, once the form waits for the user, and
  once the load is stopped, whatever pdf.js does. A refresh at the prompt
  with unchanged bytes leaves the form alone; a redraw keeps what is typed,
  and the field takes the focus only when the form first appears or after
  the user's own wrong password. A document whose first page cannot be read
  is destroyed too, and the header shows only the size next to the reason. A
  file pdf.js could not read is not opened again — no new worker — until its
  size or mtime changes.
- **The header wraps** in a narrow column: the name keeps at least 10em, page
  and zoom tools and the size move to a second row, right-aligned.
- **Comments are read** ([#1299](https://github.com/kkrafft1999/snotra/issues/1299))
  through `page.getAnnotations()` and a layer of buttons of our own
  (`file-views/pdf-comments.js`); pdf.js's annotation layer stays off.
- **Comments are written** ([#1386](https://github.com/kkrafft1999/snotra/issues/1386)).
  Every drawn page carries pdf.js's public `TextLayer` — transparent spans,
  nothing that acts — so its text can be selected. A selection becomes a
  highlight annotation in the shape pdf.js's own highlight editor
  serialises (`file-views/pdf-annotate.js`), and pdf.js writes it with
  `saveDocument()` as an **incremental update**: the old file stays byte for
  byte at the start of the new one, so a signature over it stays valid and
  nothing of the document can be lost. The storage key prefix that marks a
  new annotation is not exported by pdf.js; `test/pdf-annotate.test.js` writes
  and reads back a comment through the real pdf.js, so an update that changes
  it fails there.

  ```
  selection ─▶ quads in PDF space ─▶ pdf.js saveDocument() ─▶ bytes
     fs:writeWorkspacePdf(path, bytes) ─▶ main: read checks as above, %PDF-,
        50 MB, the file on disk must be the start of `bytes` (else `changed`),
        path checked again, atomic write ─▶ the view reloads the file
  ```

  The comment is signed with *Settings › General › Name for comments*, or
  while that is empty with the system account's full name
  (`comment:accountName`, `main/services/account-name.js`: `id -F` on macOS,
  GECOS on Linux, the login name elsewhere) — the same rule as for Markdown
  comments, in `renderer/file-views/comment-author.js`
  ([#1391](https://github.com/kkrafft1999/snotra/issues/1391)). Signed and protected PDFs
  (pdf.js's `IsSignaturesPresent`, `EncryptFilterName`) take no comments.
  `pdf-lib` was the first plan; it rewrites the whole file and so breaks
  signatures, and it is unmaintained — pdf.js, already vendored, appends.
- Not included: search, printing, editing or deleting a comment, the ICC
  profile for CMYK (it would need a synchronous request from the worker;
  colours are converted the simple way).

#### HTML pages ([#479](https://github.com/kkrafft1999/snotra/issues/479))

An `.html` file runs as a page, scripts included — the agent writes
interactive mockups and reports, and a static rendering would show them
broken. **It does not run in the app's renderer.** That was decided against
the obvious candidate, a sandboxed `<iframe>`, because the renderer's CSP
admits none: `default-src 'none'` with no `frame-src` refuses every frame
that loads a URL, and an `about:srcdoc` frame inherits `script-src 'self'`
and runs no inline script. Either would have meant relaxing the app's policy
for content it does not trust. A `<webview>` would have needed `webviewTag`
in the window's `webPreferences`. Both stay as they are, pinned by
`test/html-preview-isolation.test.js`.

```
html view ─ htmlPreview:open(path) ─▶ main: lexical + realpath check, 5 MB
    │                                   │ new WebContentsView, laid over the window
    │ the stage's rect, CSS px          │   own process · in-memory session
    ├─ htmlPreview:setBounds ─────────▶ │   no preload · sandbox · contextIsolation
    │  (null while a dialog covers it)  │   disableDialogs · no devTools
    │                                   ▼
    │                     loadURL(snotra-html://<host>/<absolute path>)
    │                                   │ every request
    │                                   ▼
    │       snotra-html:  ─▶ protocol handler: readWorkspaceFile (the checks of
    │                        images and PDFs), 5 MB HTML / 10 MB other, nosniff
    │       data: blob: about: ─▶ pass
    │       anything else ─▶ webRequest cancels and lists it
    │
    ◀── htmlPreview:event { blocked | open-file | focus-leave | unresponsive | gone }
```

- **Its own view, process and session.** The page lives in a
  `WebContentsView` that main adds to the window's `contentView` and places
  where the renderer says the stage is (`htmlPreview:setBounds`, CSS pixels
  times the window's zoom). Its session is a partition without `persist:`,
  so nothing it stores outlives the app, and every page gets a host of its
  own — no two pages share an origin, and a reopened page starts empty. No
  preload: the page has no `window.electronAPI`, and `guardIpcMain` (#509)
  would refuse it anyway.
- **A scheme of its own.** `snotra-html:` is registered as standard and
  secure before the app is ready, but handled only in the preview's session.
  The URL carries the file's **absolute** path, so `../../..` or `/etc/x`
  resolve to paths outside the folder and are refused by name — a URL rooted
  at the folder would clamp them to it without a word. Each file goes through
  `readWorkspaceFile`, the same check as images and PDFs (inside the folder
  lexically and after `realpath`, a regular file, a size limit), and comes
  with a content type from a fixed table and `X-Content-Type-Options:
  nosniff`. A root-relative `/style.css` therefore means the disk's root, not
  the folder's, and is refused: a page that wants its stylesheet writes it
  relative.
- **Hardly any network** ([#1709](https://github.com/kkrafft1999/snotra/issues/1709)).
  `webRequest.onBeforeRequest` cancels every request that is not
  `snotra-html:`, `data:`, `blob:` or `about:` and records it for the
  notice. The exception is `previewNetworkRequest`: a `GET` over https for a
  script, a stylesheet, a font or an image, to a server of
  `HTML_PREVIEW_CDNS` or one the user allowed for the workspace. `fetch`,
  beacons, forms, frames and WebSockets stay blocked whatever the server, and
  a redirect is a request of its own. What does not pass `webRequest`
  (WebRTC, a preconnect) meets proxy settings that lead every other server
  nowhere — an allowed one goes the way `Session.resolveProxy` names for the
  system. Without a system proxy these are fixed rules with exceptions; with
  one it takes a proxy script, which Electron 45 on Linux does not apply to a
  page's parts: there they stay unreachable behind a system proxy. On top
  comes the `disable_non_proxied_udp` WebRTC policy.
- **Allowing a server.** The notice offers it, `htmlPreview:setHosts` asks
  main, and main takes only what an open page asked for or what was taken
  back since the start. It is stored as `previewHosts` in the workspace's
  settings (`html-preview-hosts.js`); `settings:setWorkspaceSetting` cannot
  set it. Every open page of the workspace then loads anew. The globe in the
  header and *Kit › Web* list the servers and take one back.
- **Nothing else goes out.** The spell checker
  is off, since it would fetch dictionaries. Every permission is refused, and
  so is every download.
- **Links after a click only.** Popups are always denied. A navigation of the
  main frame never happens inside the view: within a second of a mouse or key
  input (`input-event`, which page script cannot fake), a link to another
  HTML file of the folder is reported to the renderer, which opens it through
  the tree like any other file — the `#fragment` goes along — and a web
  address goes to `shell.openExternal`. Without that input, both are refused
  and listed: `location = 'https://…?' + document.body.innerText` must not
  open a tab. Anchors within the page are the page's own business, and so
  are frames that show the page's own files.
- **What covers it.** A native view paints above everything of the window,
  so the renderer hides it (`setBounds(null)`) while a dialog of the app is
  open — `.modal` and `.add-model-overlay`, watched by a MutationObserver —
  while Source is on show, and while the stage has no room. A ResizeObserver
  and a look every 250 ms follow the stage.
- **Keyboard.** The stage is a Tab stop; its focus is handed to the page.
  Tab inside the page stays the page's; **F6** brings the focus back and on
  to the next element after the stage (Shift+F6: before it). The stage keeps
  2 px of its edge free of the page, so its focus ring stays visible.
- **Changes on disk.** The view keeps no bytes. `update()` and `revalidate()`
  ask main to compare: the page, every file it was served and every file it
  missed are checked by size and mtime, and the page reloads when any of them
  differs. The scroll position is read before and restored after, both in an
  isolated world the page cannot see. A page that does not answer within
  0.5 s — an endless loop — gets its process ended and a fresh one; the app's
  renderer is a different process and stays responsive throughout.
- **States.** An empty file and a file the preview cannot show (too large,
  gone, outside the folder, no folder, no view) say so in the column; Reload
  tries again and Open in browser (`shell.openPath`, HTML files of the folder
  only) still works. A page that hangs or ended says so above the page, with
  a Reload of its own.
- **Chat links.** The sanitizer keeps a chat link to an HTML file — relative,
  absolute, a drive path, a `file:` URL — as `data-workspace-href` with
  `href="#"`; a click opens it in the preview column and brings the column
  back. Every other non-web link still loses its `href`.
- Not included: opening the preview by itself when the agent writes an HTML
  file, a per-page opt-in to the network, printing.

### Two halves: workspace and chat ([#223](https://github.com/kkrafft1999/snotra/issues/223))

The directory tree and the content pane belong together — you click a file on the
left and see it next to it. The chat is the other half. Up to 1.7.0 the markup
expressed exactly the opposite: `#workspace` bracketed the content pane and the
chat, while the tree stood alone beside it. Since phase A:

```
#app
├── #workspace        workspace: #sidebar · #divider · #content
├── #chat-divider
└── #chat-panel       chat (in phase B: chat + history)
```

Two rules hang on that:

- **All hide states sit on `#app`** — `app--no-sidebar`, `app--no-preview`,
  `app--no-chat` and `app--no-history`. Previously each half carried its own
  mechanism on a different container; the same gesture was described twice.
  Without the content pane, `#workspace` falls back to `flex: 0 0 auto`;
  otherwise it would share the width with the chat instead of shrinking to the
  sidebar.
- **When the window gets wider, both halves share the growth equally.** That
  lives in `SidebarResizer.js` (a `ResizeObserver` on `#app`) and not in the CSS:
  flexbox cannot express "distribute additional width evenly", because it lacks
  the reference point — `flex-grow` distributes the remainder against the basis,
  not against the previous state. Only the chat width is set; the workspace fills
  the rest by itself as `flex: 1`. The calculation works the same way in reverse,
  which is why maximising and restoring land back where you were: the share moves
  the chat's remembered width, which stays a linear function of the window width.
  It reaches the prefs only if the chat has a remembered width of its own — the
  width the first start fits to the welcome screen is not one
  ([#637](https://github.com/kkrafft1999/snotra/issues/637)).

Since phase B the right half is a pair as well: `#chat-area` brackets chat and
history, making the structure symmetric.

```
#app
├── #workspace        #sidebar · #divider · #content
├── #chat-divider
└── #chat-area        #chat-panel · #history-divider · #chat-history
```

Up to 1.7.0 the history was a drop-down over the messages: it pushed the chat
down, closed again on a click beside it and on Escape, and disappeared after
every selection. As a column it stays put — which is why `ChatHistoryPanel.js` no
longer closes anything by itself, `FileTree.js` has lost its Escape hook for it,
and `ToolApprovalCard.js` no longer counts it among the overlays that claim
Escape for themselves.

Since then the symmetry is also operable: **each of the four columns has exactly
one switch, and all four sit in the title bar** — on the left those of the
workspace, on the right, mirrored, those of the chat side, each in the order of
their columns and with the same, mirrored image. The same pattern therefore
applies to chat and history as to tree and content pane:

- The chat can be hidden (`app--no-chat`, `chatPanelVisible` in the UI prefs);
  what remains is the history. `SidebarResizer.js` computes its width as 0 in
  this state and leaves the remembered width alone, so that it comes back as wide
  as it went away.
- **A click in the history brings the chat column back** (`revealChatPanel`) —
  the mirror image of `revealContentPane` on clicking a file in the tree. Without
  it, the click would run into a hidden area.
- The button for a new chat sits in the header of the history, just as "Ordner
  öffnen" (Open folder) sits in the header of the tree: the action that gives a
  column entries belongs in that column. The same action sits in the menu bar
  (issue #381): *File → New Chat* (`CmdOrCtrl+N`; the German Mac menu is called
  *Ablage*, elsewhere *Datei*), a push on `UI_NEW_CHAT` along the same path as
  `UI_TOGGLE_SIDEBAR` — menu item, preload `onNewChat`, renderer. On top of what
  the button does, the renderer brings a hidden chat column back
  (`revealChatPanel`) and puts the focus into the input; while a dialog is open
  the shortcut does nothing, so the chat is never reset out of sight.
- The settings dialog no longer has a button. The gear sat in the chat header and
  was gone with its column; since then only the menu bar leads into it
  (`CmdOrCtrl+,`) — a push on `UI_OPEN_SETTINGS`, exactly like `UI_TOGGLE_SIDEBAR`
  for the `Cmd/Ctrl+B` shortcut. Where the entry sits is decided by the platform
  (issue #266): on macOS in the app menu under *Snotra Agent → Einstellungen…*,
  right below "Über" (About), as Mac users expect; on Windows and Linux, where
  there is no app menu, under *Ansicht → Einstellungen…*. Never in both places,
  because `CmdOrCtrl+,` would otherwise be assigned twice.
  The shortcut hangs on the menu entry and not on a key check in the renderer, so
  that it also applies inside an input field. A second invocation while the dialog
  is open is a no-op: `openSettingsModal()` remembers the focus from **before**
  opening, and would otherwise overwrite it with an element from the dialog
  itself.
- The three column headers (`#kit-head`, `#chat-header`,
  `#chat-history-header`) form one line. Their height used to come from the icon
  buttons inside them; since the gear disappeared, the chat header has none and
  therefore carries the same calculation as a `min-height`.

The rules that hold the four columns together all live in `SidebarResizer.js`:

- **Each column has a remembered width and a width on screen**
  ([#637](https://github.com/kkrafft1999/snotra/issues/637)). The remembered one
  comes from the UI prefs, from the user's last gesture or from what the startup
  set up; the one on screen is derived from it on every pass —
  `clamp(remembered, room)`. A squeeze therefore only ever touches the inline
  width, the result depends on the room alone and not on the way there, and a
  squeezed column grows back as soon as the room returns.
- **The workspace keeps its minimum** (`workspaceMin()`): the configured width of
  the sidebar plus `CONTENT_MIN`, and only for what is currently visible. The
  sidebar goes in with its configured width, not with its minimum — whoever
  dragged it wide wants to see it wide; then the history gives way instead.
- **When it gets too tight, the chat gives way first, then the history, and then
  the history collapses** (`ensureRoomForWorkspace()`). Only as a last resort the
  sidebar stops short of its own width (`maxSidebarWidth()`), so that the content
  pane keeps `CONTENT_MIN` beside a chat at its minimum — which is why End on the
  sidebar divider in a 1,000 px window ends at 538 px and not at 600. The 1 px
  dividers count with the column they resize (`DIVIDER_PX`, `#chat-divider` only
  while the content pane is shown), so the content pane keeps all of its 200 px
  instead of 197. The chat
  yields to the history's remembered width, not to its current one, so the
  history gets its room back first. A history that collapsed for want of room
  unfolds again as soon as it fits beside the chat's minimum. Whoever collapses
  it themselves will not find it back on its own.
- **The room check runs after every change of a column**: a gesture on a
  divider, a window resize in every state (also without content pane or chat),
  the first layout when the resizer is built, and every column shown or hidden.
  For the last, the resizer watches the classes on `#app` with a
  `MutationObserver` instead of relying on each switch in `app.js` and
  `ChatHistoryPanel.js` to call it — that is how the startup, which opens the
  content pane only once the folder is known, used to leave it 140 px.
- **Only what a gesture changed is written**, and only when it moved: a key step
  or a drag writes its own column, a click on a divider without movement, a key
  press at an end position, a squeeze and the startup layout write nothing.
- **The upper bound of the chat** is computed against `#app` and subtracts the
  history width. It now lives only in JS, no longer as a `max-width` in the CSS:
  "what has to be left for tree and content pane after chat and history" is not a
  percentage.
- **One minimum per column.** `SIDEBAR_MIN`, `CHAT_MIN` and `HISTORY_MIN` agree
  with the `min-width` of `#sidebar`, `#chat-panel` and `#chat-history` and with
  the limits in the settings contract, and `DIVIDER_PX` with the width of
  `.pane-divider`; `test/sidebar-resizer-dom.test.js` fails if they drift apart.
  The sidebar's minimum is 180 px — the value the CSS has always
  rendered, while JS and the contract said 150 until #637.

The list hangs on `onChatPersisted` from `ChatStream.js` — a column that stands
beside you permanently must not show the title from earlier.

### Startup state of the middle column ([#208](https://github.com/kkrafft1999/snotra/issues/208), [#255](https://github.com/kkrafft1999/snotra/issues/255), [#258](https://github.com/kkrafft1999/snotra/issues/258))

Without a stored wish, the folder decides: with a folder the column stays closed
([#255](https://github.com/kkrafft1999/snotra/issues/255)) — there would be
nothing to see there but the welcome screen. Without a folder, that screen is
exactly the right thing
([#258](https://github.com/kkrafft1999/snotra/issues/258)), because otherwise the
app would stand there empty on first start.

For that, `contentPaneVisible` is **three-valued**: `normalizeUiPrefs` leaves the
key out as long as nothing is stored, instead of normalising it to `false`.
"Never set" is something different from "explicitly hidden" — only that way can
the startup show the welcome screen without overriding the decision of someone
who clicked the column away. The value is written by the toggle in the title bar
alone.

And whoever leaves the app inside a conversation should land there again — not
next to the welcome screen, which is meant for the cold start. The decision about
that is spread over three places, and the order is the point:

1. **`index.html` starts with `app--no-preview`.** The first paint happens before
   `app.js` knows anything; if the open column stood there, the welcome screen
   would flash up and jump away again. `test/startup-layout.test.js` keeps markup
   and toggle state (`aria-pressed`) together.
2. **`loadChatForWorkspace()` reports its result** (`{ restored, wasActive }`)
   instead of only applying it — the startup needs the information, the folder
   change ignores it.
3. **`contentPaneVisibleOnStart()`** (`renderer/utils/startupLayout.js`) combines
   both with the stored setting and the opened folder: a restored chat beats
   everything, then the explicit preference counts, and without it the folder.
   `app.js` applies the result in the `finally` of the startup sequence, so that
   an error during loading does not leave the column stuck closed.

If the column shows the welcome screen, it gets only that screen's width:
`#welcome` is limited to 560 px of content and has 32 px of padding per side,
making 624 px. The rest of the window is given to the chat by `fitChatToWelcome()`
(`SidebarResizer.js`) — bounded by the same cap at half the window width as when
dragging the divider. A remembered chat width stays untouched, and nothing is
written here: what the startup sets up is not a new wish — neither a later
window resize nor a gesture on another divider writes it
([#637](https://github.com/kkrafft1999/snotra/issues/637)).
`test/startup-layout.test.js` keeps the 624 px together with the CSS.

The preview lives in this column, which is why clicking a file brings it back via
`revealContentPane` — otherwise the click would have no consequence.

### Window state ([#209](https://github.com/kkrafft1999/snotra/issues/209))

Size, position, maximised and full screen live in `window-state.json` in the
`userData` folder — deliberately beside the store from `storage-service`: the
state belongs to the window alone, nobody else reads it, and it has to be in
place before any service exists. It is written synchronously (the last change is
due at closing time, after which the process waits for nothing) and debounced
during operation, because dragging the window edge would otherwise hit the disk
dozens of times per second. What is saved is always `getNormalBounds()`, i.e. the
measurement *underneath* maximisation and full screen.

The decision at startup lives as the pure function `resolveWindowBounds()` in
`src/main/window-state.js`, because between two starts displays appear, disappear
and change their resolution: limit the size to the work area, snap the position
into it, and if less than 100 px of the stored rectangle would be visible, drop
the position — Electron then centres it. Without a stored state, the startup size
from #208 applies (1536 × 960).

## Plain JS, checked by JSDoc

**Decision** ([#1004](https://github.com/kkrafft1999/snotra/issues/1004),
2026-10-17). The app stays plain JavaScript without a build step — a founding
decision that is not reopened here. The JSDoc it already carries is checked by
the TypeScript compiler in read-only mode: `npm run typecheck` runs
`tsc -p tsconfig.json` with `checkJs` and `noEmit`, and `npm test` runs it
first (`pretest`), so the three required CI checks include it. `typescript` is
a dev dependency; nothing of it reaches the package.

**Why.** The ports were typedefs that nothing compared with the code. The
architecture review counted 72 of them, found one typedef-parity test and four
shape tests, and the code reviews kept finding drift by hand (#511, #525, #531,
#538, #650). A second front end would be built against exactly those
contracts. TypeScript sources with a build step would check more, but would
undo the founding decision; a hand-written conformance test per port would
check the member names and miss every parameter and return shape.

**What is checked.** `tsconfig.json` includes `src/application/`, `src/main/`
and `src/shared/` as a whole ([#1098](https://github.com/kkrafft1999/snotra/issues/1098)),
so a new file is covered the day it is written. Every file the included ones
import is checked as well — `checkJs` checks the whole program. The tests,
the renderer and the build scripts are outside.

**How a port is held to its adapter.** Three things make the compiler compare
them, and each is a line of JSDoc:

- the core declares what it takes — `ChatEngineDependencies` types every port
  the chat engine is built from;
- every adapter factory names its port: `@returns {import('…-port').XPort}`.
  A member that is missing, extra or of the wrong shape fails the check. An
  adapter that offers main more than the port (the approval adapter's IPC
  side, say) says so with an intersection, `XPort & { … }`;
- a method defined on its own takes its type from the port,
  `@type {XPort['method']}`, so its parameters cannot drift either.

`test/port-conformance.test.js` holds the other half: every port typedef has
an adapter — or one of the two runner services — that names it, without
exceptions since [#1098](https://github.com/kkrafft1999/snotra/issues/1098); no
port file exports a value; and the gate is still wired up. What used to be a
small object in the composition root is an adapter module now
(`tool-policy-adapter.js`, `own-secrets-adapter.js`,
`config-proposal-adapter.js`), so the root stays wiring.

**What a port file holds.** Types only. A port file declares its typedefs and
ends in `module.exports = {};`; the values that belong to a port — the error
codes, limits and option lists of the web search, the URL fetch and the image
generation, and the limits of the two execution ports — live in
`src/shared/contracts/` (`web-search.js`, `url-fetch.js`, `image-generation.js`,
`shell-execution.js`, `code-execution.js`), the history store's
`CHAT_HISTORY_UNREADABLE` in the store that throws it. The test above requires
every port file and fails on any export.

**Services that are not ports.** Where an adapter or the tool planner depends
on a service that is not a port, it either derives the type from the service
or declares the members it calls itself, from its own side. Derived with
`ReturnType<typeof …>`, because the module is part of the checked program:
`ToolRegistry` in `workspace-tool-adapter.js`, `FsService` at the end of
`fs-service.js` and `ToolPolicyState` in `tool-policy-adapter.js`. The tool
planner, in the application layer since #982, names no type of main: it
declares what it calls of the file service and the outside access itself
(`FsService`, `OutsideAccess` in `tool-call-planner.js`), and the check
compares them where the tool adapter hands both in. A change in the registry, the file
service or the store reaches every consumer at once, and a call the type does
not allow fails the check. The provider modules' `presentation` is typed as
`ProviderPresentation` in `provider-runtime-port.js`, the extras of
`createMcpAdapter` as `Message` and `ToolDefinition`. A destructured service
parameter with a `= null` default says `| null` in its JSDoc — otherwise the
compiler reads the local as `null` and rejects every use of it.

**How strict.** `strict` is off, with `noImplicitAny`, `strictNullChecks`,
`strictFunctionTypes`, `strictBindCallApply` and `noImplicitThis` on. That
catches a port and its adapter disagreeing — a member, a shape, an argument
count — and callbacks with the wrong parameters, it keeps `null` and
`undefined` out of places that declare a value, and it leaves no parameter
without a type ([#1098](https://github.com/kkrafft1999/snotra/issues/1098)).
`useUnknownInCatchVariables` is the one strict flag left off: it would report
about 200 `catch (e)` sites for little gain.

**Conventions** that came out of the first run:

- A function that checks untrusted input takes `{*}`, not `{unknown}` or
  `{object}`: it accepts anything, and `{object}` would forbid reading the
  very properties it checks. `{Object}` means a dependency that has no type
  yet; it reads as `any` and is a known gap, not a statement. In the covered
  set it is gone from the adapter factories too (#1098): each `deps` bag is
  typed, and a collaborator outside the checked program (`chatSessionSettings`,
  the tool policy store) is written as a typedef from the adapter's side.
- A destructured parameter with a `= {}` default needs its optional fields
  marked optional — a sanitizer with `Partial<…>` of the port's request —
  since the compiler checks the default against the declared type.
- An enum check, `Object.values(ENUM).includes(value)`, compiles because
  `types/array-includes.d.ts` lets `includes` take any value; the frozen enums
  keep their literal types.
- A truthiness check narrows a union only when the other member's property is
  `undefined`, not when it is a string that may be empty: after
  `if (resolved.error) return …` the compiler still sees a refusal with an
  empty message. Narrow with `'error' in outcome` where the error member is the
  only one with that key, or with a type guard where the check is a function
  (`isRefused` in `tool-call-planner.js`). A variable that starts as `null`
  gets its type in a `@type` line — `let flow = null;` alone is `null` for the
  compiler, and everything assigned to it fails.
- A constant the checked set needs from a large unchecked module moves to
  `src/shared/contracts/` rather than pulling that module in: the policy
  file's `TOOL_POLICY_INTEGRITY` lives in `tool-permissions.js`, and
  `services/tool-policy-store.js` keeps it as `INTEGRITY` (#1098);
  `LIST_DIRECTORY_MAX_ENTRIES` (`list-directory.js`) and `KEY_ALWAYS_DURABLE`
  (`safe-storage-key.js`) keep `fs-service.js` and
  `safe-storage-key-durability.js` out of the program, which re-export them.
- `tsc` 7 rejects a `#` or a dash right after a bracketed name in
  `@param {…} [name]` / `@property {…} [name]`; write the description after
  two spaces, as elsewhere.
- A new file is typed as it is written: `@param` and `@returns` on every
  function, a `@type` on a variable or an array that starts empty
  (`let x = null;` and `const rows = [];` are `null` and `never[]` to the
  compiler), and a callback parameter named in the JSDoc of the function that
  takes it. Foreign data — parsed JSON, a provider's payload — is `unknown`,
  narrowed with `isRecord` (`src/shared/runtime/is-record.js`) or a type
  guard. `any` is for a value that cannot be typed, written as
  `/** @type {any} */` or `[field: string]: any` with the reason beside it;
  `@ts-ignore` and `@ts-nocheck` are not used.
- A dependency bag that comes from the composition root is typed as a
  typedef beside the function that takes it, from the consumer's side;
  `createApplication`'s own options live in
  `src/main/composition/application-options.js`, which holds types only and
  keeps the root inside its line budget.

## Automated boundary guards

What a test holds, as of 2026-10-18:

| Test | What it checks |
| ---- | ------------ |
| `test/application-layer-imports.test.js` | `src/application/` imports only `application/` + `shared/`, no package, no Node built-in |
| `test/infrastructure-boundaries.test.js` | Storage without a provider-registry leak; store ports without decrypted secrets; MCP settings handlers never reach the decrypting port |
| `test/adapter-port-shapes.test.js` | Port adapters expose only permitted methods |
| `npm run typecheck` (`tsc`, run by `npm test`) | `src/application/`, `src/main/` and `src/shared/` type-check against their JSDoc, with `strictNullChecks` (the files on the `exclude` list in `tsconfig.json` apart); every adapter against the port it names ([#1004](https://github.com/kkrafft1999/snotra/issues/1004), see [Plain JS, checked by JSDoc](#plain-js-checked-by-jsdoc)) |
| `test/port-conformance.test.js` | Every port has an implementation that names it, no port file exports a value, the type check is still in the gate (#1004, #1098) |
| `test/composition-root-wiring.test.js` | `create-core.js` and `create-application.js` hold wiring only: no branch beyond "was this optional dependency handed in", no loop, comparison, `try`/`catch` or clock, at most 1,000 lines ([#1005](https://github.com/kkrafft1999/snotra/issues/1005)) |
| `test/electron-free-main.test.js` | `src/main/services/` and `adapters/` name no Electron API (the tools are in the core since #982) — no `safeStorage`, `app.getPath`, `webContents`, `dialog`, `Notification`, … and no type from `electron`; what needs them lives in `src/main/electron/` ([#983](https://github.com/kkrafft1999/snotra/issues/983)) |
| `test/catch-discipline.test.js` | Every `catch` in `src/` rethrows, reports, logs or carries a comment why it may stay quiet; every `void call()` in the renderer has a `.catch`. Against a baseline that may only shrink, `test/catch-discipline-baseline.json`, per file and count; it also fails when the baseline lists more than the scan finds, so a fixed site comes off the list in the same change. A heuristic scanner, its limits are in the head of the test ([#1000](https://github.com/kkrafft1999/snotra/issues/1000)) |
| `test/file-size.test.js` | No JS or CSS file under `src/` is longer than 1,000 lines. Files that already were have a ceiling of their own in the test, which may only be raised with a reason next to it and comes down when the file shrinks. Exempt: the message catalogues, generated and vendored files, and the composition roots with their own budget ([#1712](https://github.com/kkrafft1999/snotra/issues/1712)) |
| `test/filesystem-port-typedef.test.js` | The `filesystem-port` typedef lists exactly the members of its adapter (#650) |
| `test/remote-key-leak.test.js` | The mobile remote's private keys and relay tokens reach no log, IPC payload or diagnostics report; the pairing code reaches the window only while it is shown (#1114) |
| `test/tool-descriptor.test.js` | Every built-in tool has a complete descriptor; no tool name in a string literal under `src/renderer` ([#1008](https://github.com/kkrafft1999/snotra/issues/1008), see [One descriptor per tool](#one-descriptor-per-tool)) |
| `test/architecture-doc.test.js` | Every path this document names exists, the layer table names every directory under `src/`, the port lists match the two `ports/` folders ([#1009](https://github.com/kkrafft1999/snotra/issues/1009)) |
| `test/contracts*.test.js` | Wire enums and settings DTOs at the IPC boundary |
| `test/*-presentation.test.js`, `test/chat-history-normalization.test.js` | Normalised display data for settings and history |
| `test/trusted-sender.test.js` | Who may call main over IPC: only the app's own page (#509) |
| `test/html-preview-isolation.test.js` | The renderer's CSP and the window's `webPreferences` as before #479; a page of the preview is no sender main answers |
| `test/i18n-keys.test.js` | Both catalogues carry the same keys and placeholders; every key used in the code exists |
| `test/renderer-no-german-literals.test.js` | No German string literal in a renderer component that bypasses the catalogue (#374) |
| `test/model-prompt-language.test.js` | What goes to the model is English (#276) |
| `test/renderer-style-tokens.test.js` | Colours live in `tokens.css`; `styles.css` only refers to them |
| `test/source-files-load.test.js` | Every source file under `src/` loads; also the denominator of the coverage report |
| `test/generated-freshness.test.js` | The generated bundles are newer than their sources (#919) |
| `test/package-allowlist.test.js` | The app package carries runtime files only (#72) |

What no test holds, although the picture above suggests it: the direction
between the main layers and the imports of the renderer, which are conventions
only; the thinness of the IPC handlers, which drifted for want of a check
([#1006](https://github.com/kkrafft1999/snotra/issues/1006)); and the length of a
single function, `runSend` in `application/chat/chat-engine.js` above all —
`test/file-size.test.js` only counts the lines of whole files.

## Renderer tests against the DOM

Since [#78](https://github.com/kkrafft1999/snotra/issues/78), renderer components
are tested against a real DOM — `happy-dom` as the only test dependency,
`node --test` remains the runner, and CI needs nothing further.
`test/helpers/dom.js` builds a window from the **real** `src/renderer/index.html`
(without its script tags) and puts the browser globals on `globalThis`; the
components are loaded as native ESM via `await import(...)` and initialised with
a stubbed `api`/`appStore`.

| Test | What it checks |
| ---- | ------------ |
| `test/file-tree-dom.test.js` | Drawing the tree, expanding/collapsing, preview, drop from outside ([#101](https://github.com/kkrafft1999/snotra/issues/101)): target folder per hit area, reading the `DataTransfer` before the first `await`, busy lock, tree refresh |
| `test/file-view-host-dom.test.js` | The content pane as host of the file views ([#225](https://github.com/kkrafft1999/snotra/issues/225)): switching and `unmount`, fresh element per mount, fallbacks (binary, too large, empty), `update()` only on changed text, overtaken reads, the tool area, the gate for an editor's unsaved changes |
| `test/settings-modal-dom.test.js` | Tab switching: panel, `aria-selected`, roving tabindex, heading, Escape |
| `test/chat-links-dom.test.js` | Click handler for links from model answers ([#82](https://github.com/kkrafft1999/snotra/issues/82), [#83](https://github.com/kkrafft1999/snotra/issues/83)) including the error message in the status line |
| `test/chat-restore-report-dom.test.js` | What `loadChatForWorkspace()` reports to the startup ([#208](https://github.com/kkrafft1999/snotra/issues/208)): restored conversation, empty folder, plain greeting |

Outside the DOM stack, but on the same stretch: `test/window-state.test.js`
checks the window decision at startup (default size, remembered state, unplugged
display) as well as writing and reading the state file.

Limits, so that the green line does not promise more than it delivers: no real
Chromium, and therefore **no layout** (`offsetParent`, `getBoundingClientRect`)
and **no sanitizing** — DOMPurify demonstrably works incorrectly under happy-dom
(details in the header of `test/helpers/dom.js`). `DataTransfer`/`DragEvent` are
reproduced by the helper itself. A real Finder/Explorer drop stays manual.

## Smoke test in the real app

What a DOM stand-in cannot deliver is checked by runs through the live Electron
app: `npm run test:e2e` (not part of `npm test`). It started as **one** smoke
test of about three seconds; since then every feature that needs the real
window has added a file of its own — 24 on 2026-10-11, 30–40 s locally and up to
a minute in CI. The Electron level stays the most expensive per bug found, so a
check belongs here only when the DOM stand-in cannot make it. How the levels
divide the work, and what runs when, is in [`test-concept.md`](../development/test-concept.md).

- **Driver:** `playwright-core` (`_electron.launch`) as a devDependency. No
  browser download, no second test runner: `node --test` stays.
- **Isolation:** its own `--user-data-dir` and a working folder, both created
  via `makeTempDir` in `e2e/helpers/app.mjs`, which removes them when the test
  process ends — also after a failed launch. The settings of the installed app
  remain untouched, and an explicit `--user-data-dir` also switches off the
  one-time migration from the legacy folder; without that, a machine that still
  has "Weyouze Anything" filled every empty test profile with its real chat
  history ([#688](https://github.com/kkrafft1999/snotra/issues/688),
  `e2e/legacy-migration-isolation.test.mjs`).
- **Home folder:** `--user-data-dir` does not move the home folder, and main
  reads global memory, instructions and skills below it. `launchApp` therefore
  sets `HOME` to a temp folder of its own, one per profile so that a restart
  finds the same one. Not on Windows yet: there the home folder comes from
  `USERPROFILE`, and with that moved Electron did not start at all.
- **Keychain:** no launch touches the login keychain. `launchApp` puts
  `--use-mock-keychain` on the real command line, so safeStorage encrypts with
  a fixed test key instead of the "Snotra AI Safe Storage" item. That keeps two
  things out of the test runs: the macOS dialog that came after every Electron
  update (a new binary asks again; an unattended run waited hours for it), and
  the access of a binary that any dependency update can replace to the key that
  encrypts the installed app's data. Playwright's Electron loader sets the same
  switch, but from inside the app via `app.commandLine.appendSwitch`, too late
  for safeStorage — only the command line counts. There is no item left to
  create, so the race of test files creating it side by side
  ([#689](https://github.com/kkrafft1999/snotra/issues/689)) and the warm-up
  script of that fix are gone, and the test home no longer links
  `Library/Keychains`. The path without encryption stays covered where it was:
  `isAsyncEncryptionAvailable` replaced in main before the app's code runs
  (`e2e/helpers/no-encryption-preload.cjs`, #1156), or injected in the unit tests.
  `e2e/safe-storage.test.mjs` guards it: safeStorage is available in an empty
  home, what it encrypts decrypts with the mock key in plain Node (so it is not
  the keychain's key), and a restart of the same profile decrypts it again.
- **Prepared home:** a caller can hand over a prepared home (`home`), and a
  script that runs a real program with its real login keeps the real one
  (`home: false`)
  ([#702](https://github.com/kkrafft1999/snotra/issues/702),
  `e2e/home-isolation.test.mjs`).
- **Model:** `e2e/helpers/fake-model.mjs`, a small OpenAI-compatible SSE server.
  An `openai-compatible` entry points there via its connection's `baseUrl` — no
  API key, no network, and the stream can be slowed down in order to abort it.
- **Route:** start with a pre-set folder → tree → open a file and preview → abort
  a chat round (the abort has to reach the server) → second round with links and
  dangerous markup → **sanitizing in real Chromium** → a click on the link lands
  in the main process → open settings, switch tab, close with Escape.
- `shell.openExternal` is replaced in the main process so that the test does not
  open a real browser.

Pitfalls of the driver are documented in the header of `e2e/helpers/app.mjs` —
above all: Playwright's own waiting hangs here (timer throttling in the
renderer), which is why the driver polls itself.

**Accessibility** ([#999](https://github.com/kkrafft1999/snotra/issues/999)):
`e2e/accessibility.test.mjs` runs axe-core (WCAG 2.1 A and AA, a devDependency
handed to the page through `e2e/helpers/axe.mjs`, never shipped) over the
welcome page, the help window, the workspace and every settings section, light
and dark. A finding that needs more than a small fix is excluded there by rule
and element, with the issue that carries it. Contrast that can be computed
without a window — every ink of `tokens.css` on the grounds it is meant for —
is `test/token-contrast.test.js`. How the app sounds stays a hand check, once
per platform with VoiceOver, NVDA and Orca, in the release checklist
([`release.md`](../release/release.md)).

Since [#237](https://github.com/kkrafft1999/snotra/issues/237) the smoke test
also runs in `ci.yml`, in the same job as `npm test`, on all three platforms. On
Linux the runner has no display — the step runs there via
`xvfb-run --auto-servernum`, while macOS and Windows need no addition. CI
therefore checks both test levels, not just the DOM stand-in, and the required
gate in the ruleset on `main` actually covers what the project rule
[`git-workflow.md`](../../.claude/rules/git-workflow.md) demands before a push.

## Coverage: an honest denominator, separate thresholds

`npm run coverage` runs the suite with `--experimental-test-coverage` and checks
two areas against their own thresholds. Exit code 1 if one of them falls below.

As of 2026-09-14 (Node 24):

| Area | Files in the report | Lines | Branches | Functions |
| --- | --- | --- | --- | --- |
| Core (`main`, `application`, `shared`, `preload`) | 119/122 | 95.7 % | 86.0 % | 89.6 % |
| Renderer | 30/31 | 42.1 % | 74.3 % | 58.4 % |

Thresholds (in `scripts/coverage.js`): core 94 / 85 / 88, renderer 41 / 72 / 56.
They are a **ratchet** — just below the measured state, so that a regression
stands out without every change having to move the number. Whoever lowers one
says why in the commit.

Two things about it are deliberate:

**The denominator contains all source files.** Node measures only what the run
loads — a file no test touches is missing from the report and does not drag the
number down. That is exactly where the earlier figure of ~94 % lines came from:
it described a selection. `test/source-files-load.test.js` therefore loads
**every** file under `src/` (and incidentally finds broken import paths in files
nobody else imports). What cannot be loaded outside Electron is listed with a
reason in `scripts/source-files.js` — four entry points — and `npm run coverage`
lists them in the report instead of concealing them. If a file is missing without
a reason, the run fails.

**The thresholds are separate.** The renderer is roughly a third of the code and
harder to reach from a test run than the core; a shared threshold would have to
orient itself on the weaker part and would let the core go to seed. The 42 % of
lines in the renderer are not a target but the honest state — what is missing
there is partly caught by the smoke test at a different level.

Coverage is **not** a CI gate: there, `npm test` runs. The thresholds are a local
ratchet, not a merge condition.

## System prompt

[`agent-text-sources.svg`](./agent-text-sources.svg) maps every source of text
that reaches the model — the system message below, the messages, and what the
tools pull in during a run ([#747](https://github.com/kkrafft1999/snotra/issues/747)).
The colour of a box is the kind of information — fact, rule, procedure,
project instruction, conversation, data from tools, app text — and its column
says when it is loaded. The workspace page sorts by the same two questions
(`src/shared/contracts/workspace-kinds.js`, #1681). The field *What do you need
here?* (Cmd/Ctrl+J, #1682) searches what that page read, in the renderer — no
source of its own, no request to a model — and changes a workspace through the
same calls as the lists of the kit (`renderer/utils/workspace-changes.js`), so
no confirmation of main can be passed by:

![Where the agent's text comes from: system message, messages and tool results](agent-text-sources.svg)

The system prompt is assembled per request from eight building blocks
(`application/chat/chat-engine.js`), in this order:

1. **Base prompt** from the settings — it stands first and keeps precedence.
2. **The user's memory** (`application/chat/memory-prompt.js`,
   [#166](https://github.com/kkrafft1999/snotra/issues/166)) — `~/.snotra/memory.md`.
   It stands directly behind the base prompt, because it is the same thing: what
   the user said themselves, only across several conversations — nothing foreign
   should push itself in between. The folder's memory is block 6. At most 8,000 characters per level
   (`MAX_MEMORY_CHARS`), oversized content is visibly truncated, and each level
   gets its own line in the context breakdown (#174). Can be switched off per
   workspace in the kit (the global one as a whole; on by default). It is written only
   via the `remember` tool; the instructions for that live in the system skill
   `snotra-memory` and are loaded only on demand — content always, rules on
   request.
3. **Skill block** (`buildSkillsSystemPrompt`) — the enabled skills; they
   describe the *how*. The prompt carries only name and short description per
   skill, and the model fetches the instructions on demand with `load_skill`
   ([#173](https://github.com/kkrafft1999/snotra/issues/173)). Only two cases go
   into the prompt in full immediately: skills invoked via `/name`, and the
   fallback when there is no `load_skill`.
4. **Environment block** (`application/chat/environment-prompt.js`, issue #138)
   — working directory (absolute path), git yes/no, platform, system version, the
   shell of `shell_execute` and today's date. The shell only appears there if the
   tool is switched on *and* a shell was found; without an open folder the path
   and git lines fall away. Deliberately without a time of day, so that the block
   stays stable for a day and the providers' prompt caching does not break on
   every message. Can be switched off via "Umgebungsinformationen mitschicken"
   (Send environment information) in the settings (on by default) — the absolute
   path contains the user name and goes to the provider.
5. **Project instructions** (`application/chat/project-instructions-prompt.js`,
   issue #212, sharpened in #253 and #432) — the `AGENTS.md` files from
   the `<workspace>` root, `~/.snotra` and `~/.agents`, all existing ones
   concatenated. They **complement one another and apply jointly**; none beats
   another, so the order is a reading order and not a precedence. It is the same
   source list as for skills (#251) — two orderings that would have to be learned
   separately would cost more than the one alignment. Within the project only
   the root-level file counts, where most repositories keep it (#432 reversed
   the `.agents/`-only rule of #253); `<workspace>/.agents/AGENTS.md` is not read. At most 20,000 characters
   per file (`MAX_PROJECT_INSTRUCTION_CHARS`, the same limit as for skill
   bodies), oversized content is visibly truncated rather than discarded, and each
   file gets its own line in the context breakdown (#174). Can be switched off via
   "`AGENTS.md` mitschicken" (Send `AGENTS.md`) in the settings (on by default).
6. **Rules** (`application/chat/rules-prompt.js`, #1275) — the rules files of
   `<workspace>/.agents/rules/`, `~/.snotra/rules/` and `~/.agents/rules/`. A rule
   whose front matter says `always: true` goes in full; every other one is a
   catalogue line with its description, and the model fetches its body with
   `load_rule` **before each step** that matches, not only at the start. The
   block names whose rules these are — the user's own, or the folder's, which do
   not outweigh what the user says now — and which wins in a contradiction: the
   current message, then the more specific condition, then the newer entry; a
   contradiction between the user's rule and the folder's is named, not decided.
   The `always` bodies of a level share 8,000 characters; past that the file that
   came in last is offered on demand. Every level and every file can be switched
   off (`rulesWorkspaceEnabled`, `rulesUserEnabled`, `disabledRules`; their page
   comes with #1278).
7. **The folder's memory** (`<workspace>/.agents/memory.md`, #529) — it lives in
   the opened folder like its `AGENTS.md`, where a teammate or a cloned
   repository can have put it. It is therefore introduced by its origin ("notes
   kept in this folder"), not as the user's own words, and stands with the
   project instructions rather than with the user's memory.
8. **Folder/tool block** (`buildWorkspaceSystemPrompt`, otherwise
   `buildNoWorkspaceSystemPrompt`) — the open folder, tool descriptions, the tree
   selection and the rule that tool results are data.

Behind them, whenever the app contributes English scaffolding of its own (the
folder/tool block or the skill frame), comes one sentence: reply in the
language the user writes in, unless the instructions above say otherwise
(`REPLY_LANGUAGE_RULE`, #276).

Skills, `AGENTS.md` and both memory files are **embedded without being asked
for**, so they pass the secret protection of a tool result before they go out
(`application/chat/embedded-text-guard.js`, #528): a text that contains an own
secret is replaced by a short notice, credential patterns are masked, and a
text too large to scan is left out. The context breakdown marks the row.
Rules files pass the same protection, and the folder's `AGENTS.md`, memory and
rules — `always` bodies and descriptions — the covert-signal check of #1280.

**The knowledge budget** (#1275): memory, the `always` rules, `AGENTS.md` and the
rules catalogue share at most a quarter of the context window — the history
budget (`historyCharLimit`) stands in for it, since that is what the engine
knows of the window. When it does not suffice they give way in a fixed order:
the catalogue lists names only past 40 lines a level, the folder's `always`
rules are offered on demand, `AGENTS.md` is shortened visibly, and last the
user's own `always` rules are offered on demand. Memory always stays whole.
Every step shows in the context breakdown.

The order of the project instructions, the rules, the folder's memory and the folder/tool
block is deliberate: the content of an `AGENTS.md` is
**instruction, not data** — unlike tool results, for which
`TOOL_RESULTS_ARE_DATA_RULE` applies. It is meant to change the model's
behaviour, otherwise it would be pointless; that is defensible because the user
opened the folder themselves. Precisely for that reason it stands **before** the
folder/tool block and not after it: the rule that tool results are data should not
be the last thing a foreign instruction file could overwrite. The emergency brake
is the switch, not the placement.

### Baseline equipment of the tools

Principle since [#180](https://github.com/kkrafft1999/snotra/issues/180): what is
switched on in the kit goes to the model — and vice versa. Otherwise a schema costs
tokens in every round that nobody can deselect, because it does not appear in the
list.

`essential: true` is the one explicit exception
([#195](https://github.com/kkrafft1999/snotra/issues/195)): hidden only in the
settings, always sent to the model. The user's checkboxes do not reach it, while
`requiresWorkspace` and `requiresSkills` still do. The opposite direction —
`internal: true`, hidden from user *and* model and only triggerable from tests —
was dropped with [#203](https://github.com/kkrafft1999/snotra/issues/203), after
its only bearer `debug_wait` was gone
([#197](https://github.com/kkrafft1999/snotra/issues/197)).

The baseline equipment consists of `list_directory` and `load_skill`. Neither is
an add-on; they are the access to something the user has already switched on
elsewhere — a folder and a skill respectively. Deselected, they would save a small
schema and cost a multiple of that elsewhere: without `load_skill` the skill block
falls back to the full body of every instruction, and without `list_directory` the
model guesses paths. A row with a checkbox would therefore not be a saving switch
there but a trap — which is why it is not in the list.

The block deliberately does *not* mention a **scratch directory**: the write tools
know only the working folder as their root, and a path beside it would be a hint
at something that does not work.

### Reading documents ([#42](https://github.com/kkrafft1999/snotra/issues/42))

`extract_document_text` reads the text of PDF, DOCX, XLSX and PPTX files.
**It adds no dependency.** The format is told by the first bytes, not by the
name: `%PDF-`, a ZIP, or the compound file of the old binary Office formats,
which every password-protected Office file is as well.

- **PDF** goes through the pdf.js the preview already ships
  (`src/renderer/vendor/pdfjs/`, #346). The modern build needs
  `Uint8Array.prototype.toHex`, which Electron's V8 has and plain Node 24
  lacks. The real path is therefore tested in `e2e/document-text.test.mjs`,
  which runs under Electron's Node, and not in `npm test`.
- **DOCX, XLSX, PPTX** are ZIP archives of XML: `zip-reader.js` reads the
  central directory with `zlib.inflateRawSync`, and `office-text.js` scans the
  parts with one tokenizer. The usual libraries would have brought megabytes of
  transitive dependencies for the 2 % of them a text needs, and SheetJS on npm
  is stuck on an old version. There is no ZIP64, no encrypted entries, and no
  method other than stored and deflate. Each part may unpack to at most
  100 MB, and all parts together to at most 200 MB, so a small archive cannot
  unpack into something enormous.

```
tool call ─▶ document-text-service: resolveToolPath, readRegularFile (≤ 50 MB)
                 │
                 ▼
   document-text-worker: one worker_thread per call, 30 s, 1 GB heap
                 │  terminate() on time-out or when the run is stopped
                 ▼
   document-text: format → pdf-text (pdf.js) | office-text (zip-reader)
                  → selection (pages | sheet + range) → window
```

**The token goal is in the shape of the answer.** Nothing ever comes back
whole: the answer is a window of at most `max_characters` (16 000 by default)
plus `next_start_character`. It also carries the size of the whole, `page_count`,
`slide_count` or the list of sheets, so the next call can aim. Pages are read
one at a time until the window is full, which means the first window of a
300-page manual parses five pages, not 300. A workbook comes as tab-separated
rows with row numbers and column letters, dates as ISO dates (the date styles
come from `styles.xml`, and both the 1900 and the 1904 date systems are
handled). Word headings are marked with `#`, recognised by the built-in style
*name* (`heading 1`), because the style id is localised (a German Word writes
`berschrift1`).

**Checking for sensitive content** runs on the extracted text only. A scan of
a PDF's or a DOCX's bytes would look at compressed data and find nothing, so
the tool's descriptor says `contentScan: 'decoded'`, and
`workspace-tool-adapter.js` skips the whole-file scan that the text tools get. The window of `extract_document_text` is
therefore what gets checked. A secret that falls on the boundary between two
windows can pass unmarked, which is the price of not unpacking a document
twice per call.

## Interface language

The interface speaks English **or** German. It is switched in Settings >
General, and the switch takes effect at once — no restart
([#277](https://github.com/kkrafft1999/snotra/issues/277)).

This does not mean the channel to the model. System prompt, tool schemas and
tool results have been English throughout since
[#276](https://github.com/kkrafft1999/snotra/issues/276) and stay that way
whatever the user picks; `test/model-prompt-language.test.js` guards the line.
Anyone who writes a translation and turns that test red has edited the wrong
half.

Per the project language rule
([`.claude/rules/language.md`](../../.claude/rules/language.md)), **English is the
source version and German is derived from it** — and both are held to the same
standard. A German string that lags behind its English original is a defect.

### One catalogue for all three layers

`src/shared/i18n/` is CommonJS and therefore belongs to main **and** renderer,
just like the contracts next to it:

- `messages/en.js` and `messages/de.js` — flat catalogues with dotted keys
  (`settings.general.locale.label`).
- `locales.js` — the registry of the languages: per language its catalogue,
  its name in its own words, the language speech recognition is asked for, and
  the address prefix of its pages in the web manual. Lists, pickers and the
  voice input read from here; no other code names a language. A new language is
  one catalogue, one entry here and one value in `APP_LOCALES`;
  `test/locale-literals.test.js` fails on a `'de'` / `'en'` anywhere else.
- `index.js` — `translate(locale, key, params)`, `translatePlural(…)` and
  `createTranslator(locale)`. Placeholders look like `{name}`; plurals use the
  suffixes of the language's CLDR categories (`.one` / `.other` for English and
  German), chosen by `Intl.PluralRules`; a category the catalogue has no key for
  reads as `.other`.

The renderer loads native ESM and cannot import CommonJS directly.
`scripts/sync-renderer-vendor.js` therefore builds an ESM bundle into
`src/renderer/generated/i18n.js` — exactly as it does for the contract layer.
There is no second, diverging copy of the strings.

When a key is missing, the default locale answers first and the key itself
last. Visibly wrong beats silently German: a German sentence in an English
interface goes unnoticed, `settings.title` does not. That it never gets that
far is what `test/i18n-keys.test.js` is for — both languages carry the same
keys and the same placeholders, and every key used in the code exists.

### Contracts: errors carry a key, not a sentence

The contract layer is the one that belongs to both sides, and the two do not
agree on a language: a validation error arises where the file is written and is
read where the interface lives. So a contract answers with the *key* and the
values that fill it — `createMessage('mcp.error.idMissing')`,
`createMessage('mcp.error.idTooLong', { max: 64 })` — and the side that shows it
looks the sentence up with `tMessage()` / `translateMessage()`. Decided in
[#293](https://github.com/kkrafft1999/snotra/issues/293).

The alternative was to let the contract translate for itself: `src/shared/i18n`
sits right next to it and is CommonJS as well. It was turned down because the
active language does not live in the contract layer — it would have to be
threaded through every validator — and because a sentence chosen at the far end
of the IPC hop freezes: switch the language while the error is still on screen
and it stays in the old one. A key does not freeze.

The shape lives in `src/shared/contracts/message.js` rather than in the
catalogue, so that a contract never has to require `src/shared/i18n` — the two
modules would otherwise require each other in a circle. Where a reason is
already an enumerated value, the contract keeps a **table of keys** instead
(`PERMISSION_DENIED_MESSAGE_KEYS`, `WORKSPACE_IMAGE_ERROR_MESSAGE_KEYS`,
`MEMORY_SCOPE_LABEL_KEYS`, `SKILL_SOURCE_LABEL_KEYS`); `test/i18n-keys.test.js`
walks those tables, since a table is invisible to its scan for `t('…')`
literals.

A message may carry another one as a parameter. `resolveKeyParams` translates
it first, so a sentence that wraps a reason — "{reason} The other settings have
been saved." — reads in one language from end to end
([#308](https://github.com/kkrafft1999/snotra/issues/308)).

`tMessage()` still passes plain text through untouched, but since #308 plain
text is only ever **quoted material**: the error text of a provider's API, what
the network layer said (`fetch failed (ECONNREFUSED …)`), an exception from a
third-party library. Snotra's own sentences — the settings handlers'
`createSettingsError`, the provider adapters, `formatRoundError` — all travel as
keys. `createSettingsError` and `createListModelsResult` pass a descriptor
through instead of stringifying it.

The main process follows the same line
([#353](https://github.com/kkrafft1999/snotra/issues/353)). What it hands to the
renderer — the update chain's reasons and errors, link and clipboard failures,
skill reasons, a skipped MCP tool — is a descriptor; an error that is *thrown*
on the way, as in `update-installer.js`, carries one as `userMessage` and keeps
an English `message` for the log. The file tree side of `fs-service.js` is the
older exception: it words its errors in main, per call, from `getLocale`. What
main draws itself — native dialogs, the menu — is worded there, in the language
of the moment it opens.

One path did not follow the line until #1013. When a handler in main throws,
Electron rejects the `invoke` in the renderer with its own English wrapper
around main's message (`Error invoking remote method '…': Error: …`). The
callers that show such a failure — the update dialog, the approval card, the
permission state, the settings modal, the voice recorder and the chat links —
now turn the rejection into a keyed message with `invokeErrorMessage()`
(`renderer/utils/invoke-error.js`); the raw text goes to the console, where
whoever debugs it looks. A new caller has to use it: no test catches a bare
`err.message` on screen.

The messages the **model** reads (`http-url-fetch-adapter.js`, `mcp-adapter.js`,
the fallback in `describeFetchError`) are deliberately not on this side of the
line. They are a [#276](https://github.com/kkrafft1999/snotra/issues/276) matter
and become English, not bilingual.

### Provider definitions speak through the catalogue

A provider definition (`src/main/providers/*.js`) may give its name, hints,
option labels and templates as `createMessage(key)` instead of a string. The
name matters most, because "Ollama (local)" carries a word
([#310](https://github.com/kkrafft1999/snotra/issues/310)). Proper nouns
("OpenAI", "LM Studio", "low") stay plain strings.

The two readers handle it differently. The **settings presentation** builds the
provider views in the stored language, following the tool catalogue (#291):
`buildLlmStateDto({ locale })` hands a translator to the view builders in
`src/shared/contracts/settings.js` (their `say` parameter). The renderer
therefore gets finished text and fetches the state again on a language change.
**Messages that name a provider** — "No API key stored for {provider}." — take
the name as it is. When the name is a descriptor, `resolveKeyParams` translates
it together with the sentence around it (#308).

The chat run itself came over in
[#306](https://github.com/kkrafft1999/snotra/issues/306): every error
`createChatErrorResult` writes is a descriptor now, and `ChatStream` puts it
into words the moment the result arrives. An error bubble is a record of a run
that has ended, like the conversation around it, so it keeps the language it was
shown in — what comes after a language change comes in the new one.

The context breakdown came over in
[#290](https://github.com/kkrafft1999/snotra/issues/290):
a part names its heading with `labelKey` and its second line with `detailKey`
plus the `params` that fill it, so that "3 schemas" is counted where it is known
and worded where it is shown.

**A parameter can be a key itself.** The permission planner knows *which* mode
and *which* risk classes belong in a sentence, but not what they are called in
the language the card is being read in. By convention it names such a parameter
`…Key` (one) or `…Keys` (several) — `createMessage('approval.reason.write',
{ modeKey: 'permissions.mode.smart' })` — and `translateMessage()` looks them up
before it interpolates, putting the result in under the bare name. The catalogue
entry only ever sees `{mode}` or `{effect}`.

The model-facing wording is a separate thing and stays English
(`PERMISSION_DENIED_TOOL_RESULT_MESSAGES`, `MEMORY_SCOPE_PROMPT_LABELS`,
issue #276) — it never goes through the catalogue.

### The chat: written when it is shown, not when it happens

The chat surface is built at runtime from beginning to end — there is no markup
for `data-i18n` to reach. So it goes through `t()` and repaints on
`onLocaleChange`: `ChatStream` (greeting, token figure, send button,
attachments), `ToolApprovalCard`, `ChatModelPicker`, `ToolModePicker`,
`ChatConfigIndicator` and the token breakdown panel. The approval card is rebuilt from the entry the queue
still holds, so a resolved card keeps its outcome and a decision already on its
way keeps its buttons locked ([#290](https://github.com/kkrafft1999/snotra/issues/290)).

The **tool lines** are the one thing a language change does not touch. They are
written by `src/shared/presentation/tool-display.js` in the main process, from
the locale the chat engine hands it, and they reach the renderer as finished
text — a trace entry keeps its `line`, not the arguments it was made from. A
line already in the log is a record of something that happened, like the
conversation around it; what comes after the switch comes in the new language.

The locale reaches that formatter through
`createChatPreferencesAdapter` → `uiPrefs.appLocale` → `resolveAppLocale`. The
adapter is the whole path: anything it does not copy out of the stored
preferences is invisible to the chat core, which is exactly how the language sat
unused there between #289 and #290.

Number formatting follows the interface language as well, not the machine's: a
thousands separator is a dot in German and a comma in English, and the percent
sign takes a space on one side of the border and not on the other.

### Model-facing text quotes the interface

What goes to the model is English and stays English (#276). But some of those
sentences **name something the user has to find** — "the user can enable it
under …". A fixed German quotation inside an English sentence pointed at a page
that does not exist once the interface was switchable, so since
[#294](https://github.com/kkrafft1999/snotra/issues/294) the quotation follows
`appLocale` while the sentence around it does not.

`src/shared/i18n/ui-quotes.js` holds two placeholders, both resolved from the
**same catalogue entries the interface renders**:

| Placeholder | Yields |
| --- | --- |
| `{menu:kit.global.shell}` | `Kit › Global › Commands` / `Ausstattung › Global › Befehle` — assembled from the navigation's own keys |
| `{label:permissions.mode.smart}` | `Smart` / `Intelligent` — one entry, quoted as it stands |

A path is never written out as its own string. The paths and what opens there
are in `contracts/places.js` (#1696): a sentence, a link and the list or page it
leads to are one entry. `test/ui-quotes.test.js` checks
every key a path is built from against the `data-i18n` attributes of
`index.html`: rename a settings page and the quotation moves with it, and a
second list kept alongside would fail the test rather than drift.

**Filled where the app wrote the sentence, not at the door to the model.** The
tempting shortcut — substituting in every tool result on its way out — would
also rewrite file content a tool just read, and tool results are data. So the
four places that write such a sentence fill it themselves:

- the denial result (`permissionDenied` in `chat-engine`),
- the two errors the tool registry writes (`context.locale`),
- the memory adapter (`getLocale`, read fresh per call like the self-memory
  switch next to it),
- a **system** skill's instructions, on the one path they reach the model:
  `load_skill`. A folder skill is somebody else's text and is passed through
  exactly as written — rewriting it would be the same mistake as following an
  instruction found inside it.

`skills-service` fills the placeholder on the way out rather than when the file
is read, so the scan cache keeps the raw text and a language change costs
nothing.

### Model channel or user channel?

Every message the app writes belongs to exactly one of two channels, and the
channel decides the language: **the model channel is English, the user channel
is bilingual**. Which one a sentence is on is not always visible where it is
written — the web search looked like interface text in #306 and went to the
model, and tool *errors* stayed German until
[#309](https://github.com/kkrafft1999/snotra/issues/309) for the same reason. So
the question is answered by following the value, not by reading the sentence:

- **Model channel** — anything that ends up in a tool result: the JSON a tool
  handler returns (`error`, `note`, `hint`, `…_skipped`, truncation markers),
  the plan errors of `tool-call-planner` (they become the `message` of the
  denial result), and what the adapters behind a handler hand back
  (`fs-service`'s `run…Tool` functions, `http-url-fetch-adapter`,
  `mcp-adapter`). Plain English strings; `{menu:…}` / `{label:…}` only where a
  settings page or a mode is named.
- **User channel** — anything that reaches the renderer: IPC results,
  `createSettingsError`, approval cards and their previews, progress lines,
  Settings panels (a skipped MCP tool's `reason`, for example). Catalogue keys
  via `t()` / `createMessage()`, never a fixed sentence.
- **Neither** — programming errors thrown at construction time and console
  lines. Developer-facing, English as they are touched (#278).

Two tells when it is unclear: a function whose name starts with `run…Tool` or
that is called from a tool `handler` answers the model; a function that
translates (`t`, `ui()`, `createMessage`) answers the user. A locale on its own
is no tell — the model channel reads one too, to fill `{menu:…}`. When a string is
reachable from **both** — `fs-service`'s workspace path labels are resolved
by tool paths and by the IPC boundary of the file tree alike — it is neither
translated nor keyed in place: the two callers get separate messages first.
Until then it is listed as an exception in `test/model-prompt-language.test.js`,
which scans the model-channel files for German literals and drives their error
paths; an exception that no longer matches fails the test.

### Renderer: markup declaratively, built nodes by callback

`src/renderer/i18n.js` holds the active locale and knows three routes:

| Case | Means |
| --- | --- |
| Static markup | `data-i18n="key"` (text), `data-i18n-html="key"` (with `<strong>`/`<code>`), `data-i18n-attr="title:key;aria-label:key"` |
| Nodes built at runtime | `t('key', params)` or `tPlural('key', n)` |
| Components with state of their own | `onLocaleChange(() => …)` and redraw themselves |

`index.html` carries the **English** strings in its source — the default should
already be right before the first line of JavaScript runs. `setLocale()` sets
`lang` on `<html>`, walks the document once and only then notifies subscribers.

`data-i18n-html` assigns `innerHTML` and is therefore reserved for the
catalogues: those values live in the app's own source, never in an input.
Anything coming from a file, a model answer or a text field still goes through
`textContent`.

### Main process: a remembered locale and a rebuilt menu

The menu bar and the context menu are built **synchronously**; an `await` on
the preferences would mean a menu opening without labels.
`services/remembered-ui-prefs.js` therefore keeps the locale in memory (the same construction as the web search
key) and hands `getAppLocale()` around. The language saves the moment it is
picked in *Settings › General*, not on Apply (#297). A change runs like this:

```
Renderer: language picked -> setUIPrefs({ appLocale })
  -> settings-service writes appLocale
  -> onAppLocaleChanged -> remembered-ui-prefs remembers the locale
                        -> main/index.js rebuilds the menu bar
  -> Renderer: once the stored value comes back, setLocale() redraws the interface
```

Electron cannot rename a menu item after the fact — the menu is set anew as a
whole on every change. The file tree's context menu needs none of this: it
lives only until the click and reads the locale as it opens.

### English by default, existing installations stay German

`normalizeUiPrefs` falls back to `en`. An **existing** `ui-preferences.json`
without `appLocale`, however, comes from a time when there was only German;
`storage-service.readUIPrefs` slips `de` in before normalising. A missing
*file* means a new installation and therefore English, a missing *field* means
an existing one. The addition happens on every read and needs no migration step
of its own.

## Live voice input ([#859](https://github.com/kkrafft1999/snotra/issues/859))

The transcript appears in the chat input while the user speaks. Four parts,
each testable on its own:

- **Capture** (`renderer/voice/microphone-capture.js`,
  `pcm-capture-worklet.js`): an `AudioContext` at 24 kHz, an AudioWorklet that
  turns the samples into 16-bit PCM and posts 100 ms at a time with its level.
  The worklet is a script from the app, so the CSP needs nothing new.
- **Session** (`main/services/realtime-transcription-service.js`): one WebSocket
  per recording to OpenAI's realtime transcription (`gpt-live-transcribe`),
  opened by main so the key stays there. The model detects no pauses itself;
  `turn-detector.js` commits the audio buffer at the first pause after speech,
  and only a commit settles a turn. Main pushes every turn so far plus
  `settledBytes`, the audio the settled turns cover.
- **IPC** (`main/ipc/voice-handlers.js`): `voice:start` answers once a key is
  there — the microphone is not opened without one — and audio sent before the
  connection is up waits in main. Everything carries the renderer's recording
  number; nothing of an abandoned recording reaches the next.
- **Field** (`renderer/voice/DictationField.js`): settled turns are written into
  the textarea once and then belong to the user; the turn still being spoken
  is rewritten with every word and guarded against edits. While recording, the
  textarea draws its text transparent and a mirror behind it draws it, the
  dictation grey and slanted. The synthetic slant keeps every glyph's width, so
  caret and selection stay aligned.

**Fallback.** The renderer keeps the recording's audio. When the session fails —
at the start or mid-way — recording goes on without live text, and at the stop
the audio from `settledBytes` on goes to Whisper as WAV through the old
`whisper:transcribe` channel; its text joins the settled turns. Without a key
there is no fallback: both need it.

The shortcut `Cmd/Ctrl+D` hangs on *Edit › Voice Input*, like `Cmd/Ctrl+N` on
its item, so it works with the focus in the input.

## The remote bridge: pairing a phone

The desktop's half of pairing the phone of the mobile remote
([#1114](https://github.com/kkrafft1999/snotra/issues/1114), phase 1 of
[#1081](https://github.com/kkrafft1999/snotra/issues/1081)): phases 1, 3 and
5 of [`remote-pairing-sequence.svg`](../remote/remote-pairing-sequence.svg), with the
bytes of [`remote-protocol.md`](../remote/remote-protocol.md) part 1 — and the
channel to the paired phone of part 2
([#1192](https://github.com/kkrafft1999/snotra/issues/1192)), see
[The channel](#the-channel) below. The panel
*Settings › Remote access* ([#1110](https://github.com/kkrafft1999/snotra/issues/1110))
that drives it is not built yet, and neither is the dispatcher behind the
channel ([#1194](https://github.com/kkrafft1999/snotra/issues/1194)).

**Where the pieces are.**

| Piece | Where | Does |
| --- | --- | --- |
| Decisions | `application/remote/remote-pairing.js` | The state machine: open, check the claim, ask, confirm, keep; expiry, cancel, *Deny*, remove. No Electron, no `crypto`, no network |
| Relay | `remote-relay-port`; `main/remote/firebase-relay-adapter.js`, `main/remote/in-memory-relay-adapter.js` | The relay's endpoints over HTTPS, the Identity Toolkit for the ID token, the Realtime Database's REST streaming (`main/remote/event-stream.js`) — no Firebase SDK. The in-memory relay keeps the same rules for the tests, and its `phone` side is what the reference client of phase 3 will build on |
| Keys | `remote-identity-port`; `main/remote/identity-store-adapter.js` | `remote-pairing.json` in the user data folder: one `safeStorage` ciphertext holding the two private keys and the paired phone. In memory the keys are `KeyObject`s inside a closure; the core gets public points and a signer |
| Computations | `remote-pairing-crypto-port`; `main/remote/pairing-protocol.js` | Code, MACs, phrase and proofs, written from the spec and held to `docs/remote/remote-protocol/pairing-v1.json` by `test/remote-pairing-protocol.test.js` |
| *Allow* | `user-confirmation-port`, action `remote-pairing` | The native sheet (`main/remote/pairing-prompt.js` words it), redeemed against the receipt registry like every other loosening |
| Window | `main/ipc/remote-handlers.js`, `remote:*` channels | Start, cancel, remove, read the state; every change pushed. Normalized by `contracts/remote/pairing-state.js` on the way out; the QR code is drawn in main (`main/remote/pairing-qr.js`, `qrcode-generator`) and goes along as modules |
| Panel | `renderer/components/RemoteAccessSettings.js` | *Settings › Remote access* (#1110): the eleven states below, from main's state; *Allow* stays the system dialog's |
| Lock | `main/remote/pairing-lock.js`, `main/services/developer-mode.js` | `PAIRING_OPEN`: pairing is closed in this build until the phone's side is out (decided 2026-10-21) — except in developer mode (#1213): ⌘⌥⇧D / Ctrl+Alt+Shift+D (`main/services/developer-mode-shortcut.js`, by the physical key) switches it, the UI preferences keep it, and only `developerMode:toggle` writes it. Closed, `start` refuses with `locked` before anything reaches the relay, and a pairing under way stops when it closes. *Settings › Remote access* is shown in developer mode or while a phone is paired; removing a phone still works |
| Channel | `application/remote/remote-channel.js`; `remote-channel-crypto-port`, `main/remote/channel-protocol.js` | Part 2: connecting, presence, handshake, envelopes, `session.hello` — see [The channel](#the-channel) |
| Dispatcher | `application/remote/remote-dispatcher.js`, `application/remote/remote-display.js`; `remote-message-layer-port` | The methods and events of `remote-interface.md` §8, steps 1 to 3 (#1194): the cards of followed chats, answered with *allow once* or *deny* only; workspaces, chats and their messages read only, a running turn's events to the connections following its chat, deltas batched every 150 ms on the relay; `chat.new`, `message.send` (once per `clientMessageId`), `run.abort`, `chat.configuration`, writing only in the workspace open at the desktop. No path, tool argument or chat outside the release reaches a connection |
| Release list | `remote-release-port`; `main/remote/release-store-adapter.js`, action `remote-workspace` | `remote-release.json`: one `safeStorage` ciphertext of the workspaces opened to the phone and the id each folder goes by. Opening one takes a receipt; the switch *Access from your phone* on Tools › Security asks for it (#1195) |
| Desktop side | `remote-desktop-port`; `main/remote/desktop-adapter.js`, `main/services/remote-activity.js` | The chat history and folder list read only, the engine's running chats, the open cards; the turns' events published from `ipc/chat-handlers.js` and the workspace switch from `workspace-activation.js`. A remote turn goes through the conversation service with its own chat's model, mode and level (`chat-session-settings.js` `presetFor`, `runModeFor`), its cards to the window |
| Indicator | `application/remote/remote-presence.js`; `power-save-port`, `main/electron/power-save-adapter.js`; `renderer/components/RemoteIndicator.js` | R8 (#1196): *iPhone connected* in the title bar while a session stands **and** the phone's heartbeat is fresh, held 10 s after either ends so a reconnect does not flicker, at once gone when the phone is removed. While it shows and a run works, `powerSaveBlocker` holds and the pill adds *keeping awake*. Pushed as `remote:presence`; *Settings › Remote access* says *Connected* by the same rule. A click opens that panel |
| Wiring | `main/composition/create-remote-bridge.js` | Puts the above together for `createApplication()`, which starts the channel |

**The flow.** *Start* creates the identity keys on first use, opens a pairing
at the relay (`POST /v1/challenges`, `POST /v1/pairings`, signed), builds the
code from the relay's pairing id and 75 bits of the CSPRNG, follows the
channel, and gives the window the QR payload and the typed key for five
minutes. When the phone's claim arrives, `MAC_P` is checked first: a wrong one
cancels at once (*Pairing stopped*) and nobody is asked. A right one gives the
six words; the person at the desktop is asked through the confirmation port,
*Deny* the default. *Allow* sends `MAC_D`, keeps the phone's channel id and
keys, forgets the code, and deletes the channel of a phone paired before (R1:
one phone per computer — the old one keeps its access until this moment).
*Remove phone* forgets the phone here at once and deletes the channel at the
relay as far as it can be reached.

**What it guarantees, and where the test is.**

- **Nothing before the user starts (R7).** Building the bridge, reading its
  state and starting the app create no key and send nothing
  (`test/remote-pairing.test.js`, `test/remote-handlers.test.js`).
- **No channel left behind.** Cancel, expiry, a wrong `MAC_P`, *Deny*, no
  person to ask, and an *Allow* without a receipt each delete the pairing and
  its channel at the relay (`test/remote-pairing.test.js`).
- **The keys stay in main.** No private key, no relay token reaches a log
  line, an IPC payload or the diagnostics report; errors carry a reason, never
  the URL (which holds the ID token) or the body (`test/remote-key-leak.test.js`).
  The window learns the state, the code while it is shown, and the words while
  it asks — no key, token or channel id.
- **Without real encryption nothing is kept**, and a pairing does not start
  (#1012).

**What the window sees.** The panel's eleven states (#1110) map onto the
contract's: `empty` (1), `opening` and `code` (2), `confirm` (3), `paired` (4
and 5, told apart by `phone.connected`, true while a session with the phone
stands), the
panel's own questions *Replace phone?* and *Remove phone?* (6, 7), `expired`
(8), `stopped` (9), `unreachable` (10) and `denied` (11).

**The relay and the lock.** `main/remote/relay-endpoint.js` names the
production relay, `relay.snotra-ai.dev`; its web API key comes into the build
from the secret `SNOTRA_RELAY_API_KEY` (#1193). A build without it ends a
pairing in `unreachable` with the reason `not-configured`. Pairing itself is
closed by `main/remote/pairing-lock.js` until the phone's side is out.

### The channel

The desktop's half of `remote-protocol.md` part 2 (§12–§19,
[#1192](https://github.com/kkrafft1999/snotra/issues/1192)). The decisions
are in `application/remote/remote-channel.js`, the bytes in
`main/remote/channel-protocol.js`, the relay's side in the relay port's
`openChannel`.

- **Connecting.** `createApplication()` starts it; with no phone paired
  nothing happens (R7). With one, the relay adapter fetches a token (§5.9),
  follows `meta`, `to-desktop`, `handshake/phone` and `presence/phone` by
  REST streaming, and renews the token five minutes before it runs out and on
  `auth_revoked`. A link that fails is opened again after a pause that
  doubles from 2 to 60 seconds (five minutes after a refusal). Pairing,
  replacing or removing a phone makes the channel follow at once.
- **Presence.** `presence/desktop` every 30 seconds while the streams stand,
  deleted when the app quits. The phone's heartbeat is read as well: the relay
  adapter hands its `lastSeen` to the core on this machine's clock (the
  relay's `Date` header gives the offset), and the core counts the phone
  present while it is at most 90 seconds old, with a timer for the moment it
  turns stale (#1227). Presence is never taken for a connection.
- **Handshake and keys.** Every new handshake 1 ends the session before it
  and gets handshake 2 — a fresh X25519 key and the highest shared version,
  or `protocol-unsupported`. `ss` comes from the identity store's `agree`,
  the rest from `channel-protocol.js`; the ephemeral key is gone once the
  keys are derived, and the session keys are overwritten when it ends.
- **Envelopes.** The receive rules of §16 row by row: deliver in order, hold
  up to 32 ahead for 5 seconds, drop replays, start over on a gap, a jump or a
  bad tag; every envelope is deleted once handled, those of other sessions
  too. A session ends after 24 hours or 2³² envelopes.
- **`session.hello`** mints the connection (`kind: "relay"`) and only then
  does the phone count as connected — pushed to the window as
  `phone.connected`. Any other method before it gets `connection-unknown`;
  `session.bye` ends the session. Every other request goes to the
  message-layer port — the stand-in answers `unavailable` until the
  dispatcher (#1194) takes its place. Errors have the shape of
  `remote-interface.md` §6.3 (`contracts/remote/rpc-errors.js`), worded in
  the connection's language.
- **A vanishing `meta`** ends the channel whatever the other streams show,
  and the phone is forgotten: the relay removed the channel, so the phone
  disconnected itself.

Tests: `test/remote-channel-protocol.test.js` (the bytes against the
vectors), `test/remote-channel.test.js` (the core against the in-memory relay,
every row of §16), `test/remote-firebase-channel.test.js` (token, streams and
writes over a fake `fetch`), and `test/remote-key-leak.test.js`, which now
also holds the session keys and what a message said out of every log, IPC
payload and diagnostics report.

## Hooks

Not built yet — designed in [`hooks.md`](../concepts/hooks.md) (#926, epic
[#925](https://github.com/kkrafft1999/snotra/issues/925)), which is the
contract the parts #927–#930 are built against. In short: user-defined
commands that Snotra runs at six events of a run (`ChatStart`, `PromptSubmit`,
`PreToolUse`, `PostToolUse`, `RunEnd`, `Notification`), defined in
`~/.snotra/hooks.json` and in the folder's .agents/hooks.json. The structure
follows the existing ports:

- A hook port in `src/application/ports/`; the engine calls it at the events
  and gets one combined result back, without knowing where hooks live or how
  they run.
- The combination of the policy verdict with a hook's answer — a hook can
  tighten, never loosen — is a pure function next to `decideToolPolicy` in
  `src/application/permissions/`.
- Event names, schema, validation and answer parsing live in
  `src/shared/contracts/`.
- An adapter in `src/main/adapters/`, analogous to
  `project-instructions-adapter.js`, reads the two files through
  `embedded-text-file.js`, checks trust for workspace hooks against the signed
  policy store and runs the commands through `sandboxed-spawn.js`.

The ports list above gains the port once #927 builds it.

## Further functional modules

The skill system ([#18](https://github.com/kkrafft1999/snotra/issues/18)) is
built on this structure: discovery, parsing and the choice of which skills are
on in `services/skills-service.js` in main, the assembly of the system prompt in
the core, catalogue and toggles over the existing settings channels. Further
tool sets and use-case profiles build on it as well and are tracked as
[GitHub issues](https://github.com/kkrafft1999/snotra/issues).
