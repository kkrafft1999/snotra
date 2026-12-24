// Settings › All workspaces › Overview (#1583, concept section 7): which
// skill, tool, host and MCP server applies in which workspace, sorted by the
// kinds of the workspace page (#1681). The base
// kit is the grey column; every other column is a workspace, its header the
// way to its page. Every cell can be switched where it can be switched at
// all: a click goes through the same calls as the workspace page and the
// base kit's pages, and main confirms what loosens, as there.
//
// The table is a grid (WAI-ARIA APG): one cell takes Tab, the arrow keys,
// Home and End move between cells, Space and Enter switch.

import { t, tMessage } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { mcpServerPayload } from '../utils/mcp-server-payload.js';
import { CELL_ACTIONS, describeWorkspacesOverview } from '../utils/workspaces-overview-view.js';
import contracts from '../generated/contracts.js';
import { workspaceIcon } from './WorkspacePage.js';
import { furnishingSymbol } from './WorkspaceSign.js';

const { EXECUTION_TOOL_PREFS, SKILL_STATUS } = contracts;

/** The symbol of a kind next to its heading, in px. */
const SECTION_SYMBOL_PX = 20;

const STATE_ICONS = Object.freeze({ on: 'check', here: 'pin', readOnly: 'eye', offHere: 'pinOff', partly: 'partly' });

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The signs of the workspace page, so a row reads the same in both places. */
function icon(name) {
  const span = workspaceIcon(name, 14);
  span.classList.add('wso-icon');
  return span;
}

/** A stable id for an element built from a row or column key. */
function idOf(prefix, key) {
  return `${prefix}-${String(key).replace(/[^A-Za-z0-9_-]/g, (c) => `_${c.charCodeAt(0).toString(16)}`)}`;
}

/**
 * @param {object} deps
 * @param {any} deps.api
 * @param {(root: string) => void} [deps.openWorkspace]  opens a workspace's page
 */
export function initWorkspacesOverview({ api, openWorkspace = () => {} }) {
  const host = document.getElementById('settings-workspaces-overview');
  const errorEl = document.getElementById('settings-workspaces-error');
  const announcer = document.getElementById('settings-workspaces-announcer');
  if (!host || typeof api?.getSandboxOverview !== 'function') {
    return { open: async () => {}, close() {}, refresh: async () => {} };
  }

  let model = null;
  let isOpen = false;
  let requestSeq = 0;
  let drawnKey = '';
  /** The cell whose call is on its way: it takes no second press. */
  let busyKey = null;
  /** The cell that takes Tab: `row|column`. */
  let current = null;
  /** Hosts shown since the page opened: one closed everywhere keeps its row. */
  const seenHosts = new Set();
  const unsubscribe = [];

  function showError(text) {
    if (!errorEl) return;
    errorEl.textContent = text || '';
    errorEl.classList.toggle('hidden', !text);
  }

  function announce(text) {
    if (announcer) announcer.textContent = text || '';
  }

  async function read() {
    // A source that cannot be read leaves its rows out; without the
    // preferences or the workspaces the page says it could not read.
    const call = (fn, ...args) => (typeof fn === 'function'
      ? Promise.resolve().then(() => fn(...args)).catch((error) => {
        console.warn('[workspaces overview] a source could not be read:', error?.message ?? error);
        return null;
      })
      : null);
    const [prefs, config, catalog, skills, overview] = await Promise.all([
      call(api.getUIPrefs),
      call(api.getChatConfiguration, { invokedSkills: [], scope: 'workspace' }),
      call(api.getMcpCatalog),
      call(api.getSkillCatalog),
      call(api.getSandboxOverview),
    ]);
    if (!prefs || !overview || !Array.isArray(overview.workspaces)) return null;
    return { prefs, config, catalog, skills, overview };
  }

  async function refresh() {
    const seq = ++requestSeq;
    const sources = await read();
    if (seq !== requestSeq || !isOpen) return;
    if (!sources) {
      showError(t('workspacesOverview.unreadable'));
      return;
    }
    showError('');
    for (const name of Array.isArray(sources.overview.global?.hosts) ? sources.overview.global.hosts : []) seenHosts.add(name);
    for (const ws of sources.overview.workspaces) {
      for (const name of Array.isArray(ws?.hosts) ? ws.hosts : []) seenHosts.add(name);
    }
    model = describeWorkspacesOverview({ ...sources, seenHosts: [...seenHosts].filter((name) => typeof name === 'string') });
    const key = JSON.stringify(model);
    if (key === drawnKey) return;
    drawnKey = key;
    render();
  }

  // ── Drawing ────────────────────────────────────────────────────────────

  const cellKey = (row, column) => `${row}|${column}`;

  function columnHead(column) {
    const th = el('th', `wso-col${column.base ? ' wso-col--base' : ''}${column.missing ? ' wso-col--missing' : ''}`);
    th.scope = 'col';
    const nameId = idOf('wso-col', column.key);
    if (column.base || column.missing) {
      const name = el('span', 'wso-col__name', column.name);
      name.id = nameId;
      th.append(name);
    } else {
      // The header leads to the workspace's page (concept section 7).
      const open = el('button', 'wso-col__open');
      open.type = 'button';
      open.dataset.cell = cellKey('#head', column.key);
      open.tabIndex = -1;
      open.title = column.path;
      const name = el('span', 'wso-col__name', column.name);
      name.id = nameId;
      open.append(name, icon('open'));
      // The name first, as shown; the rest says where it leads (WCAG 2.5.3).
      open.setAttribute('aria-label', t('workspacesOverview.column.openLabel', { name: column.name }));
      open.addEventListener('click', () => openWorkspace(column.root));
      th.append(open);
    }
    if (column.sub) th.append(el('span', 'wso-col__sub', column.sub));
    if (column.missing) {
      const forget = el('button', 'wso-col__forget', t('toolSecurity.ws.remove'));
      forget.type = 'button';
      forget.tabIndex = -1;
      forget.dataset.cell = cellKey('#forget', column.key);
      forget.setAttribute('aria-label', t('toolSecurity.ws.removeLabel', { root: column.path }));
      forget.addEventListener('click', () => forgetWorkspace(column));
      th.append(forget);
    }
    return th;
  }

  function cellNode(row, column, cell) {
    const td = el('td', `wso-cell${column.base ? ' wso-cell--base' : ''}`);
    const state = el('span', `wso-state wso-state--${cell.kind}`);
    const textId = idOf('wso-text', cellKey(row.id, column.key));
    if (STATE_ICONS[cell.kind]) state.append(icon(STATE_ICONS[cell.kind]));
    const words = el('span', 'wso-state__text', cell.text);
    words.id = textId;
    state.append(words);
    if (!cell.action) {
      // Not switched here: an inherited host, a folder that is gone.
      if (cell.inherited) state.title = t('workspacesOverview.cell.inherited');
      td.append(state);
      return td;
    }
    const button = el('button', 'wso-switch');
    button.type = 'button';
    button.tabIndex = -1;
    button.setAttribute('role', 'checkbox');
    button.setAttribute('aria-checked', String(cell.checked));
    button.setAttribute('aria-labelledby', `${idOf('wso-row', row.id)} ${idOf('wso-col', column.key)} ${textId}`);
    button.dataset.cell = cellKey(row.id, column.key);
    if (busyKey === button.dataset.cell) button.setAttribute('aria-disabled', 'true');
    button.append(state);
    button.addEventListener('click', () => switchCell(row, column, cell, button.dataset.cell));
    td.append(button);
    return td;
  }

  function render() {
    if (!model) return;
    const focusedCell = host.contains(document.activeElement) ? document.activeElement?.dataset?.cell : null;
    const nodes = [];
    if (model.empty) nodes.push(el('p', 'settings-security-note wso-empty', t('workspacesOverview.empty')));
    const scroll = el('div', 'wso-scroll');
    const table = el('table', 'wso');
    table.setAttribute('role', 'grid');
    table.setAttribute('aria-labelledby', 'settings-workspaces-title');
    table.setAttribute('aria-describedby', 'settings-workspaces-intro');
    const thead = el('thead');
    const headRow = el('tr');
    const corner = el('th', 'wso-corner');
    corner.scope = 'col';
    corner.append(el('span', 'visually-hidden', t('workspacesOverview.corner')));
    headRow.append(corner, ...model.columns.map(columnHead));
    thead.append(headRow);
    const tbody = el('tbody');
    for (const section of model.sections) {
      const sectionRow = el('tr', 'wso-section');
      const label = el('th', 'wso-section__label');
      const symbol = furnishingSymbol(section.symbol, { size: SECTION_SYMBOL_PX });
      label.append(...(symbol ? [symbol] : []), el('span', '', section.label));
      label.scope = 'colgroup';
      label.colSpan = model.columns.length + 1;
      sectionRow.append(label);
      tbody.append(sectionRow);
      for (const row of section.rows) {
        const tr = el('tr', 'wso-row');
        const head = el('th', 'wso-row__head');
        head.scope = 'row';
        const name = el(row.code ? 'code' : 'span', 'wso-row__name', row.name);
        name.id = idOf('wso-row', row.id);
        head.append(name);
        if (row.detail) head.title = row.detail;
        tr.append(head);
        model.columns.forEach((column, i) => tr.append(cellNode(row, column, row.cells[i])));
        tbody.append(tr);
      }
    }
    table.append(thead, tbody);
    scroll.append(table);
    nodes.push(scroll);
    host.replaceChildren(...nodes);
    // One cell takes Tab: the one the keyboard was on, else the first.
    const cells = focusables();
    const target = cells.find((node) => node.dataset.cell === (focusedCell || current)) || cells[0] || null;
    if (target) {
      target.tabIndex = 0;
      current = target.dataset.cell;
      if (focusedCell) target.focus({ preventScroll: true });
    }
  }

  function focusables() {
    return [...host.querySelectorAll('[data-cell]')];
  }

  /** The grid's keys: arrows between cells, Home and End along the row (APG grid). */
  host.addEventListener('keydown', (e) => {
    const from = e.target.closest?.('[data-cell]');
    if (!from || e.altKey || e.metaKey) return;
    const table = host.querySelector('table.wso');
    if (!table) return;
    const rows = [...table.rows].filter((row) => row.querySelector('[data-cell]'));
    const cellsOf = (row) => [...row.cells];
    const rowNode = from.closest('tr');
    const r = rows.indexOf(rowNode);
    const c = cellsOf(rowNode).indexOf(from.closest('td, th'));
    let target = null;
    const pick = (row, col, step) => {
      // The nearest cell in the direction that can take the keyboard.
      const cells = cellsOf(row);
      for (let i = col; i >= 0 && i < cells.length; i += step) {
        const node = cells[i]?.querySelector('[data-cell]');
        if (node) return node;
      }
      return null;
    };
    const vertical = (step) => {
      for (let i = r + step; i >= 0 && i < rows.length; i += step) {
        const node = cellsOf(rows[i])[c]?.querySelector('[data-cell]');
        if (node) return node;
      }
      return null;
    };
    if (e.key === 'ArrowRight') target = pick(rowNode, c + 1, 1);
    else if (e.key === 'ArrowLeft') target = pick(rowNode, c - 1, -1);
    else if (e.key === 'ArrowDown') target = vertical(1);
    else if (e.key === 'ArrowUp') target = vertical(-1);
    else if (e.key === 'Home') target = e.ctrlKey ? focusables()[0] : pick(rowNode, 0, 1);
    else if (e.key === 'End') target = e.ctrlKey ? focusables().at(-1) : pick(rowNode, cellsOf(rowNode).length - 1, -1);
    else return;
    e.preventDefault();
    if (!target) return;
    for (const node of focusables()) node.tabIndex = -1;
    target.tabIndex = 0;
    current = target.dataset.cell;
    target.focus();
  });

  // ── Switching ──────────────────────────────────────────────────────────

  /** The base kit's tool switches, as Settings › Autonomy writes them. */
  async function setBaseTools(names, on) {
    const prefs = await api.getUIPrefs();
    const disabled = Array.isArray(prefs?.disabledTools) ? prefs.disabledTools : [];
    const patch = {
      disabledTools: on ? disabled.filter((name) => !names.includes(name)) : [...new Set([...disabled, ...names])],
    };
    const execution = new Map();
    if (on) {
      for (const name of names) {
        const pref = Object.prototype.hasOwnProperty.call(EXECUTION_TOOL_PREFS, name) ? EXECUTION_TOOL_PREFS[name] : null;
        if (!pref) continue;
        patch[pref] = true;
        execution.set(pref, name);
      }
    }
    const saved = await api.setUIPrefs(patch);
    if (!saved || typeof saved !== 'object') return { ok: false };
    const declined = (Array.isArray(saved.notConfirmed) ? saved.notConfirmed : []).map((pref) => execution.get(pref)).filter(Boolean);
    return { ok: true, notConfirmed: declined };
  }

  async function apply(action) {
    switch (action.type) {
      case CELL_ACTIONS.SCOPE: {
        const declined = [];
        for (const step of action.steps) {
          const answer = await api.setWorkspaceScope({ root: action.root, kind: action.kind, names: step.names, scope: step.scope });
          if (!answer?.ok) return answer;
          if (Array.isArray(answer.notConfirmed)) declined.push(...answer.notConfirmed);
        }
        return { ok: true, notConfirmed: declined };
      }
      case CELL_ACTIONS.BASE_TOOLS:
        return setBaseTools(action.names, action.on);
      case CELL_ACTIONS.BASE_MCP: {
        const catalog = await api.getMcpCatalog();
        const server = (Array.isArray(catalog?.servers) ? catalog.servers : []).find((entry) => entry?.id === action.id);
        if (!server) return { ok: false };
        const answer = await api.saveMcpServer(mcpServerPayload(server, { enabled: action.on }));
        return answer?.ok ? { ok: true } : { ok: false, error: answer?.errors?.[0] || answer?.error, code: answer?.code, reason: answer?.reason };
      }
      case CELL_ACTIONS.BASE_SKILL: {
        const catalog = await api.getSkillCatalog();
        // An unreadable catalogue is not an empty selection (CR-B14-06).
        if (!Array.isArray(catalog?.skills)) return { ok: false };
        const ticked = new Set(catalog.skills.filter((skill) => skill?.status === SKILL_STATUS.ACTIVE).map((skill) => skill.name));
        if (action.on) ticked.add(action.name);
        else ticked.delete(action.name);
        const saved = await api.setUIPrefs({ activeSkills: [...ticked] });
        return saved && typeof saved === 'object' ? { ok: true } : { ok: false };
      }
      case CELL_ACTIONS.HOST_ADD:
        return api.addSandboxHosts(action.root
          ? { hosts: [action.host], scope: 'workspace', root: action.root }
          : { hosts: [action.host], scope: 'global' });
      case CELL_ACTIONS.HOST_REMOVE:
        return action.root ? api.removeWorkspaceToolHost(action.host, action.root) : api.removeGlobalToolHost(action.host);
      default:
        return null;
    }
  }

  async function switchCell(row, column, cell, key) {
    if (busyKey || !cell.action) return;
    busyKey = key;
    current = key;
    host.querySelector(`[data-cell="${CSS.escape(key)}"]`)?.setAttribute('aria-disabled', 'true');
    let answer = null;
    try {
      answer = await apply(cell.action);
    } catch (err) {
      console.warn('[workspaces overview] the change could not be made:', err?.message ?? err);
      answer = null;
    }
    busyKey = null;
    const where = column.base ? t('workspacesOverview.base') : column.name;
    if (isCancelledResult(answer)) {
      host.querySelector(`[data-cell="${CSS.escape(key)}"]`)?.removeAttribute('aria-disabled');
      return;
    }
    if (!answer?.ok) {
      host.querySelector(`[data-cell="${CSS.escape(key)}"]`)?.removeAttribute('aria-disabled');
      showError(t('workspacesOverview.failed', { name: row.name, where, reason: tMessage(answer?.error) || t('workspacePage.menu.failed') }));
      return;
    }
    const declined = Array.isArray(answer.notConfirmed) ? answer.notConfirmed : [];
    showError(declined.length ? t('workspacePage.menu.notConfirmed', { names: declined.join(', ') }) : '');
    drawnKey = '';
    await refresh();
    const now = model?.sections.flatMap((section) => section.rows).find((entry) => entry.id === row.id);
    const index = model?.columns.findIndex((entry) => entry.key === column.key) ?? -1;
    const after = now && index >= 0 ? now.cells[index] : null;
    if (after) announce(t('workspacesOverview.switched', { name: row.name, where, state: after.text }));
    host.querySelector(`[data-cell="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }

  /** A folder that is gone: its settings removed, as Settings › Security offered before. */
  async function forgetWorkspace(column) {
    if (busyKey || typeof api.resetWorkspaceSandbox !== 'function') return;
    const key = cellKey('#forget', column.key);
    busyKey = key;
    let answer = null;
    try {
      answer = await api.resetWorkspaceSandbox(column.root);
    } catch (err) {
      console.warn('[workspaces overview] the settings could not be removed:', err?.message ?? err);
    }
    busyKey = null;
    if (isCancelledResult(answer)) return;
    if (!answer?.ok) {
      showError(tMessage(answer?.error) || t('workspacePage.menu.failed'));
      return;
    }
    announce(t('toolSecurity.ws.removed'));
    current = null;
    drawnKey = '';
    await refresh();
    focusables()[0]?.focus({ preventScroll: true });
  }

  // ── Open and close ─────────────────────────────────────────────────────

  async function open() {
    isOpen = true;
    if (unsubscribe.length === 0) {
      for (const subscribe of [api.onToolPermissionsChanged, api.onSkillsChanged]) {
        if (typeof subscribe === 'function') {
          const off = subscribe(() => {
            if (isOpen) refresh().catch((error) => console.warn('[workspaces overview] could not be redrawn:', error?.message ?? error));
          });
          if (typeof off === 'function') unsubscribe.push(off);
        }
      }
    }
    drawnKey = '';
    await refresh();
  }

  function close() {
    isOpen = false;
    seenHosts.clear();
    current = null;
    for (const off of unsubscribe.splice(0)) off();
  }

  return { open, close, refresh };
}

