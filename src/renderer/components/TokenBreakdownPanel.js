/**
 * Aufschlüsselung der Token-Anzeige (Issue #174).
 *
 * Der Zähler unter dem Eingabefeld sagte bisher nur, *dass* ein Prompt groß
 * ist. Diese Fläche sagt, *woraus* er besteht: je eingeschaltetem Skill eine
 * Zeile, dazu Tool-Definitionen (getrennt nach eingebaut und je MCP-Server),
 * der übrige System-Prompt und der Verlauf.
 *
 * Die Zahlen kommen aus der Engine (shared/contracts/context-breakdown.js):
 * Die Gesamtzahl ist die echte des Anbieters, die Anteile sind aus Zeichen
 * geschätzt. Beides wird in der Anzeige auseinandergehalten.
 */
import contracts from '../generated/contracts.js';
import { dismissOnFocusLeave, dismissOnOutsideClick } from '../utils/helpers.js';
import { getLocale, onLocaleChange, t } from '../i18n.js';
import { formatTokensCompact, formatTokensShort } from '../utils/token-format.js';
import { INJECTION_ICON_HTML } from '../chat/injectionFlags.js';

const { normalizeContextBreakdown, normalizeContextBudget, groupContextParts, historyBudgetTokens } = contracts;

// Separators and the space before the percent sign differ between the two
// languages, so the formatters follow the interface language (#290).
// The room the panel may grow into is handed to the stylesheet through this
// custom property (#1608); the gap it keeps from the chat panel's top edge.
const ROOM_PROPERTY = '--token-breakdown-room';
const PANEL_EDGE_PX = 8;

const tokenFormatter = () => new Intl.NumberFormat(getLocale());
const percentFormatter = () => new Intl.NumberFormat(getLocale(), {
  style: 'percent',
  maximumFractionDigits: 1,
});
const percentWholeFormatter = () => new Intl.NumberFormat(getLocale(), {
  style: 'percent',
  maximumFractionDigits: 0,
});

// Kept here for the callers that know it by this module (CostPanel).
export { formatTokensShort };

/**
 * Anteile unter 1 % nicht auf „0 %" runden — sonst sieht klein aus wie nichts.
 * An beiden Raendern derselbe Gedanke: „100 %" heisst „alles", und alles ist
 * etwas anderes als „fast alles". Ein Rest, der nicht aus dem Cache kam, darf
 * nicht wegrunden.
 */
export function formatShare(share) {
  const value = Number(share);
  // From the formatter like every other share: "0%" in English (#586).
  if (!Number.isFinite(value) || value <= 0) return percentWholeFormatter().format(0);
  if (value < 0.01) return `< ${percentWholeFormatter().format(0.01)}`;
  if (value < 0.1) return percentFormatter().format(value);
  if (value < 0.995) return percentWholeFormatter().format(value);
  if (value < 1) return `> ${percentWholeFormatter().format(0.99)}`;
  return percentWholeFormatter().format(value);
}

/**
 * Spitze Klammer wie bei den aufklappbaren Zeilen in den Einstellungen —
 * dieselbe Form, dieselbe Drehung beim Öffnen, damit „das kann man aufklappen"
 * in der App überall gleich aussieht.
 */
const CHEVRON_ICON_HTML =
  '<svg class="token-breakdown__group-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/**
 * Balken als Anteilsbild. Rein begleitend — die Zahl daneben trägt die
 * Aussage, der Balken ist nie der einzige Träger (WCAG 1.4.1).
 */
function buildBar(share) {
  const track = el('span', 'token-breakdown__bar');
  track.setAttribute('aria-hidden', 'true');
  const fill = el('span', 'token-breakdown__bar-fill');
  const percent = Math.max(0, Math.min(100, (Number(share) || 0) * 100));
  // Unter 1,5 % bliebe der Balken unsichtbar; ein Strich zeigt wenigstens, dass
  // die Zeile überhaupt etwas beiträgt.
  fill.style.width = `${percent > 0 ? Math.max(1.5, percent) : 0}%`;
  track.appendChild(fill);
  return track;
}

function buildRowBody(part) {
  const body = el('span', 'token-breakdown__row-body');
  const head = el('span', 'token-breakdown__row-head');
  // A part whose heading comes from a contract carries the catalogue key; the
  // producers that still hand over finished text keep working (issue #293).
  const heading = part.labelKey ? t(part.labelKey, part.params) : part.label;
  const label = el('span', 'token-breakdown__row-label', heading);
  label.title = heading;
  // Zahl und Anteil bleiben zusammen: Bei schmalem Chat-Panel rutscht das Paar
  // als Ganzes unter das Etikett, statt in zwei Zeilen zu zerfallen.
  const figures = el('span', 'token-breakdown__figures');
  figures.append(
    el('span', 'token-breakdown__row-tokens', formatTokensShort(part.tokens)),
    el('span', 'token-breakdown__row-share', formatShare(part.share))
  );
  head.append(label, figures);
  body.appendChild(head);
  body.appendChild(buildBar(part.share));
  const detail = part.detailKey ? t(part.detailKey, part.params) : part.detail;
  if (detail) body.appendChild(el('span', 'token-breakdown__row-detail', detail));
  if (Array.isArray(part.covertSignals) && part.covertSignals.length > 0) body.appendChild(buildCovertWarning(part.covertSignals));
  return body;
}

/**
 * A file from the folder that reads like it hides something from the user
 * (#1280). It went to the model as it is — the line says what was found, so
 * the user can look at the file. The kinds have their own words: "gives the
 * agent orders" is what every AGENTS.md does.
 */
function buildCovertWarning(signals) {
  const box = el('span', 'token-breakdown__row-signal');
  const title = el('span', 'token-breakdown__row-signal-title');
  // The tool log's speech bubble with an exclamation mark: text that speaks to the agent.
  title.insertAdjacentHTML('afterbegin', INJECTION_ICON_HTML);
  title.appendChild(el('span', '', t('context.covert.title')));
  box.appendChild(title);
  const kinds = [...new Set(signals.map((signal) => signal.kind))].map((kind) => t(`context.covert.kind.${kind}`));
  box.appendChild(el('span', 'token-breakdown__row-signal-kinds', kinds.join(' · ')));
  return box;
}

export function initTokenBreakdownPanel({
  trigger,
  panel,
  getState,
  onOpenSkillSettings,
  onOpen,
  onSetBudget,
} = {}) {
  let open = false;
  // True while render() rebuilds the panel: the focused node goes away for a
  // moment, and that is no "focus left the panel".
  let rendering = false;
  // Which groups are expanded. Kept across redraws while the panel is open,
  // so a new answer does not fold a group under the reader; cleared on every
  // open, so the panel always starts compact with the budget in view (#1575).
  const expandedGroups = new Set();

  function isOpen() {
    return open;
  }

  function renderEmpty(message) {
    panel.appendChild(el('p', 'token-breakdown__empty', message));
  }

  function renderSkillAction(row) {
    // Der Hinweis ist Beiwerk: Was der Klick tut, steht im aria-label der Zeile.
    const action = el('span', 'token-breakdown__row-action', t('context.row.skillAction'));
    action.setAttribute('aria-hidden', 'true');
    row.appendChild(action);
  }

  function renderRow(list, part) {
    const item = el('li', 'token-breakdown__row-item');
    const canJump = Boolean(part.skillName) && typeof onOpenSkillSettings === 'function';
    const row = el(canJump ? 'button' : 'div', 'token-breakdown__row');
    if (canJump) {
      row.type = 'button';
      row.classList.add('token-breakdown__row--action');
      row.dataset.skillName = part.skillName;
      // Wer sieht, was ein Skill kostet, will ihn sofort abschalten können.
      row.setAttribute('aria-label', t('context.row.skillAction.label', {
        label: part.labelKey ? t(part.labelKey) : part.label,
        tokens: formatTokensShort(part.tokens),
        share: formatShare(part.share),
      }));
    }
    row.appendChild(buildRowBody(part));
    if (canJump) renderSkillAction(row);
    item.appendChild(row);
    list.appendChild(item);
  }

  /**
   * Eine Gruppe: Summe immer sichtbar, Einzelposten erst auf Klick.
   *
   * Zugeklappt ist der Ausgangszustand — die erste Frage lautet „wo geht der
   * Platz hin", nicht „welcher Skill genau". Wer aufklappt, bleibt aufgeklappt,
   * solange die Fläche offen ist: `expandedGroups` überlebt das Neuzeichnen
   * nach einer neuen Antwort. Beim nächsten Öffnen ist wieder alles zu (#1575).
   */
  function renderGroup(group) {
    const item = el('li', 'token-breakdown__group');
    const expanded = expandedGroups.has(group.group);
    if (expanded) item.classList.add('token-breakdown__group--open');

    const rowsId = `chat-token-breakdown-rows-${group.group}`;
    const head = el('button', 'token-breakdown__group-head');
    head.type = 'button';
    head.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    head.setAttribute('aria-controls', rowsId);
    head.dataset.group = group.group;

    const headLine = el('span', 'token-breakdown__group-line');
    headLine.insertAdjacentHTML('beforeend', CHEVRON_ICON_HTML);
    const groupFigures = el('span', 'token-breakdown__figures');
    groupFigures.append(
      el('span', 'token-breakdown__group-tokens', formatTokensShort(group.tokens)),
      el('span', 'token-breakdown__group-share', formatShare(group.share))
    );
    headLine.append(
      el('span', 'token-breakdown__group-label', group.labelKey ? t(group.labelKey) : group.label),
      el(
        'span',
        'token-breakdown__group-count',
        group.parts.length === 1
          ? t('context.items.one', { count: group.parts.length })
          : t('context.items.other', { count: group.parts.length })
      ),
      groupFigures
    );
    head.appendChild(headLine);
    // Der Balken gehört zur Summe, nicht zum Detail: Er zeigt auch zugeklappt,
    // welche Gruppe den Prompt dominiert.
    head.appendChild(buildBar(group.share));
    item.appendChild(head);

    const rows = el('ul', 'token-breakdown__rows');
    rows.id = rowsId;
    rows.hidden = !expanded;
    for (const part of group.parts) renderRow(rows, part);
    item.appendChild(rows);
    return item;
  }

  /** What has the focus inside the panel, in a form that survives a rebuild. */
  function focusedSpot() {
    const active = document.activeElement;
    if (!active || !panel.contains(active)) return null;
    if (active.dataset?.group && active.classList.contains('token-breakdown__group-head')) {
      return `.token-breakdown__group-head[data-group="${CSS.escape(active.dataset.group)}"]`;
    }
    if (active.dataset?.skillName) {
      return `.token-breakdown__row--action[data-skill-name="${CSS.escape(active.dataset.skillName)}"]`;
    }
    return 'panel';
  }

  /**
   * Redraws in place and keeps the focus where it was (#585) — the panel is
   * rebuilt on every send and every finished turn.
   */
  function render() {
    const spot = focusedSpot();
    rendering = true;
    try {
      build();
    } finally {
      rendering = false;
    }
    if (!spot) return;
    const target = spot === 'panel' ? null : panel.querySelector(spot);
    (target || panel).focus();
  }

  function build() {
    const state = typeof getState === 'function' ? getState() : {};
    const breakdown = normalizeContextBreakdown(state?.breakdown);
    const usage = state?.usage || { prompt: 0, completion: 0, total: 0, cached: 0 };
    panel.textContent = '';

    const header = el('div', 'token-breakdown__header');
    const title = el('h2', 'token-breakdown__title', t('context.title'));
    title.id = 'chat-token-breakdown-title';
    header.appendChild(title);
    const sum = el('p', 'token-breakdown__sum', t('context.sum', {
      prompt: tokenFormatter().format(usage.prompt || 0),
      completion: tokenFormatter().format(usage.completion || 0),
    }));
    header.appendChild(sum);
    // Der Cache-Anteil gehoert in den Kopf zu den echten Zahlen des Anbieters
    // und nicht in die geschaetzte Liste darunter (Issue #179). Ohne Treffer
    // bleibt die Zeile weg: „0 aus dem Cache" beantwortet eine Frage, die
    // niemand gestellt hat.
    const cached = Math.max(0, Math.round(Number(usage.cached) || 0));
    if (cached > 0) {
      header.appendChild(el('p', 'token-breakdown__cache', usage.prompt > 0
        ? t('context.cached.share', {
          count: tokenFormatter().format(cached),
          share: formatShare(cached / usage.prompt),
        })
        : t('context.cached', { count: tokenFormatter().format(cached) })));
    }
    panel.appendChild(header);

    if (state?.inFlight) {
      panel.appendChild(
        el(
          'p',
          'token-breakdown__note token-breakdown__note--live',
          t('context.inFlight')
        )
      );
    }

    // The budget sits on top, before the breakdown (#1575): it is the one
    // thing to change here, and it should not take scrolling to reach. The
    // counter's fill when the caller gives one: the last request against the
    // step chosen since (#1565). Without one, the last request's own.
    const fill = state && 'fill' in state ? normalizeContextBudget(state.fill) : breakdown?.budget ?? null;
    // The budget can be set before the first request as well — that is when
    // a long session is worth preparing for (#1555).
    panel.appendChild(renderBudget(fill, state?.budget));

    if (!breakdown) {
      renderEmpty(
        usage.prompt > 0 ? t('context.empty.noBreakdown') : t('context.empty.noRequest')
      );
      return;
    }

    const groups = groupContextParts(breakdown);
    const list = el('ul', 'token-breakdown__list');
    for (const group of groups) list.appendChild(renderGroup(group));
    panel.appendChild(list);

    // Which figures were counted and which estimated (#174, #1599).
    let note = breakdown.scaled ? t('context.note.scaled') : t('context.note.estimated');
    if (breakdown.history) {
      note = t('context.note.counted');
      if (breakdown.history.estimatedTokens > 0) {
        note += ` ${t('context.note.countedPartly', { count: formatTokensCompact(breakdown.history.estimatedTokens) })}`;
      }
    }
    panel.appendChild(el('p', 'token-breakdown__note', note));
  }

  /**
   * How much history goes out per request, and the steps to change it
   * (#1555). The meter describes the last request, the steps the chat: a step
   * chosen here applies to the next one.
   *
   * @param {{ chars: number, usedChars: number, share: number, level: string,
   *   dropped: number, shortened: number, compacted: number }|null|undefined} fill
   * @param {{ chars?: number|null, prefChars?: number|null, steps?: number[] }|null|undefined} setting
   */
  function renderBudget(fill, setting) {
    const box = el('div', 'token-breakdown__budget');
    const head = el('h3', 'token-breakdown__budget-head', t('context.budget.heading'));
    head.id = 'chat-token-budget-head';
    box.appendChild(head);

    const room = Number(setting?.chars) || Number(fill?.chars) || Number(setting?.prefChars) || 0;
    if (fill) {
      const track = el('span', 'token-breakdown__budget-track');
      const bar = el('i', `token-breakdown__budget-fill token-breakdown__budget-fill--${fill.level}`);
      // A sliver even for a nearly empty budget: a bar of zero width reads as
      // "no bar", and the figure below it would stand without its picture.
      bar.style.width = `${Math.max(2, Math.round(fill.share * 100))}%`;
      track.appendChild(bar);
      const meter = el('div', 'token-breakdown__budget-meter');
      meter.appendChild(track);
      box.appendChild(meter);
      // The provider's count as it is, an estimate marked as one (#1599).
      const legend = el('p', 'token-breakdown__budget-legend', t(fill.counted ? 'context.budget.meter' : 'context.budget.meter.estimated', {
        used: formatTokensCompact(historyBudgetTokens(fill.usedChars)),
        budget: formatTokensCompact(historyBudgetTokens(fill.chars)),
      }));
      box.appendChild(legend);
    }

    const steps = Array.isArray(setting?.steps) ? setting.steps : [];
    if (steps.length > 0 && typeof onSetBudget === 'function') {
      const group = el('div', 'token-breakdown__budget-steps');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-labelledby', head.id);
      for (const chars of steps) {
        const tokens = formatTokensCompact(historyBudgetTokens(chars));
        const button = el('button', 'token-breakdown__budget-step', tokens);
        button.type = 'button';
        button.setAttribute('aria-pressed', room === chars ? 'true' : 'false');
        button.setAttribute('aria-label', t('context.budget.step.label', { tokens }));
        button.addEventListener('click', () => void chooseBudget(chars).catch(() => {
          // chooseBudget answers in the panel itself; a rejection reaching
          // here would be a fault in it, and there is no second place to say it.
        }));
        group.appendChild(button);
      }
      box.appendChild(group);
    }

    box.appendChild(el('p', 'token-breakdown__budget-hint', t('context.budget.hint')));
    // What went out condensed (#1621): said before what stayed behind.
    if (fill?.compacted > 0) {
      box.appendChild(el('p', 'token-breakdown__budget-left', t(
        fill.compacted === 1 ? 'context.budget.compacted.one' : 'context.budget.compacted.other',
        { count: tokenFormatter().format(fill.compacted) }
      )));
    }
    if (fill?.dropped > 0) {
      box.appendChild(el('p', 'token-breakdown__budget-left', t(
        fill.dropped === 1 ? 'context.budget.left.one' : 'context.budget.left.other',
        { count: tokenFormatter().format(fill.dropped) }
      )));
    }
    if (fill?.shortened > 0) {
      box.appendChild(el('p', 'token-breakdown__budget-left', t(
        fill.shortened === 1 ? 'context.budget.shortened.one' : 'context.budget.shortened.other',
        { count: tokenFormatter().format(fill.shortened) }
      )));
    }
    const status = el('p', 'token-breakdown__budget-status');
    status.id = 'chat-token-budget-status';
    status.setAttribute('role', 'status');
    status.hidden = true;
    box.appendChild(status);
    return box;
  }

  /**
   * A step applies at once. Refused, the panel says so and stays as it is —
   * no choice without an answer, like the reasoning level (#727).
   *
   * @param {number} chars
   */
  async function chooseBudget(chars) {
    let ok = false;
    try {
      ok = await onSetBudget?.(chars);
    } catch {
      // Every way of not getting through reads the same from here, and the
      // line below says so; main has the reason.
      ok = false;
    }
    if (ok) {
      render();
      return;
    }
    const status = panel.querySelector('#chat-token-budget-status');
    if (status) {
      status.textContent = t('context.budget.failed');
      status.hidden = false;
    }
  }

  /**
   * How tall the panel may grow (#1608): from its anchored bottom edge up to
   * the top of the chat panel, minus a margin. The stylesheet caps it on top
   * of that; this keeps it on screen when the window is short or the
   * composer has grown, and lets it take the height it needs otherwise, so
   * the collapsed default state fits without a scrollbar. Without a layout
   * (no box measured), the stylesheet's own fallback applies.
   */
  function fitHeight() {
    panel.style.removeProperty(ROOM_PROPERTY);
    const bottom = panel.getBoundingClientRect().bottom;
    const area = panel.closest('#chat-panel');
    const top = Math.max(0, area ? area.getBoundingClientRect().top : 0);
    const room = Math.floor(bottom - top - PANEL_EDGE_PX);
    if (room > 0) panel.style.setProperty(ROOM_PROPERTY, `${room}px`);
  }

  function openPanel() {
    if (open) return;
    open = true;
    expandedGroups.clear();
    render();
    panel.classList.remove('hidden');
    fitHeight();
    trigger?.setAttribute('aria-expanded', 'true');
    // A dialog takes the focus, so its title and content are announced (#585).
    panel.focus();
    onOpen?.();
  }

  function closePanel({ focusTrigger = false } = {}) {
    if (!open) return;
    open = false;
    panel.classList.add('hidden');
    panel.textContent = '';
    trigger?.setAttribute('aria-expanded', 'false');
    if (focusTrigger) trigger?.focus();
  }

  function toggle() {
    if (open) closePanel({ focusTrigger: true });
    else openPanel();
  }

  /** Neue Zahlen: nur nachzeichnen, wenn gerade jemand hinsieht. */
  function refresh() {
    if (open) render();
  }

  // Same for a language change: the whole panel is written at runtime (#290).
  onLocaleChange(refresh);

  // A window resized while the panel is open moves its room with it (#1608).
  panel?.ownerDocument?.defaultView?.addEventListener('resize', () => {
    if (open) fitHeight();
  });

  // Klick daneben schliesst — dasselbe Muster wie Modell-Auswahl und
  // @-Vervollstaendigung.
  dismissOnOutsideClick({
    isOpen: () => open,
    ownsTarget: (target) => !!target?.closest?.('.chat-token-usage-wrap'),
    onDismiss: () => closePanel(),
  });

  // Tabbing past the panel closes it, as a click elsewhere does.
  dismissOnFocusLeave({
    container: panel?.closest('.chat-token-usage-wrap'),
    isOpen: () => open,
    isPaused: () => rendering,
    onDismiss: () => closePanel(),
  });

  trigger?.addEventListener('click', (event) => {
    event.stopPropagation();
    toggle();
  });

  panel?.addEventListener('click', (event) => {
    const head = event.target.closest?.('.token-breakdown__group-head');
    if (head) {
      // An Ort und Stelle umschalten statt neu zu zeichnen: Die Fläche scrollt,
      // und ein Neuaufbau würde beim Aufklappen unter dem Finger wegspringen.
      const group = head.dataset.group;
      const expanded = head.getAttribute('aria-expanded') === 'true';
      const rows = head.parentElement?.querySelector('.token-breakdown__rows');
      if (expanded) expandedGroups.delete(group);
      else expandedGroups.add(group);
      head.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      head.parentElement?.classList.toggle('token-breakdown__group--open', !expanded);
      if (rows) rows.hidden = expanded;
      return;
    }

    const row = event.target.closest?.('.token-breakdown__row--action');
    if (!row) return;
    const name = row.dataset.skillName;
    if (!name) return;
    closePanel();
    onOpenSkillSettings?.(name);
  });

  panel?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closePanel({ focusTrigger: true });
    }
  });

  trigger?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      closePanel({ focusTrigger: true });
    }
  });

  return { isOpen, open: openPanel, close: closePanel, toggle, refresh, render };
}
