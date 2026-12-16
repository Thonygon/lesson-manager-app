const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/lib/hosting-api-url.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleRef = { exports: {} };
new Function('module', 'exports', 'require', compiled)(moduleRef, moduleRef.exports, () => ({ Platform: { OS: 'web' } }));
const { hostingApiUrl } = moduleRef.exports;

assert.equal(hostingApiUrl('/api/choose-role', 'web'), '/api/choose-role');
assert.equal(hostingApiUrl('/api/choose-role', 'ios', 'https://app.masterclassio.com/'), 'https://app.masterclassio.com/api/choose-role');
assert.equal(hostingApiUrl('/api/program-topic-videos?programId=7', 'android', 'https://beta.example/'), 'https://beta.example/api/program-topic-videos?programId=7');
assert.equal(hostingApiUrl('/api/public-exams?page=2', 'ios', ''), 'https://app.masterclassio.com/api/public-exams?page=2');
assert.equal(hostingApiUrl('/api/google-calendar', 'web'), '/api/google-calendar');
assert.equal(hostingApiUrl('/api/google-calendar', 'ios', 'https://app.masterclassio.com/'), 'https://app.masterclassio.com/api/google-calendar');
console.log('Hosting API URL fixtures passed');

const sourceRoot = path.join(__dirname, '../src');
for (const file of fs.readdirSync(sourceRoot, { recursive: true })) {
  if (!/\.tsx?$/.test(file) || file.endsWith('+api.ts')) continue;
  const clientSource = fs.readFileSync(path.join(sourceRoot, file), 'utf8');
  assert.doesNotMatch(clientSource, /\bfetch\s*\(\s*['"`]\/api\//, `${file} must resolve API URLs with hostingApiUrl`);
}
console.log('No direct relative API fetches in Expo source.');
