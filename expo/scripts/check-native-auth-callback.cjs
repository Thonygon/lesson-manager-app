const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash, randomFillSync } = require('node:crypto');
const ts = require('typescript');

function load(name, dependencies = {}) {
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../src/lib', name), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const runtime = vm.createContext({ module, exports: module.exports, URL, URLSearchParams, require: key => dependencies[key] });
  vm.runInContext(code, runtime);
  return { ...module.exports, runtime };
}

(async () => {
  const { readNativeAuthCallback, exchangeNativeAuthCode } = load('native-auth-callback.ts');
  const redirect = 'classio://auth-callback';
  for (const url of [redirect, 'classio:///auth-callback']) {
    assert.equal(readNativeAuthCallback(`${url}?code=valid-code`, redirect).code, 'valid-code');
  }
  assert.equal(readNativeAuthCallback('https://auth-callback?code=valid-code', redirect).kind, 'none');
  assert.equal(readNativeAuthCallback('classio://reset-password?code=valid-code', redirect).kind, 'none');
  assert.equal(readNativeAuthCallback('classio://auth-callback#access_token=unverified', redirect).kind, 'none');
  assert.equal(readNativeAuthCallback('classio://auth-callback#error=access_denied', redirect).kind, 'error');

  let exchanges = 0;
  const exchange = async () => { exchanges++; return null; };
  await Promise.all([exchangeNativeAuthCode('valid-code', exchange), exchangeNativeAuthCode('valid-code', exchange)]);
  assert.equal(exchanges, 1);
  await exchangeNativeAuthCode('second-code', exchange);
  assert.equal(exchanges, 2);

  const { installNativeAuthCrypto, runtime } = load('native-auth-crypto.ts', {
    'expo-crypto': {
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      digest: async (algorithm, input) => {
        assert.equal(algorithm, 'SHA-256');
        const digest = createHash('sha256').update(input).digest();
        return digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.byteLength);
      },
      getRandomValues: randomFillSync,
    },
  });
  installNativeAuthCrypto();
  const nativeCrypto = vm.runInContext('globalThis.crypto', runtime);
  assert.notDeepEqual(nativeCrypto.getRandomValues(new Uint32Array(56)), new Uint32Array(56));
  assert.equal(
    Buffer.from(await nativeCrypto.subtle.digest('SHA-256', Buffer.from('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'))).toString('base64url'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
  process.stdout.write('Native authentication callback and PKCE checks passed.\n');
})().catch((error) => { console.error(error); process.exitCode = 1; });
