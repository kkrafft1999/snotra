# Security policy

Snotra Agent runs on your machine, reads and writes files in the folder you
open, and executes tools on your behalf. A hole in any of that is worth
reporting, and reports are welcome — including from people who are not
otherwise involved in the project.

## Supported versions

Snotra Agent is a hobby project with frequent releases, so fixes go into the
next release rather than into old ones.

| Version | Supported |
| --- | --- |
| [Latest release](https://github.com/kkrafft1999/snotra/releases/latest) | ✅ Fixes go here |
| Anything older | ❌ Please update first |

Snotra updates itself on macOS, on Windows and from the Linux AppImage or
tarball; a `.deb` install is updated by hand. Before reporting, check that the
problem still exists in the latest release.

## Reporting a vulnerability

**Please do not open a public issue, pull request or discussion for a
vulnerability.**

Report it privately instead:

1. Go to
   [**Report a vulnerability**](https://github.com/kkrafft1999/snotra/security/advisories/new)
   in this repository's *Security* tab. The report is visible only to you and
   the maintainer.
2. If GitHub is not an option for you, write by email to the address shown on
   [the maintainer's GitHub profile](https://github.com/kkrafft1999), with
   `Snotra security` in the subject.

A report is most useful when it contains:

- **What an attacker gains** — read a file outside the workspace, run a command
  without the approval card, exfiltrate an API key, execute code on update.
- **Steps to reproduce**, ideally with the smallest input that still works: the
  prompt, the file, the skill, the MCP server, the chat transcript.
- **Version and platform** (the version sits at the bottom of *Settings ›
  General*, plus macOS / Windows / Linux).
- **What you already tried** and what did not work, so the fix is not aimed at
  the wrong layer.

Proof-of-concept code is welcome. Please keep it to your own machine and your
own accounts.

## What happens next

- **Acknowledgement within 7 days.** This is a one-person project, so an
  immediate answer is not always possible — but a report never goes unanswered.
- **An assessment within 14 days**: whether it is a vulnerability, how severe,
  and what the fix looks like.
- **A fix in the next release**, as a rule. If a fix takes longer, you hear why
  and when.
- **Coordinated disclosure.** The advisory is published once the fix is out,
  through GitHub Security Advisories, with a CVE where that is warranted. You
  are credited by name or handle if you want to be, and not if you don't.
- **No bug bounty.** There is no money in this project to pay one with.

## Scope

**In scope** — everything shipped from this repository:

- The desktop app: main process, renderer, IPC, the tool layer and the approval
  flow, the sandbox, stored credentials.
- The update mechanism and the release artifacts built by
  [`.github/workflows/release.yml`](.github/workflows/release.yml), including
  their signatures.
- The build and CI configuration in this repository, where it can be used to
  reach a release.

**Out of scope:**

- **The website** (snotra-ai.dev, docs.snotra-ai.dev) — it lives in a different
  repository. Report it privately the same way, marked as "website", and it is
  passed on from here.
- **Model providers and MCP servers you connect yourself.** An API key leaking
  from Snotra is in scope; what OpenAI, Anthropic, Google, Ollama or a
  third-party MCP server does with data you send it is not.
- **Attacks that assume the attacker already runs code as you on your machine.**
  Snotra cannot defend against that, and does not claim to.
- **Dependency advisories without a path to exploitation.** Dependabot is
  enabled and updates arrive on their own; a bare `npm audit` output is not a
  report.

## The trust model, in short

Reading this first saves us both time — the design is deliberate in places that
look like holes:

- **The folder you open is the trust boundary.** Tools work inside the
  workspace. A path that escapes it is a vulnerability.
- **The model may ask for anything; the approval card decides.** Talking the
  model into *requesting* a destructive tool call is expected and not a
  vulnerability in itself — prompt injection from a file, a web page or a tool
  result is a risk the design assumes. A way to get a tool executed *without*
  the card the user would have seen, or with a card that misrepresents what
  will happen, is a vulnerability.
- **Sensitive paths and secrets** are detected and held back before anything is
  passed to a model. A reliable way around that detection is worth reporting.
- **No account, no telemetry.** Data leaves the machine only towards the
  provider you configured. Anything else leaving the machine is a vulnerability.

The reasoning behind all of this, including the risk classes and the approval
matrix, is written out in
[`docs/security/security-concept.md`](docs/security/security-concept.md).

## Hardening on your side

- Keep the app updated — fixes only ship forward.
- Open the folder you actually want the agent to work in, not your home
  directory.
- Treat skills, MCP servers and CLI tools as code you are running: they get the
  same reach as the agent itself.
- Read the approval card before you confirm it. It names the tool and the
  target for a reason.
