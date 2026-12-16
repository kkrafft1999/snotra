// The Claude Code provider (#428) against a fake `claude` binary: a tool call
// comes back to the engine as an ordinary round, the result goes back to the
// waiting CLI, a chat keeps its process, a fresh process gets the transcript,
// and errors, the plan's limit and a stop reach the chat as they should.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { removeTempDir } = require('./helpers/temp-dir');
const provider = require('../src/main/providers/claude-code');
const { CLI_PATH_ENV } = require('../src/main/providers/claude-code-cli');

const FAKE = path.join(__dirname, 'helpers', 'fake-claude-cli.js');

const TOOLS = [{
  type: 'function',
  function: {
    name: 'read_file',
    description: 'Read a file.',
    parameters: { type: 'object', properties: { path: { type: 'string' } } },
  },
}];
const SYSTEM = { role: 'system', content: 'You are Snotra.' };

/** A launcher for the fake CLI that the provider can start like the real one. */
function installFake(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snotra-fake-claude-'));
  let bin;
  if (process.platform === 'win32') {
    bin = path.join(dir, 'claude.cmd');
    fs.writeFileSync(bin, `@"${process.execPath}" "${FAKE}" %*\r\n`);
  } else {
    bin = path.join(dir, 'claude');
    fs.writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`, { mode: 0o755 });
  }
  const previous = process.env[CLI_PATH_ENV];
  process.env[CLI_PATH_ENV] = bin;
  t.after(async () => {
    provider.dispose();
    if (previous === undefined) delete process.env[CLI_PATH_ENV];
    else process.env[CLI_PATH_ENV] = previous;
    await removeTempDir(dir);
  });
  return dir;
}

function recorder() {
  const seen = { text: '', generating: 0 };
  return {
    seen,
    callbacks: {
      onMarkGenerating: () => { seen.generating += 1; },
      onTextDelta: (delta) => { seen.text += delta; },
    },
  };
}

/** @param {object} input */
function round({ messages, cacheKey = 'chat-1', tools = TOOLS, abortSignal, callbacks }) {
  return provider.streamChatRound({
    config: { reasoningEffort: 'low' },
    model: 'sonnet',
    messages,
    tools,
    callbacks: callbacks || recorder().callbacks,
    abortSignal,
    cacheKey,
  });
}

test('a tool call ends the round, and its result goes back to the waiting CLI', async (t) => {
  installFake(t);
  const messages = [SYSTEM, { role: 'user', content: 'TOOL please' }];
  const first = recorder();
  const r1 = await round({ messages, callbacks: first.callbacks });
  assert.equal(r1.finishReason, 'tool_calls');
  assert.equal(r1.message.content, 'Let me look. ');
  assert.deepEqual(r1.message.tool_calls, [{
    id: 'toolu_1',
    type: 'function',
    function: { name: 'read_file', arguments: '{"path":"notes.txt"}' },
  }]);
  assert.equal(first.seen.text, 'Let me look. ');
  assert.ok(r1.usage && r1.usage.completion > 0);

  messages.push(r1.message, { role: 'tool', tool_call_id: 'toolu_1', content: 'pumpernickel' });
  const r2 = await round({ messages });
  assert.equal(r2.finishReason, 'stop');
  assert.equal(r2.message.content, 'Result: pumpernickel');
  assert.equal(r2.message.tool_calls, undefined);
});

test('the next question of a chat goes to the same process; another history starts a new one with the transcript', async (t) => {
  installFake(t);
  const r1 = await round({ messages: [SYSTEM, { role: 'user', content: 'hello' }] });
  const pid = r1.message.content.match(/pid=(\d+)/)[1];
  assert.match(r1.message.content, /transcript=no images=0 echo=hello$/);

  const history = [{ role: 'user', content: 'hello' }, { role: 'assistant', content: r1.message.content }];
  const r2 = await round({ messages: [SYSTEM, ...history, { role: 'user', content: 'again' }] });
  assert.equal(r2.message.content.match(/pid=(\d+)/)[1], pid, 'same process');
  assert.match(r2.message.content, /transcript=no images=0 echo=again$/);

  // An edited history is not what the process saw: a new one, with the transcript.
  const edited = [{ role: 'user', content: 'something else' }, { role: 'assistant', content: 'ok' }];
  const r3 = await round({ messages: [SYSTEM, ...edited, { role: 'user', content: 'third' }] });
  assert.notEqual(r3.message.content.match(/pid=(\d+)/)[1], pid, 'new process');
  assert.match(r3.message.content, /transcript=yes images=0 echo=third$/);
  assert.equal(provider.processCount(), 1);
});

test('a fresh process gets the images of the earlier turns, not a note about them (#1527)', async (t) => {
  installFake(t);
  const IMAGE = { kind: 'image', mediaType: 'image/png', dataBase64: 'AAAA', name: 'shot.png' };
  const r1 = await round({ messages: [SYSTEM, { role: 'user', content: 'look', attachments: [IMAGE] }] });
  assert.match(r1.message.content, /transcript=no images=1 echo=look$/);

  // A history the process has not seen: it is replayed — with the screenshot.
  const earlier = [
    { role: 'user', content: 'look', attachments: [IMAGE] },
    { role: 'assistant', content: 'a cat' },
  ];
  const r2 = await round({ messages: [SYSTEM, ...earlier, { role: 'user', content: 'what colour?' }] });
  assert.match(r2.message.content, /transcript=yes images=1 echo=what colour\?$/);
});

test('the CLI is started without its own tools, settings or sessions', async (t) => {
  const dir = installFake(t);
  const argsFile = path.join(dir, 'args.json');
  process.env.FAKE_CLAUDE_ARGS_FILE = argsFile;
  t.after(() => { delete process.env.FAKE_CLAUDE_ARGS_FILE; });
  await round({ messages: [SYSTEM, { role: 'user', content: 'hi' }] });
  const args = JSON.parse(fs.readFileSync(argsFile, 'utf8'));
  const after = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(after('--tools'), '');
  assert.ok(args.includes('--strict-mcp-config'));
  assert.ok(args.includes('--no-session-persistence'));
  assert.ok(args.includes('--disable-slash-commands'));
  assert.equal(after('--setting-sources'), '');
  assert.equal(after('--allowedTools'), 'mcp__snotra');
  assert.equal(after('--model'), 'sonnet');
  assert.equal(after('--effort'), 'low');
  assert.equal(fs.readFileSync(after('--system-prompt-file'), 'utf8'), 'You are Snotra.');
});

test('an error result and the plan limit reach the chat as messages', async (t) => {
  installFake(t);
  const failed = await round({ messages: [SYSTEM, { role: 'user', content: 'FAIL now' }] });
  assert.equal(failed.error.key, 'provider.claudeCode.error.failed');
  assert.equal(failed.error.params.detail, 'Something broke');
  assert.equal(provider.processCount(), 0, 'a failed process is not kept');

  const limited = await round({ messages: [SYSTEM, { role: 'user', content: 'LIMIT now' }] });
  assert.equal(limited.error.key, 'provider.claudeCode.error.limitUntil');
  assert.equal(limited.error.params.resetTime, 1796745600 * 1000);
});

test('a stop ends the process and returns what was said so far', async (t) => {
  installFake(t);
  const controller = new AbortController();
  const seen = recorder();
  const callbacks = {
    ...seen.callbacks,
    onTextDelta: (delta) => {
      seen.callbacks.onTextDelta(delta);
      if (seen.seen.text.length > 10) controller.abort();
    },
  };
  const result = await round({ messages: [SYSTEM, { role: 'user', content: 'SLOW' }], abortSignal: controller.signal, callbacks });
  assert.equal(result.cancelled, true);
  assert.match(result.message.content, /^Once /);
  assert.equal(provider.processCount(), 0);
});

test('runs on their own keys do not end one another, and a spent key ends its process (#1552)', async (t) => {
  installFake(t);
  // The chat's run holds its process open: it waits for a tool result.
  const asked = [SYSTEM, { role: 'user', content: 'TOOL please' }];
  const parent = await round({ messages: asked });
  assert.equal(parent.finishReason, 'tool_calls');

  // A sub-agent runs next to it, on a key of its own (#1552).
  const sub = await round({
    messages: [SYSTEM, { role: 'user', content: 'hello' }],
    cacheKey: 'chat-1#task-1',
  });
  assert.match(sub.message.content, /echo=hello$/);
  assert.equal(provider.processCount(), 2, 'each run has a process of its own');

  // The chat's process is still alive and answers the call it was waiting on.
  const back = await round({
    messages: [...asked, parent.message, { role: 'tool', tool_call_id: 'toolu_1', content: 'pumpernickel' }],
  });
  assert.equal(back.message.content, 'Result: pumpernickel');

  // The sub-agent's run has ended: nothing will ask on that key again.
  provider.forgetChat('chat-1#task-1');
  assert.equal(provider.processCount(), 1, 'only the chat keeps a process');
});

test('a round without a chat id runs once and leaves no process behind', async (t) => {
  installFake(t);
  const result = await round({ messages: [SYSTEM, { role: 'user', content: 'title please' }], cacheKey: null, tools: [] });
  assert.match(result.message.content, /echo=title please$/);
  assert.equal(provider.processCount(), 0);
});

test('listModels reports a missing or signed-out CLI and otherwise offers the model aliases', async (t) => {
  installFake(t);
  const ok = await provider.listModels({});
  assert.deepEqual(ok.models.map((m) => m.id), ['fable', 'opus', 'sonnet', 'haiku']);

  process.env.FAKE_CLAUDE_LOGGED_IN = '0';
  t.after(() => { delete process.env.FAKE_CLAUDE_LOGGED_IN; });
  const signedOut = await provider.listModels({});
  assert.equal(signedOut.error.key, 'provider.claudeCode.error.notSignedIn');

  process.env[CLI_PATH_ENV] = path.join(os.tmpdir(), 'no-such-claude-binary');
  const missing = await provider.listModels({});
  assert.equal(missing.error.key, 'provider.claudeCode.error.notFound');
  const chat = await round({ messages: [SYSTEM, { role: 'user', content: 'hi' }] });
  assert.equal(chat.error.key, 'provider.claudeCode.error.notFound');
});
