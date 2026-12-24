// Workspaces with a past, for the list of workspaces (#1680): folders on
// disk, a chat in each with its last question and mostly the model's
// sentence, and some things only one of them has. Written the way an older
// profile looks — the chats in the single history file, which the app takes
// in on its first start.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** name, days ago, sentence en, sentence de, question en, question de */
const ROOMS = [
  ['garden-planner', 0.1, 'You planned the summer sowing for bed 3.', 'Du hast die Sommeraussaat für Beet 3 geplant.', 'Does the chard still fit into bed 3?', 'Passt der Mangold noch in Beet 3?'],
  ['customer-portal', 1, 'You had the links in the docs checked.', 'Du hast die Links in den Docs prüfen lassen.', 'Check every link in the docs, please.', 'Prüf bitte alle Links in den Docs.'],
  ['family-photos', 2.1, 'You sorted 212 photos by place.', 'Du hast 212 Fotos nach Orten sortiert.', 'Which photos have no place yet?', 'Welche Fotos haben noch keinen Ort?'],
  // No sentence: the last question stands in.
  ['tax-return', 9, '', '', 'Which receipts for October are still missing?', 'Welche Belege für Oktober fehlen noch?'],
  ['old-laptop-backup', 12, 'You compared the backup with the original.', 'Du hast die Sicherung mit dem Original verglichen.', 'Is anything missing in the backup?', 'Fehlt in der Sicherung etwas?'],
  ['framework-agreement-draft-with-all-annexes-and-comments-2027', 14, 'You adjusted the daily rates in section 4 and asked for a second look at the notice periods of every annex.', 'Du hast die Tagessätze in Abschnitt 4 angepasst und die Kündigungsfristen aller Anlagen noch einmal prüfen lassen.', 'Are the notice periods in the annexes the same as in section 9, and if not, which one applies when they contradict each other?', 'Stimmen die Kündigungsfristen in den Anlagen mit Abschnitt 9 überein, und falls nicht, welche gilt bei einem Widerspruch?'],
  ['bike-workshop', 15, 'You added the guide for the hub.', 'Du hast die Anleitung für die Nabe ergänzt.', 'How do I open the hub?', 'Wie öffne ich die Nabe?'],
  ['lab-data', 19, 'You plotted the fourth quarter.', 'Du hast das vierte Quartal geplottet.', 'Why does the curve drop in week 47?', 'Warum fällt die Kurve in Woche 47?'],
];
const MORE = ['recipes', 'podcast', 'club-magazine', 'guitar-course', 'household', 'sailing-licence', 'chess-problems', 'trade-fair-booth'];

async function put(root, file, text) {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text, 'utf8');
}

/**
 * Creates `count` workspaces and writes them into a prepared profile
 * (`prepareUserData` comes first). The first one is the one opened last.
 *
 * @param {{ base: string, userDataDir: string, count: number, locale?: string }} options
 * @returns {Promise<string[]>} their folders
 */
export async function seedWorkspaces({ base, userDataDir, count, locale = 'en' }) {
  const german = locale === 'de';
  const rooms = Array.from({ length: count }, (_, i) => {
    if (i < ROOMS.length) {
      const [name, days, en, de, questionEn, questionDe] = ROOMS[i];
      return { name, days, recap: german ? de : en, question: german ? questionDe : questionEn };
    }
    const base = MORE[(i - ROOMS.length) % MORE.length];
    const round = Math.floor((i - ROOMS.length) / MORE.length) + 1;
    return {
      name: round === 1 ? base : `${base}-${round}`,
      days: 20 + (i - ROOMS.length) * 6,
      recap: german ? `Du hast Teil ${i} abgeschlossen.` : `You finished part ${i}.`,
      question: german ? `Was fehlt noch in Teil ${i}?` : `What is missing in part ${i}?`,
    };
  });
  const roots = rooms.map((room) => path.join(base, room.name));
  for (const root of roots) await put(root, 'README.md', `# ${path.basename(root)}\n`);
  if (count > 0) {
    await put(roots[0], 'AGENTS.md', 'Metric units.\n');
    await put(roots[0], '.agents/memory.md', '- Bed 3 is in the shade.\n- The soil is heavy.\n- No chard next to spinach.\n');
    await put(roots[0], '.agents/skills/planting-plan/SKILL.md', '---\nname: planting-plan\ndescription: Draws a planting plan.\n---\nDraw it.\n');
  }
  const lab = roots[rooms.findIndex((room) => room.name === 'lab-data')];
  if (lab) for (const rule of ['axis-labels', 'units', 'naming', 'colours', 'rounding', 'file-names', 'outliers', 'sources', 'captions', 'versions']) await put(lab, `.agents/rules/${rule}.md`, `Rule about ${rule}.\n`);

  const now = Date.now();
  const at = (room) => now - room.days * DAY;
  await writeFile(path.join(userDataDir, 'folder-history.json'), JSON.stringify({
    paths: roots,
    openedAt: Object.fromEntries(rooms.map((room, i) => [roots[i], new Date(at(room)).toISOString()])),
  }), 'utf8');
  const chatOf = (room, i) => ({
    id: `seed-${i}`,
    workspaceRoot: roots[i],
    title: german ? `Chat zu ${room.name}` : `Chat about ${room.name}`,
    updatedAt: at(room),
    messages: [{ role: 'user', content: room.question }, { role: 'assistant', content: german ? 'Erledigt.' : 'Done.' }],
    ...(room.recap ? { recap: room.recap } : {}),
  });
  await writeFile(path.join(userDataDir, 'chat-history.json'), JSON.stringify({ sessions: rooms.map(chatOf) }), 'utf8');

  const prefsFile = path.join(userDataDir, 'ui-preferences.json');
  const prefs = JSON.parse(await readFile(prefsFile, 'utf8').catch(() => '{}'));
  await writeFile(prefsFile, JSON.stringify({
    ...prefs,
    appLocale: locale,
    ...(count > 1 ? { workspaceScopes: { [roots[1]]: { tools: { on: ['read_chats'], off: ['web_search'] }, mcpServers: { on: ['ticket-desk'], off: [] }, settings: { rulesWorkspaceEnabled: false } } } } : {}),
  }), 'utf8');
  return roots;
}

/**
 * Chats of one workspace that Snotra counted (#1686): each had everything in
 * `idle` at hand and used none of it, except what `used` names for it.
 *
 * @param {{ userDataDir: string, root: string, count: number, idle: string[], used?: (i: number) => string[], locale?: string }} options
 *   names as the index keeps them: `program:/usr/bin/git`, `host:example.com:443`
 */
export async function seedCountedChats({ userDataDir, root, count, idle, used = () => [], locale = 'en' }) {
  const german = locale === 'de';
  const now = Date.now();
  await writeFile(path.join(userDataDir, 'chat-history.json'), JSON.stringify({
    sessions: Array.from({ length: count }, (_, i) => {
      const own = used(i);
      return {
        id: `counted-${i}`,
        workspaceRoot: root,
        title: german ? `Frage ${i + 1}` : `Question ${i + 1}`,
        updatedAt: now - (i + 1) * HOUR,
        messages: [{ role: 'user', content: german ? 'Passt das so?' : 'Is this fine?' }, { role: 'assistant', content: german ? 'Ja.' : 'Yes.' }],
        use: { counted: true, used: own, idle: idle.filter((key) => !own.includes(key)) },
      };
    }),
  }), 'utf8');
}
