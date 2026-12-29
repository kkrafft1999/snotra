// The tools of an MCP server one by one (#1685), a switch each, behind a
// button: for the lists of servers in the preview (#1691).

import { APP_LOCALES, t, tPlural } from '../i18n.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** One tool: its switch, its name as the server gives it, and a word where there is one to say. */
function renderTool(tool, switchLabel, onPick) {
  const item = el('li', 'ws-reach__tool');
  const name = el('code', 'ws-reach__name', tool.title);
  name.title = tool.title;
  name.lang = APP_LOCALES.EN;
  if (tool.item) {
    const input = el('input', 'ds-switch');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.checked = tool.on;
    input.dataset.focusKey = `reach-tool:${tool.name}`;
    input.setAttribute('aria-label', t(switchLabel, { name: tool.title }));
    input.addEventListener('change', () => onPick(tool.item, input.dataset.focusKey));
    // The name flips it as well: a bigger place to hit.
    const label = el('label', 'ws-reach__pick');
    label.append(input, name);
    item.append(label);
  } else item.append(name);
  if (tool.note) item.append(el('span', 'ws-reach__by', tool.note));
  return item;
}

/**
 * A server's tools in their groups, a switch each.
 *
 * @param {Array<{ title: string, note: string, tools: object[] }>} groups
 * @param {object} with_
 * @param {string} [with_.switchLabel]  the message that names a switch; this workspace's by default
 * @param {(item: object, focusKey: string) => void} with_.onPick
 */
export function renderMcpTools(groups, { switchLabel = 'fileView.grant.switch', onPick }) {
  return groups.map((group) => {
    const part = el('section', 'ws-reach__group');
    part.setAttribute('aria-label', group.title);
    part.append(el('h5', 'ws-reach__title', group.title));
    if (group.note) part.append(el('p', 'ws-reach__note', group.note));
    const tools = el('ul', 'ws-reach__tools');
    tools.append(...group.tools.map((tool) => renderTool(tool, switchLabel, onPick)));
    part.append(tools);
    return part;
  });
}

/** *Show 12 tools*, and back. */
export function mcpToolsToggle({ id, name, count, open, onToggle }) {
  const toggle = el('button', 'ws-reach__toggle');
  toggle.type = 'button';
  toggle.dataset.focusKey = `reach-tools:${id}`;
  toggle.setAttribute('aria-expanded', String(open));
  const says = open ? t('mcpReach.tools.hide') : tPlural('mcpReach.tools.show', count);
  toggle.setAttribute('aria-label', t('mcpReach.tools.label', { what: says, name }));
  toggle.append(el('span', '', says));
  toggle.addEventListener('click', onToggle);
  return toggle;
}
