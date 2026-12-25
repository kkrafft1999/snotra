// What runs commands and what they were let reach, in the preview (#1691):
// Python with its interpreter, and the shell with its environment variables,
// the programs with more room in the sandbox and the hosts. Each has a list
// for this workspace and one for every workspace; adding goes through the
// dialogs the app already has, and main confirms whatever widens something.

import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { createListView } from './list-view.js';
import { tildePath } from '../utils/program-allowance-view.js';
import { GRANT_KINDS, installed, programDescription, programPathsOf, toolsOf } from '../utils/workspace-page-view.js';
import { toolName } from '../utils/workspace-kind-words.js';
import { openHostDialog } from '../components/HostDialog.js';
import { openEnvironmentVariableDialog } from '../components/EnvironmentVariableDialog.js';
import { openInterpreterDialog } from '../components/WorkspaceInterpreterDialog.js';
import {
  HOST_ICON, PROGRAM_ICON, VARIABLE_ICON, cancellable, everywhereLink, everywhereRemoval, followPermissions, readReach, thisRoomLinks,
  toolSwitchItem,
} from './reach-items.js';

const { EXECUTION_TOOL_PREFS, KNOWLEDGE_REF_KINDS, TOOL_EXECUTION_KINDS, WORKSPACE_SETTING_KEYS, programName } = contracts;

const PYTHON_SETTINGS = { panel: 'tools', target: 'heading-python' };
const SHELL_SETTINGS = { panel: 'sandbox' };
const SETTINGS = {
  python: PYTHON_SETTINGS, 'python-user': PYTHON_SETTINGS, shell: SHELL_SETTINGS, 'shell-user': SHELL_SETTINGS,
};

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

/** The switch that lets the tool run at all: here, or in every workspace. */
async function switchItems(context, { config }, execution, global, description = '') {
  const tool = toolsOf(config, 'shell').find((entry) => entry.execution === execution);
  if (!tool) return [];
  const words = { name: toolName(tool.name) || tool.name, description };
  return [global
    ? await everywhereSwitch(context, tool, words)
    : toolSwitchItem(context, { key: tool.name, ...words, members: [tool] })];
}

// ── Python ──

async function interpreterItem(context, { config }, global) {
  const { api, workspaceRoot } = context;
  const python = await api.getPythonState?.();
  if (!python || python.available === false) return null;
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
  let description = '';
  if (known && python.found) description = [command, python.version].filter(Boolean).join(' · ');
  else if (!known) description = base || t('fileView.commands.interpreter.auto');
  else if (!alert) description = missing;
  const lines = [];
  if (!global) lines.push(t(own ? 'fileView.commands.interpreter.own' : 'fileView.commands.interpreter.global'));
  else if (own) lines.push(t('fileView.commands.interpreter.otherHere'));
  const links = view ? [{
    label: t('fileView.commands.interpreter.choose'),
    always: true,
    async run() {
      openInterpreterDialog({ workspaceName: global ? null : workspaceName(workspaceRoot), current: chosen, save: set, onClose: after(context) });
      return { ok: true };
    },
  }] : [];
  if (chosen) links.push({ label: t(global ? 'fileView.commands.interpreter.search' : 'fileView.commands.interpreter.useGlobal'), always: true, run: () => set(null) });
  return {
    key: 'python-interpreter', name: t('workspacePage.python.name'), plainName: true, description, alert, lines, on: null, icon: PROGRAM_ICON, links,
  };
}

async function pythonList(context, reach, global) {
  const [switches, interpreter] = await Promise.all([
    switchItems(context, reach, TOOL_EXECUTION_KINDS.PYTHON, global),
    interpreterItem(context, reach, global),
  ]);
  // Two parts, so that the switch stays on top when the interpreter has an alert.
  const parts = [switches, interpreter ? [interpreter] : []].filter((items) => items.length > 0);
  return { sections: parts.map((items) => ({ items })), canCreate: false };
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
      description: programDescription(allowance),
      alert: installed(allowance, files) === false ? t('fileView.commands.notInstalled') : '',
      lines: [tildePath(allowance.path, homeDir)],
      on: null,
      icon: PROGRAM_ICON,
      open: dialog ? () => openDialog(allowance, scope) : null,
    };
  };
  const add = dialog ? () => openDialog(null, global ? 'global' : 'workspace') : null;
  const mine = () => list(here?.programs).filter((entry) => typeof entry?.path === 'string').map((allowance) => ({
    ...item(allowance, 'workspace'),
    links: [everywhereLink(context, GRANT_KINDS.PROGRAM, allowance.path, programName(allowance.path))],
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
    links: thisRoomLinks(context, GRANT_KINDS.PROGRAM, allowance.path, programName(allowance.path)),
    ...everywhereRemoval(programName(allowance.path), () => api.removeProgramAllowance(allowance.path, { scope: 'global' })),
  }));
  return { items: global ? every() : mine(), add };
}

/** Where a new grant is kept: in this workspace, or for every one. */
const scopeOf = ({ workspaceRoot }, global) => (global ? { scope: 'global' } : { scope: 'workspace', root: workspaceRoot });

// ── Hosts ──

function hostSection(context, { overview, here }, global) {
  const { api, workspaceRoot } = context;
  const base = (host) => ({ name: host, on: null, icon: HOST_ICON });
  const mine = () => list(here?.hosts).map((host) => ({
    key: `workspace:${host}`,
    ...base(host),
    links: [everywhereLink(context, GRANT_KINDS.HOST, host, host)],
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
    links: thisRoomLinks(context, GRANT_KINDS.HOST, host, host),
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
    description: entry.value,
    lines: base.some((other) => other.name === entry.name) ? [t('workspacePage.env.state.overrides')] : [],
    on: null,
    icon: VARIABLE_ICON,
    open: () => openDialog({ name: entry.name, value: entry.value }),
    links: [everywhereLink(context, GRANT_KINDS.ENVIRONMENT, entry.name, entry.name, 'fileView.grant.promoteValue')],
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
    description: entry.value,
    lines: own.some((other) => other.name === entry.name) ? [t('workspacePage.env.state.overridden')] : [],
    on: null,
    icon: VARIABLE_ICON,
    open: () => openDialog({ name: entry.name, value: entry.value }),
    // A value of this workspace's own holds here anyway: there is nothing to keep.
    links: own.some((other) => other.name === entry.name)
      ? []
      : thisRoomLinks(context, GRANT_KINDS.ENVIRONMENT, entry.name, entry.name, 'fileView.grant.keepValueHere'),
    ...everywhereRemoval(entry.name, async () => (await api.removeEnvironmentVariable({ scope: 'global', name: entry.name })) ?? { ok: true }),
  }));
  return { items: global ? every() : mine(), add: () => openDialog(null) };
}

/** Whether commands run in a sandbox here at all: programs and hosts only mean something then. */
const sandboxed = (overview) => overview.platformCapabilities?.executionSandbox !== false && overview.sandbox?.status !== 'unavailable';

// ── The shell ──

/** What the shell is set up with, in the order one sets it up. */
const GRANT_SECTIONS = { environment: environmentSection, programs: programSection, hosts: hostSection };

async function shellList(context, reach, global) {
  const { overview } = reach;
  if (!overview) return null;
  const shell = await context.api.getShellState?.();
  const switches = await switchItems(context, reach, TOOL_EXECUTION_KINDS.SHELL, global, shell?.found ? shell.label || shell.command || '' : '');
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
  return { sections: [{ items: switches }, ...grants], canCreate: false };
}

export const commandsView = createListView({
  id: 'commands',
  kind: KNOWLEDGE_REF_KINDS.COMMANDS,
  prefix: 'commands',
  settings: (source) => SETTINGS[source],
  follow: followPermissions,

  async load(context) {
    const reach = await readReach(context);
    const [what, level] = context.knowledge.source.split('-');
    return (what === 'python' ? pythonList : shellList)(context, reach, level === 'user');
  },
});
