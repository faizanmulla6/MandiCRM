const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { exec, execFileSync } = require('node:child_process');
const { resolveDataDir } = require('./db');
const { verifyMachineActivation } = require('./license/licenseManager');
const { createServerApp } = require('./app');

function logError(msg) {
  try {
    const dir = resolveDataDir();
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'app_log.txt'), `[${new Date().toISOString()}] ${msg}\n`, 'utf8');
  } catch (_) {}
}

if (process.env.REQUIRE_LICENSE_ACTIVATION === '1') {
  const check = verifyMachineActivation(__dirname);
  if (!check.valid && check.machine_mismatch) {
    const msg = `MandiCRM Security Check Failed:\n\n${check.reason}\n\nSoftware Developed by Cmech Droid Tech Solution - Mob no: 9591157740`;
    logError(msg);
    console.error(msg);
    if (process.platform === 'win32') {
      try {
        execFileSync('powershell', [
          '-NoProfile', '-Command',
          `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show('${msg.replace(/'/g, "''").replace(/\n/g, "' + [Environment]::NewLine + '")}', 'MandiCRM License Error', 'OK', 'Error')`
        ], { stdio: 'ignore' });
      } catch (_) {}
    }
    process.exit(1);
  }
}

const PORT = Number(process.env.PORT || 5050);
const HOST = process.env.HOST || '0.0.0.0';
const LOCAL_URL = `http://127.0.0.1:${PORT}`;

const { app, checkAndRunMonthlyAutoBackup } = createServerApp();
const server = http.createServer(app.handler);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`MandiCRM is already running at ${LOCAL_URL}`);
    if (process.env.OPEN_BROWSER === '1' && process.platform === 'win32') {
      exec(`start "" "${LOCAL_URL}"`, () => setTimeout(() => process.exit(0), 500));
    } else {
      process.exit(0);
    }
    return;
  }
  logError(`Server error: ${err.message}`);
  console.error(err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Vegetable Commission CRM running at ${LOCAL_URL} (LAN listening on ${HOST}:${PORT})`);
  try { checkAndRunMonthlyAutoBackup(); } catch (e) { logError(`Auto-backup check failed: ${e.message}`); }
  setInterval(() => {
    try { checkAndRunMonthlyAutoBackup(); } catch (e) { logError(`Auto-backup check failed: ${e.message}`); }
  }, 6 * 60 * 60 * 1000);
  if (process.env.OPEN_BROWSER === '1' && process.platform === 'win32') {
    exec(`start "" "${LOCAL_URL}"`);
  }
});
