const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');

// Issue #97: Die Meldung lag im Panel "Modelle". Auf jedem anderen Tab ist
// dieses Panel `hidden` — der Nutzer klickte "Übernehmen" und sah nichts.
test('die Speicher-Fehlermeldung steht in der Dialog-Fußzeile, nicht in einem Tab-Panel (#97)', () => {
  const occurrences = html.split('id="modal-save-error"').length - 1;
  assert.equal(occurrences, 1, 'die Meldung gibt es genau einmal');

  const errorAt = html.indexOf('id="modal-save-error"');
  const footerStart = html.indexOf('<footer class="settings-dialog__footer');
  const footerEnd = html.indexOf('</footer>', footerStart);
  assert.ok(footerStart !== -1 && footerEnd !== -1, 'die Fußzeile des Einstellungsdialogs existiert');
  assert.ok(
    errorAt > footerStart && errorAt < footerEnd,
    'die Meldung muss neben "Übernehmen" in der Fußzeile stehen'
  );

  const lastPanelAt = html.lastIndexOf('class="settings-panel"');
  assert.ok(errorAt > lastPanelAt, 'die Meldung darf in keinem der ausblendbaren Tab-Panels liegen');
});

test('die Speicher-Fehlermeldung wird Screenreadern angesagt (#97)', () => {
  const errorAt = html.indexOf('id="modal-save-error"');
  const tagStart = html.lastIndexOf('<p', errorAt);
  const tag = html.slice(tagStart, html.indexOf('>', errorAt) + 1);
  assert.match(tag, /role="alert"/);
});

// Issue #104: Der Dialog zeigte ganze Absaetze, bevor man den ersten Schalter
// sah. Erklaertext gehoert jetzt hinter einen Aufklapper — wie im Tool-Katalog.
test('lange Erklaertexte stehen hinter einem Aufklapper mit Kurzsatz (#104)', () => {
  const notes = html.match(/<details[^>]*class="settings-note[^"]*"/g) || [];
  assert.ok(notes.length >= 10, `zu wenige Aufklapper gefunden: ${notes.length}`);

  const summaries = html.match(/<summary class="settings-note__summary"/g) || [];
  assert.equal(summaries.length, notes.length, 'jeder Aufklapper hat genau eine sichtbare Zeile');

  // Seit Epic #277 traegt der Textkoerper zusaetzlich `data-i18n-html`.
  const bodies = html.match(/<div class="settings-note__body"/g) || [];
  assert.equal(bodies.length, notes.length, 'jeder Aufklapper hat genau einen Textkoerper');
});

test('die sichtbare Zeile eines Hinweises bleibt ein kurzer Satz (#104)', () => {
  const matches = [...html.matchAll(/<summary class="settings-note__summary">([\s\S]*?)<\/summary>/g)];
  assert.ok(matches.length > 0, 'es gibt Aufklapper mit Kurzsatz');
  for (const [, inner] of matches) {
    const text = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    assert.ok(text.length > 0, 'die Kurzzeile ist nicht leer');
    assert.ok(text.length <= 130, `Kurzzeile zu lang (${text.length} Zeichen): ${text}`);
  }
});

// Issue #138: Der Schalter steht im Bereich „Allgemein“. Und er muss sagen,
// dass der absolute Pfad den Anbieter erreicht; sonst ist er eine Falle.
test('der Bereich „Allgemein“ hat einen Schalter für Umgebungsinformationen (#138)', () => {
  assert.equal(html.split('id="input-environment-info"').length - 1, 1);

  const panelStart = html.indexOf('id="panel-settings-general"');
  const panelEnd = html.indexOf('</section>', panelStart);
  const panel = html.slice(panelStart, panelEnd);
  assert.ok(panel.includes('id="input-environment-info"'), 'der Schalter liegt im Allgemein-Panel');

  const toggleAt = panel.indexOf('id="input-environment-info"');

  const hintAt = panel.indexOf('id="hint-environment-info"');
  assert.ok(hintAt > -1, 'zum Schalter gehört ein Erklärtext');
  assert.match(panel.slice(toggleAt, hintAt + 400), /aria-describedby="hint-environment-info"/);
  const hint = panel.slice(hintAt, panel.indexOf('</details>', hintAt));
  assert.match(hint, /absolute[rn]? Pfad|absolute<\/strong>|<strong>absolute/i);
  assert.match(hint, /user name/, 'die Preisgabe wird benannt');
  assert.match(hint, /provider/, 'und wohin sie geht');
});

// Der Umschalter fuer hell/dunkel sass bis v1.7.3 als Knopf in der
// Titelleiste. Er steht jetzt unter „Allgemein" — und nur dort, sonst gaebe es
// zwei Bedienstellen fuer eine Einstellung.
test('das Erscheinungsbild wird unter „Allgemein“ gewählt, nicht in der Titelleiste', () => {
  assert.equal(html.split('id="choice-app-theme"').length - 1, 1);
  assert.ok(!html.includes('id="theme-toggle"'), 'in der Titelleiste steht kein Knopf mehr');

  const panelStart = html.indexOf('id="panel-settings-general"');
  const panel = html.slice(panelStart, html.indexOf('</section>', panelStart));
  const groupAt = panel.indexOf('id="choice-app-theme"');
  assert.ok(groupAt > -1, 'die Auswahl liegt im Allgemein-Panel');

  const group = panel.slice(groupAt, panel.indexOf('</div>', panel.indexOf('value="system"')));
  assert.match(group, /value="light"/);
  assert.match(group, /value="dark"/);
  // Since #999 a third choice follows the operating system.
  assert.match(group, /value="system"/);

  // Segment statt Auswahlliste (#297): eine Gruppe echter Radios, deren Name
  // fuer den Screenreader an der sichtbaren Ueberschrift haengt.
  assert.match(group, /role="radiogroup"/);
  assert.equal(group.split('type="radio"').length - 1, 3);
  assert.match(group, /aria-labelledby="label-app-theme"/);
  assert.match(panel.slice(0, groupAt), /id="label-app-theme"[^>]*>\s*Appearance/);
});

test('die Sofort-Schalter sind echte Schalter, keine Kaestchen (#297)', () => {
  // A checkbox says "chosen, saved later" — these save on the spot, so they
  // carry role="switch" and a label that points at them by id.
  for (const id of [
    'input-environment-info',
    'input-chat-recap',
  ]) {
    const at = html.indexOf(`id="${id}"`);
    assert.ok(at > -1, `${id} fehlt`);
    const tag = html.slice(html.lastIndexOf('<input', at), html.indexOf('>', at) + 1);
    assert.match(tag, /role="switch"/, `${id} ist kein Schalter`);
    assert.match(tag, /class="ds-switch"/, id);
    assert.match(html, new RegExp(`for="${id}"`), `${id} hat kein verbundenes Label`);
  }

  // Und die Rueckmeldung „Gespeichert" steht als Live-Region daneben.
  for (const id of [
    'status-environment-info',
    'status-chat-recap',
    'status-app-theme',
    'status-app-locale',
  ]) {
    const at = html.indexOf(`id="${id}"`);
    assert.ok(at > -1, `${id} fehlt`);
    assert.match(html.slice(at, html.indexOf('>', at) + 1), /role="status"/, id);
  }
});

// CR-B14-08: what the Add model popup reports ("Loading models …", "3 models
// found", an error, a duplicate) is announced without moving the focus.
test('the model status in the Add model popup is a status region (CR-B14-08)', () => {
  const at = html.indexOf('id="model-status"');
  assert.ok(at > -1);
  const tag = html.slice(html.lastIndexOf('<p', at), html.indexOf('>', at) + 1);
  assert.match(tag, /role="status"/);
});

// CR-B14-08: secondary text in the model list reaches 4.5:1 in both themes.
// `--ds-grey-muted` holds that only from 14 px, and an opacity on a row that
// stays usable pulls any colour below it.
test('the model list keeps its secondary text at 4.5:1 (CR-B14-08)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8').replace(/\r\n/g, '\n');
  const rule = (selector) => {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} is missing`);
    return css.slice(at, css.indexOf('}', at));
  };
  const hidden = rule(".settings-pref-row-inner[data-pref-menu-off='true']");
  assert.doesNotMatch(hidden, /opacity/);
  assert.match(hidden, /border-style:\s*dashed/, 'the hidden state stays visible by shape');
  for (const selector of ['.settings-pref-detail', '.settings-empty-hint']) {
    assert.match(rule(selector), /font-size:\s*var\(--ds-font-size-sm\)/, `${selector} is no longer small text`);
    assert.match(rule(selector), /color:\s*var\(--text-muted-strong\)/, selector);
  }
});
