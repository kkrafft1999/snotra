// What runs commands and what they were let reach, in the preview (#1691): the
// tools, the programs with more room in the sandbox, the hosts and the
// environment variables. Each list says what holds for this workspace and what
// for every one; adding goes through the dialogs the app already has, and main
// confirms whatever widens something.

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
  HOST_ICON, PROGRAM_ICON, VARIABLE_ICON, cancellable, everywhereLink, everywhereRemoval, followPermissions, readReach, toolSwitchItem,
} from './reach-items.js';

const { KNOWLEDGE_REF_KINDS, TOOL_EXECUTION_KINDS, WORKSPACE_SETTING_KEYS, programName } = contracts;

const SETTINGS = {
  tools: { panel: 'security' },
  programs: { panel: 'sandbox', focus: 'programs' },
  hosts: { panel: 'security' },
  environment: { panel: 'sandbox', focus: 'environment' },
};

const workspaceName = (root) => String(root || '').split(/[\\/]/).filter(Boolean).pop() || '';
const list = (value) => (Array.isArray(value) ? value : []);

/** After one of the dialogs: the list and the kit show what it did. */
const after = (context) => () => {
  context.reload();
  context.changed?.();
};

// ── The tools and the interpreter ──

async function pythonItem(context, config) {
  const { api, workspaceRoot } = context;
  const python = await api.getPythonState?.();
  if (!python || python.available === false) return null;
  const view = config?.workspaceSettings?.pythonInterpreter ?? null;
  const own = typeof view?.workspace === 'string' && view.workspace ? view.workspace : null;
  const command = own || python.command || '';
  // Off, a missing Python is nothing to look after; the same line the kit draws.
  const tool = toolsOf(config, 'shell').find((entry) => entry.execution === TOOL_EXECUTION_KINDS.PYTHON);
  const needed = Boolean(own) || (tool ? tool.on === true : python.enabled === true);
  const missing = own ? t('workspacePage.python.startFailed', { path: own }) : t('workspacePage.python.notFound');
  const set = (value) => api.setWorkspaceSetting({ root: workspaceRoot, key: WORKSPACE_SETTING_KEYS.PYTHON_INTERPRETER, value });
  const links = view ? [{
    label: t('workspacePage.python.menu.other'),
    async run() {
      openInterpreterDialog({ workspaceName: workspaceName(workspaceRoot), current: own || '', save: set, onClose: after(context) });
      return { ok: true };
    },
  }] : [];
  if (own) links.push({ label: t('workspacePage.menu.inherit'), always: true, run: () => set(null) });
  return {
    key: 'python-interpreter',
    name: t('workspacePage.python.name'),
    plainName: true,
    description: python.found ? [command, python.version].filter(Boolean).join(' · ') : needed ? '' : missing,
    alert: !python.found && needed ? missing : '',
    lines: own ? [t('fileView.commands.ownInterpreter')] : [],
    on: null,
    icon: PROGRAM_ICON,
    links,
  };
}

async function toolSection(context, { config }) {
  const switches = toolsOf(config, 'shell').map((tool) => toolSwitchItem(context, {
    key: tool.name, name: toolName(tool.name) || tool.name, description: tool.name, members: [tool],
  }));
  const python = await pythonItem(context, config);
  return { sections: [{ items: [...switches, ...(python ? [python] : [])] }], canCreate: false };
}

// ── Programs ──

async function programSection(context, { overview, here, homeDir }) {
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
  const mine = list(here?.programs).filter((entry) => typeof entry?.path === 'string').map((allowance) => ({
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
  const every = list(overview.global?.programs).filter((entry) => typeof entry?.path === 'string').map((allowance) => ({
    ...item(allowance, 'global'),
    ...everywhereRemoval(programName(allowance.path), () => api.removeProgramAllowance(allowance.path, { scope: 'global' })),
  }));
  return {
    mine, every, canCreate: Boolean(dialog),
    add: () => openDialog(null, 'workspace'),
  };
}

// ── Hosts ──

function hostSection(context, { overview, here }) {
  const { api, workspaceRoot } = context;
  const base = (host) => ({ name: host, on: null, icon: HOST_ICON });
  const mine = list(here?.hosts).map((host) => ({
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
  const every = list(overview.global?.hosts).map((host) => ({
    key: `global:${host}`,
    ...base(host),
    ...everywhereRemoval(host, async () => (await api.removeGlobalToolHost(host)) ?? { ok: true }),
  }));
  return {
    mine, every,
    add: () => openHostDialog({
      workspaceName: workspaceName(workspaceRoot),
      save: (host) => api.addSandboxHosts({ hosts: [host], scope: 'workspace', root: workspaceRoot }),
      onClose: after(context),
    }),
  };
}

// ── Environment variables ──

function environmentSection(context, { overview, here }) {
  const { api, workspaceRoot } = context;
  const valid = (entry) => typeof entry?.name === 'string' && entry.name && typeof entry.value === 'string';
  const own = list(here?.environment).filter(valid);
  const base = list(overview.global?.environment).filter(valid);
  const openDialog = (current) => openEnvironmentVariableDialog({
    workspaceName: workspaceName(workspaceRoot),
    current,
    taken: own.map((variable) => variable.name).filter((name) => name !== current?.name),
    inherited: (name) => base.find((variable) => variable.name === name)?.value ?? '',
    save: ({ name, value, previousName }) => api.setEnvironmentVariable({ scope: 'workspace', root: workspaceRoot, name, value, previousName }),
    onClose: after(context),
  });
  const mine = own.map((entry) => ({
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
  const every = base.map((entry) => ({
    key: `global:${entry.name}`,
    name: entry.name,
    description: entry.value,
    lines: own.some((other) => other.name === entry.name) ? [t('workspacePage.env.state.overridden')] : [],
    on: null,
    icon: VARIABLE_ICON,
    ...everywhereRemoval(entry.name, async () => (await api.removeEnvironmentVariable({ scope: 'global', name: entry.name })) ?? { ok: true }),
  }));
  return { mine, every, add: () => openDialog(null) };
}

const GRANT_SECTIONS = { programs: programSection, hosts: hostSection, environment: environmentSection };

/** Whether commands run in a sandbox here at all: programs and hosts only mean something then. */
const sandboxed = (overview) => overview.platformCapabilities?.executionSandbox !== false && overview.sandbox?.status !== 'unavailable';

/** What the *Add …* of the list on show does, as the last load left it. */
const adders = new WeakMap();

export const commandsView = createListView({
  id: 'commands',
  kind: KNOWLEDGE_REF_KINDS.COMMANDS,
  prefix: 'commands',
  settings: (source) => SETTINGS[source],
  follow: followPermissions,

  async load(context) {
    const reach = await readReach(context);
    const { source } = context.knowledge;
    if (source === 'tools') return toolSection(context, reach);
    if (!reach.overview) return null;
    const { mine, every, add, canCreate = true } = await GRANT_SECTIONS[source](context, reach);
    adders.set(context, add);
    return {
      sections: [
        { title: t('fileView.grant.thisRoom'), items: mine },
        { title: t('fileView.grant.everyRoom'), items: every },
      ],
      emptyLabel: t(`fileView.commands.empty.${source}`),
      addLabel: t(`fileView.commands.add.${source}`),
      canCreate: canCreate && (source === 'environment' || sandboxed(reach.overview)),
    };
  },

  create: {
    direct: true,
    async run(context) {
      adders.get(context)?.();
      return { ok: true };
    },
  },
});
