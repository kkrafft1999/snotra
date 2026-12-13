// Text between the steps of a turn (#1488): the answer main keeps while a
// turn runs moves the text written before a step onto that step, so the chat
// can show text and steps in the order they came.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createTurnAnswer, applyTurnEvent, answerForCheckpoint, settleTurn,
} = require('../src/application/chat/turn-messages');

const delta = (text) => ({ type: 'delta', payload: { text } });
const line = (phase, extra = {}) => ({ type: 'tool-line', payload: { phase, line: `step ${phase}`, tool: 'read_file', callIndex: 0, ...extra } });
const describeError = (error) => String(error);

test('a step takes the text streamed before it; the text after it starts anew', () => {
  const answer = createTurnAnswer();
  applyTurnEvent(answer, delta('I look first.'));
  applyTurnEvent(answer, line('start'));
  assert.equal(answer.content, '');
  assert.equal(answer.toolTrace[0].lead, 'I look first.');
  applyTurnEvent(answer, line('done'));
  assert.equal(answer.toolTrace[0].lead, 'I look first.', 'the done line keeps it');
  applyTurnEvent(answer, delta('Found it.'));
  assert.equal(answer.content, 'Found it.');
});

test('the engine\'s lead wins over the streamed text; a step after no text has none', () => {
  const answer = createTurnAnswer();
  applyTurnEvent(answer, delta('streamed'));
  applyTurnEvent(answer, line('start', { lead: 'from the engine' }));
  applyTurnEvent(answer, line('done', { lead: 'from the engine' }));
  applyTurnEvent(answer, line('start', { callIndex: 1 }));
  assert.equal(answer.toolTrace[0].lead, 'from the engine');
  assert.equal(answer.toolTrace[1].lead, undefined);
});

test('a checkpoint without the running step keeps its text as the answer\'s', () => {
  const answer = createTurnAnswer();
  applyTurnEvent(answer, delta('I look first.'));
  applyTurnEvent(answer, line('start'));
  const saved = answerForCheckpoint(answer);
  assert.equal(saved.toolTrace.length, 0);
  assert.equal(saved.content, 'I look first.');
  assert.equal(answer.content, '', 'the answer itself is untouched');
});

test('a settled turn keeps the streamed text where the engine\'s step has none', () => {
  const answer = createTurnAnswer();
  applyTurnEvent(answer, delta('I look first.'));
  applyTurnEvent(answer, line('start'));
  applyTurnEvent(answer, line('done'));
  const settled = settleTurn([], answer, { content: 'Done.', toolTrace: [{ line: 'step done', tool: 'read_file' }] }, { describeError });
  assert.equal(settled[0].content, 'Done.');
  assert.equal(settled[0].toolTrace[0].lead, 'I look first.');
});

test('a stop keeps the text and the steps as they stood', () => {
  const answer = createTurnAnswer();
  applyTurnEvent(answer, delta('I look first.'));
  applyTurnEvent(answer, line('start'));
  applyTurnEvent(answer, delta(''));
  const settled = settleTurn([], answer, { cancelled: true, content: '', toolTrace: [] }, { describeError, stopped: true });
  assert.equal(settled[0].toolTrace[0].lead, 'I look first.');
  assert.equal(settled[0].content, '');
});
