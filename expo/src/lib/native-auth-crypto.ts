import { CryptoDigestAlgorithm, digest, getRandomValues } from 'expo-crypto';

// Supabase needs Web Crypto to generate an S256 PKCE challenge on native.
export function installNativeAuthCrypto() {
  if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
  const crypto = globalThis.crypto;
  if (!crypto.getRandomValues) Object.defineProperty(crypto, 'getRandomValues', { value: getRandomValues });
  if (!crypto.subtle) Object.defineProperty(crypto, 'subtle', { value: {} });
  if (!crypto.subtle.digest) {
    Object.defineProperty(crypto.subtle, 'digest', {
      value: async (algorithm: AlgorithmIdentifier, data: BufferSource) => {
        const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
        if (name !== 'SHA-256') throw new Error('Unsupported digest algorithm.');
        return digest(CryptoDigestAlgorithm.SHA256, data);
      },
    });
  }
}
