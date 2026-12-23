/* What all ways share, so that the owner compares ways and not details: the symbols in the colour of their kind, the two tags, the rail,
   the chat, and the one question of the system. How to use it: SETUP-CONTRACT.md, "Shared parts" */

/* ---- symbols and tags ---- */
/* a thing, a type or a row of kinds() in the colour of its kind. st: 'here' accent · 'base' quiet · 'offhere' pale · 'off' dashed */
const kindSym = (x, { px = 32, st = 'here', cls = '', title = '' } = {}) => { const type = (x.type || x.sym || x).split(':')[0], name = type === 'python' ? 'shell' : type; return sym(name, { px, title, cls: `${kindOf(type).cls} ${{ here: 'own', base: 'base', offhere: 'off', off: 'ghost' }[st] || ''} ${cls}` }); };
/* the two marks of the graphic. A row of KINDS carries its own; inside "Dateien" only writing asks; what you allowed has none */
const TAGS = { asks: ['fragt vorher', 'Snotra fragt dich, bevor es das tut', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.4 9.6a2.7 2.7 0 1 1 3.9 2.4c-.9.5-1.3 1-1.3 1.9M12 17v.1'], net: ['geht ins Netz', 'Dabei verlassen Daten deinen Rechner', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18'] };
const marksOf = (x) => (x.marks ? x.marks : x.id === 'files:Schreiben' ? ['asks'] : ['program', 'host', 'folder', 'env'].includes(x.type) ? [] : kindOf(x).marks);
const tags = (x) => marksOf(x).map((m) => `<span class="s-tag ${m}" title="${TAGS[m][1]}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${TAGS[m][2]}"/></svg>${TAGS[m][0]}</span>`).join('');

/* ---- the rail: the same rooms in every situation. A room nobody has entered yet is dashed ---- */
const roomIds = () => ['kundenportal', 'gartenplaner', 'steuer-2026', 'segelschein', 'hofladen'];
const railHTML = () => `<nav class="s-rail" aria-label="Räume">${roomIds().map((id) => { const on = id === T.room, fresh = !M[id].done, name = fresh ? `${id}, neu` : id; return `<button data-goto="${id}" class="${on ? 'on' : ''} ${fresh ? 'fresh' : ''}" ${on ? 'aria-current="true"' : ''} aria-label="${name}" title="${name}">${look().mark(theRoom(id), { px: 40, on })}</button>`; }).join('')}</nav>`;

/* ---- the chat of the example rooms: the last answer, and in kundenportal a half-written message that needs the calendar ---- */
const LAST = { kundenportal: { a: 'Der Merge Request ist angelegt. Anna prüft ihn und will ihn am <b>7. Januar</b> mit dir durchgehen.', draft: 'Trag mir das für 10 Uhr in den Kalender ein' } };
const FIRST = ['Schreib einen Aushang für Samstag', 'Vergleich die Preise mit der Vorwoche'];
const draftOf = (rid = T.room) => M[rid].talk.draft ?? LAST[rid]?.draft ?? '';
/* after: HTML of the way below the messages · composer false leaves the message field out */
const roomChat = (r = theRoom(), { after = '', composer = true } = {}) => {
  const { said } = M[r.id].talk, last = LAST[r.id], begin = !said.length && !draftOf(r.id);
  const first = r.fresh ? `<div>${things(r.id).length || M[r.id].mode ? 'hofladen ist eingerichtet.' : 'Hier ist alles wie überall.'} Womit fangen wir an?</div>${begin ? `<div class="starts">${FIRST.map((t) => `<button class="btn" data-chat="start" data-text="${t}">${t}</button>`).join('')}</div>` : ''}` : `<div class="q">${r.q}</div><div class="t">${ic(last ? 'check' : 'file')}${r.tool}</div><div>${last?.a || r.a}</div>`;
  const more = said.map((x) => (x.q ? `<div class="q">${esc(x.q)}</div>` : x.card ? chatCard(x.card) : `${x.t ? `<div class="t">${ic('check')}<span>${x.t}</span></div>` : ''}<div>${x.a}</div>`)).join('');
  return `<div class="ch"><i class="dot"></i><span>${r.fresh ? 'Neuer Chat' : r.open}</span></div><div class="msgs s-msgs" data-scroll="chat">${first}${more}${after}</div>${composer ? `<div class="comp s-comp"><textarea id="say" rows="2" aria-label="Nachricht" placeholder="Nachricht …">${esc(draftOf(r.id))}</textarea><div class="pl"><span class="pill">gpt-5</span><span class="pill" data-mode>${M[r.id].mode || 'Intelligent'}</span></div><button class="send" data-chat="send" aria-label="Senden">${ic('up')}</button></div>` : ''}`;
};
/* the cursor goes back to the message you were writing: after something was fetched, after moving in */
const toChat = () => { const m = $('#say'); if (!m) return; m.focus({ preventScroll: true }); m.setSelectionRange(m.value.length, m.value.length); };
const chatEnd = () => { const m = $('.s-msgs', stage); if (m) m.scrollTop = m.scrollHeight; };
const answerWith = (...x) => { rs().talk.said.push(...x); paint('said'); chatEnd(); toChat(); };
/* a skill grants nothing: what it needs is asked here, when it is needed. "Immer in diesem Raum" is what the system confirms */
const CAL = { ids: ['program:kalender-cli', 'host:kalender.example.com'], done: { t: 'Kalender benutzt', a: 'Steht im Kalender: <b>7. Januar, 10 Uhr</b>, Rechnungsliste mit Anna durchgehen.' } };
const chatCard = () => `<div class="ask s-ask"><b>Darf Snotra den Termin eintragen?</b><br><span class="muted">Der Skill kalender braucht dafür das Programm kalender-cli und die Adresse kalender.example.com.</span><div class="acts"><button class="btn p" data-chat="once" data-f="once">Einmal erlauben</button><button class="btn" data-chat="always" data-f="always">Immer in diesem Raum</button><button class="btn" data-chat="deny" data-f="deny">Ablehnen</button></div></div>`;
/* a way that answers itself has said(text) and returns true */
const say = (text) => {
  if (!text.trim()) return; const m = rs(); m.talk.draft = ''; m.talk.said = m.talk.said.filter((x) => !x.card); if (way().said?.(text) === true) return;
  const cal = /kalender|termin/i.test(text), has = isOn('skill:kalender');
  answerWith({ q: text }, !cal ? { a: 'Mache ich. Ich melde mich, sobald etwas fertig ist.' } : !has ? { a: 'An deinen Kalender komme ich in diesem Raum nicht heran. Hol ihn oben links dazu, oder drück ⌘ J.' } : CAL.ids.some((id) => needsYes(id)) ? { card: 'cal' } : CAL.done);
};
const cardGone = () => { const t = rs().talk; t.said = t.said.filter((x) => !x.card); };
const chatClick = (e) => {
  const b = e.target.closest('[data-chat]'), what = b?.dataset.chat; if (!b) return false;
  if (what === 'send') say(draftOf()); else if (what === 'start') { rs().talk.draft = b.dataset.text; paint('draft'); toChat(); }
  else if (what === 'once') { cardGone(); answerWith(CAL.done); } else if (what === 'deny') { cardGone(); answerWith({ a: 'Gut, ich trage nichts ein.' }); }
  else if (what === 'always') askSystem(CAL.ids, () => { cardGone(); change('kalender-cli ist hier erlaubt', (m) => CAL.ids.forEach((id) => onIn(m, id, T.room))); answerWith(CAL.done); });
  return true;
};
const chatKey = (e) => { if (e.target.id !== 'say' || e.key !== 'Enter' || e.shiftKey) return false; e.preventDefault(); if (!e.repeat) say(e.target.value); return true; };

/* ---- the one question of the system. It looks like the operating system's own window, not like Snotra ----
   askSystem(ids, yes, no): asks once for everything among ids that needs it (needsYes in setup-core.js) and then calls yes(), or no(ids that
   were refused). If nothing needs it, yes() is called at once: so every way of switching something on can simply go through here */
let system = null, asked = 0; /* asked: how often it came up, for the check */
const WHAT = { program: (n, at) => `${at}das Programm „${n}“ benutzen`, host: (n, at) => `sich ${at}mit „${n}“ verbinden`, folder: (n, at) => `${at}den Ordner „${n}“ nebenan lesen` };
const whatOf = (id, at = '') => WHAT[id.split(':')[0]](esc(id.slice(id.indexOf(':') + 1).replace(/^\.\.\//, '')), at);
function askSystem(ids, yes, no) {
  const l = [...new Set([].concat(ids))].filter((id) => needsYes(id)); if (!l.length) return yes(); if (system) return;
  asked++; const el = document.createElement('div'), one = l.length === 1, at = `im Raum ${esc(T.room)} `; el.className = 'os-v';
  el.innerHTML = `<div class="os" role="alertdialog" aria-modal="true" aria-labelledby="os-t" aria-describedby="os-d"><img src="${APP_ICON}" alt="" width="56" height="56"><div><b id="os-t">„Snotra Agent“ möchte ${one ? `${whatOf(l[0], at)}.` : `${at}mehr dürfen:`}</b>${one ? '' : `<ul>${l.map((id) => `<li>${whatOf(id)}</li>`).join('')}</ul>`}<p id="os-d">Gilt nur in diesem Raum. Du kannst es dort jederzeit wieder ausschalten.</p><div class="os-b"><button data-sys="no">Nicht erlauben</button><button data-sys="ok">Erlauben</button></div></div></div>`;
  system = { el, yes, no, l, from: document.activeElement }; stage.append(el); keepSystem(view()); anim($('.os', el), [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.97)' }, { opacity: 1, transform: 'translate(-50%,-50%)' }], 160);
}
/* while it is open nothing behind it reacts, also after the view was drawn again */
const keepSystem = (layer) => { if (!system) return; layer.inert = true; stage.append(system.el); $('[data-sys=no]', system.el).focus({ preventScroll: true }); };
const dropSystem = () => { const s = system; if (!s) return; system = null; s.el.remove(); const l = view(); if (l) l.inert = false; if (s.from?.isConnected) s.from.focus({ preventScroll: true }); return s; };
const answerSystem = (ok) => { const s = dropSystem(); if (ok) s.yes(); else s.no?.(s.l); };
const systemClick = (e) => { if (!system) return false; const b = e.target.closest('[data-sys]'); if (b) answerSystem(b.dataset.sys === 'ok'); return true; };
const systemKey = (e) => {
  if (!system || e.target.closest?.('.bar')) return false; const b = $$('[data-sys]', system.el), i = b.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); answerSystem(false); } else if (['Tab', 'ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); b[(i + 1) % 2].focus(); } else if (e.key === 'Enter' && e.repeat) e.preventDefault();
  return true;
};
/* entering the new room: the system asks for the folder outside if it was ticked. Refused means: in without it */
const comeIn = (plain) => (plain ? moveIn({ plain: true }) : askSystem(chosen(), () => moveIn(), (without) => moveIn({ without })));
