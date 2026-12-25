// How far an MCP server reaches in this workspace (#1685), drawn: the control,
// what it leaves in a sentence, and the server's tools one by one behind a
// button. The workspace page and the preview's list of servers (#1691) show it.

import { APP_LOCALES, t, tPlural } from '../i18n.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** One part of a server's tools: on here, off because it only reads, off here, off everywhere. */
function renderToolGroup(group, onPick) {
  const part = el('section', 'ws-reach__group');
  const title = el('h5', 'ws-reach__title', group.title);
  part.setAttribute('aria-label', group.title);
  part.append(title);
  if (group.note) part.append(el('p', 'ws-reach__note', group.note));
  const tools = el('ul', 'ws-reach__tools');
  for (const tool of group.tools) {
    const item = el('li', 'ws-reach__tool');
    const name = el('code', 'ws-reach__name', tool.title);
    name.title = tool.title;
    name.lang = APP_LOCALES.EN;
    item.append(name);
    if (tool.note) item.append(el('span', 'ws-reach__by', tool.note));
    if (tool.action) {
      const button = el('button', 'ws-reach__act', tool.action.label);
      button.type = 'button';
      button.dataset.focusKey = `reach-tool:${tool.name}`;
      button.setAttribute('aria-label', tool.action.ariaLabel);
      button.addEventListener('click', () => onPick(tool.action.item, button.dataset.focusKey));
      item.append(button);
    }
    tools.append(item);
  }
  part.append(tools);
  return part;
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
  const toggle = el('button', 'ws-reach__toggle');
  toggle.type = 'button';
  toggle.dataset.focusKey = `reach-tools:${entry.id}`;
  toggle.setAttribute('aria-expanded', String(open));
  const says = open ? t('mcpReach.tools.hide') : tPlural('mcpReach.tools.show', reach.count);
  toggle.setAttribute('aria-label', t('mcpReach.tools.label', { what: says, name: entry.name }));
  toggle.append(el('span', '', says));
  toggle.addEventListener('click', onToggle);
  line.append(toggle);
  if (open) box.append(...reach.groups.map((group) => renderToolGroup(group, onPick)));
  return box;
}
