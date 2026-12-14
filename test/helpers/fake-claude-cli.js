'use strict';

/**
 * A stand-in for the `claude` binary (#428): speaks stream-json on stdin and
 * stdout and calls Snotra's MCP endpoint the way Claude Code does. What it
 * does for a message is chosen by a word in the message:
 *   TOOL  — calls read_file over MCP, then answers with the result
 *   FAIL  — ends the turn with an error result
 *   LIMIT — reports the plan's limit as reached, then fails
 *   SLOW  — streams text until it is stopped
 *   else  — answers "pid=<pid> transcript=<yes|no> images=<n> echo=<text>"
 * `--version` and `auth status` answer as the real CLI does;
 * FAKE_CLAUDE_TOOL and FAKE_CLAUDE_TOOL_ARGS choose the tool TOOL calls;
 * FAKE_CLAUDE_LOGGED_IN=0 makes it signed out, FAKE_CLAUDE_ARGS_FILE records
 * the arguments of a chat process.
 */

const fs = require('node:fs');

const argv = process.argv.slice(2);
if (argv[0] === '--version') {
  process.stdout.write('9.9.9 (Claude Code)\n');
  process.exit(0);
}
if (argv[0] === 'auth' && argv[1] === 'status') {
  process.stdout.write(JSON.stringify({ loggedIn: process.env.FAKE_CLAUDE_LOGGED_IN !== '0', authMethod: 'claude.ai' }));
  process.exit(0);
}
if (process.env.FAKE_CLAUDE_ARGS_FILE) fs.writeFileSync(process.env.FAKE_CLAUDE_ARGS_FILE, JSON.stringify(argv));

const mcpConfig = JSON.parse(fs.readFileSync(argv[argv.indexOf('--mcp-config') + 1], 'utf8'));
const server = Object.values(mcpConfig.mcpServers)[0];
let rpcId = 0;
let callId = 0;

/** @param {object} line */
function emit(line) {
  process.stdout.write(`${JSON.stringify(line)}\n`);
}

/** @param {string} text */
function streamText(text) {
  emit({ type: 'stream_event', event: { type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 1 } } } });
  emit({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } });
  emit({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } });
  emit({ type: 'stream_event', event: { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 7 } } });
  emit({ type: 'stream_event', event: { type: 'message_stop' } });
}

/** @param {string} method @param {object} [params] */
async function rpc(method, params = {}) {
  rpcId += 1;
  const res = await fetch(server.url, {
    method: 'POST',
    headers: { ...server.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: rpcId, method, params }),
  });
  return (await res.json()).result;
}

/** @param {Array<{ type: string, text?: string }>} content */
async function answer(content) {
  const texts = content.filter((b) => b.type === 'text').map((b) => b.text || '');
  const question = texts[texts.length - 1] || '';
  const transcript = texts.length > 1 && texts[0].includes('<conversation>');
  // How many images the message carries (#1527): the question's and the ones
  // a replayed transcript brings along.
  const images = content.filter((b) => b.type === 'image').length;
  if (question.includes('TOOL')) {
    await rpc('initialize', { protocolVersion: '2025-06-18' });
    const listed = await rpc('tools/list');
    // FAKE_CLAUDE_TOOL / FAKE_CLAUDE_TOOL_ARGS pick a real tool of the app (e2e).
    const wanted = process.env.FAKE_CLAUDE_TOOL;
    const tool = (wanted && listed.tools.find((t) => t.name === wanted)) || listed.tools[0];
    const args = process.env.FAKE_CLAUDE_TOOL_ARGS ? JSON.parse(process.env.FAKE_CLAUDE_TOOL_ARGS) : { path: 'notes.txt' };
    streamText('Let me look. ');
    callId += 1;
    const result = await rpc('tools/call', { name: tool.name, arguments: args, _meta: { 'claudecode/toolUseId': `toolu_${callId}` } });
    streamText(`Result: ${result.content[0].text}`);
    emit({ type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', result: 'done' });
    return;
  }
  if (question.includes('FAIL')) {
    emit({ type: 'result', subtype: 'success', is_error: true, result: 'Something broke' });
    return;
  }
  if (question.includes('LIMIT')) {
    emit({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1796745600 } });
    emit({ type: 'result', subtype: 'success', is_error: true, result: 'limit' });
    return;
  }
  if (question.includes('SLOW')) {
    streamText('Once ');
    setInterval(() => emit({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'more ' } } }), 20);
    return;
  }
  streamText(`pid=${process.pid} transcript=${transcript ? 'yes' : 'no'} images=${images} echo=${question}`);
  emit({ type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', result: 'done' });
}

emit({ type: 'system', subtype: 'init', tools: [] });
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    const message = JSON.parse(line);
    answer(message.message.content).catch((err) => {
      process.stderr.write(`fake claude: ${err.message}\n`);
      process.exit(3);
    });
  }
});
process.stdin.on('end', () => process.exit(0));
