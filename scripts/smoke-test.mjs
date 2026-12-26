import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const targetDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'prompt-lens');
const serverPath = path.join(targetDir, 'dist', 'server.cjs');
const htmlPath = path.join(targetDir, 'dist', 'app.html');
const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-lens-smoke-'));

const proc = spawn(process.execPath, [serverPath, `--data-dir=${tmpDataDir}`], {
  env: {
    ...process.env,
    PROMPT_LENS_APP_HTML: htmlPath,
  },
  stdio: ['pipe', 'pipe', 'pipe'],
});

let stderr = '';
proc.stderr.on('data', (chunk) => {
  stderr += chunk.toString('utf8');
});

let buffer = '';
const pending = new Map();
let nonJsonLines = [];

proc.stdout.on('data', (chunk) => {
  buffer += chunk.toString('utf8');
  let idx;
  while ((idx = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      nonJsonLines.push(line);
      continue;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  }
});

let nextId = 1;
function sendRpc(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`RPC timeout for ${method}`));
    }, 10000);
    pending.set(id, {
      resolve: (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

function sendNotification(method, params = {}) {
  proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
}

try {
  // 1. Initialize
  const initRes = await sendRpc('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'smoke-test', version: '1.0.0' },
  });
  assert.equal(initRes.serverInfo.name, 'prompt-lens');
  sendNotification('notifications/initialized');

  // 2. Tools list & metadata check
  const toolsRes = await sendRpc('tools/list');
  const openTool = toolsRes.tools.find((t) => t.name === 'open_prompt_lens');
  assert.ok(openTool, 'open_prompt_lens tool missing');
  assert.equal(openTool._meta?.ui?.resourceUri, 'ui://prompt-lens/app.html');
  const eps = openTool._meta?.['com.google.antigravity/ui']?.entrypoints;
  assert.ok(Array.isArray(eps), 'entrypoints missing');
  assert.ok(eps.some((e) => e.type === 'aux_pane' && e.hideFloatingComposer === true), 'aux_pane entrypoint missing');
  assert.ok(eps.some((e) => e.type === 'global'), 'global entrypoint missing');

  const expandTool = toolsRes.tools.find((t) => t.name === 'expand_prompt');
  assert.deepEqual(expandTool._meta?.ui?.visibility, ['app']);

  // 3. Resources read
  const resRead = await sendRpc('resources/read', { uri: 'ui://prompt-lens/app.html' });
  const content = resRead.contents?.[0];
  assert.equal(content?.mimeType, 'text/html;profile=mcp-app');
  assert.ok(content?.text && content.text.length > 1000, 'HTML bundle too small');
  assert.ok(content.text.length < 10 * 1024 * 1024, 'HTML bundle exceeds 10 MiB');
  assert.ok(!/<script[^>]+src=["']https?:/i.test(content.text), 'External script tag violates default CSP');
  assert.ok(!/<link[^>]+href=["']https?:/i.test(content.text), 'External stylesheet link violates default CSP');

  // 4. open_prompt_lens with {}
  const openEmpty = await sendRpc('tools/call', { name: 'open_prompt_lens', arguments: {} });
  assert.ok(openEmpty.structuredContent?.presets?.length >= 3, 'Missing presets');
  assert.equal(openEmpty.structuredContent?.settingsSummary?.effectiveMode, 'demo');

  // 5. expand_prompt (bamboo swordsman)
  const expImage = await sendRpc('tools/call', {
    name: 'expand_prompt',
    arguments: {
      prompt: '生成图片：白袍大侠，头戴斗笠，在竹林中舞剑，有竹叶落下',
      domain: 'auto',
    },
  });
  assert.equal(expImage.structuredContent?.detectedDomain, 'image');
  const imageTerms = expImage.structuredContent?.segments?.filter((s) => s.type === 'term');
  assert.ok(imageTerms.length >= 4, 'Expected >= 4 term chips for image prompt');
  assert.ok(imageTerms.some((t) => t.value.includes('伦勃朗')), 'Missing Rembrandt lighting chip');

  // 6. expand_prompt (login API)
  const expCode = await sendRpc('tools/call', {
    name: 'expand_prompt',
    arguments: {
      prompt: '帮我做一个用户登录注册接口',
      domain: 'auto',
    },
  });
  assert.equal(expCode.structuredContent?.detectedDomain, 'code');
  const codeTerms = expCode.structuredContent?.segments?.filter((s) => s.type === 'term');
  assert.ok(codeTerms.length >= 4, 'Expected >= 4 term chips for code prompt');

  // 7. fetch_term_options
  const optsRes = await sendRpc('tools/call', {
    name: 'fetch_term_options',
    arguments: {
      term: '伦勃朗式布光',
      domain: 'image',
    },
  });
  assert.ok(optsRes.structuredContent?.options?.length >= 5, 'Expected >= 5 replacement options');

  // 8. polish_prompt preserving modified chips & harmonizing mood text
  const modifiedSegments = expImage.structuredContent.segments.map((s) =>
    s.type === 'term' && s.value === '电影级胶片颗粒'
      ? { ...s, value: '新中式写意水墨风' }
      : s,
  );
  const polishRes = await sendRpc('tools/call', {
    name: 'polish_prompt',
    arguments: { segments: modifiedSegments },
  });
  const preservedTerm = polishRes.structuredContent?.segments?.find(
    (s) => s.type === 'term' && s.originalValue === '电影级胶片颗粒',
  );
  assert.equal(preservedTerm?.value, '新中式写意水墨风', 'polish_prompt must preserve modified chip value');
  assert.equal(polishRes.structuredContent?.changed, true, 'polish_prompt should harmonize mood text for ink-wash style');
  const polishedText = polishRes.structuredContent?.segments?.map((s) => s.value).join('');
  assert.ok(polishedText.includes('的东方写意水墨意境。'), `Expected harmonized ink-wash mood text, got: ${polishedText}`);

  // 9. save_settings + get_settings (masking check + partial polishMode update)
  const fakeKey = 'sk-test-secret-key-987654';
  const saved = await sendRpc('tools/call', {
    name: 'save_settings',
    arguments: {
      mode: 'demo',
      polishMode: 'manual',
      provider: 'openai-compatible',
      baseUrl: 'https://api.example.com/v1',
      model: 'gpt-4o-mini',
      apiKey: fakeKey,
    },
  });
  assert.equal(saved.structuredContent?.hasApiKey, true);
  assert.equal(saved.structuredContent?.polishMode, 'manual');
  assert.ok(!JSON.stringify(saved).includes(fakeKey), 'Raw API key leaked in save_settings response');

  // Partial update of polishMode only must preserve existing provider/key fields
  const partialSaved = await sendRpc('tools/call', {
    name: 'save_settings',
    arguments: { polishMode: 'auto' },
  });
  assert.equal(partialSaved.structuredContent?.polishMode, 'auto');
  assert.equal(partialSaved.structuredContent?.hasApiKey, true);
  assert.equal(partialSaved.structuredContent?.baseUrl, 'https://api.example.com/v1');

  const loaded = await sendRpc('tools/call', { name: 'get_settings', arguments: {} });
  assert.equal(loaded.structuredContent?.hasApiKey, true);
  assert.equal(loaded.structuredContent?.polishMode, 'auto');
  assert.equal(loaded.structuredContent?.baseUrl, 'https://api.example.com/v1');
  assert.ok(!JSON.stringify(loaded).includes(fakeKey), 'Raw API key leaked in get_settings response');

  assert.equal(nonJsonLines.length, 0, `Stdout polluted with non-JSON lines: ${nonJsonLines.join(' | ')}`);

  console.log('ALL SMOKE TESTS PASSED');
  console.log(JSON.stringify({
    htmlBytes: Buffer.byteLength(content.text, 'utf8'),
    tools: toolsRes.tools.map((t) => t.name),
    imageChipCount: imageTerms.length,
    codeChipCount: codeTerms.length,
    rembrandtOptions: optsRes.structuredContent.options.length,
    polishChanged: polishRes.structuredContent.changed,
    maskedKey: loaded.structuredContent.maskedApiKey,
    stderrBytes: stderr.length,
  }, null, 2));
} finally {
  proc.kill();
  fs.rmSync(tmpDataDir, { recursive: true, force: true });
}
