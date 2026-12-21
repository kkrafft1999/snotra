// The sandbox card (#792) as the interface shows it: what was blocked, how
// the run went, what can be opened and for how long. Pure functions over the
// DTO from main, like tool-approval-view.js for the other cards; the DOM is
// built in ToolApprovalCard.js. Laid out after the mockup decided on
// 2026-10-07 (variant B, a card in the chat).
import contracts from '../generated/contracts.js';
import { t, tPlural, getLocale } from '../i18n.js';
import { sandboxPath } from './program-allowance-view.js';

const {
  APPROVAL_RESPONSES, PERMISSION_DENIAL_REASONS,
  normalizeSandboxOutside, normalizeSandboxLive, normalizeSandboxDecision, normalizeSandboxBlocked,
} = contracts;

/** "0:07", "1:23", "12:05" — how long a connection has waited (#792). */
export function formatWaited(ms) {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** `example.com:443` → its host and port; the port alone says which protocol it likely is. */
function splitTarget(target) {
  const m = /^(.+):(\d{1,5})$/.exec(String(target || ''));
  return m ? { host: m[1], port: Number(m[2]) } : { host: String(target || ''), port: null };
}

/** "Connection · HTTPS" for port 443, "Connection · HTTP" for 80, "Connection" otherwise. */
function networkKindLabel(target) {
  const { port } = splitTarget(target);
  if (port === 443) return t('approval.sandbox.kind.https');
  if (port === 80) return t('approval.sandbox.kind.http');
  return t('toolLog.sandbox.kind.network');
}

/** "2.4 s" / "2,4 Sek.", "340 ms" — in the language of the interface. */
export function formatRunDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const seconds = ms >= 1000;
  return new Intl.NumberFormat(getLocale(), {
    style: 'unit',
    unit: seconds ? 'second' : 'millisecond',
    unitDisplay: 'short',
    maximumFractionDigits: seconds ? 1 : 0,
  }).format(seconds ? ms / 1000 : ms);
}

/** How long a connection has been waiting while its command runs (#792). */
export function describeLiveRun(waitedMs) {
  return t('approval.sandbox.run.waiting', { time: formatWaited(waitedMs) });
}

/** How long it waited in the end, once the card is decided or expired. */
export function describeLiveWaited(waitedMs) {
  return t('approval.sandbox.run.waited', { time: formatWaited(waitedMs) });
}

/** How the run the sandbox refused something in went. */
export function describeSandboxRun(run) {
  const duration = formatRunDuration(run?.durationMs);
  if (run?.timedOut) return t('approval.sandbox.run.timedOut', { duration });
  if (!Number.isInteger(run?.exitCode) || !duration) return t('approval.sandbox.run.unknown');
  if (run.exitCode === 0) return t('approval.sandbox.run.ok', { duration });
  return t('approval.sandbox.run.failed', { code: run.exitCode, duration });
}

/** The first line of a command, for the headline; the whole one stands below. */
function headlineCommand(command) {
  const first = String(command || '').split('\n')[0].trim();
  return first.length > 80 ? `${first.slice(0, 79)}…` : first;
}

function reasonOf(kind) {
  return t(`toolLog.sandbox.reason.${kind}`);
}

/**
 * The card before a file tool reaches outside the open folder (#792, step
 * 4), decided on 2026-10-08 from a mockup with three variants (two cards,
 * one sandbox card, the old card extended): one sandbox card that is the
 * call's approval too. It names the tool and what it would read or write,
 * shows a write's preview, and opens exactly that or the folder around it,
 * for the call or the session. Nothing has run yet, so there is no run, no
 * output and no raw sandbox line.
 */
function buildOutsideCardView(dto, sandbox, { homeDir }) {
  const entries = sandbox.entries.filter((entry) => entry.kind === 'read' || entry.kind === 'write');
  if (entries.length === 0) return null;
  const writes = entries.some((entry) => entry.kind === 'write');
  const headlineKey = entries.length > 1
    ? 'approval.sandbox.headline.outsideSeveral'
    : writes
      ? 'approval.sandbox.headline.outsideWrite'
      : entries[0].folder ? 'approval.sandbox.headline.outsideReadFolder' : 'approval.sandbox.headline.outsideRead';
  const sensitive = entries.some((entry) => entry.sensitive === true);
  return {
    kind: 'sandbox',
    before: true,
    live: false,
    title: t('approval.sandbox.title.outside'),
    badge: t('approval.sandbox.badge'),
    // `{tool}` is rendered as code, wherever the language puts it.
    headline: { template: t(headlineKey), tool: typeof dto.tool === 'string' ? dto.tool : '' },
    entries: entries.map((entry) => ({
      kind: entry.kind,
      kindLabel: t(`toolLog.sandbox.kind.${entry.kind}`),
      target: sandboxPath(entry.target, homeDir),
      title: entry.target,
      detail: entry.sensitive ? t('approval.badge.sensitive') : '',
      legend: t('approval.sandbox.scope.legend.outside'),
      options: entry.allow.map((value, i) => ({
        value,
        label: sandboxPath(value, homeDir),
        hint: outsideScopeHint(entry, i),
      })),
    })),
    domains: [],
    waitedMs: 0,
    others: [],
    command: '',
    run: '',
    reason: t('approval.sandbox.reason.outside'),
    // What may hold credentials goes to the provider once allowed — said as on the access card.
    note: sensitive
      ? (dto.providerLabel
          ? t('approval.reason.sensitiveAccess', { provider: dto.providerLabel })
          : t('approval.reason.sensitiveAccess.plain'))
      : '',
    outputLabel: '',
    outputEmpty: '',
    output: '',
    raw: '',
    // "Always for this workspace" only where main offers it: reading, and
    // nothing that may hold credentials (#1461), or writing (#1519) — never
    // both on one card.
    durations: dto.sessionAllowed === true
      ? [
          { value: 'run', label: t('approval.sandbox.duration.call') },
          { value: 'session', label: t('approval.sandbox.duration.session') },
          ...(dto.workspaceAllowed === true
            ? [{ value: 'workspace', label: t('approval.sandbox.duration.workspaceAlways') }]
            : []),
        ]
      : [],
    // *Also add to the setup list* under "Always for this workspace" (#1584).
    // A list names folders: per entry, the choice that would be a single file.
    shareable: dto.workspaceAllowed === true && dto.sessionAllowed === true,
    shareFiles: entries.map((entry) => (entry.folder === true ? null : entry.target)),
    warning: '',
    actions: {
      once: {
        response: APPROVAL_RESPONSES.ALLOW_ONCE,
        label: t(writes ? 'approval.sandbox.action.outsideWrite' : 'approval.sandbox.action.outsideRead'),
        enabled: true,
      },
      deny: { response: APPROVAL_RESPONSES.DENY, label: t('approval.action.deny'), enabled: true },
    },
    actionOrder: ['once', 'deny'],
  };
}

/**
 * What one choice on the card before reaching outside the open folder opens
 * (#1461): exactly the target, the folder around it, or a folder further up —
 * a folder always with everything below it.
 */
function outsideScopeHint(entry, i) {
  if (i === 0) return t(entry.folder ? 'approval.sandbox.scope.exactFolder' : 'approval.sandbox.scope.exactFile');
  if (i === 1) return t('approval.sandbox.scope.around');
  return tPlural('approval.sandbox.scope.levelsUp', i, { count: i });
}

/**
 * @param {object} dto  a tool approval request with `checkpoint: 'sandbox'`
 * @returns {null|object} the view, or null when the DTO carries no sandbox card
 */
export function buildSandboxCardView(dto, { homeDir = '' } = {}) {
  const sandbox = dto?.checkpoint === 'sandbox' ? dto.sandbox : null;
  if (!sandbox || !Array.isArray(sandbox.entries) || sandbox.entries.length === 0) return null;
  if (sandbox.before === true) return buildOutsideCardView(dto, sandbox, { homeDir });
  const live = sandbox.live === true;
  const isPath = (kind) => kind === 'write' || kind === 'read';
  const show = (p, kind) => (isPath(kind) ? sandboxPath(p, homeDir) : p);
  const kinds = new Set(sandbox.entries.map((e) => e.kind));
  const headlineKey = live
    ? 'approval.sandbox.headline.live'
    : kinds.size > 1
      ? (kinds.has('network') ? 'approval.sandbox.headline.several' : 'approval.sandbox.headline.both')
      : `approval.sandbox.headline.${[...kinds][0]}`;
  // `{scope}` hints: a path is exact or one folder up, a host exact or its whole domain.
  const hint = (kind, i) => {
    if (kind === 'network') return t(i === 0 ? 'approval.sandbox.scope.exactHost' : 'approval.sandbox.scope.domain');
    return t(i === 0 ? 'approval.sandbox.scope.exact' : 'approval.sandbox.scope.wider');
  };
  return {
    kind: 'sandbox',
    live,
    title: t(live ? 'approval.sandbox.title.live' : 'approval.sandbox.title'),
    badge: t('approval.sandbox.badge'),
    // `{command}` and `{host}` are rendered as code, wherever the language puts them.
    headline: {
      template: t(headlineKey),
      command: headlineCommand(sandbox.command),
      host: live ? splitTarget(sandbox.entries[0].target).host : '',
    },
    entries: sandbox.entries.map((entry) => ({
      kind: entry.kind,
      kindLabel: entry.kind === 'network' ? networkKindLabel(entry.target) : t(`toolLog.sandbox.kind.${entry.kind}`),
      target: show(entry.target, entry.kind),
      title: entry.target,
      detail: entry.folder ? tPlural('toolLog.sandbox.paths', entry.count, { count: entry.count }) : '',
      legend: t(`approval.sandbox.scope.legend.${entry.kind}`),
      options: entry.allow.map((value, i) => ({
        value,
        label: show(value, entry.kind),
        hint: hint(entry.kind, i),
      })),
    })),
    // The hosts the run may reach already, on the card about a waiting connection.
    domains: live && Array.isArray(sandbox.domains) ? sandbox.domains : [],
    waitedMs: live && Number.isFinite(sandbox.waitedMs) ? sandbox.waitedMs : 0,
    others: (sandbox.others || []).map((other) => ({
      kindLabel: t(`toolLog.sandbox.kind.${other.kind}`),
      target: show(other.target, other.kind),
    })),
    command: sandbox.command,
    run: live ? describeLiveRun(sandbox.waitedMs) : describeSandboxRun(sandbox.run),
    reason: [...kinds].map((kind) => reasonOf(kind)).join(' '),
    // While the command waits, its output is what it printed so far.
    outputLabel: t(live ? 'approval.sandbox.output.sofar' : 'approval.sandbox.output'),
    outputEmpty: t(live ? 'approval.sandbox.output.waiting' : 'approval.sandbox.output.empty'),
    output: sandbox.output,
    raw: Array.isArray(sandbox.raw) ? sandbox.raw.join('\n') : '',
    // "For this session" only where the mode keeps approvals at all; "For
    // this workspace" only where main offers it, on a card about hosts (#946)
    // — or "Always for this workspace" as a program allowance (#1471).
    durations: dto.sessionAllowed === true
      ? [
          { value: 'run', label: t('approval.sandbox.duration.run') },
          { value: 'session', label: t('approval.sandbox.duration.session') },
          ...(dto.workspaceAllowed === true
            ? [{
                value: 'workspace',
                label: t(dto.workspaceProgram ? 'approval.sandbox.duration.workspaceAlways' : 'approval.sandbox.duration.workspace'),
              }]
            : []),
        ]
      : [],
    // What "for this workspace" keeps, and in which list (#1471): shown under
    // the durations once it is picked.
    keep: dto.workspaceAllowed === true && dto.sessionAllowed === true
      ? (dto.workspaceProgram
          ? { list: 'program', program: dto.workspaceProgram.name, script: dto.workspaceProgram.script === true }
          : { list: 'hosts', program: '', script: false })
      : null,
    // *Also add to the setup list* (#1584): a list names a program by the
    // hosts it may reach — a program card without a connection has nothing
    // to say there, and a helper script stays on this computer.
    shareable: dto.workspaceAllowed === true && dto.sessionAllowed === true
      && (!dto.workspaceProgram
        || (dto.workspaceProgram.script !== true && (sandbox.entries || []).some((entry) => entry.kind === 'network'))),
    warning: t(live ? 'approval.sandbox.warning.live' : 'approval.sandbox.warning'),
    // The card's buttons, in the shape the other cards use, so the shared
    // code can switch them off and on; "once" — the primary button — answers once or for the
    // session, as the duration says.
    actions: {
      once: {
        response: APPROVAL_RESPONSES.ALLOW_ONCE,
        label: t(live ? 'approval.sandbox.action.connect' : 'approval.sandbox.action.allow'),
        enabled: true,
      },
      deny: { response: APPROVAL_RESPONSES.DENY, label: t('approval.action.deny'), enabled: true },
    },
    actionOrder: ['once', 'deny'],
  };
}

/**
 * The note under "How long" while "for this workspace" is picked (#1471,
 * variant A of the mockup decided on 2026-12-12): what is kept, in which
 * list, and where it can be removed. `chosen` holds the picked option of
 * each entry, in the card's order. `{program}` in `lead` is rendered as
 * code; `{link}` in `remove` as the link to the settings.
 *
 * @param {{ keep: { list: string, program: string, script: boolean } | null,
 *   entries: Array<{ kind: string, options: Array<{ value: string }> }> }} view
 * @param {Array<string|undefined>} chosen
 * @param {{ homeDir?: string }} [options]
 * @returns {{ lead: string, program: string, items: string[], remove: string, link: string } | null}
 */
export function describeWorkspaceKeep(view, chosen, { homeDir = '' } = {}) {
  if (!view?.keep) return null;
  const program = view.keep.list === 'program';
  const items = view.entries.map((entry, i) => {
    const value = chosen?.[i] ?? entry.options[0]?.value ?? '';
    if (entry.kind === 'write') return t('approval.sandbox.keep.write', { path: sandboxPath(value, homeDir) });
    // An allowance names hosts without a port; a kept host keeps its port.
    const host = program ? value.replace(/:\d{1,5}$/, '') : value;
    return t('approval.sandbox.keep.network', { host });
  });
  return {
    lead: t(program
      ? (view.keep.script ? 'approval.sandbox.keep.script' : 'approval.sandbox.keep.program')
      : 'approval.sandbox.keep.hosts'),
    program: view.keep.program,
    items,
    remove: t('approval.sandbox.keep.remove'),
    link: t('approval.sandbox.keep.link'),
  };
}

/**
 * What a resolved sandbox card says (#792), or null for any other card. The
 * card about a waiting connection (`live`) lets the command carry on rather
 * than run it again, and expires on its own when the command gives up.
 */
export function describeSandboxOutcome(outcome = {}, options = {}) {
  const said = describeOutcome(outcome, options);
  // *Also add to the setup list* (#1584): whether it went into the folder's list.
  if (!said || outcome.response !== APPROVAL_RESPONSES.ALLOW_WORKSPACE) return said;
  if (outcome.setupList === 'added') return { ...said, detail: `${said.detail} ${t('approval.outcome.setupListAdded.detail')}` };
  if (outcome.setupList === 'failed') return { ...said, detail: `${said.detail} ${t('approval.outcome.setupListFailed.detail')}` };
  return said;
}

function describeOutcome({ response, invalidated, reason, aborted } = {}, { live = false, before = false, program = '' } = {}) {
  if (aborted === true) return null;
  // The card before a call outside the open folder (#792, step 4): the call runs, or it does not.
  if (before) {
    if (invalidated === true) return null;
    if (response === APPROVAL_RESPONSES.DENY) {
      return { status: 'denied', label: t('approval.outcome.denied.label'), detail: t('approval.outcome.outsideDenied.detail') };
    }
    if (response === APPROVAL_RESPONSES.ALLOW_WORKSPACE) {
      return { status: 'allowed', label: t('approval.outcome.sandboxWorkspace.label'), detail: t('approval.outcome.outsideWorkspace.detail') };
    }
    if (response === APPROVAL_RESPONSES.ALLOW_SESSION) {
      return { status: 'allowed', label: t('approval.outcome.sandboxSession.label'), detail: t('approval.outcome.outsideSession.detail') };
    }
    if (response === APPROVAL_RESPONSES.ALLOW_ONCE) {
      return { status: 'allowed', label: t('approval.outcome.sandboxCall.label'), detail: t('approval.outcome.outsideAllowed.detail') };
    }
    return null;
  }
  if (invalidated === true) {
    if (live && reason === PERMISSION_DENIAL_REASONS.SANDBOX_RUN_ENDED) {
      return { status: 'invalidated', label: t('approval.outcome.sandboxGaveUp.label'), detail: t('approval.outcome.sandboxGaveUp.detail') };
    }
    return null;
  }
  const allowed = t(live ? 'approval.outcome.sandboxConnected.detail' : 'approval.outcome.sandboxAllowed.detail');
  if (response === APPROVAL_RESPONSES.DENY) {
    return {
      status: 'denied',
      label: t('approval.outcome.denied.label'),
      detail: t(live ? 'approval.outcome.sandboxConnectionDenied.detail' : 'approval.outcome.sandboxDenied.detail'),
    };
  }
  if (response === APPROVAL_RESPONSES.ALLOW_WORKSPACE) {
    // Where it went (#1471): the program allowance, or the workspace's hosts.
    const kept = program
      ? t('approval.outcome.sandboxWorkspaceProgram.detail', { program })
      : t('approval.outcome.sandboxWorkspaceHosts.detail');
    return { status: 'allowed', label: t('approval.outcome.sandboxWorkspace.label'), detail: `${allowed} ${kept}` };
  }
  if (response === APPROVAL_RESPONSES.ALLOW_SESSION) {
    return { status: 'allowed', label: t('approval.outcome.sandboxSession.label'), detail: allowed };
  }
  if (response === APPROVAL_RESPONSES.ALLOW_ONCE) {
    return { status: 'allowed', label: t('approval.outcome.sandboxRun.label'), detail: allowed };
  }
  return null;
}

/**
 * Whether the stored tool trace holds the answer to a sandbox card already
 * (#792): the card before a call outside the open folder (`sandboxOutside`),
 * the card about a waiting connection (`sandboxLive`), or the card after a
 * run (`sandboxDecision` next to the refusals it asked about). Then the box
 * under the tool log says all the card said, and the card would be a second
 * box next to it (2026-10-11). An expired or cancelled card, or one the
 * command gave up on, is not an answer: it stays.
 */
export function sandboxAnswerRecorded(dto, outcome, trace) {
  const sandbox = dto?.checkpoint === 'sandbox' ? dto.sandbox : null;
  if (!sandbox || !outcome || outcome.invalidated === true || !Array.isArray(trace)) return false;
  const expected = outcome.response === APPROVAL_RESPONSES.DENY
    ? 'denied'
    : outcome.response === APPROVAL_RESPONSES.ALLOW_ONCE
      || outcome.response === APPROVAL_RESPONSES.ALLOW_SESSION
      || outcome.response === APPROVAL_RESPONSES.ALLOW_WORKSPACE
      ? 'allowed'
      : null;
  if (!expected) return false;
  const targets = new Set((sandbox.entries || []).map((entry) => entry?.target).filter(Boolean));
  const answers = (decisions) => (decisions || []).some((d) => d.outcome === expected && targets.has(d.target));
  return trace.some((entry) => {
    if (sandbox.before === true) return answers(normalizeSandboxOutside(entry?.sandboxOutside));
    if (sandbox.live === true) return answers(normalizeSandboxLive(entry?.sandboxLive));
    if (normalizeSandboxDecision(entry?.sandboxDecision)?.outcome !== expected) return false;
    return (normalizeSandboxBlocked(entry?.sandboxBlocked)?.entries || []).some((blocked) => targets.has(blocked.target));
  });
}
