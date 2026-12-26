// What runs commands and what they were let reach, in the preview (#1691): a
// list for this workspace and one for every workspace. On top Python with its
// interpreter and the shell, a row each; below them the environment variables,
// the programs with more room in the sandbox and the hosts. Adding goes
// through the dialogs the app already has, and main confirms whatever widens
// something.

import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';
import { createListView } from './list-view.js';
import { tildePath } from '../utils/program-allowance-view.js';
import { GRANT_KINDS, installed, programDescription, programPathsOf, toolsOf } from '../utils/workspace-page-view.js';
import { openHostDialog } from '../components/HostDialog.js';
import { openEnvironmentVariableDialog } from '../components/EnvironmentVariableDialog.js';
import { openInterpreterDialog } from '../components/WorkspaceInterpreterDialog.js';
import {
  cancellable, everywhereRemoval, everywhereSign, followPermissions, readReach, thisRoomSigns,
  toolSwitchItem,
} from './reach-items.js';
import { alsoHere } from './room-switches.js';

const { EXECUTION_TOOL_PREFS, KNOWLEDGE_REF_KINDS, TOOL_EXECUTION_KINDS, WORKSPACE_SETTING_KEYS, programName } = contracts;

const workspaceName = (root) => String(root || '').split(/[\\/]/).filter(Boolean).pop() || '';
const list = (value) => (Array.isArray(value) ? value : []);

/** After one of the dialogs: the list and the kit show what it did. */
const after = (context) => () => {
  context.reload();
  context.changed?.();
};

// ── The switches ──

/** Written through the settings' own way; main asks before it lets anything run. */
async function setPrefs(context, patch) {
  const prefs = await context.api.setUIPrefs(patch);
  if (!prefs || prefs.error) return { ok: false, error: prefs?.error };
  if (prefs.notConfirmed?.some((key) => key in patch)) return { ok: false, cancelled: true };
  return { ok: true };
}

/** The switch for every workspace, and what this one does differently. */
async function everywhereSwitch(context, tool, words) {
  const prefs = await context.api.getUIPrefs();
  const pref = EXECUTION_TOOL_PREFS[tool.name];
  const ticked = list(prefs?.disabledTools);
  const lines = [];
  if (tool.scope === 'offHere') lines.push(t('fileView.grant.offHere'));
  else if (tool.scope === 'here') lines.push(t('fileView.grant.onHere'));
  return {
    key: `everywhere:${tool.name}`,
    plainName: true,
    ...words,
    lines,
    on: prefs?.[pref] === true && !ticked.includes(tool.name),
    switchLabel: t('fileView.commands.switchEverywhere', { name: words.name }),
    // On, it also clears an old tick-off, as in the settings (#449).
    toggle: (on) => setPrefs(context, {
      [pref]: on,
      ...(on && ticked.includes(tool.name) ? { disabledTools: ticked.filter((name) => name !== tool.name) } : {}),
    }),
  };
}

/** Python or the shell, with the switch that lets it run at all: here, or in every workspace. */
async function runnerItem(context, { config }, execution, global, about = {}) {
  const tool = toolsOf(config, 'shell').find((entry) => entry.execution === execution);
  if (!tool) return null;
  const words = { name: t(`fileView.commands.tool.${execution}`), description: about.description ?? '' };
  const item = global
    ? await everywhereSwitch(context, tool, words)
    : toolSwitchItem(context, { key: tool.name, ...words, members: [tool] });
  return { ...item, ...about };
}

// ── Python ──

/** What Python runs with, and the ways to another interpreter: they stand in Python's own row. */
async function interpreterWords(context, { config }, global) {
  const { api, workspaceRoot } = context;
  const python = await api.getPythonState?.();
  if (!python || python.available === false) return {};
  const view = config?.workspaceSettings?.pythonInterpreter ?? null;
  const own = typeof view?.workspace === 'string' ? view.workspace : '';
  const base = typeof view?.base === 'string' ? view.base : '';
  const set = global
    ? (value) => setPrefs(context, { pythonInterpreterPath: value ?? '' })
    : (value) => api.setWorkspaceSetting({ root: workspaceRoot, key: WORKSPACE_SETTING_KEYS.PYTHON_INTERPRETER, value });
  const chosen = global ? base : own;
  // What was looked for is this workspace's; with one of its own, main says nothing about the other.
  const known = !global || !own;
  const command = chosen || python.command || '';
  const missing = known && !python.found
    ? (chosen ? t('workspacePage.python.startFailed', { path: chosen }) : t('workspacePage.python.notFound'))
    : '';
  // Off, a missing Python is nothing to look after; and it is said where it is set.
  const tool = toolsOf(config, 'shell').find((entry) => entry.execution === TOOL_EXECUTION_KINDS.PYTHON);
  const needed = Boolean(own) || (tool ? tool.on === true || tool.scope === 'here' || tool.scope === 'everywhere' : python.enabled === true);
  const saidHere = Boolean(own) || tool?.scope === 'off' || tool?.scope === 'here';
  const alert = needed && saidHere === !global ? missing : '';
  const words = [];
  if (known && python.found) words.push(command, python.version);
  else if (!known) words.push(base || t('fileView.commands.interpreter.auto'));
  else if (!alert) words.push(missing);
  if (own) words.push(t(global ? 'fileView.commands.interpreter.otherHere' : 'fileView.commands.interpreter.own'));
  else if (!global && python.found) words.push(t('fileView.commands.interpreter.global'));
  const links = view ? [{
    label: t('fileView.commands.interpreter.choose'),
    beside: true,
    async run() {
      openInterpreterDialog({ workspaceName: global ? null : workspaceName(workspaceRoot), current: chosen, save: set, onClose: after(context) });
      return { ok: true };
    },
  }] : [];
  if (chosen) links.push({ label: t(global ? 'fileView.commands.interpreter.search' : 'fileView.commands.interpreter.useGlobal'), always: true, run: () => set(null) });
  return { description: words.filter(Boolean).join(' · '), alert, links };
}

// ── Programs ──

async function programSection(context, { overview, here, homeDir }, global) {
  const { api, workspaceRoot, dialogs } = context;
  const paths = programPathsOf(here, overview);
  const checked = paths.length ? await api.checkProgramFiles?.(paths) : null;
  const files = checked?.ok ? checked.files : null;
  const dialog = dialogs?.programAllowance?.() ?? null;
  const openDialog = (entry, scope) => dialog?.open({
    entry,
    entryRoot: entry && scope === 'workspace' ? workspaceRoot : null,
    scope,
    workspace: { root: workspaceRoot, label: tildePath(workspaceRoot, homeDir) },
    onSaved: after(context),
  });
  const item = (allowance, scope) => {
    const name = programName(allowance.path);
    return {
      key: `${scope}:${allowance.path}`,
      name,
      compact: true,
      description: tildePath(allowance.path, homeDir),
      // What it may do is what one looks for here: a line of its own, not cut off beside the path.
      lines: [programDescription(allowance)],
      alert: installed(allowance, files) === false ? t('fileView.commands.notInstalled') : '',
      open: dialog ? () => openDialog(allowance, scope) : null,
    };
  };
  const add = dialog ? () => openDialog(null, global ? 'global' : 'workspace') : null;
  const mine = () => list(here?.programs).filter((entry) => typeof entry?.path === 'string').map((allowance) => ({
    ...item(allowance, 'workspace'),
    tools: everywhereSign(context, GRANT_KINDS.PROGRAM, allowance.path, programName(allowance.path)),
    removeLabel: t('fileView.grant.remove'),
    confirm: t('fileView.commands.removeProgram'),
    confirmLabel: t('fileView.grant.remove'),
    async remove() {
      const answer = await api.removeProgramAllowance(allowance.path, { scope: 'workspace', root: workspaceRoot });
      return answer?.ok ? { ok: true, said: () => t('fileView.grant.removed', { name: programName(allowance.path) }) } : answer;
    },
  }));
  const every = () => list(overview.global?.programs).filter((entry) => typeof entry?.path === 'string').map((allowance) => ({
    ...item(allowance, 'global'),
    tools: thisRoomSigns(context, GRANT_KINDS.PROGRAM, allowance.path, programName(allowance.path)),
    ...everywhereRemoval(programName(allowance.path), () => api.removeProgramAllowance(allowance.path, { scope: 'global' })),
  }));
  return { items: global ? every() : mine(), add };
}

/** Where a new grant is kept: in this workspace, or for every one. */
const scopeOf = ({ workspaceRoot }, global) => (global ? { scope: 'global' } : { scope: 'workspace', root: workspaceRoot });

// ── Hosts ──

function hostSection(context, { overview, here }, global) {
  const { api, workspaceRoot } = context;
  const base = (host) => ({ name: host, compact: true });
  const mine = () => list(here?.hosts).map((host) => ({
    key: `workspace:${host}`,
    ...base(host),
    tools: everywhereSign(context, GRANT_KINDS.HOST, host, host),
    removeLabel: t('fileView.grant.remove'),
    async remove() {
      const answer = await api.removeWorkspaceToolHost(host, workspaceRoot);
      if (answer && answer.ok === false) return answer;
      return {
        ok: true,
        said: () => t('fileView.grant.removed', { name: host }),
        undo: async () => cancellable(await api.addSandboxHosts({ hosts: [host], scope: 'workspace', root: workspaceRoot })),
      };
    },
  }));
  const every = () => list(overview.global?.hosts).map((host) => ({
    key: `global:${host}`,
    ...base(host),
    tools: thisRoomSigns(context, GRANT_KINDS.HOST, host, host),
    ...everywhereRemoval(host, async () => (await api.removeGlobalToolHost(host)) ?? { ok: true }),
  }));
  return {
    items: global ? every() : mine(),
    add: () => openHostDialog({
      workspaceName: global ? null : workspaceName(workspaceRoot),
      save: (host) => api.addSandboxHosts({ hosts: [host], ...scopeOf(context, global) }),
      onClose: after(context),
    }),
  };
}

// ── Environment variables ──

function environmentSection(context, { overview, here }, global) {
  const { api, workspaceRoot } = context;
  const valid = (entry) => typeof entry?.name === 'string' && entry.name && typeof entry.value === 'string';
  const own = list(here?.environment).filter(valid);
  const base = list(overview.global?.environment).filter(valid);
  const openDialog = (current) => openEnvironmentVariableDialog({
    workspaceName: global ? null : workspaceName(workspaceRoot),
    current,
    taken: (global ? base : own).map((variable) => variable.name).filter((name) => name !== current?.name),
    inherited: (name) => (global ? '' : base.find((variable) => variable.name === name)?.value ?? ''),
    save: ({ name, value, previousName }) => api.setEnvironmentVariable({ ...scopeOf(context, global), name, value, previousName }),
    onClose: after(context),
  });
  const mine = () => own.map((entry) => ({
    key: `workspace:${entry.name}`,
    name: entry.name,
    compact: true,
    description: entry.value,
    note: base.some((other) => other.name === entry.name) ? t('workspacePage.env.state.overrides') : '',
    open: () => openDialog({ name: entry.name, value: entry.value }),
    tools: everywhereSign(context, GRANT_KINDS.ENVIRONMENT, entry.name, entry.name, 'fileView.grant.promoteValue'),
    removeLabel: t('fileView.grant.remove'),
    async remove() {
      const answer = await api.removeEnvironmentVariable({ scope: 'workspace', root: workspaceRoot, name: entry.name });
      if (answer && answer.ok === false) return answer;
      return {
        ok: true,
        said: () => t('fileView.grant.removed', { name: entry.name }),
        undo: async () => cancellable(await api.setEnvironmentVariable({ scope: 'workspace', root: workspaceRoot, name: entry.name, value: entry.value })),
      };
    },
  }));
  const every = () => base.map((entry) => ({
    key: `global:${entry.name}`,
    name: entry.name,
    compact: true,
    description: entry.value,
    note: own.some((other) => other.name === entry.name) ? t('workspacePage.env.state.overridden') : '',
    open: () => openDialog({ name: entry.name, value: entry.value }),
    // A value of this workspace's own holds here anyway: there is nothing to keep.
    tools: own.some((other) => other.name === entry.name)
      ? []
      : thisRoomSigns(context, GRANT_KINDS.ENVIRONMENT, entry.name, entry.name, 'fileView.grant.keepValueHere'),
    ...everywhereRemoval(entry.name, async () => (await api.removeEnvironmentVariable({ scope: 'global', name: entry.name })) ?? { ok: true }),
  }));
  return { items: global ? every() : mine(), add: () => openDialog(null) };
}

/** Whether commands run in a sandbox here at all: programs and hosts only mean something then. */
const sandboxed = (overview) => overview.platformCapabilities?.executionSandbox !== false && overview.sandbox?.status !== 'unavailable';

// ── The list ──

/** What Python and the shell are set up with, in the order one sets it up. */
const GRANT_SECTIONS = { environment: environmentSection, programs: programSection, hosts: hostSection };

async function shellWords({ api }) {
  const shell = await api.getShellState?.();
  return { description: shell?.found ? shell.label || shell.command || '' : '' };
}

async function commandList(context, reach, global) {
  const { overview } = reach;
  if (!overview) return null;
  const [python, shell] = await Promise.all([
    interpreterWords(context, reach, global).then((about) => runnerItem(context, reach, TOOL_EXECUTION_KINDS.PYTHON, global, about)),
    shellWords(context).then((about) => runnerItem(context, reach, TOOL_EXECUTION_KINDS.SHELL, global, about)),
  ]);
  const grants = await Promise.all(Object.entries(GRANT_SECTIONS).map(async ([key, read]) => {
    const { items, add } = await read(context, reach, global);
    // Without a sandbox there is nothing to give more room to: only what is kept already is shown.
    const open = key === 'environment' || sandboxed(overview);
    return {
      key,
      title: t(`fileView.commands.section.${key}`),
      // The hosts hold for every run, whatever a program was allowed: said where they are listed.
      about: key === 'hosts' ? t(global ? 'fileView.commands.section.hosts.about-user' : 'fileView.commands.section.hosts.about') : '',
      items,
      empty: open ? t(`fileView.commands.empty.${key}`) : '',
      add: open && add ? {
        label: t(`fileView.commands.add.${key}`),
        async run() {
          add();
          return { ok: true };
        },
      } : null,
    };
  }));
  // What is allowed in every workspace holds here as well: one line, and the way to it (#1696).
  const counts = global ? [] : Object.keys(GRANT_SECTIONS)
    .map((key) => [key, list(overview.global?.[key]).length])
    .filter(([, count]) => count > 0)
    .map(([key, count]) => tPlural(`fileView.global.commands.count.${key}`, count));
  return {
    sections: [{
      key: 'switches',
      title: global ? '' : t('fileView.global.switches'),
      items: [python, shell, alsoHere(context, KNOWLEDGE_REF_KINDS.COMMANDS, counts)].filter(Boolean),
    }, ...grants],
    canCreate: false,
  };
}

export const commandsView = createListView({
  id: 'commands',
  kind: KNOWLEDGE_REF_KINDS.COMMANDS,
  prefix: 'commands',
  settings: { panel: 'sandbox' },
  follow: followPermissions,

  async load(context) {
    return commandList(context, await readReach(context), context.knowledge.source === 'user');
  },
});
