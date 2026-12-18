/**
 * The account row of "ChatGPT (your plan)" in the dialog "Add model" (#1449):
 * sign in with ChatGPT, the signed-in account, sign out, and every state in
 * between. The row only shows what main reports; tokens never reach it.
 *
 * After the first sign-in it shows OpenAI's notice "You're using your
 * ChatGPT plan" once, as OpenAI's guidelines ask, until it is confirmed.
 */

import { onLocaleChange, t } from '../i18n.js';

const MANAGE_USAGE_URL = 'https://chatgpt.com/settings/usage';
const SVG_NS = 'http://www.w3.org/2000/svg';

/** A failed call to main: the row keeps its last status, the console says why. */
function reportFailure(err) {
  console.error('[chatgpt-account]', err);
}

/** @param {string} tag @param {string|null} [className] @param {string|null} [text] */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** @param {string} label @param {string} className @param {() => void} onClick */
function button(label, className, onClick) {
  const node = /** @type {HTMLButtonElement} */ (el('button', className, label));
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** A plain mark in front of the sign-in label; OpenAI's own logo is not drawn here. */
function signInIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4', 'M10 17l5-5-5-5', 'M15 12H3']) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

/** Up to two initials of the account's e-mail address. */
function initials(email) {
  const name = String(email || '').split('@')[0];
  const parts = name.split(/[._-]+/).filter(Boolean);
  const letters = parts.length >= 2 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return (letters || '?').toUpperCase();
}

/**
 * @param {{
 *   api: any,
 *   row: HTMLElement | null,
 *   field: HTMLElement | null,
 *   onSignedIn?: () => void,
 * }} deps
 */
export function initChatGptAccountRow({ api, row, field, onSignedIn = () => {} }) {
  const account = api?.chatgptAccount;
  if (!row || !field || !account) {
    return { show: async () => {}, isSignedIn: () => false, dispose: () => {} };
  }
  /** @type {any} */
  let status = { state: 'signedOut', email: '', planUsage: false, noticeSeen: false, error: '', detail: '' };
  let visible = false;
  let busy = false;
  let drawnKey = '';

  function openUsage(event) {
    event?.preventDefault();
    api.openExternal?.(MANAGE_USAGE_URL)?.catch?.(reportFailure);
  }

  function usageLink(label) {
    const link = /** @type {HTMLAnchorElement} */ (el('a', 'chatgpt-account__link', label));
    link.href = MANAGE_USAGE_URL;
    link.addEventListener('click', openUsage);
    return link;
  }

  function signInButton(labelKey = 'addModel.account.signIn') {
    const node = button('', 'btn-secondary chatgpt-account__sign-in', () => { signIn().catch(reportFailure); });
    node.append(signInIcon(), el('span', null, t(labelKey)));
    node.disabled = busy;
    return node;
  }

  function accountCard(metaKey) {
    const card = el('div', 'chatgpt-account__card');
    const avatar = el('span', 'chatgpt-account__avatar', initials(status.email));
    avatar.setAttribute('aria-hidden', 'true');
    const text = el('div', 'chatgpt-account__text');
    text.append(
      el('div', 'chatgpt-account__email', status.email || 'ChatGPT'),
      el('div', 'chatgpt-account__meta', t(metaKey)),
    );
    card.append(avatar, text);
    return card;
  }

  function errorLine() {
    if (!status.error || status.error === 'signedOut') return null;
    const key = `addModel.account.error.${status.error}`;
    const line = el('p', 'modal-hint error', t(key, { detail: status.detail || '' }));
    line.setAttribute('role', 'alert');
    return line;
  }

  function notice() {
    const box = el('div', 'chatgpt-account__notice');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-labelledby', 'chatgpt-notice-title');
    box.setAttribute('aria-describedby', 'chatgpt-notice-text');
    const title = el('p', 'chatgpt-account__notice-title', t('chatgpt.notice.title'));
    title.id = 'chatgpt-notice-title';
    const text = el('p', 'chatgpt-account__notice-text');
    text.id = 'chatgpt-notice-text';
    // "… Manage usage in your ChatGPT settings." with the last words as the link.
    const body = t('chatgpt.notice.body');
    const linkText = t('chatgpt.notice.link');
    const at = body.lastIndexOf(linkText);
    if (at >= 0) {
      text.append(body.slice(0, at), usageLink(linkText), body.slice(at + linkText.length));
    } else {
      text.append(body, ' ', usageLink(linkText));
    }
    const actions = el('div', 'chatgpt-account__actions');
    actions.append(button(t('chatgpt.notice.ok'), 'btn-primary', () => { confirmNotice().catch(reportFailure); }));
    box.append(title, text, actions);
    return box;
  }

  function render() {
    if (!visible) return;
    const parts = [];
    const signedIn = status.state === 'signedIn';
    if (status.state === 'signingIn') {
      const wait = el('div', 'chatgpt-account__wait');
      const spinner = el('span', 'chatgpt-account__spinner');
      spinner.setAttribute('aria-hidden', 'true');
      wait.append(spinner, el('span', null, t('addModel.account.waiting')));
      wait.setAttribute('role', 'status');
      const actions = el('div', 'chatgpt-account__actions');
      actions.append(button(t('addModel.account.cancel'), 'btn-secondary btn-secondary--sm', () => { account.cancel().catch(reportFailure); }));
      parts.push(wait, actions, el('p', 'modal-hint', t('addModel.account.waitingHint')));
    } else if (signedIn) {
      const card = accountCard(status.planUsage ? 'addModel.account.signedIn' : 'addModel.account.planOff');
      card.appendChild(button(t('addModel.account.signOut'), 'btn-secondary btn-secondary--sm', () => { signOut().catch(reportFailure); }));
      parts.push(card);
      const err = errorLine();
      if (err) parts.push(err);
      if (!status.planUsage) {
        const actions = el('div', 'chatgpt-account__actions');
        actions.append(signInButton('addModel.account.signInAgain'));
        parts.push(actions);
      } else if (!status.noticeSeen) {
        parts.push(notice());
      } else {
        const hint = el('p', 'modal-hint');
        hint.append(usageLink(t('addModel.account.manageUsage')));
        parts.push(hint);
      }
    } else if (status.error === 'expired' && status.email) {
      parts.push(accountCard('addModel.account.signedOutMeta'));
      const err = errorLine();
      if (err) parts.push(err);
      const actions = el('div', 'chatgpt-account__actions');
      actions.append(signInButton('addModel.account.signInAgain'));
      parts.push(actions);
    } else {
      const actions = el('div', 'chatgpt-account__actions');
      actions.append(signInButton());
      parts.push(actions);
      const err = errorLine();
      parts.push(err || el('p', 'modal-hint', t('addModel.account.hint')));
    }
    const key = `${status.state}:${status.error}:${status.planUsage}:${status.noticeSeen}`;
    const hadFocus = field.contains(document.activeElement);
    field.replaceChildren(...parts);
    // A new state's first control takes the focus — only while it was in the row.
    if (key !== drawnKey && hadFocus) {
      field.querySelector('button:not([disabled])')?.focus();
    }
    drawnKey = key;
  }

  /** @param {any} next */
  function apply(next) {
    if (!next || typeof next !== 'object') return;
    const wasSignedIn = status.state === 'signedIn' && status.planUsage;
    status = next;
    render();
    if (!wasSignedIn && status.state === 'signedIn' && status.planUsage) onSignedIn();
  }

  async function signIn() {
    busy = true;
    render();
    try {
      apply(await account.signIn());
    } finally {
      busy = false;
      render();
    }
  }

  async function signOut() {
    apply(await account.signOut());
  }

  async function confirmNotice() {
    apply(await account.confirmNotice());
  }

  const unsubscribe = account.onStatus?.((next) => apply(next));
  const stopFollowingLocale = onLocaleChange(() => render());

  return {
    /** @param {boolean} on */
    async show(on) {
      visible = !!on;
      row.classList.toggle('hidden', !visible);
      if (!visible) return;
      render();
      apply(await account.status());
    },
    isSignedIn: () => status.state === 'signedIn' && status.planUsage === true,
    dispose() {
      unsubscribe?.();
      stopFollowingLocale?.();
    },
  };
}
