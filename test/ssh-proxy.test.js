// The tunnel helper for git over SSH in the macOS sandbox (#932), against a
// stand-in for the runtime's proxy: it must send the credentials from
// HTTPS_PROXY, pass bytes both ways, and say so when the proxy refuses.
// The real sandbox is exercised in sandbox-isolation.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const { existsSync } = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const fs = require('fs/promises');
const { removeTempDir } = require('./helpers/temp-dir');

const PERL = '/usr/bin/perl';
const SCRIPT = path.join(__dirname, '..', 'src', 'main', 'services', 'ssh-proxy.pl');
const skip = existsSync(PERL) ? false : 'no /usr/bin/perl';

/**
 * A CONNECT proxy that records each request and answers with `status`. An
 * accepted tunnel echoes what it receives, upper-cased, after a greeting that
 * arrives in the same packet as the 200 — as an SSH banner can.
 */
async function fakeProxy(status) {
  const requests = [];
  // A number for every target, or a function of the target `host:port`.
  const statusFor = typeof status === 'function' ? status : () => status;
  const server = net.createServer((socket) => {
    let head = '';
    socket.on('data', function onHead(chunk) {
      head += chunk.toString('latin1');
      if (!head.includes('\r\n\r\n')) return;
      socket.off('data', onHead);
      requests.push(head.split('\r\n\r\n')[0]);
      const answer = statusFor(head.split(' ')[1]);
      if (answer !== 200) {
        const reason = answer === 502 ? 'Bad Gateway' : 'Forbidden';
        socket.end(`HTTP/1.1 ${answer} ${reason}\r\nContent-Length: 0\r\n\r\n`);
        return;
      }
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\nSSH-2.0-fake\r\n');
      socket.on('data', (data) => socket.write(data.toString('latin1').toUpperCase()));
      socket.on('end', () => socket.end());
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, requests, close: () => new Promise((resolve) => server.close(resolve)) };
}

function runHelper(args, proxyUrl, input, extraEnv = {}) {
  return new Promise((resolve) => {
    const child = childProcess.spawn(PERL, [SCRIPT, ...args], {
      env: { PATH: process.env.PATH, HTTPS_PROXY: proxyUrl, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

test('the tunnel carries the proxy credentials and passes bytes both ways', { skip }, async () => {
  const proxy = await fakeProxy(200);
  try {
    // The runtime percent-encodes the user part: a base64 command key.
    const url = `http://srt.Z2l0IGZldGNo%3D:0123abcd@localhost:${proxy.port}`;
    const result = await runHelper(['gitlab.example.com', '22'], url, 'hello');
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout, 'SSH-2.0-fake\r\nHELLO');
    const [line, ...headers] = proxy.requests[0].split('\r\n');
    assert.equal(line, 'CONNECT gitlab.example.com:22 HTTP/1.1');
    const auth = headers.find((h) => h.startsWith('Proxy-Authorization: Basic '));
    assert.equal(Buffer.from(auth.split(' ')[2], 'base64').toString(), 'srt.Z2l0IGZldGNo=:0123abcd');
  } finally {
    await proxy.close();
  }
});

test('a refused connection says so instead of ssh\'s "connection closed"', { skip }, async () => {
  const proxy = await fakeProxy(403);
  try {
    const result = await runHelper(['gitlab.example.com', '22'], `http://u:t@localhost:${proxy.port}`, '');
    assert.equal(result.code, 1);
    assert.match(result.stderr, /the sandbox refused the connection to gitlab\.example\.com:22 \(HTTP\/1\.1 403 Forbidden\)/);
  } finally {
    await proxy.close();
  }
});

test('without a proxy or with a malformed target the helper stops before connecting', { skip }, async () => {
  assert.match((await runHelper(['host', '22'], '', '')).stderr, /no sandbox proxy in HTTPS_PROXY/);
  assert.match((await runHelper(['host;rm -rf', '22'], 'http://localhost:1', '')).stderr, /usage/);
  assert.match((await runHelper(['host', '22x'], 'http://localhost:1', '')).stderr, /usage/);
});

/** The target of each CONNECT the proxy saw. */
function targets(proxy) {
  return proxy.requests.map((request) => request.split(' ')[1]);
}

test('a blocked port 22 to GitHub falls back to ssh.github.com:443, and the run remembers it (#1598)', { skip }, async () => {
  const proxy = await fakeProxy((target) => (target === 'github.com:22' ? 502 : 200));
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-ssh-proxy-'));
  try {
    const url = `http://u:t@localhost:${proxy.port}`;
    const first = await runHelper(['github.com', '22'], url, 'hello', { TMPDIR: tmp });
    assert.equal(first.code, 0, first.stderr);
    assert.equal(first.stdout, 'SSH-2.0-fake\r\nHELLO');
    assert.deepEqual(targets(proxy), ['github.com:22', 'ssh.github.com:443']);
    assert.match(first.stderr, /github\.com:22 is unreachable from this network, using ssh\.github\.com:443/);

    // The next connection of the same run goes to 443 straight away, quietly.
    const second = await runHelper(['github.com', '22'], url, 'again', { TMPDIR: tmp });
    assert.equal(second.code, 0, second.stderr);
    assert.equal(second.stdout, 'SSH-2.0-fake\r\nAGAIN');
    assert.deepEqual(targets(proxy).slice(2), ['ssh.github.com:443']);
    assert.equal(second.stderr, '');
  } finally {
    await proxy.close();
    await removeTempDir(tmp);
  }
});

test('GitLab falls back to altssh.gitlab.com:443 (#1598)', { skip }, async () => {
  const proxy = await fakeProxy((target) => (target === 'gitlab.com:22' ? 502 : 200));
  try {
    const result = await runHelper(['gitlab.com', '22'], `http://u:t@localhost:${proxy.port}`, 'x');
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(targets(proxy), ['gitlab.com:22', 'altssh.gitlab.com:443']);
  } finally {
    await proxy.close();
  }
});

test('no fallback where the sandbox said no, or for a host without a port-443 endpoint (#1598)', { skip }, async () => {
  const refused = await fakeProxy(403);
  try {
    const result = await runHelper(['github.com', '22'], `http://u:t@localhost:${refused.port}`, '');
    assert.equal(result.code, 1);
    assert.deepEqual(targets(refused), ['github.com:22']);
  } finally {
    await refused.close();
  }
  const unreachable = await fakeProxy(502);
  try {
    const result = await runHelper(['gitlab.example.com', '22'], `http://u:t@localhost:${unreachable.port}`, '');
    assert.equal(result.code, 1);
    assert.deepEqual(targets(unreachable), ['gitlab.example.com:22']);
    assert.match(result.stderr, /gitlab\.example\.com:22 \(HTTP\/1\.1 502 Bad Gateway\)/);
  } finally {
    await unreachable.close();
  }
});
