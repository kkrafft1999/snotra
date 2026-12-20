import { t } from '../i18n.js';

/**
 * Where a chat's condensed beginning ends (#1621): a quiet line between the
 * messages the model now gets as a summary and the ones it still gets word
 * for word. Unfolded, it shows the summary the model reads in their place.
 *
 * The messages above it stay in the chat as they were: the summary only
 * changes what goes out with a request, not what the chat keeps.
 *
 * @param {{ summary: string, through: number }} compaction
 * @param {{ renderSummary: (markdown: string) => Node }} options
 * @returns {HTMLLIElement}
 */
export function buildCompactionMarker(compaction, { renderSummary }) {
  const li = document.createElement('li');
  li.className = 'chat-compaction';

  const details = document.createElement('details');
  details.className = 'chat-compaction__details';

  const summary = document.createElement('summary');
  summary.className = 'chat-compaction__summary';
  summary.insertAdjacentHTML(
    'afterbegin',
    '<svg class="chat-task-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'
  );
  const label = document.createElement('span');
  label.className = 'chat-compaction__label';
  label.textContent = t(compaction.through === 1 ? 'chat.compaction.marker.one' : 'chat.compaction.marker.other', {
    count: compaction.through,
  });
  summary.appendChild(label);
  const rule = document.createElement('span');
  rule.className = 'chat-compaction__rule';
  rule.setAttribute('aria-hidden', 'true');
  summary.appendChild(rule);

  const body = document.createElement('div');
  body.className = 'chat-compaction__body';
  const note = document.createElement('p');
  note.className = 'chat-compaction__note';
  note.textContent = t('chat.compaction.note');
  const text = document.createElement('div');
  text.className = 'chat-md chat-compaction__text';
  text.appendChild(renderSummary(compaction.summary));
  body.append(note, text);

  details.append(summary, body);
  li.appendChild(details);
  return li;
}

/**
 * Whether the marker goes before the message at hand: once as many of the
 * chat's own messages as the summary stands for have been drawn. The greeting
 * is the screen's alone and is not counted.
 *
 * @param {{ through: number }|null|undefined} compaction
 * @param {number} drawnMessages  the chat's messages drawn so far
 */
export function compactionMarkerDue(compaction, drawnMessages) {
  return !!compaction && Number.isInteger(compaction.through) && compaction.through === drawnMessages;
}
