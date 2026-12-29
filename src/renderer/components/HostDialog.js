// The small dialog behind *Add host…* (#1583): one host that commands and
// Python may reach without asking, in this workspace or in every one. What may
// be typed is what a card could have offered.

import { t } from '../i18n.js';
import { openFieldDialog } from './FieldDialog.js';

/**
 * @param {object} options
 * @param {string|null} options.workspaceName  the workspace the host is kept open for; null: every workspace
 * @param {string} [options.initial]  a host to start with, as it was typed elsewhere
 * @param {(host: string) => Promise<{ ok: boolean, error?: unknown, reason?: string, code?: string, hosts?: string[] }>} options.save
 * @param {(result: { saved: boolean, host?: string }) => void} [options.onClose]  after it is gone
 * @returns {{ close: () => void, element: HTMLElement }}
 */
export function openHostDialog({ workspaceName, initial = '', save, onClose = () => {} }) {
  return openFieldDialog({
    title: t('hostDialog.title'),
    intro: workspaceName ? t('hostDialog.intro', { name: workspaceName }) : t('hostDialog.intro.global'),
    label: t('toolSecurity.hosts.field'),
    placeholder: 'api.example.com:443',
    hint: t('toolSecurity.hosts.fieldHint'),
    // The narrower way, for a host that only one program needs.
    note: t('hostDialog.programHint'),
    submitLabel: t('toolSecurity.hosts.save'),
    invalid: t('permissions.hosts.error.invalid'),
    initial,
    async save(typed) {
      const answer = await save(typed);
      return answer?.ok && typeof answer.hosts?.[0] === 'string' ? { ...answer, value: answer.hosts[0] } : answer;
    },
    onClose: ({ saved, value }) => onClose(saved ? { saved, host: value } : { saved }),
  });
}
