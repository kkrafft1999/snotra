/**
 * Choosing a workspace's sign (#1679), under the sign in the head of the
 * workspace page: the six shapes and the 24 objects, each drawn as the sign
 * it would give. A choice holds at once, like everything on the page.
 *
 * Two groups of native radio buttons, so arrows, Space and what a screen
 * reader says come with them. A pair another workspace has cannot be chosen;
 * who has it stands in the option's name and tooltip.
 */

import { t, tMessage } from '../i18n.js';
import contracts from '../generated/contracts.js';
import { basenameOf } from '../utils/nativePath.js';
import { el } from '../utils/dialog-parts.js';
import { SIGN_LOOKS, workspaceSign } from './WorkspaceSign.js';

const { SIGN_OBJECTS, SIGN_SHAPES } = contracts;
const OPTION_PX = 40;

let created = 0;

/**
 * @param {object} deps
 * @param {ReturnType<import('../state/workspace-signs.js').createWorkspaceSigns>} deps.signs
 * @param {string} deps.root
 * @param {string} deps.name  the workspace's name, for the label
 */
export function createSignPicker({ signs, root, name }) {
  const id = `ws-sign-picker-${++created}`;
  const node = el('div', 'ws-sign-picker');
  node.id = id;
  node.setAttribute('role', 'dialog');
  node.setAttribute('aria-label', t('workspaceSign.picker.label', { name }));

  const groups = [
    { part: 'shape', ids: SIGN_SHAPES, label: t('workspaceSign.picker.shape') },
    { part: 'object', ids: SIGN_OBJECTS, label: t('workspaceSign.picker.object') },
  ].map(({ part, ids, label }) => {
    const heading = el('p', 'ws-sign-picker__label', label);
    heading.id = `${id}-${part}`;
    const grid = el('div', `ws-sign-picker__grid ws-sign-picker__grid--${part}`);
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-labelledby', heading.id);
    const options = ids.map((value) => {
      const option = el('label', 'ws-sign-option');
      const input = el('input', 'ws-sign-option__input');
      input.type = 'radio';
      input.name = `${id}-${part}`;
      input.value = value;
      // The page puts the keyboard back by this after a redraw.
      input.dataset.focusKey = `sign:${part}:${value}`;
      input.addEventListener('change', () => {
        choose({ [part]: value }).catch((err) => console.warn('[workspace signs] picker:', err?.message ?? err));
      });
      option.append(input, el('span', 'ws-sign-option__sign'));
      grid.append(option);
      return { value, option, input, slot: option.lastElementChild };
    });
    node.append(heading, grid);
    return { part, options };
  });

  const note = el('p', 'ws-sign-picker__note', t('workspaceSign.picker.taken'));
  const problem = el('p', 'ws-sign-picker__problem');
  problem.setAttribute('role', 'alert');
  node.append(note, problem);

  /** What is chosen, ahead of main's answer; null follows what is stored. */
  let picked = null;
  const current = () => picked || signs.signOf(root) || { object: SIGN_OBJECTS[0], shape: SIGN_SHAPES[0] };

  async function choose(change) {
    const wanted = { ...current(), ...change };
    picked = wanted;
    problem.textContent = '';
    draw();
    const answer = await signs.set(root, wanted);
    // A later choice is on its way: its answer counts.
    if (picked !== wanted) return;
    picked = null;
    if (!answer?.ok) problem.textContent = tMessage(answer?.error) || t('settings.error.workspaceScope.saveFailed');
    draw();
  }

  function draw() {
    const sign = current();
    let anyTaken = false;
    for (const { part, options } of groups) {
      for (const { value, option, input, slot } of options) {
        const offered = { ...sign, [part]: value };
        const chosen = sign[part] === value;
        const holder = signs.holderOf(offered);
        const taken = holder !== null && holder !== root && !chosen;
        anyTaken ||= taken;
        const label = t(`workspaceSign.${part}.${value}`);
        const said = taken ? t('workspaceSign.picker.takenBy', { sign: label, name: basenameOf(holder) }) : label;
        input.checked = chosen;
        input.disabled = taken;
        input.setAttribute('aria-label', said);
        option.title = said;
        option.classList.toggle('ws-sign-option--taken', taken);
        slot.replaceChildren(workspaceSign(offered, { size: OPTION_PX, look: chosen ? SIGN_LOOKS.HERE : SIGN_LOOKS.SOFT }));
      }
    }
    note.hidden = !anyTaken;
  }
  draw();

  return {
    node,
    draw,
    /** The keyboard starts at the object that is chosen. */
    focus: () => (node.querySelector('.ws-sign-picker__grid--object input:checked') || node.querySelector('input'))
      ?.focus({ preventScroll: true }),
  };
}
