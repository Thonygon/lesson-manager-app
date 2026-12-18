const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const sourceRoot = process.argv[2] || path.join(__dirname, '../src');
function load(file, platform, window) {
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(sourceRoot, file), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const requireStub = (name) => name === 'react-native' ? { Platform: { OS: platform } } : {};
  vm.runInNewContext(output, { exports: module.exports, module, require: requireStub, window, URLSearchParams });
  return module.exports;
}

// React Native exposes window as an alias for its global object.
const nativeWindow = {};
for (const platform of ['android', 'ios']) {
  assert.equal(typeof load('app/_layout.tsx', platform, nativeWindow).default, 'function');
  const education = load('lib/education-intent.ts', platform, nativeWindow);
  assert.equal(education.educationIntentDestination(), null);
  assert.equal(education.rememberEducationIntent('b7328a24-b9c4-4388-aab5-06f152f890de'), null);
  education.clearEducationIntent();
}

const values = new Map();
const browserWindow = {
  location: { pathname: '/admin-accounts', search: '?q=one', hash: '' },
  sessionStorage: { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) },
};
assert.equal(typeof load('app/_layout.tsx', 'web', browserWindow).default, 'function');
const education = load('lib/education-intent.ts', 'web', browserWindow);
const publicId = 'b7328a24-b9c4-4388-aab5-06f152f890de';
education.rememberEducationIntent(publicId, 'English');
assert.equal(education.educationIntentDestination(), `/education-connect?publicId=${publicId}&subject=English`);
education.clearEducationIntent();
assert.equal(education.educationIntentDestination(), null);

console.log('Native startup and browser education-intent checks passed.');
