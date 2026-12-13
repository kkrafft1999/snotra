/**
 * Text and steps of an answer in the order they came (#1488).
 *
 * The model writes some text, runs steps, writes more text, runs more steps.
 * The first step after some text carries that text as its `lead`; it opens a
 * group. An answer is drawn as its groups — each lead, then the group's steps
 * folded into one line — and the text after the last step below them.
 *
 * A step without a lead joins the group before it, so an answer saved before
 * #1488, whose steps carry none, is one group without a lead: the tool log on
 * top and the answer below it, as it always was.
 *
 * While a round is still being written its text is not yet any step's lead:
 * once the model begins a call, the text so far moves to `pendingLead` of the
 * message and opens the group that call will run in.
 */

/**
 * The text a step carries from before it, or ''.
 * @param {unknown} entry
 * @returns {string}
 */
export function leadOf(entry) {
  if (!entry || typeof entry !== 'object') return '';
  return typeof entry.lead === 'string' && entry.lead.trim() ? entry.lead : '';
}

/**
 * `entry` with the lead `lead`, unless it has one of its own. A step that is
 * only its line becomes an object for it.
 * @param {string|object} entry
 * @param {string} lead
 */
export function withLead(entry, lead) {
  if (!lead || leadOf(entry)) return entry;
  if (typeof entry === 'string') return { line: entry, lead };
  return entry && typeof entry === 'object' ? { ...entry, lead } : entry;
}

/**
 * The groups of an answer: `{ lead, steps }` in order. A streaming answer
 * whose text was just closed by a call still being written ends with a group
 * of no steps yet; its pending lines belong there.
 *
 * @param {{ toolTrace?: unknown[], pendingLead?: unknown }} message
 * @returns {Array<{ lead: string, steps: unknown[] }>}
 */
export function turnGroupsOf(message) {
  const trace = Array.isArray(message?.toolTrace) ? message.toolTrace : [];
  /** @type {Array<{ lead: string, steps: unknown[] }>} */
  const groups = [];
  for (const entry of trace) {
    const lead = leadOf(entry);
    if (lead || groups.length === 0) groups.push({ lead, steps: [] });
    groups[groups.length - 1].steps.push(entry);
  }
  const pendingLead = typeof message?.pendingLead === 'string' && message.pendingLead.trim() ? message.pendingLead : '';
  if (pendingLead) groups.push({ lead: pendingLead, steps: [] });
  return groups;
}

/**
 * Everything the answer says, its leads and its last text, one paragraph
 * apart — what Copy takes.
 * @param {{ toolTrace?: unknown[], content?: unknown }} message
 * @returns {string}
 */
export function answerTextOf(message) {
  const leads = turnGroupsOf({ toolTrace: message?.toolTrace }).map((group) => group.lead.trim());
  const content = typeof message?.content === 'string' ? message.content.trim() : '';
  return [...leads, content].filter((text) => text).join('\n\n');
}
