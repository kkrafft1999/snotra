// Autonomy and security, as lists in the preview (#1691, #1696): on top what
// new chats here start with and what holds for every run — mode, model, sandbox,
// phone access —, below it the allowances and blocks, and what was allowed for
// one chat. The global list has the allowances and blocks of every workspace,
// and the ways to start over. The values are the rows of the kit's page and go
// through the calls of its menus, so main asks and checks as it does there.

import contracts from '../generated/contracts.js';
import { getLocale, t, tPlural } from '../i18n.js';
import { createListView } from './list-view.js';
import { cancellable, followPermissions, segmentedChoice } from './reach-items.js';
import { alsoHere } from './room-switches.js';
import { settingRows } from '../utils/workspace-page-view.js';
import { applyMenuItem } from '../utils/workspace-changes.js';
import { autonomyRows, autonomySentence } from '../utils/autonomy-view.js';
import { describeSandboxStatus } from '../utils/sandbox-status-view.js';
import { integrityWarning, revealed, riskClassLabel, sessionGrantGroups } from '../utils/tool-approval-view.js';
import { describeSystemLine } from '../utils/tool-security-view.js';
import { workspaceStateBadge } from '../components/WorkspacePage.js';
import { openWorkspaceRuleDialog } from '../components/WorkspaceRuleDialog.js';

const { APP_LOCALES, KNOWLEDGE_REF_KINDS, PERMISSION_RULE_EFFECTS, PERMISSION_RULE_SCOPES, isCommandRule } = contracts;

const line = (paths) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false">${paths}</svg>`;
const MODE_ICON = line('<path d="M4 17a9 9 0 1 1 16 0"/><path d="m12 14 4-5"/><circle cx="12" cy="14.500" r="1"/>');
const MODEL_ICON = line('<path d="m12 3 8 4.500v9L12 21l-8-4.500v-9Z"/><path d="m4 7.500 8 4.500 8-4.500M12 12v9"/>');
const SHIELD_ICON = line('<path d="M12 3 5 6v5.500c0 4.300 2.900 7.700 7 9.500 4.100-1.800 7-5.200 7-9.500V6Z"/>');
const CHECK_ICON = line('<path d="m5 12.500 4.500 4.500L19 7.500"/>');
const CHAT_ICON = line('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>');
const RESET_ICON = line('<path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500"/><path d="M4 4v4.500h4.500"/>');
const BLOCK_ICON = line('<circle cx="12" cy="12" r="8.500"/><path d="m6 6 12 12"/>');

const MODELS_PLACE = { panel: 'models' };
const REMOTE_PLACE = { panel: 'remote' };

function el(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text ?? '';
  return node;
}

const list = (value) => (Array.isArray(value) ? value : []);
const workspaceName = (root) => String(root || '').split(/[\\/]/).filter(Boolean).pop() || '';

/** A link to where something is set up once. */
const setUpLink = (context, label, place) => ({
  label,
  always: true,
  async run() {
    context.openSettings?.({ ...place });
    return { ok: true };
  },
});

// ── The values of this workspace ──

/** The item of the row's menu, carried out as the kit does it; a dialog the user closed is no failure. */
const applied = async ({ api, workspaceRoot }, row, item) => cancellable(await applyMenuItem(api, workspaceRoot, row, item));

/** The lists whose lines on each kind of call are unfolded, for as long as they are mounted. */
const unfolded = new WeakSet();

/** What the mode means here: a sentence, and on request a line for each kind of call. */
function autonomy(context, security, redraw) {
  const say = el('p', 'rule-entry__desc list-choice__about autonomy__sentence', `${autonomySentence(security)} `);
  const open = unfolded.has(context);
  const toggle = el('button', 'memory-view__link', t(open ? 'fileView.settings.mode.less' : 'fileView.settings.mode.more'));
  toggle.type = 'button';
  toggle.dataset.focusKey = 'autonomy';
  toggle.setAttribute('aria-expanded', String(open));
  toggle.addEventListener('click', () => {
    if (open) unfolded.delete(context);
    else unfolded.add(context);
    redraw();
  });
  say.append(toggle);
  if (!open) return [say];
  const rows = el('ul', 'autonomy__rows');
  for (const { name, status, state, reason, exceptions } of autonomyRows(security)) {
    const row = el('li', 'autonomy__row');
    row.append(
      el('span', 'autonomy__name', name),
      el('span', `autonomy__state autonomy__state--${status}`, state),
      el('span', 'autonomy__reason', [reason, exceptions].filter(Boolean).join(' ')),
    );
    rows.append(row);
  }
  return [say, rows];
}

function modeItem(context, row, { security }) {
  const items = row.menu?.items ?? [];
  return {
    icon: MODE_ICON,
    description: t('fileView.settings.mode.about'),
    extra({ act, redraw }) {
      const box = segmentedChoice({
        id: 'default-mode',
        label: row.name,
        labelHidden: true,
        about: '',
        options: items.map((item) => ({ value: item.value, text: item.label, checked: item.checked })),
        choose: (value) => act(() => applied(context, row, items.find((item) => item.value === value))),
      });
      if (security) box.append(...autonomy(context, security, redraw));
      return box;
    },
  };
}

/** The models that are set up, before them the one chosen last: that is no choice of this workspace's own. */
function modelSelect(context, row, act) {
  const items = row.menu?.items ?? [];
  const models = items.filter((item) => typeof item.checked === 'boolean');
  const own = row.scope === 'here';
  const select = document.createElement('select');
  select.className = 'modal-input list-choice__select';
  select.dataset.focusKey = 'default-model';
  select.setAttribute('aria-label', row.name);
  const option = (value, text, lang = '') => {
    const node = document.createElement('option');
    node.value = value;
    node.textContent = text;
    if (lang) node.lang = lang;
    select.append(node);
    return node;
  };
  option('', row.lastChoice ? t('fileView.settings.model.last.named', { model: row.lastChoice }) : t('fileView.settings.model.last'));
  for (const model of models) option(model.value, model.label, model.labelLang || APP_LOCALES.EN);
  const picked = models.find((model) => model.checked);
  if (own && !picked) option('gone', t('workspacePage.state.modelGone')).disabled = true;
  select.value = own ? picked?.value ?? 'gone' : '';
  select.addEventListener('change', () => {
    const item = select.value ? models.find((model) => model.value === select.value) : items.find((candidate) => candidate.value === null);
    if (item) act(() => applied(context, row, item));
  });
  const box = document.createElement('div');
  box.className = 'list-choice';
  box.append(select);
  return box;
}

function modelItem(context, row) {
  const any = (row.menu?.items ?? []).length > 0;
  const gone = row.state.kind === 'attention';
  return {
    icon: MODEL_ICON,
    // Which one that is without a choice here, the select says itself.
    description: gone ? '' : t('fileView.settings.model.about'),
    alert: gone ? row.description : '',
    extra: any ? ({ act }) => modelSelect(context, row, act) : null,
    links: any ? [] : [setUpLink(context, t('fileView.settings.model.setUp'), MODELS_PLACE)],
  };
}

/** The shield that says whether runs are isolated: never the colour alone (ui-design-tokens.md). */
const shield = ({ state }) => () => workspaceStateBadge(state.kind, state.text, state.sign ?? null);

function sandboxItem(context, row, { overview, workspace }) {
  const [flip] = row.menu?.items ?? [];
  if (!flip) return { icon: SHIELD_ICON, description: t('fileView.settings.sandbox.unavailable'), extra: shield(row) };
  const off = workspace?.sandboxOff === true;
  // On, and still not isolated: something is missing on this computer, and what.
  const status = off ? null : describeSandboxStatus(overview.sandbox, true);
  // Off is stored encrypted: where nothing can be, the switch would only lead to a refusal.
  const locked = !off && overview.platformCapabilities?.secureStorage === false;
  return {
    description: t(off ? 'fileView.settings.sandbox.off' : 'fileView.settings.sandbox.on'),
    alert: status?.isWarning ? status.text : '',
    lines: locked ? [t('settings.sandbox.workspace.needsEncryption')] : [],
    on: !off,
    disabled: locked,
    switchLabel: t('fileView.settings.sandbox.switch'),
    toggle: () => applied(context, row, flip),
    extra: shield(row),
  };
}

function phoneItem(context, row) {
  const [flip] = row.menu?.items ?? [];
  return {
    description: row.description,
    on: row.state.kind === 'on',
    disabled: !flip,
    switchLabel: t('fileView.settings.phone.switch'),
    toggle: () => applied(context, row, flip),
    links: row.link ? [setUpLink(context, t('fileView.settings.phone.setUp'), REMOTE_PLACE)] : [],
  };
}

const ITEMS = { mode: modeItem, model: modelItem, sandbox: sandboxItem, phone: phoneItem };

async function valueItems(context, { permissions, overview }) {
  const { api, workspaceRoot: root } = context;
  const [config, llm, releases, developer, security] = await Promise.all([
    api.getChatConfiguration({ invokedSkills: [], scope: 'workspace' }),
    api.getLLMState?.(),
    api.remote?.getReleases?.(),
    api.developerMode?.get?.(),
    api.getSecurityOverview?.(),
  ]);
  const workspace = list(overview?.workspaces).find((entry) => entry?.root === root) ?? null;
  const sources = { root, permissions, workspace, overview, releases, config, llm, developer: developer?.on === true, security: security?.classes ? security : null };
  return settingRows(sources).map((row) => ({ key: row.id, name: row.name, plainName: true, on: null, ...ITEMS[row.id](context, row, sources) }));
}

// ── Allowances and blocks ──

/** What a rule is about: a remembered command by its own line, the others in words. */
function ruleWords(rule) {
  const effect = t(rule.effect === PERMISSION_RULE_EFFECTS.ALLOW ? 'fileView.settings.rules.allowed' : 'fileView.settings.rules.blocked');
  const says = (...parts) => [effect, ...parts.filter(Boolean)].join(' · ');
  if (isCommandRule(rule)) {
    const hosts = list(rule.networkDomains).join(', ');
    return {
      // The model wrote it once: what would not be seen in it is shown, as on its card.
      name: revealed(rule.command),
      codeName: true,
      description: says(
        rule.cwd && t('fileView.settings.rules.in', { cwd: revealed(rule.cwd) }),
        hosts && t('fileView.settings.rules.network', { domains: hosts }),
      ),
    };
  }
  const pattern = rule.pathPattern || '**';
  return {
    name: rule.tool ? t('fileView.settings.rules.tool', { tool: rule.tool }) : t('fileView.settings.rules.class', { label: riskClassLabel(rule.riskClass) }),
    plainName: true,
    description: says(pattern === '**' ? t('permissions.rule.allPaths') : pattern),
  };
}

function ruleItem({ api }, rule, global) {
  const words = ruleWords(rule);
  const allows = rule.effect === PERMISSION_RULE_EFFECTS.ALLOW;
  const command = isCommandRule(rule);
  // A block is asked about by main, natively: a second question in the row would only repeat it.
  let confirm = null;
  if (allows && global) confirm = t('fileView.grant.removeEverywhere');
  else if (command) confirm = t('fileView.settings.rules.askCommand');
  const { effect, scope, tool, riskClass, pathPattern } = rule;
  return {
    key: `rule:${rule.id}`,
    ...words,
    on: null,
    icon: allows ? CHECK_ICON : BLOCK_ICON,
    removeLabel: t('fileView.grant.remove'),
    confirm,
    confirmLabel: t('fileView.grant.remove'),
    async remove() {
      const answer = cancellable(await api.removeToolPermissionRule(rule.id));
      if (!answer?.ok) return answer;
      return {
        ok: true,
        said: () => t('fileView.settings.rules.removed'),
        // A command is only ever remembered from its own card (#121), so it was asked about instead.
        undo: confirm ? null : async () => cancellable(await api.addToolPermissionRule({ effect, scope, tool, riskClass, pathPattern })),
      };
    },
  };
}

function ruleSection(context, permissions, global) {
  const { api, workspaceRoot } = context;
  const rules = list(global ? permissions.globalRules : permissions.workspaceRules);
  const own = global ? '-user' : '';
  return {
    key: 'rules',
    title: t(global ? 'workspacePage.group.permissionRules' : 'fileView.settings.rules.own'),
    about: t(`fileView.settings.rules.about${own}`),
    items: rules.map((rule) => ruleItem(context, rule, global)),
    empty: t(`fileView.settings.rules.empty${own}`),
    add: {
      label: t('fileView.settings.rules.add'),
      async run() {
        const config = await api.getChatConfiguration({ invokedSkills: [], scope: 'workspace' });
        openWorkspaceRuleDialog({
          workspaceName: global ? null : workspaceName(workspaceRoot),
          tools: [...new Set(list(config?.tools).map((tool) => tool?.name).filter(Boolean))].sort(),
          save: (rule) => api.addToolPermissionRule({ ...rule, scope: global ? PERMISSION_RULE_SCOPES.GLOBAL : PERMISSION_RULE_SCOPES.WORKSPACE }),
          async onClose({ saved }) {
            await context.reload();
            if (saved) context.changed?.();
            // Drawn anew behind the dialog: the keyboard goes back to where it was opened.
            document.querySelector('.memory-view [data-focus-key="add:rules"]')?.focus();
          },
        });
        return { ok: true };
      },
    },
  };
}

// ── What was allowed for one chat ──

/** *Allow for this session* (#447): it ends with the chat; here it can end sooner. */
function grantSection({ api }, permissions) {
  const formatTime = (ms) => new Intl.DateTimeFormat(getLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  const items = sessionGrantGroups(permissions.sessionGrants, { formatTime }).flatMap((group) => group.items.map((grant) => ({
    key: `grant:${grant.id}`,
    name: grant.text,
    plainName: true,
    description: [group.label, grant.meta].filter(Boolean).join(' · '),
    on: null,
    icon: CHAT_ICON,
    removeLabel: t('settings.grants.revoke'),
    async remove() {
      const answer = cancellable(await api.revokeToolSessionGrant(grant.id));
      return answer?.ok ? { ok: true, said: () => t('settings.grants.revoked') } : answer;
    },
  })));
  const revokeAll = ({ act }) => {
    const button = el('button', 'memory-view__link', t('settings.grants.revokeAll'));
    button.type = 'button';
    button.dataset.focusKey = 'grants:all';
    button.addEventListener('click', () => act(async () => {
      const answer = cancellable(await api.clearToolSessionGrants());
      return answer?.ok ? { ok: true, said: () => t('settings.grants.revokedAll') } : answer;
    }));
    return button;
  };
  return items.length ? [{
    key: 'grants', title: t('settings.grants.heading'), about: t('settings.grants.note'), items, head: items.length > 1 ? revokeAll : null,
  }] : [];
}

// ── Starting over ──

/** Both ask with a dialog of the system, since nothing brings back what they remove. */
function resetSection({ api }) {
  const item = (key, name, description, run) => ({
    key: `reset:${key}`,
    name,
    plainName: true,
    description,
    on: null,
    icon: RESET_ICON,
    links: [{
      label: t('settings.reset.running'),
      always: true,
      async run() {
        const answer = cancellable(await run());
        return answer?.ok ? { ok: true, said: () => t('fileView.settings.reset.done') } : answer;
      },
    }],
  });
  return {
    key: 'reset',
    title: t('settings.reset.heading'),
    items: [
      item('sandbox', t('toolSecurity.reset.all'), t('toolSecurity.reset.allDesc'), () => api.resetSandboxEverywhere()),
      item('all', t('permissions.reset.all'), t('permissions.reset.all.desc'), () => api.resetAllToolPermissions()),
    ],
  };
}

// ── The lists ──

/** What the sandbox does whatever is chosen, and how it stands on this computer. */
function sandboxNotes(overview) {
  const facts = overview.platformCapabilities?.executionSandbox === false ? [] : ['closed', 'open', 'notCovered'];
  return {
    title: t('toolSecurity.base'),
    items: [
      ...facts.map((key) => ({ key, name: t(`toolSecurity.base.${key}`), text: t(`toolSecurity.base.${key}Text`) })),
      { key: 'system', name: t('toolSecurity.base.system'), text: describeSystemLine(overview) },
    ],
  };
}

/** Phone access changes on a way of its own; the rest comes with the permissions. */
function follow(context, reload) {
  const offs = [followPermissions(context, reload), context.api.remote?.onReleasesChanged?.(() => reload())];
  return () => { for (const off of offs) off?.(); };
}

export const settingsView = createListView({
  id: 'settings',
  kind: KNOWLEDGE_REF_KINDS.SETTINGS,
  prefix: 'settings',
  follow,

  async load(context) {
    const { api, knowledge } = context;
    const global = knowledge.source === 'user';
    const [permissions, overview] = await Promise.all([api.getToolPermissionState(), api.getSandboxOverview()]);
    if (!permissions || !overview) return null;
    const note = integrityWarning(permissions.integrity) || null;
    if (global) return { sections: [ruleSection(context, permissions, true), resetSection(context)], canCreate: false, note };
    const items = await valueItems(context, { permissions, overview });
    const everywhere = list(permissions.globalRules).length;
    const also = alsoHere(context, KNOWLEDGE_REF_KINDS.SETTINGS, everywhere ? [tPlural('fileView.global.settings.count', everywhere)] : []);
    return {
      sections: [
        { key: 'switches', title: t('fileView.global.switches'), items: also ? [...items, also] : items },
        ruleSection(context, permissions, false),
        ...grantSection(context, permissions),
      ],
      canCreate: false,
      note,
      notes: sandboxNotes(overview),
    };
  },
});
