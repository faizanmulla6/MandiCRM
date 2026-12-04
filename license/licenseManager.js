const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');
const { resolveDataDir } = require('../db');

// Embedded Ed25519 Public Key (private key is NEVER shipped with the installed app)
const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA0Vvr02QaEcvTXL1irDDHYkmhR/LLDUE2xIsOzgWtUmc=
-----END PUBLIC KEY-----`;

const ACTIVATION_PEPPER = 'CmechDroidTechSolution-MandiCRM-2026-HwLock';

function todayISODate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMachineFingerprint() {
  let machineGuid = '';
  if (process.platform === 'win32') {
    try {
      const out = execSync(
        'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
      );
      const m = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
      if (m) machineGuid = m[1].trim();
    } catch (_) {}
  }
  if (!machineGuid) {
    machineGuid = `${os.hostname()}|${os.platform()}|${os.arch()}|${(os.cpus()[0] && os.cpus()[0].model) || ''}`;
  }
  return crypto.createHash('sha256').update(`${ACTIVATION_PEPPER}:${machineGuid}`).digest('hex');
}

function parseLicenseInput(rawText) {
  const text = String(rawText || '').trim();
  if (!text) throw new Error('License key is empty.');
  let jsonStr = text;
  if (text.startsWith('CMDT-LIC-')) {
    jsonStr = Buffer.from(text.slice('CMDT-LIC-'.length), 'base64url').toString('utf8');
  }
  const obj = JSON.parse(jsonStr);
  if (!obj || !obj.payload || !obj.signature) {
    throw new Error('Malformed license key.');
  }
  return obj;
}

function verifyLicenseKey(rawText, checkExpiry = true) {
  const { payload, signature } = parseLicenseInput(rawText);
  if (payload.product !== 'MandiCRM') {
    throw new Error('License key is not valid for MandiCRM.');
  }
  const canonical = JSON.stringify(payload);
  const ok = crypto.verify(
    null,
    Buffer.from(canonical, 'utf8'),
    PUBLIC_KEY_PEM,
    Buffer.from(signature, 'base64url')
  );
  if (!ok) {
    throw new Error('Invalid license key signature.');
  }
  if (checkExpiry && payload.expires_at) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.expires_at)) {
      throw new Error('Invalid license expiry date format.');
    }
    if (todayISODate() > payload.expires_at) {
      throw new Error(`License expired on ${payload.expires_at}. Please use a new license key.`);
    }
  }
  return payload;
}

function getActivationFilePath() {
  return path.join(resolveDataDir(), 'activation.dat');
}

function computeActivationHmac(record, fp, normalizedDir) {
  return crypto
    .createHmac('sha256', `${ACTIVATION_PEPPER}:${fp}:${normalizedDir}`)
    .update(JSON.stringify(record))
    .digest('hex');
}

function writeActivationRecord(record, fp, normalizedDir) {
  const hmac = computeActivationHmac(record, fp, normalizedDir);
  const actPath = getActivationFilePath();
  fs.mkdirSync(path.dirname(actPath), { recursive: true });
  fs.writeFileSync(actPath, JSON.stringify({ record, hmac }, null, 2), 'utf8');
}

function createMachineActivation(rawLicenseText, installDir) {
  const payload = verifyLicenseKey(rawLicenseText, true);
  const fp = getMachineFingerprint();
  const normalizedDir = path.resolve(installDir).toLowerCase();
  const today = todayISODate();
  const record = {
    license_id: payload.license_id,
    customer: payload.customer,
    issued_at: payload.issued_at,
    expires_at: payload.expires_at || '',
    last_seen_date: today,
    locked_expired: false,
    machine_fp: fp,
    install_dir: normalizedDir,
    activated_at: new Date().toISOString(),
  };
  writeActivationRecord(record, fp, normalizedDir);
  return record;
}

function verifyMachineActivation(currentAppDir) {
  const actPath = getActivationFilePath();
  if (!fs.existsSync(actPath)) {
    return { valid: false, expired: false, machine_mismatch: true, reason: 'No machine activation found. Please run the official Windows installer with your license key.' };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(actPath, 'utf8'));
    const { record, hmac } = parsed;
    const currentFp = getMachineFingerprint();
    const normalizedDir = path.resolve(currentAppDir).toLowerCase();

    if (record.machine_fp !== currentFp) {
      return { valid: false, expired: false, machine_mismatch: true, reason: 'Unauthorized copy: This installation is bound to a different computer.' };
    }
    if (record.install_dir !== normalizedDir) {
      return { valid: false, expired: false, machine_mismatch: true, reason: 'Unauthorized copy: Application files cannot be moved or copied as portable.' };
    }
    const expectedHmac = computeActivationHmac(record, currentFp, normalizedDir);
    if (hmac !== expectedHmac) {
      return { valid: false, expired: false, machine_mismatch: true, reason: 'Activation file tampered or corrupted.' };
    }

    const today = todayISODate();

    // 1. If already permanently marked expired, stay locked even if clock is rolled back
    if (record.locked_expired) {
      return {
        valid: false,
        expired: true,
        machine_mismatch: false,
        record,
        reason: `Your license (${record.license_id}) expired on ${record.expires_at}. Please select a new license key.`,
      };
    }

    // 2. Monotonic clock check: detect if user set Windows system date backwards
    if (record.last_seen_date && today < record.last_seen_date) {
      return {
        valid: false,
        expired: true,
        clock_tampered: true,
        machine_mismatch: false,
        record,
        reason: `System date (${today}) is earlier than last active date (${record.last_seen_date}). Please restore the correct system date or select a new license key.`,
      };
    }

    // 3. Expiry check — latch locked_expired = true once expired
    if (record.expires_at && today > record.expires_at) {
      record.locked_expired = true;
      record.last_seen_date = today;
      writeActivationRecord(record, currentFp, normalizedDir);
      return {
        valid: false,
        expired: true,
        machine_mismatch: false,
        record,
        reason: `Your license (${record.license_id}) expired on ${record.expires_at}. Please select a new license key.`,
      };
    }

    // 4. Advance monotonic high-water mark when date moves forward
    if (!record.last_seen_date || today > record.last_seen_date) {
      record.last_seen_date = today;
      writeActivationRecord(record, currentFp, normalizedDir);
    }

    return { valid: true, expired: false, machine_mismatch: false, record };
  } catch (err) {
    return { valid: false, expired: false, machine_mismatch: true, reason: `Activation check failed: ${err.message}` };
  }
}

module.exports = {
  getMachineFingerprint,
  verifyLicenseKey,
  createMachineActivation,
  verifyMachineActivation,
};
