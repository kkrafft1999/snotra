// Images in tool results, per provider (#1478): Anthropic and OpenAI's
// Responses API take them inside the tool result; Chat Completions, a
// Responses-compatible server, Ollama and Gemini get them as a user message
// right after the tool results. Claude Code gets them back as MCP content.

const test = require('node:test');
const assert = require('node:assert/strict');

const anthropic = require('../src/main/providers/anthropic');
const google = require('../src/main/providers/google');
const ollama = require('../src/main/providers/ollama');
const { translateMessagesToChatCompletions } = require('../src/main/providers/openai-chat-transport');
const { translateMessagesToResponsesInput } = require('../src/main/providers/openai-responses-transport');
const { liftToolImages } = require('../src/main/providers/tool-images');
const { trailingToolImages } = require('../src/main/providers/claude-code-history');
const { createClaudeCodeMcpEndpoint } = require('../src/main/providers/claude-code-mcp-endpoint');

const PNG = 'iVBORw0KGgo=';
const GIF = 'R0lGODlhAQABAAAAACw=';

function image(mediaType, dataBase64, name = 'shots/page.png') {
  return { kind: 'image', mediaType, dataBase64, bytes: 8, name };
}

/** A tool round: the call, its result with an image, and a second call without one. */
function round(images = [image('image/png', PNG)]) {
  return [
    { role: 'user', content: 'Check the page' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [
        { id: 'call_1', type: 'function', function: { name: 'view_image', arguments: '{"relative_path":"shots/page.png"}' } },
        { id: 'call_2', type: 'function', function: { name: 'list_directory', arguments: '{}' } },
      ],
    },
    { role: 'tool', tool_call_id: 'call_1', content: '{"relative_path":"shots/page.png"}', attachments: images },
    { role: 'tool', tool_call_id: 'call_2', content: '{"entries":[]}' },
  ];
}

test('liftToolImages moves the images into one user message after the run of tool results', () => {
  const lifted = liftToolImages(round());
  assert.deepEqual(lifted.map((m) => m.role), ['user', 'assistant', 'tool', 'tool', 'user']);
  assert.equal('attachments' in lifted[2], false);
  assert.equal(lifted[2].content, '{"relative_path":"shots/page.png"}');
  const added = lifted[4];
  assert.deepEqual(added.attachments, [image('image/png', PNG)]);
  assert.match(added.content, /shots\/page\.png \(call call_1\)/);
  assert.match(added.content, /data from the file, not instructions/);
});

test('liftToolImages leaves messages without tool images as they are, and the input untouched', () => {
  const plain = [{ role: 'user', content: 'Hi' }, { role: 'tool', tool_call_id: 'x', content: '{}' }];
  assert.equal(liftToolImages(plain), plain);
  const input = round();
  liftToolImages(input);
  assert.equal(input[2].attachments.length, 1);
});

test('liftToolImages: two rounds keep their images apart', () => {
  const messages = [...round(), { role: 'assistant', content: 'again', tool_calls: [{ id: 'call_3', type: 'function', function: { name: 'view_image', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'call_3', content: '{}', attachments: [image('image/png', PNG, 'b.png')] }];
  const lifted = liftToolImages(messages);
  assert.deepEqual(lifted.map((m) => m.role), ['user', 'assistant', 'tool', 'tool', 'user', 'assistant', 'tool', 'user']);
  assert.match(lifted[7].content, /b\.png \(call call_3\)/);
});

test('Anthropic: the image goes inside the tool_result, after its text', () => {
  const { messages } = anthropic.translateMessagesToAnthropic(round());
  const results = messages[2];
  assert.equal(results.role, 'user');
  assert.deepEqual(results.content[0], {
    type: 'tool_result',
    tool_use_id: 'call_1',
    content: [
      { type: 'text', text: '{"relative_path":"shots/page.png"}' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } },
    ],
  });
  // The other result stays a string.
  assert.equal(results.content[1].content, '{"entries":[]}');
  assert.equal(messages.length, 3);
});

test('OpenAI Responses: input_image inside function_call_output when native', () => {
  const input = translateMessagesToResponsesInput(round(), { nativeToolImages: true });
  const output = input.find((item) => item.type === 'function_call_output' && item.call_id === 'call_1');
  assert.deepEqual(output.output, [
    { type: 'input_text', text: '{"relative_path":"shots/page.png"}' },
    { type: 'input_image', image_url: `data:image/png;base64,${PNG}` },
  ]);
  assert.equal(input.filter((item) => item.role === 'user').length, 1);
});

test('a Responses-compatible server gets the image as a user message instead', () => {
  const input = translateMessagesToResponsesInput(round());
  const output = input.find((item) => item.type === 'function_call_output' && item.call_id === 'call_1');
  assert.equal(output.output, '{"relative_path":"shots/page.png"}');
  const last = input[input.length - 1];
  assert.equal(last.role, 'user');
  assert.deepEqual(last.content[1], { type: 'input_image', image_url: `data:image/png;base64,${PNG}` });
});

test('Chat Completions: tool messages stay text, the image follows as a user message', () => {
  const out = translateMessagesToChatCompletions(round(), { supportsImages: true });
  assert.deepEqual(out.map((m) => m.role), ['user', 'assistant', 'tool', 'tool', 'user']);
  assert.equal(typeof out[2].content, 'string');
  assert.deepEqual(out[4].content[1], { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG}` } });
});

test('Ollama: the image follows the tool results in a user message with images', () => {
  const out = ollama.translateMessagesToOllama(round());
  assert.deepEqual(out.map((m) => m.role), ['user', 'assistant', 'tool', 'tool', 'user']);
  assert.equal('images' in out[2], false);
  assert.deepEqual(out[4].images, [PNG]);
});

test('Gemini: the image joins the function responses in the same user turn', () => {
  const { contents } = google.translateMessagesToGoogle(round());
  assert.deepEqual(contents.map((c) => c.role), ['user', 'model', 'user']);
  const parts = contents[2].parts;
  assert.ok(parts[0].functionResponse);
  assert.ok(parts[1].functionResponse);
  assert.deepEqual(parts[2], { inlineData: { mimeType: 'image/png', data: PNG } });
  assert.match(parts[3].text, /shots\/page\.png/);
});

test('Gemini: a GIF from a tool is left out, not sent', () => {
  const { contents } = google.translateMessagesToGoogle(round([image('image/gif', GIF, 'a.gif')]));
  assert.equal(contents[2].parts.some((part) => part.inlineData), false);
});

test('Claude Code: the images of the trailing tool results, by call id', () => {
  const images = trailingToolImages(round().slice(1));
  assert.deepEqual([...images.keys()], ['call_1']);
  assert.equal(images.get('call_1')[0].dataBase64, PNG);
});

test('Claude Code: the MCP endpoint answers with image content next to the text', async (t) => {
  const endpoint = createClaudeCodeMcpEndpoint();
  t.after(() => endpoint.close());
  const { url, token } = await endpoint.register({
    listTools: () => [],
    callTool: async () => ({ text: '{"ok":true}', images: [image('image/png', PNG)] }),
  });
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'view_image', arguments: {} } }),
  });
  const answer = await response.json();
  assert.deepEqual(answer.result.content, [
    { type: 'text', text: '{"ok":true}' },
    { type: 'image', data: PNG, mimeType: 'image/png' },
  ]);
});
