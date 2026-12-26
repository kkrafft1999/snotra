// How far an MCP server reaches in this workspace (#1685), drawn: the control,
// what it leaves in a sentence, and the server's tools one by one behind a
// button. The complete view shows all of it; the preview's lists of servers
// (#1691) have switches of their own for the server and share the tools.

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

/**
 * @param {{ id: string, name: string, reach: object }} entry  an MCP server's row
 * @param {object} with_
 * @param {(key: string) => string} with_.idFor  an id of its own on this surface
 * @param {boolean} with_.open  whether the tools are shown
 * @param {() => void} with_.onToggle
 * @param {(item: object, focusKey: string) => void} with_.onPick  a stop, or a word about one tool
 */
export function renderMcpReach(entry, { idFor, open, onToggle, onPick }) {
  const { reach } = entry;
  const box = el('div', 'ws-reach');
  const line = el('div', 'ws-reach__line');
  const control = el('div', 'ds-segmented ws-reach__stops');
  control.setAttribute('role', 'radiogroup');
  control.setAttribute('aria-label', t('mcpReach.legend', { name: entry.name }));
  const sentenceId = idFor(`ws-reach-${entry.id.replace(/[^A-Za-z0-9_-]/g, '-')}`);
  if (reach.sentence) control.setAttribute('aria-describedby', sentenceId);
  for (const stop of reach.stops) {
    const option = el('label', 'ds-segmented__option');
    const input = el('input', 'ds-segmented__input');
    input.type = 'radio';
    input.name = sentenceId;
    input.value = stop.id;
    input.checked = stop.id === reach.value;
    input.dataset.focusKey = `reach:${entry.id}:${stop.id}`;
    input.addEventListener('change', () => onPick(stop.item, input.dataset.focusKey));
    option.append(input, el('span', '', stop.label));
    control.append(option);
  }
  line.append(control);
  if (reach.sentence) {
    const sentence = el('p', 'ws-reach__left', reach.sentence);
    sentence.id = sentenceId;
    line.append(sentence);
  }
  box.append(line);
  if (reach.groups.length === 0) return box;
  line.append(mcpToolsToggle({ id: entry.id, name: entry.name, count: reach.count, open, onToggle }));
  if (open) box.append(...renderMcpTools(reach.groups, { onPick }));
  return box;
}
