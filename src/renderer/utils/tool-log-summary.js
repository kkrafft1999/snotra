/**
 * Kompakter Tool-Log (Issue #60): reine Text-/Zustandslogik für die
 * Einzeiler-Zeile über der aufklappbaren Schrittliste. Bewusst ohne DOM,
 * damit sie mit `node:test` prüfbar ist; das Rendern bleibt in ChatStream.js.
 *
 * Entscheidungen aus dem Issue:
 * - Läuft ein Tool, zeigt die Zeile diesen Schritt; laufen mehrere parallel,
 *   den ersten plus „+N“.
 * - Wartet das Modell zwischen zwei Runden, übernimmt dieselbe Zeile
 *   „Modell denkt nach …“, damit über dem Tool-Log keine eigene Phasen-Zeile
 *   mehr ein- und ausblendet.
 * - Ist alles erledigt, werden die Schritte nach Art gruppiert
 *   („4 Dateien gelesen · 2 Suchen“). Schritte ohne bekannte Art — Sessions,
 *   die vor #60 gespeichert wurden — fallen auf „‹letzter Schritt› ·
 *   N weitere Schritte“ zurück.
 */

import { t } from '../i18n.js';

/**
 * A function rather than a constant: the label depends on the language and
 * must not freeze when the module loads (#290) — same reasoning as for the
 * mode options in `tool-approval-view.js`.
 */
export function thinkingLabel() {
  return t('toolLog.thinking');
}

/**
 * Ab dieser Denkdauer zeigt die Zeile die verstrichene Zeit (Issue #87). Kurze
 * Pausen bleiben ruhig; bei Reasoning-Modellen mit großem Kontext dauert eine
 * Runde aber leicht Minuten — dann wirkt die App ohne Zähler „hängend“.
 */
export const THINKING_ELAPSED_MIN_MS = 5000;

/** Höchstens so viele Gruppen stehen in der Zeile, der Rest wird gezählt. */
const MAX_SUMMARY_GROUPS = 3;

/**
 * Catalogue key per category; `.one` and `.other` hang below it. The keys are
 * the values of TOOL_CATEGORIES (`src/shared/contracts/tool-categories.js`) —
 * written out as strings on purpose, so this module stays testable without the
 * contract bundle.
 */
const GROUP_KEYS = {
  skill: 'toolLog.group.skill',
  'skill-write': 'toolLog.group.skillWrite',
  rule: 'toolLog.group.rule',
  read: 'toolLog.group.read',
  search: 'toolLog.group.search',
  manual: 'toolLog.group.manual',
  list: 'toolLog.group.list',
  check: 'toolLog.group.check',
  write: 'toolLog.group.write',
  image: 'toolLog.group.image',
  view: 'toolLog.group.view',
  // Since #102 no longer only Python: the category covers every execution.
  exec: 'toolLog.group.exec',
  other: 'toolLog.group.other',
};

/**
 * Rang der Kategorien in der Zusammenfassung: kleiner ist wichtiger. Ein
 * Skill-Zugriff oder eine geschriebene Datei sagt mehr als eine Auflistung —
 * deshalb ordnet die Zeile nach Wichtigkeit und nicht nach Reihenfolge, und
 * Unwichtiges fällt bei vielen Gruppen zuerst in „N weitere Schritte“.
 */
const CATEGORY_RANK = {
  // Ausgefuehrter Code und Shell-Befehle stehen vorn: dass ueberhaupt etwas
  // gelaufen ist, ist die wichtigste Auskunft eines Zuges (#86/#102).
  exec: 1,
  skill: 2,
  'skill-write': 2,
  rule: 2,
  // An image was paid for and is there to be looked at (#85).
  image: 3,
  write: 4,
  // What the model looked at (#1478): the picture behind its next step.
  view: 5,
  search: 5,
  // Where an answer about Snotra came from (#947) — ahead of the file reads.
  manual: 5,
  read: 6,
  list: 7,
  check: 8,
  other: 9,
};

function categoryRank(category) {
  return CATEGORY_RANK[category] ?? CATEGORY_RANK.other;
}

/** Persistierte Alt-Sessions enthalten fertige Strings statt Objekte. */
export function toolLineText(entry) {
  if (typeof entry === 'string') return entry;
  return entry?.line ?? entry?.summary ?? entry?.text ?? '';
}

export function formatStepCountLabel(n) {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  if (count === 0) return '';
  return count === 1 ? t('toolLog.steps.one', { count }) : t('toolLog.steps.other', { count });
}

export function formatMoreStepsLabel(n) {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  if (count === 0) return '';
  return count === 1 ? t('toolLog.moreSteps.one', { count }) : t('toolLog.moreSteps.other', { count });
}

/** Verstrichene Zeit als m:ss, ab einer Stunde h:mm:ss. */
export function formatElapsedLabel(ms) {
  const total = Math.floor(Math.max(0, Number(ms) || 0) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, '0') : String(minutes);
  return `${hours > 0 ? `${hours}:` : ''}${mm}:${String(seconds).padStart(2, '0')}`;
}

export function formatGroupLabel(category, n) {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  if (count === 0) return '';
  const key = GROUP_KEYS[category] || GROUP_KEYS.other;
  return t(`${key}.${count === 1 ? 'one' : 'other'}`, { count });
}

/**
 * Schritte nach Kategorie zählen, in der Reihenfolge des ersten Auftretens
 * (wie ausgeführt) — nicht nach Häufigkeit, damit die Zeile bei gleichem
 * Ablauf gleich aussieht.
 *
 * @returns {Array<{ category: string, count: number }>}
 */
export function groupToolSteps(steps) {
  const list = Array.isArray(steps) ? steps : [];
  const order = [];
  const counts = new Map();
  for (const step of list) {
    const category = step?.category || 'other';
    if (!counts.has(category)) order.push(category);
    counts.set(category, (counts.get(category) || 0) + 1);
  }
  return order.map((category) => ({ category, count: counts.get(category) }));
}

function hasKnownCategory(steps) {
  return steps.some((s) => s?.category && s.category !== 'other');
}

/** Gruppierte Zusammenfassung: bis zu drei Gruppen nach Rang, Rest gezählt. */
function summarizeGroups(steps) {
  const groups = groupToolSteps(steps).sort(
    (a, b) => categoryRank(a.category) - categoryRank(b.category)
  );
  const shown = groups.slice(0, MAX_SUMMARY_GROUPS);
  const rest = groups
    .slice(MAX_SUMMARY_GROUPS)
    .reduce((sum, group) => sum + group.count, 0);
  const more = formatMoreStepsLabel(rest);
  return {
    text: shown.map((g) => formatGroupLabel(g.category, g.count)).join(' · '),
    extra: more ? `· ${more}` : '',
    category: shown[0]?.category || null,
  };
}

/**
 * Einzeiler aus der aktuellen Schrittliste ableiten.
 *
 * @param {Array<{ text: string, state: 'pending' | 'running' | 'done',
 *   category?: string }>} steps
 *   Schritte in Ausführungsreihenfolge (wie in der aufgeklappten Liste).
 * @param {{ thinking?: boolean, elapsedMs?: number }} [options]
 *   `thinking`: Das Modell wartet auf die nächste Runde (kein Tool läuft).
 *   Dann zeigt die Zeile „Modell denkt nach …“ statt der Zusammenfassung;
 *   ein laufender Schritt hat weiterhin Vorrang.
 *   `elapsedMs`: Dauer des aktuellen Nachdenkens; ab THINKING_ELAPSED_MIN_MS
 *   erscheint sie als `elapsed` (Issue #87).
 * @returns {{ text: string, state: 'pending' | 'running' | 'done', extra: string,
 *   elapsed: string, category: string | null, count: number, expandable: boolean }}
 *   `extra` ist der Zusatz hinter dem Text („+2“, „· 4 weitere Schritte“ bzw.
 *   „· 5 Schritte“ beim Nachdenken), `elapsed` die verstrichene Denkzeit
 *   („· 1:23“, sonst leer), `category` bestimmt das Symbol,
 *   `expandable` sagt, ob sich das Aufklappen lohnt (ab zwei Schritten; beim
 *   Nachdenken ab einem, weil die Zeile dann keinen Schritt zeigt).
 *   Sicherheitsnetz: Bei vorhandenen Schritten ist `text` nie leer — im
 *   Zweifel steht dort „N Schritte“ (Issue #87, leere Zeile im Feld gesehen).
 */
export function summarizeToolLog(steps, options = {}) {
  const summary = { elapsed: '', ...computeToolLogSummary(steps, options) };
  if (summary.count > 0 && !summary.text) {
    summary.text = formatStepCountLabel(summary.count);
    summary.extra = '';
  }
  return summary;
}

function computeToolLogSummary(steps, { thinking = false, elapsedMs = 0 } = {}) {
  const list = Array.isArray(steps) ? steps : [];
  const count = list.length;
  const expandable = count >= 2;
  if (count === 0) {
    return { text: '', state: 'done', extra: '', category: null, count, expandable };
  }

  const active = list.filter((s) => s && s.state !== 'done');
  if (active.length > 0) {
    const first = active[0];
    return {
      text: first.text || '',
      state: first.state === 'pending' ? 'pending' : 'running',
      extra: active.length > 1 ? `+${active.length - 1}` : '',
      category: first.category || null,
      count,
      expandable,
    };
  }

  if (thinking) {
    const ms = Number(elapsedMs) || 0;
    return {
      text: thinkingLabel(),
      state: 'running',
      extra: `· ${formatStepCountLabel(count)}`,
      elapsed: ms >= THINKING_ELAPSED_MIN_MS ? `· ${formatElapsedLabel(ms)}` : '',
      category: null,
      count,
      expandable: true,
    };
  }

  // Alt-Sessions kennen die Tool-Art nicht: letzter Schritt plus Rest-Zähler.
  if (!hasKnownCategory(list)) {
    const last = list[count - 1];
    const more = formatMoreStepsLabel(count - 1);
    return {
      text: last?.text || '',
      state: 'done',
      extra: more ? `· ${more}` : '',
      category: null,
      count,
      expandable,
    };
  }

  const grouped = summarizeGroups(list);
  return { ...grouped, state: 'done', count, expandable };
}
