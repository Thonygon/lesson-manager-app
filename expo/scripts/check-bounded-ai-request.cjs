const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/server/bounded-ai-request.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = { exports: {} };
new Function('module', 'exports', compiled)(loaded, loaded.exports);
const { fetchBoundedAiJson, approvedAiDestination } = loaded.exports;
const readRoute = (name) => fs.readFileSync(path.join(__dirname, '../src/app/api', name), 'utf8');

async function main() {
  const limits = { timeoutMs: 100, maxResponseBytes: 64 };
  const provider = 'https://api.openai.com/v1/chat/completions';
  for (const host of ['openrouter.ai', 'generativelanguage.googleapis.com', 'api.openai.com']) assert.equal(approvedAiDestination(`https://${host}/v1`), true);
  for (const url of ['http://api.openai.com/v1', 'https://api.openai.com.evil.test/v1', 'https://user@api.openai.com/v1', 'https://api.openai.com:444/v1']) assert.equal(approvedAiDestination(url), false);
  let redirectPolicy = '';
  const valid = await fetchBoundedAiJson(provider, { method: 'POST' }, limits, async (_url, init) => { redirectPolicy = init.redirect; return Response.json({ ok: true }); });
  assert.equal(redirectPolicy, 'manual');
  assert.deepEqual(valid.body, { ok: true });
  assert.equal(valid.status, 200);
  await assert.rejects(fetchBoundedAiJson(provider, { headers: { Authorization: 'Bearer private' } }, limits, async (_url, init) => {
    assert.equal(init.redirect, 'manual');
    return new Response(null, { status: 302, headers: { Location: 'https://unapproved.test/collect' } });
  }), /redirected/);
  await assert.rejects(fetchBoundedAiJson(provider, {}, limits, async () => ({ type: 'opaqueredirect', status: 0, redirected: false })), /redirected/);
  const unavailable = await fetchBoundedAiJson(provider, {}, limits, async () => new Response(null, { status: 503 }));
  assert.equal(unavailable.status, 503);
  await assert.rejects(fetchBoundedAiJson(provider, {}, limits, async () => Response.json({ text: 'a'.repeat(100) })), /size limit/);
  const streamed = new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(40)); controller.enqueue(new Uint8Array(40)); controller.close(); } }));
  await assert.rejects(fetchBoundedAiJson(provider, {}, limits, async () => streamed), /size limit/);
  await assert.rejects(fetchBoundedAiJson(provider, {}, { ...limits, timeoutMs: 10 }, async (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))), /timed out/);
  await assert.rejects(fetchBoundedAiJson('https://unapproved.test/v1', {}, limits, async () => { throw new Error('should not fetch'); }), /not approved/);
  assert.equal((readRoute('resource-refine+api.ts').match(/providers\.slice\(0, 2\)/g) || []).length, 2);
  assert.match(readRoute('generate+api.ts'), /providerCalls >= 2/);
  assert.match(readRoute('lesson-plan-cover+api.ts'), /fetchBoundedAiJson/);
  console.log('Bounded AI requests enforce status, response size and timeout.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
