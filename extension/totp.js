(function () {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  function normalizeSecret(secret) {
    return String(secret || '').replace(/\s+/g, '').replace(/-/g, '').replace(/=+$/g, '').toUpperCase();
  }

  function base32Decode(secret) {
    const clean = normalizeSecret(secret);
    let bits = '';
    for (const char of clean) {
      const value = alphabet.indexOf(char);
      if (value === -1) throw new Error('Invalid Base32 secret.');
      bits += value.toString(2).padStart(5, '0');
    }

    const bytes = [];
    for (let index = 0; index + 8 <= bits.length; index += 8) {
      bytes.push(parseInt(bits.slice(index, index + 8), 2));
    }
    return new Uint8Array(bytes);
  }

  function counterBytes(counter) {
    const bytes = new Uint8Array(8);
    let value = BigInt(counter);
    for (let index = 7; index >= 0; index -= 1) {
      bytes[index] = Number(value & 0xffn);
      value >>= 8n;
    }
    return bytes;
  }

  async function generateTotp(account, now = Date.now()) {
    const period = Number(account.period || 30);
    const digits = Number(account.digits || 6);
    const algorithm = String(account.algorithm || 'SHA1').replace(/^SHA/i, 'SHA-');
    const counter = Math.floor(now / 1000 / period);
    const key = await crypto.subtle.importKey(
      'raw',
      base32Decode(account.secret),
      { name: 'HMAC', hash: algorithm },
      false,
      ['sign']
    );
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBytes(counter)));
    const offset = signature[signature.length - 1] & 0x0f;
    const binary = ((signature[offset] & 0x7f) << 24)
      | ((signature[offset + 1] & 0xff) << 16)
      | ((signature[offset + 2] & 0xff) << 8)
      | (signature[offset + 3] & 0xff);

    return {
      code: String(binary % (10 ** digits)).padStart(digits, '0'),
      secondsLeft: period - (Math.floor(now / 1000) % period),
      period
    };
  }

  window.macAuthenticatorTotp = {
    generateTotp
  };
}());
