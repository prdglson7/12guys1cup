/**
 * Locks Fantasy Footballers CSVs into assets/data/footballers.enc.json so they can
 * live in this public repo. Only someone with the unlock code can read them.
 * Never commit the CSVs or the code.
 *
 *   FFB_CODE=xxxx node .github/scripts/lock-footballers.js file1.csv file2.csv ...
 */
const fs = require('fs');
const path = require('path');
const { webcrypto: { subtle }, randomBytes } = require('crypto');

(async () => {
  const code = (process.env.FFB_CODE || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 20) throw new Error('FFB_CODE must be at least 20 letters/numbers.');
  const files = process.argv.slice(2).map(f => ({ name: path.basename(f), text: fs.readFileSync(f, 'utf8') }));
  if (!files.length) throw new Error('No files given.');
  const salt = randomBytes(16), iv = randomBytes(12);
  const base = await subtle.importKey('raw', Buffer.from(code), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 300000, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const data = await subtle.encrypt({ name: 'AES-GCM', iv }, key, Buffer.from(JSON.stringify({ files })));
  const b64 = (b) => Buffer.from(b).toString('base64');
  fs.writeFileSync(path.resolve(__dirname, '../../assets/data/footballers.enc.json'),
    JSON.stringify({ updated: new Date().toISOString(), salt: b64(salt), iv: b64(iv), data: b64(data) }));
  console.log(`Locked ${files.length} files.`);
})().catch(e => { console.error(e.message); process.exit(1); });
