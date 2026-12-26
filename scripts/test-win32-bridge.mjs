import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bridgePath = path.resolve(__dirname, '..', 'dist-desktop', 'win32-bridge.exe');

const proc = spawn(bridgePath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
let stderr = '';
proc.stderr.on('data', (d) => (stderr += d.toString('utf8')));

let buf = '';
const queue = [];
let waiters = [];

proc.stdout.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let idx;
  while ((idx = buf.indexOf('\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    if (waiters.length > 0) waiters.shift()(line);
    else queue.push(line);
  }
});

function readLine(timeoutMs = 5000) {
  if (queue.length > 0) return Promise.resolve(queue.shift());
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('bridge response timeout')), timeoutMs);
    waiters.push((line) => {
      clearTimeout(t);
      resolve(line);
    });
  });
}

function send(obj) {
  proc.stdin.write(JSON.stringify(obj) + '\n');
}

try {
  send({ cmd: 'foreground' });
  const raw = await readLine();
  const res = JSON.parse(raw);
  assert.equal(res.ok, true, `Expected ok:true, got ${raw}`);
  assert.ok(typeof res.hwnd === 'number', 'hwnd should be number');
  assert.ok(typeof res.processName === 'string', 'processName should be string');
  assert.ok(res.rect && res.rect.width >= 0 && res.rect.height >= 0, 'rect should be valid');

  if (res.hwnd > 0) {
    send({ cmd: 'rect', hwnd: res.hwnd });
    const rectRaw = await readLine();
    const rectRes = JSON.parse(rectRaw);
    assert.equal(rectRes.ok, true, `Expected rect ok:true, got ${rectRaw}`);
    assert.equal(rectRes.valid, true, 'Current foreground hwnd should be valid');
  }

  send({ cmd: 'quit' });
  const exitCode = await new Promise((resolve) => proc.once('close', resolve));
  assert.equal(exitCode, 0, `Expected exit code 0, got ${exitCode}`);
  assert.equal(stderr.length, 0, `Expected clean stderr, got: ${stderr}`);

  console.log('WIN32 BRIDGE TEST PASSED');
  console.log(JSON.stringify(res, null, 2));
} catch (err) {
  proc.kill();
  throw err;
}
