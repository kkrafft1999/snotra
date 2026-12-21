'use strict';

/**
 * The prompts of the permission changes that loosen a protection (#66, #980):
 * "Auto", an allow rule, a removed block, the sandbox off, hosts and program
 * allowances, a reset. Built for the language the interface speaks when they
 * open, and shown through the user-confirmation port. Moved out of
 * `ipc/tool-permission-handlers.js` with the rules that ask them (#1006).
 */

const { PERMISSION_RULE_SCOPES } = require('../../shared/contracts/tool-permissions');
const { menuPath } = require('../../shared/i18n/ui-quotes');

/**
 * @typedef {ReturnType<typeof import('../../shared/i18n').createTranslator>} Translator
 * @typedef {import('../../application/ports/user-confirmation-port').ConfirmationPrompt} ConfirmationPrompt
 * @typedef {import('../../shared/contracts/tool-permissions').PermissionRule} PermissionRule
 * @typedef {import('../../shared/contracts/tool-permissions').CommandRule} CommandRule
 * @typedef {import('../../shared/contracts/program-allowances').ProgramAllowance} ProgramAllowance
 */

// The three dialogs are built for the language the interface speaks at the
// moment they open (#353). They live only until the click, so there is nothing
// to repaint on a language change.
/**
 * "Auto" for the chat on screen — and, with a workspace open, for every new
 * chat in it (#1337), which the dialog says with the folder's path.
 *
 * @param {Translator} t
 * @param {string|null} [root]
 * @returns {ConfirmationPrompt}
 */
function autoModeDialog(t, root = null) {
  const detail = t('permissionDialog.auto.detail');
  return {
    type: 'warning',
    title: t('permissionDialog.auto.title'),
    message: t('permissionDialog.auto.title'),
    detail: root ? `${detail}\n\n${t('permissionDialog.auto.detailWorkspace', { root })}` : detail,
    buttons: [t('permissionDialog.auto.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * @param {PermissionRule} rule
 * @param {Translator} t
 * @returns {string}
 */
function ruleSubject(rule, t) {
  return rule.tool
    ? t('permissionDialog.subject.tool', { tool: rule.tool })
    : t('permissionDialog.subject.class', { riskClass: rule.riskClass });
}

/**
 * @param {PermissionRule} rule
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function allowRuleDialog(rule, t) {
  const scope = rule.scope === PERMISSION_RULE_SCOPES.GLOBAL
    ? t('permissionDialog.scope.global')
    : t('permissionDialog.scope.workspace', { root: rule.root });
  return {
    type: 'warning',
    title: t('permissionDialog.allowRule.title'),
    message: t('permissionDialog.allowRule.title'),
    // A rule for one workspace is removed on its page (#1583), one for
    // every workspace under Settings.
    detail: t(rule.scope === PERMISSION_RULE_SCOPES.GLOBAL ? 'permissionDialog.allowRule.detail' : 'permissionDialog.allowRule.detail.workspace', {
      subject: ruleSubject(rule, t),
      pattern: rule.pathPattern,
      scope,
      // Mode and page are quoted from the entries the interface renders, so
      // that the dialog names what the user will actually find.
      mode: t('permissions.mode.smart'),
      place: menuPath(t.locale, 'settings.security'),
    }),
    buttons: [t('permissionDialog.allowRule.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * @param {PermissionRule} rule
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function removeDenyRuleDialog(rule, t) {
  return {
    type: 'warning',
    title: t('permissionDialog.removeDeny.title'),
    message: t('permissionDialog.removeDeny.title'),
    detail: t('permissionDialog.removeDeny.detail', { subject: ruleSubject(rule, t), pattern: rule.pathPattern }),
    buttons: [t('permissionDialog.removeDeny.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * What a reset or a shorter pattern list takes away that protects (#514):
 * blocks, the user's sensitive path patterns, "Always ask" as a default or as
 * the mode on screen. Removing those is a loosening like deleting one deny
 * rule, so main confirms it natively and names what goes. Allow rules,
 * allowances and the sandbox opt-out going is a tightening and is not listed.
 *
 * @param {{ denyRules?: number, patterns?: string[], askAllDefaults?: number, askAllMode?: boolean }} losses
 * @param {Translator} t
 * @returns {string[]}
 */
function protectionLosses({ denyRules = 0, patterns = [], askAllDefaults = 0, askAllMode = false }, t) {
  const lines = [];
  if (denyRules > 0) lines.push(t('permissionDialog.losses.blocks', { count: denyRules }));
  if (patterns.length > 0) lines.push(t('permissionDialog.losses.patterns', { patterns: patterns.join(', ') }));
  if (askAllDefaults > 0) {
    lines.push(t('permissionDialog.losses.askAllDefaults', { count: askAllDefaults, askAll: t('permissions.mode.askAll') }));
  }
  if (askAllMode) lines.push(t('permissionDialog.losses.askAllMode', { askAll: t('permissions.mode.askAll'), smart: t('permissions.mode.smart') }));
  return lines;
}

/**
 * @param {'resetWorkspace'|'resetAll'} kind
 * @param {string[]} losses
 * @param {Translator} t
 * @param {string} [root]
 * @returns {ConfirmationPrompt}
 */
function resetDialog(kind, losses, t, root = '') {
  return {
    type: 'warning',
    title: t(`permissionDialog.${kind}.title`),
    message: t(`permissionDialog.${kind}.title`),
    detail: [
      t(`permissionDialog.${kind}.detail`, { root }),
      ...(losses.length > 0
        ? [t('permissionDialog.losses.intro'), losses.map((line) => `• ${line}`).join('\n')]
        : []),
    ].join('\n\n'),
    buttons: [t(`permissionDialog.${kind}.confirm`), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * @param {string[]} patterns
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function removePatternsDialog(patterns, t) {
  return {
    type: 'warning',
    title: t('permissionDialog.removePatterns.title'),
    message: t('permissionDialog.removePatterns.title'),
    detail: t('permissionDialog.removePatterns.detail', { patterns: patterns.join(', '), smart: t('permissions.mode.smart') }),
    buttons: [t('permissionDialog.removePatterns.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * "Always allow this command" (#121). The dialog repeats exactly what is
 * remembered — command, folder, network — because that is the whole rule:
 * a different spelling of the command is a different command.
 *
 * @param {CommandRule} rule
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function commandRuleDialog(rule, t) {
  const facts = [
    t('permissionDialog.commandRule.command', { command: rule.command }),
    t('permissionDialog.commandRule.cwd', { cwd: rule.cwd || t('permissionDialog.commandRule.cwd.root') }),
    rule.networkDomains.length > 0
      ? t('permissionDialog.commandRule.network', { domains: rule.networkDomains.join(', ') })
      : t('permissionDialog.commandRule.network.none'),
  ];
  return {
    type: 'warning',
    title: t('permissionDialog.commandRule.title'),
    message: t('permissionDialog.commandRule.title'),
    detail: t('permissionDialog.commandRule.detail', {
      facts: facts.join('\n'),
      root: rule.root,
      mode: t('permissions.mode.smart'),
      place: menuPath(t.locale, 'settings.security'),
    }),
    buttons: [t('permissionDialog.commandRule.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * "For this workspace" on a connection card (#946). The dialog repeats what
 * is kept — the hosts and the folder — because that is the whole grant.
 *
 * @param {string[]} hosts
 * @param {string} root
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function workspaceHostsDialog(hosts, root, t) {
  return {
    type: 'warning',
    title: t('permissionDialog.workspaceHosts.title'),
    message: t('permissionDialog.workspaceHosts.title'),
    detail: t('permissionDialog.workspaceHosts.detail', {
      hosts: hosts.join('\n'),
      root,
      place: menuPath(t.locale, SANDBOX_SETTING_PAGE),
    }),
    buttons: [t('permissionDialog.workspaceHosts.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * Where the sandbox switch, the program allowances and the hosts live,
 * quoted in their dialogs (#357) — Settings › Tools › Security since #1119.
 */
const SANDBOX_SETTING_PAGE = 'settings.sandbox';

/**
 * Hosts open in every workspace (#1119): only from the settings, never from a card.
 *
 * @param {string[]} hosts
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function globalHostsDialog(hosts, t) {
  return {
    type: 'warning',
    title: t('permissionDialog.globalHosts.title'),
    message: t('permissionDialog.globalHosts.title'),
    detail: t('permissionDialog.globalHosts.detail', {
      hosts: hosts.join('\n'),
      place: menuPath(t.locale, SANDBOX_SETTING_PAGE),
    }),
    buttons: [t('permissionDialog.globalHosts.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * Files or folders outside the open folder kept readable (#1461): for one
 * workspace — from a card or the settings — or, from the settings only, for
 * every workspace. Since #1519 the same for a folder kept writable, which
 * says plainly what else may change what lies there.
 *
 * @param {string[]} paths
 * @param {string|null} root  null: every workspace
 * @param {Translator} t
 * @param {'read'|'write'} [access]
 * @returns {ConfirmationPrompt}
 */
function readFoldersDialog(paths, root, t, access = 'read') {
  const what = access === 'write' ? 'writeFolders' : 'readFolders';
  const key = `permissionDialog.${what}.${root ? 'workspace' : 'global'}`;
  return {
    type: 'warning',
    title: t(`${key}.title`),
    message: t(`${key}.title`),
    detail: t(`${key}.detail`, {
      paths: paths.join('\n'),
      root: root || '',
      place: menuPath(t.locale, SANDBOX_SETTING_PAGE),
    }),
    buttons: [t(`${key}.confirm`), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * New workspaces without the sandbox (#1119).
 *
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function newWorkspaceSandboxOffDialog(t) {
  return {
    type: 'warning',
    title: t('permissionDialog.newWorkspaceSandboxOff.title'),
    message: t('permissionDialog.newWorkspaceSandboxOff.title'),
    detail: t('permissionDialog.newWorkspaceSandboxOff.detail', {
      mode: t('permissions.mode.auto'),
      place: menuPath(t.locale, SANDBOX_SETTING_PAGE),
    }),
    buttons: [t('permissionDialog.newWorkspaceSandboxOff.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * "Reset the sandbox everywhere" (#1119): only takes rights away, but all of them.
 *
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function resetSandboxDialog(t) {
  return {
    type: 'warning',
    title: t('permissionDialog.resetSandbox.title'),
    message: t('permissionDialog.resetSandbox.title'),
    detail: t('permissionDialog.resetSandbox.detail'),
    buttons: [t('permissionDialog.resetSandbox.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * @param {string} root
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function sandboxOffDialog(root, t) {
  return {
    type: 'warning',
    title: t('permissionDialog.sandboxOff.title'),
    message: t('permissionDialog.sandboxOff.title'),
    detail: t('permissionDialog.sandboxOff.detail', {
      root,
      mode: t('permissions.mode.auto'),
      place: menuPath(t.locale, SANDBOX_SETTING_PAGE),
    }),
    buttons: [t('permissionDialog.sandboxOff.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * "Auto" for every new chat in one workspace (#413).
 *
 * @param {string} root
 * @param {Translator} t
 * @returns {ConfirmationPrompt}
 */
function workspaceAutoDialog(root, t) {
  return {
    type: 'warning',
    title: t('permissionDialog.workspaceAuto.title'),
    message: t('permissionDialog.workspaceAuto.title'),
    detail: t('permissionDialog.workspaceAuto.detail', {
      root,
      mode: t('permissions.mode.auto'),
      smart: t('permissions.mode.smart'),
      place: menuPath(t.locale, 'settings.security'),
    }),
    buttons: [t('permissionDialog.workspaceAuto.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * `/Users/me/x` → `~/x`, so the dialog reads like the settings list.
 *
 * @param {string} value
 * @param {string} [homeDir]
 * @returns {string}
 */
function tildePath(value, homeDir) {
  if (!homeDir || typeof value !== 'string') return value;
  if (value === homeDir) return '~';
  return value.startsWith(`${homeDir}/`) ? `~${value.slice(homeDir.length)}` : value;
}

/**
 * What an allowance gives its program, a line each.
 *
 * @param {{ domains: string[], writePaths: string[], readPaths?: string[], trustd?: boolean,
 *   credentials?: Array<{ name: string }>, variables?: Array<{ name: string, value: string }>, script?: unknown }} entry
 * @param {Translator} t
 * @param {string} [homeDir]
 * @returns {string[]}
 */
function allowanceLines(entry, t, homeDir = '') {
  /** @type {string[]} */
  const lines = [];
  if (entry.domains.length > 0) lines.push(t('permissionDialog.allowance.domains', { domains: entry.domains.join(', ') }));
  if (entry.writePaths.length > 0) {
    lines.push(t('permissionDialog.allowance.folders', {
      folders: entry.writePaths.map((folder) => tildePath(folder, homeDir)).join(', '),
    }));
  }
  // What it may read outside the open folder (#1538), named on its own line:
  // a read folder may be a location the sandbox otherwise keeps shut, so it
  // is never folded into the writable ones.
  const readPaths = Array.isArray(entry.readPaths) ? entry.readPaths : [];
  if (readPaths.length > 0) {
    lines.push(t('permissionDialog.allowance.reads', {
      folders: readPaths.map((folder) => tildePath(folder, homeDir)).join(', '),
    }));
  }
  if (entry.trustd) lines.push(t('permissionDialog.allowance.trustd'));
  const credentials = Array.isArray(entry.credentials) ? entry.credentials : [];
  if (credentials.length > 0) {
    lines.push(t('permissionDialog.allowance.credentials', { names: credentials.map((credential) => credential.name).join(', ') }));
  }
  // Plain variables (#1554): with their values — there is nothing secret in
  // a path, and what it points at is the whole of the decision.
  const variables = Array.isArray(entry.variables) ? entry.variables : [];
  if (variables.length > 0) {
    lines.push(t('permissionDialog.allowance.variables', {
      variables: variables.map((variable) => `${variable.name}=${tildePath(String(variable.value ?? ''), homeDir)}`).join(', '),
    }));
  }
  // A helper script (#1418): what it starts shares the rights, and its content is what was confirmed.
  if (entry.script) lines.push(t('permissionDialog.allowance.script'));
  return lines;
}

/**
 * @param {ProgramAllowance} entry
 * @param {Translator} t
 * @param {string} [homeDir]
 * @param {string|null} [root]
 * @returns {ConfirmationPrompt}
 */
function programAllowanceDialog(entry, t, homeDir = '', root = null) {
  const lines = allowanceLines(entry, t, homeDir);
  const program = entry.path.split('/').pop();
  const scriptParams = entry.script
    ? {
      path: tildePath(entry.path, homeDir),
      interpreter: tildePath(entry.script.interpreter, homeDir),
      fingerprint: entry.script.sha256.slice(0, 12),
      root: root ? tildePath(root, homeDir) : '',
    }
    : null;
  const intro = scriptParams
    ? t(root ? 'permissionDialog.allowance.intro.scriptWorkspace' : 'permissionDialog.allowance.intro.script', scriptParams)
    : root
      ? t('permissionDialog.allowance.intro.workspace', { path: tildePath(entry.path, homeDir), root: tildePath(root, homeDir) })
      : t('permissionDialog.allowance.intro', { path: tildePath(entry.path, homeDir) });
  return {
    type: 'warning',
    title: t('permissionDialog.allowance.title', { program }),
    message: t('permissionDialog.allowance.title', { program }),
    detail: [
      intro,
      lines.map((line) => `• ${line}`).join('\n'),
      // One workspace's allowance is changed on its page (#1583).
      root
        ? t('permissionDialog.allowance.footer.workspace')
        : t('permissionDialog.allowance.footer', { place: menuPath(t.locale, SANDBOX_SETTING_PAGE) }),
    ].join('\n\n'),
    buttons: [t('permissionDialog.allowance.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * An environment variable for every shell and Python run of a workspace, or
 * of every workspace (#1560). Name and value in full: the value is what is
 * decided on. A name the sandbox sets for every run (TMPDIR and the caches)
 * says that it takes the sandbox's place.
 *
 * @param {{ name: string, value: string }} entry
 * @param {Translator} t
 * @param {{ homeDir?: string, root?: string|null, redirect?: boolean }} [options]
 * @returns {ConfirmationPrompt}
 */
function environmentVariableDialog(entry, t, { homeDir = '', root = null, redirect = false } = {}) {
  const title = root
    ? t('permissionDialog.environment.title.workspace', { name: entry.name })
    : t('permissionDialog.environment.title', { name: entry.name });
  const detail = [
    root
      ? t('permissionDialog.environment.intro.workspace', { root: tildePath(root, homeDir) })
      : t('permissionDialog.environment.intro'),
    `${entry.name}=${entry.value}`,
    ...(redirect ? [t('permissionDialog.environment.redirect', { name: entry.name })] : []),
    t('permissionDialog.environment.precedence'),
    root
      ? t('permissionDialog.environment.footer.workspace')
      : t('permissionDialog.environment.footer', { place: menuPath(t.locale, SANDBOX_SETTING_PAGE) }),
  ];
  return {
    type: 'warning',
    title,
    message: title,
    detail: detail.join('\n\n'),
    buttons: [t('permissionDialog.environment.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/**
 * What a workspace's setup list asks for, granted in one go (#1584): every
 * host, every program with the hosts it gets, every folder with its access —
 * each named, since the list came with the folder and the folder from
 * anyone. Only what the user ticked in the acceptance dialog is here.
 *
 * With `like`, the same for grants picked from another workspace, *Set up
 * like…* (#1585): only the words around them differ.
 *
 * @param {{ root: string, name?: string, hosts: string[],
 *   programs: Array<{ name: string, path: string, domains: string[] }>,
 *   folders: Array<{ path: string, write?: boolean }>, like?: string }} grants
 * @param {Translator} t
 * @param {string} [homeDir]
 * @returns {ConfirmationPrompt}
 */
function setupListDialog({ root, name = '', hosts, programs, folders, like = '' }, t, homeDir = '') {
  const shownRoot = tildePath(root, homeDir);
  const intro = { name: name || root.split(/[\\/]/).pop() || root, root: shownRoot, like };
  const sections = [t(like ? 'permissionDialog.setUpLike.intro' : 'permissionDialog.setupList.intro', intro)];
  if (hosts.length > 0) sections.push(`${t('permissionDialog.setupList.hosts')}\n${hosts.join('\n')}`);
  if (programs.length > 0) {
    sections.push(`${t('permissionDialog.setupList.programs')}\n${programs
      .map((program) => t('permissionDialog.setupList.program', {
        program: program.name,
        path: tildePath(program.path, homeDir),
        hosts: program.domains.join(', '),
      }))
      .join('\n')}`);
  }
  const reads = folders.filter((folder) => folder.write !== true).map((folder) => tildePath(folder.path, homeDir));
  const writes = folders.filter((folder) => folder.write === true).map((folder) => tildePath(folder.path, homeDir));
  if (reads.length > 0) sections.push(`${t('permissionDialog.setupList.read')}\n${reads.join('\n')}`);
  if (writes.length > 0) sections.push(`${t('permissionDialog.setupList.write')}\n${writes.join('\n')}`);
  sections.push(t('permissionDialog.setupList.footer'));
  return {
    type: 'warning',
    title: t(like ? 'permissionDialog.setUpLike.title' : 'permissionDialog.setupList.title'),
    message: t(like ? 'permissionDialog.setUpLike.title' : 'permissionDialog.setupList.title'),
    detail: sections.join('\n\n'),
    buttons: [t('permissionDialog.setupList.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

/** As many allow rules as the confirmation of a move spells out; Snotra lists every one before. */
const MAX_NAMED_RULES = 20;

/**
 * A workspace's grants carried from a folder that is gone to the open one
 * (#1585): every host, program, folder and loosening named, since the open
 * folder may be a copy that only carries the same id.
 *
 * @param {{ from: string, to: string,
 *   holdings: import('./tool-policy-workspace-move').WorkspacePolicyHoldings }} move
 * @param {Translator} t
 * @param {string} [homeDir]
 * @returns {ConfirmationPrompt}
 */
function moveWorkspaceDialog({ from, to, holdings }, t, homeDir = '') {
  const sections = [t('permissionDialog.moveWorkspace.intro', { from: tildePath(from, homeDir), to: tildePath(to, homeDir) })];
  if (holdings.hosts.length > 0) sections.push(`${t('permissionDialog.setupList.hosts')}\n${holdings.hosts.join('\n')}`);
  if (holdings.programs.length > 0) {
    sections.push(`${t('permissionDialog.moveWorkspace.programs')}\n${holdings.programs
      .map((program) => {
        const name = `${program.path.split(/[\\/]/).pop() || program.path} (${tildePath(program.path, homeDir)})`;
        return `${name}\n${allowanceLines(program, t, homeDir).map((line) => `• ${line}`).join('\n')}`;
      })
      .join('\n')}`);
  }
  const reads = holdings.folders.filter((folder) => !folder.write).map((folder) => tildePath(folder.path, homeDir));
  const writes = holdings.folders.filter((folder) => folder.write).map((folder) => tildePath(folder.path, homeDir));
  if (reads.length > 0) sections.push(`${t('permissionDialog.setupList.read')}\n${reads.join('\n')}`);
  if (writes.length > 0) sections.push(`${t('permissionDialog.setupList.write')}\n${writes.join('\n')}`);
  /** @type {string[]} */
  const more = [];
  if (holdings.sandboxOff) more.push(t('permissionDialog.moveWorkspace.sandboxOff'));
  if (holdings.mode === 'auto') more.push(t('permissionDialog.moveWorkspace.modeAuto'));
  if (more.length > 0) sections.push(more.join('\n'));
  if (holdings.allowed.length > 0) {
    // Remembered commands can be many; the app's own dialog lists every one.
    const shown = holdings.allowed.slice(0, MAX_NAMED_RULES).map((rule) => {
      if (!rule.command) return `${ruleSubject(/** @type {any} */ (rule), t)}: ${rule.pathPattern}`;
      const hosts = rule.networkDomains || [];
      return hosts.length > 0 ? `${rule.command} → ${hosts.join(', ')}` : rule.command;
    });
    const left = holdings.allowed.length - shown.length;
    if (left > 0) shown.push(t.plural('permissionDialog.moveWorkspace.moreRules', left, { count: left }));
    sections.push(`${t('permissionDialog.moveWorkspace.allowed')}\n${shown.join('\n')}`);
  }
  if (holdings.variables.length > 0) {
    sections.push(`${t('permissionDialog.moveWorkspace.variables')}\n${holdings.variables.map((entry) => `${entry.name}=${entry.value}`).join('\n')}`);
  }
  sections.push(t('permissionDialog.moveWorkspace.footer'));
  return {
    type: 'warning',
    title: t('permissionDialog.moveWorkspace.title'),
    message: t('permissionDialog.moveWorkspace.title'),
    detail: sections.join('\n\n'),
    buttons: [t('permissionDialog.moveWorkspace.confirm'), t('permissionDialog.cancel')],
    defaultId: 1,
    cancelId: 1,
  };
}

module.exports = {
  setupListDialog,
  moveWorkspaceDialog,
  environmentVariableDialog,
  autoModeDialog,
  allowRuleDialog,
  removeDenyRuleDialog,
  sandboxOffDialog,
  workspaceAutoDialog,
  commandRuleDialog,
  workspaceHostsDialog,
  globalHostsDialog,
  readFoldersDialog,
  newWorkspaceSandboxOffDialog,
  resetSandboxDialog,
  programAllowanceDialog,
  resetDialog,
  removePatternsDialog,
  protectionLosses,
};
