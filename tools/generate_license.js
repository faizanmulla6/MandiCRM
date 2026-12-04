const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const privPath = path.join(__dirname, 'private_key.pem');
if (!fs.existsSync(privPath)) {
  console.error('private_key.pem not found in tools/');
  process.exit(1);
}
const privateKey = fs.readFileSync(privPath, 'utf8');

const customer = process.argv[2] || 'Wholesale Vegetable Commission Agent';
const licenseId = process.argv[3] || `CMDT-${Date.now().toString(36).toUpperCase()}`;
const defaultExp = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const expiresAt = process.argv[4] || defaultExp;
const outFileArg = process.argv[5] || '';

if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) {
  console.error('Expiry date must be YYYY-MM-DD');
  process.exit(1);
}

const payload = {
  product: 'MandiCRM',
  license_id: licenseId,
  customer,
  issued_at: new Date().toISOString().slice(0, 10),
  expires_at: expiresAt,
};

const signature = crypto
  .sign(null, Buffer.from(JSON.stringify(payload), 'utf8'), privateKey)
  .toString('base64url');

const licObj = { payload, signature };
const keyString = 'CMDT-LIC-' + Buffer.from(JSON.stringify(licObj), 'utf8').toString('base64url');

const outFile = outFileArg || path.join(path.dirname(__dirname), `${licenseId}.lic`);
fs.writeFileSync(outFile, keyString, 'utf8');
console.log('Generated License File:', outFile);
console.log('Expires At:', expiresAt);
console.log('License Key String:\n' + keyString);
