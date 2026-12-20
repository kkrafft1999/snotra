'use strict';

// The German name of a workspace is „Arbeitsraum“, short „Raum“ (#1580,
// concept docs/concepts/workspace-concept.md, decision 4). Before, the same
// thing had three names: *Ordner*, *Workspace* and *Arbeitsbereich*. These
// tests keep the last two out of the German interface and the German manual.
//
// One exception: OpenAI calls a company account a *workspace*, and a German
// text about signing in with ChatGPT has to use OpenAI's word. A string or a
// manual line that names OpenAI may say *Workspace*.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const de = require('../src/shared/i18n/messages/de.js');

const FORBIDDEN = /Workspace|Arbeitsbereich/i;
const OPENAIS_OWN_WORD = /OpenAI/;

const allowed = (text) => !FORBIDDEN.test(text) || OPENAIS_OWN_WORD.test(text);

test('no German interface string calls the workspace „Workspace“ or „Arbeitsbereich“ (#1580)', () => {
  const offenders = Object.entries(de)
    .filter(([, value]) => typeof value === 'string' && !allowed(value))
    .map(([key, value]) => `${key}: ${value}`);
  assert.deepEqual(offenders, [], 'say „Arbeitsraum“ (or „Raum“ where space is tight)');
});

test('no German manual page calls the workspace „Workspace“ or „Arbeitsbereich“ (#1580)', () => {
  const root = path.join(__dirname, '..', 'manual', 'src', 'content', 'docs', 'de');
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.md')) {
        fs.readFileSync(full, 'utf8').split('\n').forEach((line, i) => {
          // The code calls it `workspace`; a code span or a path may say so.
          const prose = line.replace(/`[^`]*`/g, '').replace(/\]\([^)]*\)/g, ']');
          if (!allowed(prose)) offenders.push(`${path.relative(root, full)}:${i + 1}`);
        });
      }
    }
  };
  walk(root);
  assert.deepEqual(offenders, [], 'say „Arbeitsraum“ (or „Raum“ where space is tight)');
});

test('the German chapter titles of the manual say „Arbeitsraum“ (#1580)', () => {
  const { chapters } = require('../manual/chapters.json');
  const german = chapters.map((chapter) => chapter.label.de);
  assert.deepEqual(german.filter((label) => !allowed(label)), []);
});
