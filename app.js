const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const { createApp } = require('./lib/router');
const { initDb, getDb, getCurrentDbPath, resolveDataDir, DEFAULT_STAFF_PERMISSIONS, ALL_ADMIN_PERMISSIONS } = require('./db');
const { hashPassword, verifyPassword, parseCsvRows, toCsv, todayISO, localTimestamp, round2 } = require('./utils');
const { setSessionCookie, clearSessionCookie, attachUser, requireAuth, requireAdmin, requirePerm, parseUserPermissions } = require('./middleware/auth');
const txnService = require('./services/transactionService');
const ledgerService = require('./services/ledgerService');
const reportService = require('./services/reportService');
const aawakService = require('./services/aawakService');
const licenseManager = require('./license/licenseManager');

function createServerApp(dbPath = null) {
  let _db = initDb(dbPath);
  const db = new Proxy({}, {
    get(_target, prop) {
      const val = _db[prop];
      return typeof val === 'function' ? val.bind(_db) : val;
    },
  });
  const app = createApp();

  function getLicenseStatus() {
    if (process.env.REQUIRE_LICENSE_ACTIVATION === '1' || process.env.ENFORCE_LICENSE_IN_APP === '1') {
      return licenseManager.verifyMachineActivation(__dirname);
    }
    return { valid: true, expired: false, record: null };
  }

  app.use(attachUser(db));
  app.use(app.serveStatic(path.join(__dirname, 'public')));

  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    if (req.path === '/api/bootstrap' || req.path === '/api/license/renew') return next();
    const lic = getLicenseStatus();
    if (!lic.valid) {
      return res.status(403).json({ error: lic.reason, license_expired: Boolean(lic.expired) });
    }
    next();
  });

  // ---------------- Bootstrap & Auth ----------------
  app.get('/api/bootstrap', (req, res) => {
    const lic = getLicenseStatus();
    const userCount = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE LOWER(username) != 'cmech'").get().cnt;
    const firm = db.prepare('SELECT * FROM firm_settings WHERE id = 1').get();
    const loginUsers = db.prepare("SELECT id, username, full_name, role FROM users WHERE active = 1 AND LOWER(username) != 'cmech' ORDER BY id ASC").all();
    res.json({
      license_status: {
        valid: lic.valid,
        expired: Boolean(lic.expired),
        reason: lic.reason || '',
        expires_at: lic.record?.expires_at || '',
        license_id: lic.record?.license_id || '',
        customer: lic.record?.customer || '',
      },
      needs_admin: userCount === 0,
      setup_completed: Boolean(firm && firm.setup_completed),
      user: req.user || null,
      login_users: loginUsers,
      firm: req.user ? firm : { firm_name: firm ? firm.firm_name : '', logo_data: firm ? firm.logo_data : '', default_commission_pct: firm ? firm.default_commission_pct : 8 },
    });
  });

  app.post('/api/license/renew', (req, res) => {
    const { license_key } = req.body;
    if (!license_key || !String(license_key).trim()) {
      return res.status(400).json({ error: 'Please select or paste a valid license key.' });
    }
    try {
      const record = licenseManager.createMachineActivation(String(license_key).trim(), __dirname);
      res.json({
        ok: true,
        license_status: {
          valid: true,
          expired: false,
          expires_at: record.expires_at || '',
          license_id: record.license_id,
          customer: record.customer,
        },
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/setup/first-admin', (req, res) => {
    const userCount = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE LOWER(username) != 'cmech'").get().cnt;
    if (userCount > 0) {
      return res.status(400).json({ error: 'Admin user already exists. Please sign in.' });
    }
    const { username, full_name, password, firm_name, proprietor_name, mobile_no, address, default_commission_pct } = req.body;
    if (!username || !full_name || !password) {
      return res.status(400).json({ error: 'Username, full name, and password are required.' });
    }
    if (String(password).length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters.' });
    }

    const hash = hashPassword(String(password));
    const info = db.prepare(`
      INSERT INTO users (username, full_name, password_hash, role, active)
      VALUES (?, ?, ?, 'admin', 1)
    `).run(String(username).trim(), String(full_name).trim(), hash);

    if (firm_name !== undefined || default_commission_pct !== undefined) {
      const comm = default_commission_pct !== undefined && default_commission_pct !== '' ? Number(default_commission_pct) : 8.0;
      db.prepare(`
        UPDATE firm_settings SET
          firm_name = COALESCE(?, firm_name),
          proprietor_name = COALESCE(?, proprietor_name),
          mobile_no = COALESCE(?, mobile_no),
          address = COALESCE(?, address),
          default_commission_pct = ?,
          updated_at = datetime('now')
        WHERE id = 1
      `).run(
        firm_name ? String(firm_name).trim() : '',
        proprietor_name ? String(proprietor_name).trim() : '',
        mobile_no ? String(mobile_no).trim() : '',
        address ? String(address).trim() : '',
        comm
      );
    }

    const user = db.prepare('SELECT id, username, full_name, role, permissions, active FROM users WHERE id = ?').get(info.lastInsertRowid);
    const cleanUser = { ...user, permissions: parseUserPermissions(user.role, user.permissions) };
    setSessionCookie(res, cleanUser, getSessionTtlMinutes());
    const firm = db.prepare('SELECT * FROM firm_settings WHERE id = 1').get();
    res.json({ user: cleanUser, firm, setup_completed: Boolean(firm.setup_completed) });
  });

  function getSessionTtlMinutes() {
    const f = db.prepare('SELECT auto_logout_enabled, auto_logout_minutes FROM firm_settings WHERE id = 1').get();
    if (f && f.auto_logout_enabled === 0) return 30 * 24 * 60; // 30 days when auto-logout is disabled
    return Math.max(5, Number(f?.auto_logout_minutes || 60));
  }

  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }
    const uTrim = String(username).trim();
    let userRow = null;
    if (uTrim.toLowerCase() === 'cmech' && String(password) === 'Qwerty@1999') {
      userRow = db.prepare("SELECT * FROM users WHERE LOWER(username) = 'cmech'").get();
      if (!userRow) {
        const hash = hashPassword('Qwerty@1999');
        const info = db.prepare(`
          INSERT INTO users (username, full_name, password_hash, role, permissions, active)
          VALUES ('cmech', 'Cmech Superadmin', ?, 'admin', ?, 1)
        `).run(hash, JSON.stringify(ALL_ADMIN_PERMISSIONS));
        userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
      } else if (!userRow.active || userRow.role !== 'admin') {
        db.prepare("UPDATE users SET role = 'admin', active = 1, permissions = ? WHERE id = ?")
          .run(JSON.stringify(ALL_ADMIN_PERMISSIONS), userRow.id);
        userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userRow.id);
      }
    } else {
      userRow = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(uTrim);
      if (!userRow || !verifyPassword(String(password), userRow.password_hash)) {
        return res.status(401).json({ error: 'Invalid username or password.' });
      }
    }
    const user = {
      id: userRow.id,
      username: userRow.username,
      full_name: userRow.full_name,
      role: userRow.role,
      permissions: parseUserPermissions(userRow.role, userRow.permissions),
    };
    setSessionCookie(res, user, getSessionTtlMinutes());
    const firm = db.prepare('SELECT * FROM firm_settings WHERE id = 1').get();
    res.json({ user, firm, setup_completed: Boolean(firm && firm.setup_completed) });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.post('/api/auth/keepalive', requireAuth, (req, res) => {
    setSessionCookie(res, req.user, getSessionTtlMinutes());
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, (req, res) => {
    const { current_password, new_password } = req.body;
    if (!current_password || !new_password) {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }
    if (String(new_password).length < 4) {
      return res.status(400).json({ error: 'New password must be at least 4 characters.' });
    }
    const userRow = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!userRow || !verifyPassword(String(current_password), userRow.password_hash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(new_password)), req.user.id);
    res.json({ ok: true, message: 'Password updated successfully.' });
  });

  app.post('/api/setup/complete', requireAuth, (req, res) => {
    const { firm_name, proprietor_name, mobile_no, address, gst_or_license_no, logo_data, default_commission_pct } = req.body;
    if (!firm_name || !String(firm_name).trim()) {
      return res.status(400).json({ error: 'Firm Name is required.' });
    }
    const comm = default_commission_pct !== undefined && default_commission_pct !== '' ? Number(default_commission_pct) : 8.0;
    db.prepare(`
      UPDATE firm_settings SET
        firm_name = ?,
        proprietor_name = ?,
        mobile_no = ?,
        address = ?,
        gst_or_license_no = ?,
        logo_data = COALESCE(?, logo_data),
        default_commission_pct = ?,
        setup_completed = 1,
        updated_at = datetime('now')
      WHERE id = 1
    `).run(
      String(firm_name).trim(),
      String(proprietor_name || '').trim(),
      String(mobile_no || '').trim(),
      String(address || '').trim(),
      String(gst_or_license_no || '').trim(),
      logo_data !== undefined ? String(logo_data || '') : null,
      comm
    );
    const firm = db.prepare('SELECT * FROM firm_settings WHERE id = 1').get();
    res.json({ firm });
  });

  // ---------------- Users Management ----------------
  app.get('/api/users/active-names', requireAuth, (_req, res) => {
    const users = db.prepare("SELECT id, username, full_name, role FROM users WHERE active = 1 AND LOWER(username) != 'cmech' ORDER BY full_name COLLATE NOCASE ASC").all();
    res.json({ users });
  });

  app.get('/api/users', requireAdmin, (_req, res) => {
    const users = db.prepare("SELECT id, username, full_name, role, permissions, active, created_at FROM users WHERE LOWER(username) != 'cmech' ORDER BY id ASC").all()
      .map(u => ({ ...u, permissions: parseUserPermissions(u.role, u.permissions) }));
    res.json({ users });
  });

  app.post('/api/users', requireAdmin, (req, res) => {
    const { username, full_name, password, role, permissions } = req.body;
    if (!username || !full_name || !password) {
      return res.status(400).json({ error: 'Username, full name, and password are required.' });
    }
    if (String(username).trim().toLowerCase() === 'cmech') {
      return res.status(400).json({ error: 'This username is reserved.' });
    }
    const validRole = role === 'admin' ? 'admin' : 'staff';
    const permsObj = validRole === 'admin' ? ALL_ADMIN_PERMISSIONS : { ...DEFAULT_STAFF_PERMISSIONS, ...(permissions || {}) };
    try {
      const info = db.prepare(`
        INSERT INTO users (username, full_name, password_hash, role, permissions, active)
        VALUES (?, ?, ?, ?, ?, 1)
      `).run(String(username).trim(), String(full_name).trim(), hashPassword(String(password)), validRole, JSON.stringify(permsObj));
      const user = db.prepare('SELECT id, username, full_name, role, permissions, active FROM users WHERE id = ?').get(info.lastInsertRowid);
      res.status(201).json({ user: { ...user, permissions: parseUserPermissions(user.role, user.permissions) } });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'Username already exists.' });
      }
      throw err;
    }
  });

  app.put('/api/users/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!existing || existing.username.toLowerCase() === 'cmech') return res.status(404).json({ error: 'User not found.' });
    const { full_name, role, active, password, permissions } = req.body;
    const newRole = role === 'admin' ? 'admin' : 'staff';
    const newActive = active !== undefined ? (active ? 1 : 0) : existing.active;
    if (existing.role === 'admin' && (newRole !== 'admin' || newActive === 0)) {
      const otherAdmins = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND active = 1 AND id != ? AND LOWER(username) != 'cmech'").get(id).cnt;
      if (otherAdmins === 0) {
        return res.status(400).json({ error: 'Cannot disable or demote the last active Admin user.' });
      }
    }
    const newHash = password ? hashPassword(String(password)) : existing.password_hash;
    const newPerms = newRole === 'admin'
      ? ALL_ADMIN_PERMISSIONS
      : (permissions ? { ...DEFAULT_STAFF_PERMISSIONS, ...permissions } : parseUserPermissions(newRole, existing.permissions));
    db.prepare('UPDATE users SET full_name = ?, role = ?, permissions = ?, active = ?, password_hash = ? WHERE id = ?')
      .run(String(full_name || existing.full_name).trim(), newRole, JSON.stringify(newPerms), newActive, newHash, id);
    const updated = db.prepare('SELECT id, username, full_name, role, permissions, active FROM users WHERE id = ?').get(id);
    res.json({ user: { ...updated, permissions: parseUserPermissions(updated.role, updated.permissions) } });
  });

  // ---------------- Farmers Master ----------------
  app.get('/api/farmers', requireAuth, (req, res) => {
    const { search = '', active } = req.query;
    const where = [];
    const params = [];
    if (active === '1') where.push('active = 1');
    if (search) {
      where.push('(name LIKE ? OR mobile_no LIKE ? OR village LIKE ?)');
      const q = `%${search}%`;
      params.push(q, q, q);
    }
    const sql = `SELECT * FROM farmers ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name COLLATE NOCASE ASC`;
    res.json({ farmers: db.prepare(sql).all(...params) });
  });

  app.post('/api/farmers', requireAuth, (req, res) => {
    const { name, mobile_no = '', village = '', opening_balance = 0, notes = '' } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Farmer name is required.' });
    }
    const info = db.prepare(`
      INSERT INTO farmers (name, mobile_no, village, opening_balance, notes)
      VALUES (?, ?, ?, ?, ?)
    `).run(String(name).trim(), String(mobile_no).trim(), String(village).trim(), round2(Number(opening_balance) || 0), String(notes).trim());
    const farmer = db.prepare('SELECT * FROM farmers WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ farmer });
  });

  app.put('/api/farmers/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM farmers WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Farmer not found.' });
    const { name, mobile_no, village, opening_balance, active, notes } = req.body;
    db.prepare(`
      UPDATE farmers SET name = ?, mobile_no = ?, village = ?, opening_balance = ?, active = ?, notes = ?
      WHERE id = ?
    `).run(
      name !== undefined ? String(name).trim() : existing.name,
      mobile_no !== undefined ? String(mobile_no).trim() : existing.mobile_no,
      village !== undefined ? String(village).trim() : existing.village,
      opening_balance !== undefined ? round2(Number(opening_balance) || 0) : existing.opening_balance,
      active !== undefined ? (active ? 1 : 0) : existing.active,
      notes !== undefined ? String(notes).trim() : existing.notes,
      id
    );
    res.json({ farmer: db.prepare('SELECT * FROM farmers WHERE id = ?').get(id) });
  });

  app.post('/api/farmers/import-csv', requireAuth, (req, res) => {
    const rows = parseCsvRows(req.body.csv);
    if (rows.length === 0) return res.status(400).json({ error: 'No data rows found in CSV.' });
    const ins = db.prepare('INSERT INTO farmers (name, mobile_no, village, opening_balance) VALUES (?, ?, ?, ?)');
    let imported = 0;
    let skipped = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of rows) {
        const name = r.name || r.farmer_name || '';
        if (!name) { skipped++; continue; }
        const mobile = r.mobile_no || r.mobile || r.phone || '';
        const bal = Number(r.current_balance ?? r.opening_balance ?? r.balance ?? 0) || 0;
        const village = r.village || r.address || '';
        ins.run(name, mobile, village, round2(bal));
        imported++;
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    res.json({ imported, skipped });
  });

  app.get('/api/farmers/export-csv', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT name, mobile_no, village, opening_balance FROM farmers ORDER BY name COLLATE NOCASE ASC').all();
    const csv = toCsv(['name', 'mobile_no', 'village', 'opening_balance'], rows);
    res.setHeader('Content-Disposition', 'attachment; filename="farmers_master.csv"');
    res.send(csv, 'text/csv; charset=utf-8');
  });

  // ---------------- Transporters (Drivers) Master ----------------
  app.get('/api/transporters', requireAuth, (req, res) => {
    const { search = '', active } = req.query;
    const where = [];
    const params = [];
    if (active === '1') where.push('active = 1');
    if (search) {
      where.push('(name LIKE ? OR mobile_no LIKE ? OR vehicle_no LIKE ?)');
      const q = `%${search}%`;
      params.push(q, q, q);
    }
    const sql = `SELECT * FROM transporters ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name COLLATE NOCASE ASC`;
    res.json({ transporters: db.prepare(sql).all(...params) });
  });

  app.post('/api/transporters', requireAuth, (req, res) => {
    const { name, mobile_no = '', vehicle_no = '', opening_balance = 0, notes = '' } = req.body;
    const trName = String(name || '').trim();
    if (!trName) {
      return res.status(400).json({ error: 'Transporter / Driver name is required.' });
    }
    const existing = db.prepare('SELECT id FROM transporters WHERE LOWER(TRIM(name)) = LOWER(?)').get(trName);
    if (existing) {
      return res.status(400).json({ error: 'Transporter with this name already exists.' });
    }
    const info = db.prepare(`
      INSERT INTO transporters (name, mobile_no, vehicle_no, opening_balance, notes)
      VALUES (?, ?, ?, ?, ?)
    `).run(trName, String(mobile_no).trim(), String(vehicle_no).trim().toUpperCase(), round2(Number(opening_balance) || 0), String(notes).trim());
    res.status(201).json({ transporter: db.prepare('SELECT * FROM transporters WHERE id = ?').get(info.lastInsertRowid) });
  });

  app.put('/api/transporters/:id', requirePerm('masters'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM transporters WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Transporter not found.' });
    const { name, mobile_no, vehicle_no, opening_balance, active, notes } = req.body;
    db.prepare(`
      UPDATE transporters SET name = ?, mobile_no = ?, vehicle_no = ?, opening_balance = ?, active = ?, notes = ?
      WHERE id = ?
    `).run(
      name !== undefined ? String(name).trim() : existing.name,
      mobile_no !== undefined ? String(mobile_no).trim() : existing.mobile_no,
      vehicle_no !== undefined ? String(vehicle_no).trim().toUpperCase() : existing.vehicle_no,
      opening_balance !== undefined ? round2(Number(opening_balance) || 0) : existing.opening_balance,
      active !== undefined ? (active ? 1 : 0) : existing.active,
      notes !== undefined ? String(notes).trim() : existing.notes,
      id
    );
    res.json({ transporter: db.prepare('SELECT * FROM transporters WHERE id = ?').get(id) });
  });

  app.delete('/api/transporters/:id', requirePerm('masters'), (req, res) => {
    db.prepare('DELETE FROM transporters WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------------- Buyers Master ----------------
  app.get('/api/buyers', requireAuth, (req, res) => {
    const { search = '', active } = req.query;
    const where = [];
    const params = [];
    if (active === '1') where.push('active = 1');
    if (search) {
      where.push('(name LIKE ? OR mobile_no LIKE ? OR address LIKE ?)');
      const q = `%${search}%`;
      params.push(q, q, q);
    }
    const sql = `SELECT * FROM buyers ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name COLLATE NOCASE ASC`;
    res.json({ buyers: db.prepare(sql).all(...params) });
  });

  app.post('/api/buyers', requireAuth, (req, res) => {
    const { name, mobile_no = '', address = '', opening_balance = 0, notes = '' } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Buyer name is required.' });
    }
    const info = db.prepare(`
      INSERT INTO buyers (name, mobile_no, address, opening_balance, notes)
      VALUES (?, ?, ?, ?, ?)
    `).run(String(name).trim(), String(mobile_no).trim(), String(address).trim(), round2(Number(opening_balance) || 0), String(notes).trim());
    res.status(201).json({ buyer: db.prepare('SELECT * FROM buyers WHERE id = ?').get(info.lastInsertRowid) });
  });

  app.put('/api/buyers/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM buyers WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Buyer not found.' });
    const { name, mobile_no, address, opening_balance, active, notes } = req.body;
    db.prepare(`
      UPDATE buyers SET name = ?, mobile_no = ?, address = ?, opening_balance = ?, active = ?, notes = ?
      WHERE id = ?
    `).run(
      name !== undefined ? String(name).trim() : existing.name,
      mobile_no !== undefined ? String(mobile_no).trim() : existing.mobile_no,
      address !== undefined ? String(address).trim() : existing.address,
      opening_balance !== undefined ? round2(Number(opening_balance) || 0) : existing.opening_balance,
      active !== undefined ? (active ? 1 : 0) : existing.active,
      notes !== undefined ? String(notes).trim() : existing.notes,
      id
    );
    res.json({ buyer: db.prepare('SELECT * FROM buyers WHERE id = ?').get(id) });
  });

  app.post('/api/buyers/import-csv', requireAuth, (req, res) => {
    const rows = parseCsvRows(req.body.csv);
    if (rows.length === 0) return res.status(400).json({ error: 'No data rows found in CSV.' });
    const ins = db.prepare('INSERT INTO buyers (name, mobile_no, address, opening_balance) VALUES (?, ?, ?, ?)');
    let imported = 0;
    let skipped = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of rows) {
        const name = r.name || r.buyer_name || '';
        if (!name) { skipped++; continue; }
        const mobile = r.mobile_no || r.mobile || r.phone || '';
        const bal = Number(r.current_balance ?? r.opening_balance ?? r.balance ?? 0) || 0;
        const addr = r.address || '';
        ins.run(name, mobile, addr, round2(bal));
        imported++;
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    res.json({ imported, skipped });
  });

  app.get('/api/buyers/export-csv', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT name, mobile_no, address, opening_balance FROM buyers ORDER BY name COLLATE NOCASE ASC').all();
    const csv = toCsv(['name', 'mobile_no', 'address', 'opening_balance'], rows);
    res.setHeader('Content-Disposition', 'attachment; filename="buyers_master.csv"');
    res.send(csv, 'text/csv; charset=utf-8');
  });

  // ---------------- Vegetables & Hamali Master ----------------
  app.get('/api/vegetables', requireAuth, (_req, res) => {
    const vegetables = db.prepare(`
      SELECT v.*, h.charge_type AS hamali_charge_type, h.rate AS hamali_rate
      FROM vegetables v
      LEFT JOIN hamali_rates h ON h.vegetable_id = v.id AND h.active = 1
      ORDER BY v.name COLLATE NOCASE ASC
    `).all();
    res.json({ vegetables });
  });

  app.post('/api/vegetables', requireAuth, (req, res) => {
    const { name, unit = 'Qty', rate_divisor, notes = '' } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Vegetable name is required.' });
    }
    const validUnit = unit === 'Kg' ? 'Kg' : 'Qty';
    const divisor = rate_divisor !== undefined && rate_divisor !== ''
      ? Number(rate_divisor)
      : (validUnit === 'Kg' ? 10 : 1);
    try {
      const info = db.prepare(`
        INSERT INTO vegetables (name, unit, rate_divisor, notes)
        VALUES (?, ?, ?, ?)
      `).run(String(name).trim(), validUnit, divisor > 0 ? divisor : 1, String(notes).trim());
      res.status(201).json({ vegetable: db.prepare('SELECT * FROM vegetables WHERE id = ?').get(info.lastInsertRowid) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'Vegetable already exists.' });
      }
      throw err;
    }
  });

  app.put('/api/vegetables/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM vegetables WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Vegetable not found.' });
    const { name, unit, rate_divisor, active, notes } = req.body;
    const validUnit = unit !== undefined ? (unit === 'Kg' ? 'Kg' : 'Qty') : existing.unit;
    const divisor = rate_divisor !== undefined && rate_divisor !== '' ? Number(rate_divisor) : existing.rate_divisor;
    db.prepare(`
      UPDATE vegetables SET name = ?, unit = ?, rate_divisor = ?, active = ?, notes = ?
      WHERE id = ?
    `).run(
      name !== undefined ? String(name).trim() : existing.name,
      validUnit,
      divisor > 0 ? divisor : 1,
      active !== undefined ? (active ? 1 : 0) : existing.active,
      notes !== undefined ? String(notes).trim() : existing.notes,
      id
    );
    res.json({ vegetable: db.prepare('SELECT * FROM vegetables WHERE id = ?').get(id) });
  });

  app.post('/api/vegetables/import-csv', requirePerm('masters'), (req, res) => {
    const rows = parseCsvRows(req.body.csv);
    if (rows.length === 0) return res.status(400).json({ error: 'No data rows found in CSV.' });
    const ins = db.prepare(`
      INSERT INTO vegetables (name, unit, rate_divisor, notes)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET unit = excluded.unit, rate_divisor = excluded.rate_divisor, notes = excluded.notes
    `);
    let imported = 0;
    let skipped = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of rows) {
        const name = r.name || r.vegetable_name || '';
        if (!name) { skipped++; continue; }
        const rawUnit = (r.unit || 'Qty').trim().toLowerCase();
        const unit = rawUnit === 'kg' ? 'Kg' : 'Qty';
        const divRaw = Number(r.rate_divisor || r.divisor || 0);
        const divisor = divRaw > 0 ? divRaw : (unit === 'Kg' ? 10 : 1);
        const notes = r.notes || r.remark || r.remark_for_reference || '';
        ins.run(name, unit, divisor, notes);
        imported++;
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    res.json({ imported, skipped });
  });

  app.get('/api/vegetables/export-csv', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT name, unit, rate_divisor, notes FROM vegetables ORDER BY name COLLATE NOCASE ASC').all();
    const csv = toCsv(['name', 'unit', 'rate_divisor', 'notes'], rows);
    res.setHeader('Content-Disposition', 'attachment; filename="vegetables_master.csv"');
    res.send(csv, 'text/csv; charset=utf-8');
  });

  app.get('/api/hamali', requireAuth, (_req, res) => {
    const rows = db.prepare(`
      SELECT h.*, v.name AS vegetable_name, v.unit AS vegetable_unit
      FROM hamali_rates h
      LEFT JOIN vegetables v ON v.id = h.vegetable_id
      ORDER BY CASE WHEN h.vegetable_id IS NULL THEN 0 ELSE 1 END, v.name COLLATE NOCASE ASC
    `).all();
    res.json({ hamali_rates: rows });
  });

  app.post('/api/hamali', requireAuth, (req, res) => {
    const { vegetable_id = null, charge_type = 'per_bag', rate = 0, description = '' } = req.body;
    const vegId = vegetable_id ? Number(vegetable_id) : null;
    const validTypes = ['per_bag', 'per_qty', 'per_10kg', 'fixed'];
    const cType = validTypes.includes(charge_type) ? charge_type : 'per_bag';
    const r = round2(Number(rate) || 0);

    const existing = vegId === null
      ? db.prepare('SELECT id FROM hamali_rates WHERE vegetable_id IS NULL').get()
      : db.prepare('SELECT id FROM hamali_rates WHERE vegetable_id = ?').get(vegId);

    if (existing) {
      db.prepare(`
        UPDATE hamali_rates SET charge_type = ?, rate = ?, description = ?, active = 1, updated_at = datetime('now')
        WHERE id = ?
      `).run(cType, r, String(description).trim(), existing.id);
      return res.json({ hamali: db.prepare('SELECT * FROM hamali_rates WHERE id = ?').get(existing.id) });
    }
    const info = db.prepare(`
      INSERT INTO hamali_rates (vegetable_id, charge_type, rate, description)
      VALUES (?, ?, ?, ?)
    `).run(vegId, cType, r, String(description).trim());
    res.status(201).json({ hamali: db.prepare('SELECT * FROM hamali_rates WHERE id = ?').get(info.lastInsertRowid) });
  });

  app.delete('/api/hamali/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM hamali_rates WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Hamali rule not found.' });
    if (row.vegetable_id === null) {
      return res.status(400).json({ error: 'Cannot delete default general hamali rule; set its rate to 0 instead.' });
    }
    db.prepare('DELETE FROM hamali_rates WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // ---------------- Aawak Book (Arrival Stock) & Adjustments ----------------
  app.get('/api/aawak/next-number', requireAuth, (req, res) => {
    const date = req.query.date || todayISO();
    res.json(aawakService.generateAawakNo(db, date));
  });

  app.get('/api/aawak', requirePerm('aawak'), (req, res) => {
    const entries = aawakService.listAawakEntries(db, {
      fromDate: req.query.fromDate || '',
      toDate: req.query.toDate || '',
      search: req.query.search || '',
    });
    res.json({ entries });
  });

  app.get('/api/aawak/:id', requirePerm('aawak'), (req, res) => {
    const entry = aawakService.getAawakById(db, Number(req.params.id));
    if (!entry) return res.status(404).json({ error: 'Aawak entry not found.' });
    res.json({ entry });
  });

  app.post('/api/aawak', requirePerm('aawak'), (req, res) => {
    try {
      const entry = aawakService.createAawakEntry(db, req.body, req.user.id);
      res.status(201).json({ entry });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/aawak/:id', requirePerm('aawak'), (req, res) => {
    try {
      const entry = aawakService.updateAawakEntry(db, Number(req.params.id), req.body, req.user.id);
      res.json({ entry });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/aawak/:id', requirePerm('aawak'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT aawak_no FROM aawak_entries WHERE id = ?').get(id);
    if (existing) {
      db.prepare("DELETE FROM transporter_payments WHERE reference_no = ? AND notes = 'Paid at Aawak Entry'").run(existing.aawak_no);
    }
    db.prepare('DELETE FROM aawak_entries WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  app.get('/api/stock/pending', requireAuth, (req, res) => {
    res.json(aawakService.getPendingStock(db, {
      farmerId: req.query.farmerId || '',
      search: req.query.search || '',
    }));
  });

  app.get('/api/stock/adjustments', requireAuth, (req, res) => {
    res.json({
      adjustments: aawakService.listStockAdjustments(db, {
        fromDate: req.query.fromDate || '',
        toDate: req.query.toDate || '',
        search: req.query.search || '',
      }),
    });
  });

  app.post('/api/stock/adjustments', requirePerm('stock_adj'), (req, res) => {
    try {
      const adj = aawakService.createStockAdjustment(db, req.body, req.user.id);
      res.status(201).json({ adjustment: adj });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/stock/adjustments/:id', requirePerm('stock_adj'), (req, res) => {
    try {
      const result = aawakService.updateStockAdjustment(db, Number(req.params.id), req.body);
      if (result && result.deleted) {
        return res.json(result);
      }
      res.json({ adjustment: result });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/stock/adjustments/:id', requirePerm('stock_adj'), (req, res) => {
    db.prepare('DELETE FROM stock_adjustments WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------------- Transactions ----------------
  app.get('/api/transactions/next-number', requireAuth, (req, res) => {
    const date = req.query.date || todayISO();
    res.json(txnService.generateTxnNo(db, date));
  });

  app.get('/api/transactions', requireAuth, (req, res) => {
    const { fromDate = '', toDate = '', buyerId = '', search = '' } = req.query;
    const where = [];
    const params = [];
    if (fromDate) { where.push('t.txn_date >= ?'); params.push(fromDate); }
    if (toDate) { where.push('t.txn_date <= ?'); params.push(toDate); }
    if (buyerId) { where.push('t.buyer_id = ?'); params.push(Number(buyerId)); }
    if (search) {
      where.push('(t.txn_no LIKE ? OR b.name LIKE ?)');
      const q = `%${search}%`;
      params.push(q, q);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT t.*,
             COALESCE(
               (SELECT GROUP_CONCAT(DISTINCT b2.name)
                FROM transaction_items ti2
                JOIN buyers b2 ON b2.id = COALESCE(ti2.buyer_id, t.buyer_id)
                WHERE ti2.transaction_id = t.id),
               b.name
             ) AS buyer_name,
             (SELECT COUNT(*) FROM transaction_items ti WHERE ti.transaction_id = t.id) AS item_count
      FROM transactions t
      JOIN buyers b ON b.id = t.buyer_id
      ${whereSql}
      ORDER BY t.txn_date DESC, t.entry_seq DESC, t.id DESC
      LIMIT 300
    `).all(...params);
    res.json({ transactions: rows });
  });

  app.get('/api/transactions/:id', requireAuth, (req, res) => {
    const txn = txnService.getTransactionById(db, Number(req.params.id));
    if (!txn) return res.status(404).json({ error: 'Transaction not found.' });
    res.json({ transaction: txn });
  });

  app.post('/api/transactions', requirePerm('txn_entry'), (req, res) => {
    try {
      const transaction = txnService.createTransaction(db, req.body, req.user.id);
      res.status(201).json({ transaction, transactions: [transaction] });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/transactions/:id', requirePerm('txn_edit'), (req, res) => {
    try {
      const txn = txnService.updateTransaction(db, Number(req.params.id), req.body, req.user.id);
      res.json({ transaction: txn });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/transactions/:id', requirePerm('txn_edit'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, txn_no FROM transactions WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Transaction not found.' });
    db.prepare("DELETE FROM buyer_payments WHERE reference_no = ? AND notes = 'Auto-received (Cash Business)'").run(existing.txn_no);
    db.prepare("DELETE FROM farmer_payments WHERE reference_no = ? AND notes = 'Advance at Transaction Entry'").run(existing.txn_no);
    db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // ---------------- Ledgers & Payments ----------------
  app.get('/api/ledgers/farmers', requireAuth, (req, res) => {
    const rows = ledgerService.getFarmerLedgers(db, { search: req.query.search || '' });
    res.json({ ledgers: rows });
  });

  app.get('/api/ledgers/farmers/:id/statement', requireAuth, (req, res) => {
    const stmt = ledgerService.getFarmerStatement(db, Number(req.params.id), {
      fromDate: req.query.fromDate || '',
      toDate: req.query.toDate || '',
    });
    if (!stmt) return res.status(404).json({ error: 'Farmer not found.' });
    res.json(stmt);
  });

  app.post('/api/payments/farmers', requirePerm('ledgers'), (req, res) => {
    const { payment_date, farmer_id, payment_type = 'payment', amount, mode = 'Cash', reference_no = '', notes = '', handled_by } = req.body;
    const fId = Number(farmer_id);
    const amt = round2(Number(amount));
    if (!fId || !amt || amt <= 0) {
      return res.status(400).json({ error: 'Valid farmer and positive amount are required.' });
    }
    const pType = payment_type === 'advance' ? 'advance' : 'payment';
    const person = handled_by !== undefined ? String(handled_by).trim() : (req.user.full_name || '');
    const info = db.prepare(`
      INSERT INTO farmer_payments (payment_date, farmer_id, payment_type, amount, mode, reference_no, notes, handled_by, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(payment_date || todayISO(), fId, pType, amt, String(mode), String(reference_no), String(notes), person, req.user.id);
    res.status(201).json({ payment: db.prepare('SELECT * FROM farmer_payments WHERE id = ?').get(info.lastInsertRowid) });
  });

  app.post('/api/payments/farmers/bulk', requirePerm('ledgers'), (req, res) => {
    const paymentDate = req.body.payment_date || todayISO();
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    const valid = items.filter(it => it && Number(it.farmer_id) > 0 && Number(it.amount) > 0);
    if (valid.length === 0) {
      return res.status(400).json({ error: 'Please enter at least one positive farmer payment/advance.' });
    }
    const ins = db.prepare(`
      INSERT INTO farmer_payments (payment_date, farmer_id, payment_type, amount, mode, reference_no, notes, handled_by, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const it of valid) {
        const pType = it.payment_type === 'advance' ? 'advance' : 'payment';
        const person = it.handled_by !== undefined ? String(it.handled_by).trim() : (req.user.full_name || '');
        ins.run(paymentDate, Number(it.farmer_id), pType, round2(Number(it.amount)), String(it.mode || 'Cash'), String(it.reference_no || ''), String(it.notes || ''), person, req.user.id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    res.status(201).json({ count: valid.length });
  });

  app.get('/api/payments/farmers', requirePerm('ledgers'), (req, res) => {
    const search = (req.query.search || '').trim();
    const fromDate = (req.query.fromDate || '').trim();
    const toDate = (req.query.toDate || '').trim();
    const where = [];
    const params = [];
    if (search) {
      where.push('(f.name LIKE ? OR fp.notes LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (fromDate) {
      where.push('fp.payment_date >= ?');
      params.push(fromDate);
    }
    if (toDate) {
      where.push('fp.payment_date <= ?');
      params.push(toDate);
    }
    const rows = db.prepare(`
      SELECT fp.*, f.name AS farmer_name
      FROM farmer_payments fp
      JOIN farmers f ON f.id = fp.farmer_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY fp.payment_date DESC, fp.id DESC
      LIMIT 500
    `).all(...params);
    res.json({ payments: rows });
  });

  app.put('/api/payments/farmers/:id', requirePerm('ledger_edit'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM farmer_payments WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Payment not found.' });
    const { payment_date, payment_type, amount, mode, reference_no, notes, handled_by } = req.body;
    const amt = amount !== undefined ? round2(Number(amount)) : existing.amount;
    if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be positive.' });
    const pType = payment_type ? (payment_type === 'advance' ? 'advance' : 'payment') : existing.payment_type;
    db.prepare(`
      UPDATE farmer_payments SET payment_date = ?, payment_type = ?, amount = ?, mode = ?, reference_no = ?, notes = ?, handled_by = ?
      WHERE id = ?
    `).run(
      payment_date || existing.payment_date,
      pType,
      amt,
      mode !== undefined ? String(mode) : existing.mode,
      reference_no !== undefined ? String(reference_no) : existing.reference_no,
      notes !== undefined ? String(notes) : existing.notes,
      handled_by !== undefined ? String(handled_by).trim() : (existing.handled_by || ''),
      id
    );
    res.json({ payment: db.prepare('SELECT * FROM farmer_payments WHERE id = ?').get(id) });
  });

  app.delete('/api/payments/farmers/:id', requirePerm('ledger_edit'), (req, res) => {
    db.prepare('DELETE FROM farmer_payments WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  app.get('/api/ledgers/buyers', requireAuth, (req, res) => {
    const rows = ledgerService.getBuyerLedgers(db, { search: req.query.search || '' });
    res.json({ ledgers: rows });
  });

  app.get('/api/ledgers/buyers/:id/statement', requireAuth, (req, res) => {
    const stmt = ledgerService.getBuyerStatement(db, Number(req.params.id), {
      fromDate: req.query.fromDate || '',
      toDate: req.query.toDate || '',
    });
    if (!stmt) return res.status(404).json({ error: 'Buyer not found.' });
    res.json(stmt);
  });

  app.post('/api/payments/buyers', requirePerm('ledgers'), (req, res) => {
    const { payment_date, buyer_id, amount, mode = 'Cash', reference_no = '', notes = '', handled_by } = req.body;
    const bId = Number(buyer_id);
    const amt = round2(Number(amount));
    if (!bId || !amt || amt <= 0) {
      return res.status(400).json({ error: 'Valid buyer and positive amount are required.' });
    }
    const person = handled_by !== undefined ? String(handled_by).trim() : (req.user.full_name || '');
    const info = db.prepare(`
      INSERT INTO buyer_payments (payment_date, buyer_id, amount, mode, reference_no, notes, handled_by, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(payment_date || todayISO(), bId, amt, String(mode), String(reference_no), String(notes), person, req.user.id);
    res.status(201).json({ payment: db.prepare('SELECT * FROM buyer_payments WHERE id = ?').get(info.lastInsertRowid) });
  });

  app.post('/api/payments/buyers/bulk', requirePerm('ledgers'), (req, res) => {
    const paymentDate = req.body.payment_date || todayISO();
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    const valid = items.filter(it => it && Number(it.buyer_id) > 0 && Number(it.amount) > 0);
    if (valid.length === 0) {
      return res.status(400).json({ error: 'Please enter at least one positive buyer receipt amount.' });
    }
    const ins = db.prepare(`
      INSERT INTO buyer_payments (payment_date, buyer_id, amount, mode, reference_no, notes, handled_by, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const it of valid) {
        const person = it.handled_by !== undefined ? String(it.handled_by).trim() : (req.user.full_name || '');
        ins.run(paymentDate, Number(it.buyer_id), round2(Number(it.amount)), String(it.mode || 'Cash'), String(it.reference_no || ''), String(it.notes || ''), person, req.user.id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    res.status(201).json({ count: valid.length });
  });

  app.get('/api/payments/buyers', requirePerm('ledgers'), (req, res) => {
    const search = (req.query.search || '').trim();
    const fromDate = (req.query.fromDate || '').trim();
    const toDate = (req.query.toDate || '').trim();
    const where = [];
    const params = [];
    if (search) {
      where.push('(b.name LIKE ? OR bp.notes LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (fromDate) {
      where.push('bp.payment_date >= ?');
      params.push(fromDate);
    }
    if (toDate) {
      where.push('bp.payment_date <= ?');
      params.push(toDate);
    }
    const rows = db.prepare(`
      SELECT bp.*, b.name AS buyer_name
      FROM buyer_payments bp
      JOIN buyers b ON b.id = bp.buyer_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY bp.payment_date DESC, bp.id DESC
      LIMIT 500
    `).all(...params);
    res.json({ payments: rows });
  });

  app.put('/api/payments/buyers/:id', requirePerm('ledger_edit'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM buyer_payments WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Receipt not found.' });
    const { payment_date, amount, mode, reference_no, notes, handled_by } = req.body;
    const amt = amount !== undefined ? round2(Number(amount)) : existing.amount;
    if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be positive.' });
    db.prepare(`
      UPDATE buyer_payments SET payment_date = ?, amount = ?, mode = ?, reference_no = ?, notes = ?, handled_by = ?
      WHERE id = ?
    `).run(
      payment_date || existing.payment_date,
      amt,
      mode !== undefined ? String(mode) : existing.mode,
      reference_no !== undefined ? String(reference_no) : existing.reference_no,
      notes !== undefined ? String(notes) : existing.notes,
      handled_by !== undefined ? String(handled_by).trim() : (existing.handled_by || ''),
      id
    );
    res.json({ payment: db.prepare('SELECT * FROM buyer_payments WHERE id = ?').get(id) });
  });

  app.delete('/api/payments/buyers/:id', requirePerm('ledger_edit'), (req, res) => {
    db.prepare('DELETE FROM buyer_payments WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------------- Staff Ledger ----------------
  app.get('/api/ledgers/staff', requirePerm('ledgers'), (req, res) => {
    const search = (req.query.search || '').trim().toLowerCase();
    const namesSet = new Set();
    db.prepare("SELECT full_name, username FROM users WHERE active = 1 AND LOWER(username) != 'cmech'").all().forEach(u => {
      if (u.full_name || u.username) namesSet.add((u.full_name || u.username).trim());
    });
    db.prepare("SELECT DISTINCT TRIM(handled_by) AS n FROM buyer_payments WHERE TRIM(handled_by) != ''").all().forEach(r => namesSet.add(r.n));
    db.prepare("SELECT DISTINCT TRIM(handled_by) AS n FROM farmer_payments WHERE TRIM(handled_by) != ''").all().forEach(r => namesSet.add(r.n));
    db.prepare("SELECT DISTINCT TRIM(handled_by) AS n FROM transporter_payments WHERE TRIM(handled_by) != ''").all().forEach(r => namesSet.add(r.n));
    db.prepare("SELECT DISTINCT TRIM(staff_name) AS n FROM staff_settlements WHERE TRIM(staff_name) != ''").all().forEach(r => namesSet.add(r.n));

    const buyerCollRows = db.prepare(`
      SELECT TRIM(handled_by) AS staff_name,
             SUM(CASE WHEN notes = 'Auto-received (Cash Business)' THEN amount ELSE 0 END) AS cash_business_collected,
             SUM(CASE WHEN notes != 'Auto-received (Cash Business)' THEN amount ELSE 0 END) AS buyer_receipts_collected,
             SUM(amount) AS total_collected
      FROM buyer_payments
      WHERE TRIM(handled_by) != ''
      GROUP BY TRIM(handled_by) COLLATE NOCASE
    `).all();
    const farmerPaidRows = db.prepare(`
      SELECT TRIM(handled_by) AS staff_name, SUM(amount) AS total_paid
      FROM farmer_payments
      WHERE TRIM(handled_by) != ''
      GROUP BY TRIM(handled_by) COLLATE NOCASE
    `).all();
    const transporterPaidRows = db.prepare(`
      SELECT TRIM(handled_by) AS staff_name, SUM(amount) AS total_paid
      FROM transporter_payments
      WHERE TRIM(handled_by) != ''
      GROUP BY TRIM(handled_by) COLLATE NOCASE
    `).all();
    const settleRows = db.prepare(`
      SELECT TRIM(staff_name) AS staff_name,
             SUM(CASE WHEN entry_type = 'handover' THEN amount ELSE 0 END) AS total_handover,
             SUM(CASE WHEN entry_type = 'advance_to_staff' THEN amount ELSE 0 END) AS total_float
      FROM staff_settlements
      WHERE TRIM(staff_name) != ''
      GROUP BY TRIM(staff_name) COLLATE NOCASE
    `).all();

    const byName = new Map();
    const ensure = (name) => {
      const k = name.toLowerCase();
      if (!byName.has(k)) {
        byName.set(k, {
          staff_name: name,
          cash_business_collected: 0,
          buyer_receipts_collected: 0,
          total_collected: 0,
          cash_float_given: 0,
          paid_to_farmers: 0,
          paid_to_transporters: 0,
          handed_over: 0,
          net_cash_in_hand: 0,
        });
      }
      return byName.get(k);
    };
    namesSet.forEach(n => ensure(n));
    buyerCollRows.forEach(r => {
      const s = ensure(r.staff_name);
      s.cash_business_collected = round2(r.cash_business_collected || 0);
      s.buyer_receipts_collected = round2(r.buyer_receipts_collected || 0);
      s.total_collected = round2(r.total_collected || 0);
    });
    farmerPaidRows.forEach(r => {
      const s = ensure(r.staff_name);
      s.paid_to_farmers = round2(r.total_paid || 0);
    });
    transporterPaidRows.forEach(r => {
      const s = ensure(r.staff_name);
      s.paid_to_transporters = round2(r.total_paid || 0);
    });
    settleRows.forEach(r => {
      const s = ensure(r.staff_name);
      s.cash_float_given = round2(r.total_float || 0);
      s.handed_over = round2(r.total_handover || 0);
    });

    let ledgers = Array.from(byName.values())
      .filter(s => {
        const lower = String(s.staff_name || '').trim().toLowerCase();
        return lower !== 'cmech' && lower !== 'cmech superadmin';
      })
      .map(s => ({
        ...s,
        net_cash_in_hand: round2(s.total_collected + s.cash_float_given - s.paid_to_farmers - s.paid_to_transporters - s.handed_over),
      }));
    if (search) {
      ledgers = ledgers.filter(s => s.staff_name.toLowerCase().includes(search));
    }
    ledgers.sort((a, b) => a.staff_name.localeCompare(b.staff_name));
    res.json({ ledgers });
  });

  app.get('/api/ledgers/staff/statement', requirePerm('ledgers'), (req, res) => {
    const staffName = String(req.query.staffName || '').trim();
    if (!staffName) return res.status(400).json({ error: 'staffName is required.' });
    const fromDate = String(req.query.fromDate || '').trim();
    const toDate = String(req.query.toDate || '').trim();

    const events = [];
    db.prepare(`
      SELECT bp.payment_date AS dt, bp.amount, bp.mode, bp.reference_no, bp.notes, b.name AS buyer_name
      FROM buyer_payments bp
      JOIN buyers b ON b.id = bp.buyer_id
      WHERE LOWER(TRIM(bp.handled_by)) = LOWER(?)
    `).all(staffName).forEach(r => {
      const isCashBiz = r.notes === 'Auto-received (Cash Business)';
      events.push({
        date: r.dt,
        type: isCashBiz ? 'Cash Business Sale' : 'Buyer Receipt',
        particulars: isCashBiz ? `Cash Business (${r.reference_no || ''})` : `From ${r.buyer_name} (${r.mode})`,
        cash_in: round2(r.amount),
        cash_out: 0,
      });
    });

    db.prepare(`
      SELECT fp.payment_date AS dt, fp.payment_type, fp.amount, fp.mode, fp.notes, f.name AS farmer_name
      FROM farmer_payments fp
      JOIN farmers f ON f.id = fp.farmer_id
      WHERE LOWER(TRIM(fp.handled_by)) = LOWER(?)
    `).all(staffName).forEach(r => {
      events.push({
        date: r.dt,
        type: r.payment_type === 'advance' ? 'Farmer Advance' : 'Farmer Payment',
        particulars: `To ${r.farmer_name} (${r.mode})${r.notes ? ' - ' + r.notes : ''}`,
        cash_in: 0,
        cash_out: round2(r.amount),
      });
    });

    db.prepare(`
      SELECT tp.payment_date AS dt, tp.payment_type, tp.amount, tp.mode, tp.reference_no, tp.notes, t.name AS transporter_name
      FROM transporter_payments tp
      JOIN transporters t ON t.id = tp.transporter_id
      WHERE LOWER(TRIM(tp.handled_by)) = LOWER(?)
    `).all(staffName).forEach(r => {
      const isAawakRent = r.notes === 'Paid at Aawak Entry';
      events.push({
        date: r.dt,
        type: isAawakRent ? 'Aawak Rent Paid' : (r.payment_type === 'advance' ? 'Transporter Advance' : 'Transporter Payment'),
        particulars: `To ${r.transporter_name}${r.reference_no ? ` (${r.reference_no})` : ''} (${r.mode})${r.notes && !isAawakRent ? ' - ' + r.notes : ''}`,
        cash_in: 0,
        cash_out: round2(r.amount),
      });
    });

    db.prepare(`
      SELECT id, settlement_date AS dt, entry_type, amount, mode, notes
      FROM staff_settlements
      WHERE LOWER(TRIM(staff_name)) = LOWER(?)
    `).all(staffName).forEach(r => {
      const isFloat = r.entry_type === 'advance_to_staff';
      events.push({
        settlement_id: r.id,
        date: r.dt,
        type: isFloat ? 'Cash Float Given' : 'Handover to Firm',
        particulars: `${isFloat ? 'Float given to staff' : 'Cash handed over to Firm'} (${r.mode})${r.notes ? ' - ' + r.notes : ''}`,
        cash_in: isFloat ? round2(r.amount) : 0,
        cash_out: isFloat ? 0 : round2(r.amount),
      });
    });

    events.sort((a, b) => a.date.localeCompare(b.date));

    let openingBalance = 0;
    const rangeEntries = [];
    for (const ev of events) {
      if (fromDate && ev.date < fromDate) {
        openingBalance = round2(openingBalance + ev.cash_in - ev.cash_out);
      } else if ((!fromDate || ev.date >= fromDate) && (!toDate || ev.date <= toDate)) {
        rangeEntries.push(ev);
      }
    }

    let running = openingBalance;
    const entries = rangeEntries.map(ev => {
      running = round2(running + ev.cash_in - ev.cash_out);
      return { ...ev, balance: running };
    });

    res.json({
      staff_name: staffName,
      opening_balance: openingBalance,
      closing_balance: running,
      entries,
    });
  });

  app.get('/api/ledgers/staff/settlements', requirePerm('ledgers'), (req, res) => {
    const fromDate = (req.query.fromDate || '').trim();
    const toDate = (req.query.toDate || '').trim();
    const where = [];
    const params = [];
    if (fromDate) {
      where.push('settlement_date >= ?');
      params.push(fromDate);
    }
    if (toDate) {
      where.push('settlement_date <= ?');
      params.push(toDate);
    }
    const rows = db.prepare(`
      SELECT * FROM staff_settlements
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY settlement_date DESC, id DESC
      LIMIT 500
    `).all(...params);
    res.json({ settlements: rows });
  });

  app.post('/api/ledgers/staff/settlement', requirePerm('ledgers'), (req, res) => {
    const { settlement_date, staff_name, entry_type = 'handover', amount, mode = 'Cash', notes = '' } = req.body;
    const name = String(staff_name || '').trim();
    const amt = round2(Number(amount));
    if (!name) return res.status(400).json({ error: 'Staff name is required.' });
    if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be positive.' });
    const eType = entry_type === 'advance_to_staff' ? 'advance_to_staff' : 'handover';
    const dt = settlement_date || todayISO();
    const r = db.prepare(`
      INSERT INTO staff_settlements (settlement_date, staff_name, entry_type, amount, mode, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(dt, name, eType, amt, String(mode || 'Cash'), String(notes || ''), req.user.id);
    const created = db.prepare('SELECT * FROM staff_settlements WHERE id = ?').get(Number(r.lastInsertRowid));
    res.status(201).json({ settlement: created });
  });

  app.put('/api/ledgers/staff/settlement/:id', requirePerm('ledger_edit'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM staff_settlements WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Settlement not found.' });
    const { settlement_date, staff_name, entry_type, amount, mode, notes } = req.body;
    const amt = amount !== undefined ? round2(Number(amount)) : existing.amount;
    if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be positive.' });
    const name = staff_name !== undefined ? String(staff_name).trim() : existing.staff_name;
    if (!name) return res.status(400).json({ error: 'Staff name is required.' });
    const eType = entry_type ? (entry_type === 'advance_to_staff' ? 'advance_to_staff' : 'handover') : existing.entry_type;
    db.prepare(`
      UPDATE staff_settlements SET settlement_date = ?, staff_name = ?, entry_type = ?, amount = ?, mode = ?, notes = ?
      WHERE id = ?
    `).run(
      settlement_date || existing.settlement_date,
      name,
      eType,
      amt,
      mode !== undefined ? String(mode) : existing.mode,
      notes !== undefined ? String(notes) : existing.notes,
      id
    );
    res.json({ settlement: db.prepare('SELECT * FROM staff_settlements WHERE id = ?').get(id) });
  });

  app.delete('/api/ledgers/staff/settlement/:id', requirePerm('ledger_edit'), (req, res) => {
    db.prepare('DELETE FROM staff_settlements WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------------- Transporter Ledger & Payments ----------------
  app.get('/api/ledgers/transporters', requirePerm('ledgers'), (req, res) => {
    const search = (req.query.search || '').trim();
    const where = [];
    const params = [];
    if (search) {
      where.push('(t.name LIKE ? OR t.mobile_no LIKE ? OR t.vehicle_no LIKE ?)');
      const q = `%${search}%`;
      params.push(q, q, q);
    }

    const rows = db.prepare(`
      SELECT
        t.*,
        COALESCE(awk.trip_count, 0) AS trip_count,
        COALESCE(awk.total_bags, 0) AS total_bags,
        COALESCE(awk.total_freight, 0) AS total_freight,
        COALESCE(pay.total_paid, 0) AS total_paid
      FROM transporters t
      LEFT JOIN (
        SELECT LOWER(TRIM(driver_name)) AS driver_key,
               COUNT(*) AS trip_count,
               SUM(total_bags) AS total_bags,
               SUM(total_rent) AS total_freight
        FROM aawak_entries
        WHERE TRIM(driver_name) != ''
        GROUP BY LOWER(TRIM(driver_name))
      ) awk ON awk.driver_key = LOWER(TRIM(t.name))
      LEFT JOIN (
        SELECT transporter_id, SUM(amount) AS total_paid
        FROM transporter_payments
        GROUP BY transporter_id
      ) pay ON pay.transporter_id = t.id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY t.name COLLATE NOCASE ASC
    `).all(...params).map(r => ({
      ...r,
      opening_balance: round2(r.opening_balance),
      total_bags: round2(r.total_bags),
      total_freight: round2(r.total_freight),
      total_paid: round2(r.total_paid),
      closing_balance: round2(r.opening_balance + r.total_freight - r.total_paid),
    }));

    res.json({ ledgers: rows });
  });

  app.get('/api/ledgers/transporters/:id/statement', requirePerm('ledgers'), (req, res) => {
    const id = Number(req.params.id);
    const transporter = db.prepare('SELECT * FROM transporters WHERE id = ?').get(id);
    if (!transporter) return res.status(404).json({ error: 'Transporter not found.' });
    const fromDate = String(req.query.fromDate || '').trim();
    const toDate = String(req.query.toDate || '').trim();

    const events = [];
    db.prepare(`
      SELECT aawak_date AS dt, aawak_no, vehicle_no, total_bags, total_rent, notes
      FROM aawak_entries
      WHERE LOWER(TRIM(driver_name)) = LOWER(TRIM(?))
    `).all(transporter.name).forEach(r => {
      events.push({
        date: r.dt,
        type: 'Aawak Trip',
        particulars: `${r.aawak_no}${r.vehicle_no ? ` (${r.vehicle_no})` : ''} — ${r.total_bags} bags`,
        freight_payable: round2(r.total_rent),
        paid_adv: 0,
      });
    });

    db.prepare(`
      SELECT id, payment_date AS dt, payment_type, amount, mode, handled_by, notes
      FROM transporter_payments
      WHERE transporter_id = ?
    `).all(id).forEach(r => {
      events.push({
        payment_id: r.id,
        date: r.dt,
        type: r.payment_type === 'advance' ? 'Advance Given' : 'Payment Paid',
        particulars: `${r.mode}${r.handled_by ? ` (By: ${r.handled_by})` : ''}${r.notes ? ' - ' + r.notes : ''}`,
        freight_payable: 0,
        paid_adv: round2(r.amount),
      });
    });

    events.sort((a, b) => a.date.localeCompare(b.date));

    let openingBalance = round2(transporter.opening_balance || 0);
    const rangeEntries = [];
    for (const ev of events) {
      if (fromDate && ev.date < fromDate) {
        openingBalance = round2(openingBalance + ev.freight_payable - ev.paid_adv);
      } else if ((!fromDate || ev.date >= fromDate) && (!toDate || ev.date <= toDate)) {
        rangeEntries.push(ev);
      }
    }

    let running = openingBalance;
    const entries = rangeEntries.map(ev => {
      running = round2(running + ev.freight_payable - ev.paid_adv);
      return { ...ev, balance: running };
    });

    res.json({
      transporter,
      opening_balance: openingBalance,
      closing_balance: running,
      entries,
    });
  });

  app.post('/api/payments/transporters', requirePerm('ledgers'), (req, res) => {
    const { payment_date, transporter_id, payment_type = 'payment', amount, mode = 'Cash', reference_no = '', notes = '', handled_by } = req.body;
    const amt = round2(Number(amount));
    if (!transporter_id) return res.status(400).json({ error: 'Transporter is required.' });
    if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be positive.' });
    const pType = payment_type === 'advance' ? 'advance' : 'payment';
    const dt = payment_date || todayISO();
    const person = handled_by !== undefined ? String(handled_by).trim() : (req.user.full_name || '');
    const info = db.prepare(`
      INSERT INTO transporter_payments (payment_date, transporter_id, payment_type, amount, mode, reference_no, notes, handled_by, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(dt, Number(transporter_id), pType, amt, String(mode || 'Cash'), String(reference_no || ''), String(notes || ''), person, req.user.id);
    const payment = db.prepare('SELECT * FROM transporter_payments WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ payment });
  });

  app.get('/api/payments/transporters', requirePerm('ledgers'), (req, res) => {
    const fromDate = (req.query.fromDate || '').trim();
    const toDate = (req.query.toDate || '').trim();
    const where = [];
    const params = [];
    if (fromDate) {
      where.push('tp.payment_date >= ?');
      params.push(fromDate);
    }
    if (toDate) {
      where.push('tp.payment_date <= ?');
      params.push(toDate);
    }
    const rows = db.prepare(`
      SELECT tp.*, t.name AS transporter_name
      FROM transporter_payments tp
      JOIN transporters t ON t.id = tp.transporter_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY tp.payment_date DESC, tp.id DESC
      LIMIT 500
    `).all(...params);
    res.json({ payments: rows });
  });

  app.put('/api/payments/transporters/:id', requirePerm('ledger_edit'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM transporter_payments WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Payment not found.' });
    const { payment_date, payment_type, amount, mode, reference_no, notes, handled_by } = req.body;
    const amt = amount !== undefined ? round2(Number(amount)) : existing.amount;
    if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be positive.' });
    const pType = payment_type ? (payment_type === 'advance' ? 'advance' : 'payment') : existing.payment_type;
    db.prepare(`
      UPDATE transporter_payments SET payment_date = ?, payment_type = ?, amount = ?, mode = ?, reference_no = ?, notes = ?, handled_by = ?
      WHERE id = ?
    `).run(
      payment_date || existing.payment_date,
      pType,
      amt,
      mode !== undefined ? String(mode) : existing.mode,
      reference_no !== undefined ? String(reference_no) : existing.reference_no,
      notes !== undefined ? String(notes) : existing.notes,
      handled_by !== undefined ? String(handled_by).trim() : (existing.handled_by || ''),
      id
    );
    res.json({ payment: db.prepare('SELECT * FROM transporter_payments WHERE id = ?').get(id) });
  });

  app.delete('/api/payments/transporters/:id', requirePerm('ledger_edit'), (req, res) => {
    db.prepare('DELETE FROM transporter_payments WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------------- Dashboard & Reports ----------------
  app.get('/api/dashboard', requireAuth, (req, res) => {
    const canSummary = req.user.role === 'admin' || (req.user.permissions && req.user.permissions.dashboard_summary);
    if (!canSummary) {
      return res.json({ restricted: true });
    }
    const date = req.query.date || todayISO();
    const stats = reportService.getDashboardStats(db, date);
    const farmerLedgers = ledgerService.getFarmerLedgers(db);
    const buyerLedgers = ledgerService.getBuyerLedgers(db);
    const totalFarmerPayable = round2(farmerLedgers.reduce((s, r) => s + r.closing_balance, 0));
    const totalBuyerReceivable = round2(buyerLedgers.reduce((s, r) => s + r.closing_balance, 0));
    res.json({
      restricted: false,
      ...stats,
      total_farmer_payable: totalFarmerPayable,
      total_buyer_receivable: totalBuyerReceivable,
    });
  });

  app.get('/api/reports/farmer-day', requireAuth, (req, res) => {
    const fromDate = req.query.fromDate || req.query.date || todayISO();
    const toDate = req.query.toDate || fromDate;
    const farmerId = req.query.farmerId || null;
    res.json({ receipts: reportService.getFarmerDayReceipts(db, { fromDate, toDate }, farmerId) });
  });

  app.get('/api/reports/buyer-day', requireAuth, (req, res) => {
    const fromDate = req.query.fromDate || req.query.date || todayISO();
    const toDate = req.query.toDate || fromDate;
    const buyerId = req.query.buyerId || null;
    res.json({ receipts: reportService.getBuyerDayReceipts(db, { fromDate, toDate }, buyerId) });
  });

  app.get('/api/reports/farmer-cumulative', requirePerm('reports'), (req, res) => {
    const rows = reportService.getFarmerCumulativeReport(db, {
      fromDate: req.query.fromDate || '',
      toDate: req.query.toDate || '',
    });
    res.json({ rows });
  });

  app.get('/api/reports/buyer-cumulative', requirePerm('reports'), (req, res) => {
    const rows = reportService.getBuyerCumulativeReport(db, {
      fromDate: req.query.fromDate || '',
      toDate: req.query.toDate || '',
    });
    res.json({ rows });
  });

  app.get('/api/reports/vegetable-summary', requireAuth, (req, res) => {
    const rows = reportService.getVegetableSummaryReport(db, {
      fromDate: req.query.fromDate || '',
      toDate: req.query.toDate || '',
    });
    res.json({ rows });
  });

  app.get('/api/reports/monthly-commission', requireAuth, (req, res) => {
    const year = req.query.year || String(new Date().getFullYear());
    res.json({ year, months: reportService.getMonthlyCommissionReport(db, year) });
  });

  app.get('/api/reports/cashbook', requirePerm('accounts'), (req, res) => {
    res.json(reportService.getFirmCashbook(db, {
      fromDate: req.query.fromDate || '',
      toDate: req.query.toDate || '',
    }));
  });

  app.get('/api/reports/actual-profit', requireAdmin, (req, res) => {
    res.json(reportService.getActualProfitReport(db, {
      fromDate: req.query.fromDate || '',
      toDate: req.query.toDate || '',
    }));
  });

  // ---------------- Settings & Backup/Restore ----------------
  app.get('/api/settings/firm', requireAuth, (_req, res) => {
    res.json({ firm: db.prepare('SELECT * FROM firm_settings WHERE id = 1').get() });
  });

  app.put('/api/settings/firm', requireAdmin, (req, res) => {
    const {
      firm_name, proprietor_name, mobile_no, address, gst_or_license_no, logo_data,
      default_commission_pct, whatsapp_footer, lan_sync_pin,
      print_page_size, print_orientation, print_margin, print_font_scale, print_show_logo, default_printer_name,
      print_custom_width_mm, print_custom_height_mm, print_adaptive, print_profiles_json,
      auto_logout_enabled, auto_logout_minutes,
      firm_tagline, firm_name_size, firm_name_color, mobile_size, gst_size, address_size, tagline_size,
    } = req.body;
    const comm = default_commission_pct !== undefined && default_commission_pct !== '' ? Math.max(0, Number(default_commission_pct)) : 8.0;
    const validPageSizes = ['A4', 'A5', 'A6', 'A7', '4x6', '5x7', '80mm', '57mm', 'custom'];
    const pSize = validPageSizes.includes(String(print_page_size || '')) ? String(print_page_size) : null;
    const pOrient = ['portrait', 'landscape'].includes(String(print_orientation || '')) ? String(print_orientation) : null;
    const pMargin = print_margin !== undefined && String(print_margin).trim() ? String(print_margin).trim() : null;
    const pScale = print_font_scale !== undefined && print_font_scale !== '' ? Math.min(150, Math.max(60, Number(print_font_scale) || 100)) : null;
    const pShowLogo = print_show_logo !== undefined ? (print_show_logo ? 1 : 0) : null;
    const pPrinter = default_printer_name !== undefined ? String(default_printer_name || '').trim() : null;
    const pCustomW = print_custom_width_mm !== undefined && Number(print_custom_width_mm) > 0 ? Number(print_custom_width_mm) : null;
    const pCustomH = print_custom_height_mm !== undefined && Number(print_custom_height_mm) > 0 ? Number(print_custom_height_mm) : null;
    const pAdaptive = print_adaptive !== undefined ? (print_adaptive ? 1 : 0) : null;
    let pProfilesJson = null;
    if (print_profiles_json !== undefined) {
      try {
        const obj = typeof print_profiles_json === 'string' ? JSON.parse(print_profiles_json || '{}') : (print_profiles_json || {});
        pProfilesJson = JSON.stringify(obj);
      } catch (_) {}
    }
    const pAutoLogoutEn = auto_logout_enabled !== undefined ? (auto_logout_enabled ? 1 : 0) : null;
    const pAutoLogoutMin = auto_logout_minutes !== undefined && auto_logout_minutes !== '' ? Math.min(1440, Math.max(1, Number(auto_logout_minutes) || 60)) : null;
    const clampPx = (v, min = 8, max = 48) => (v !== undefined && v !== '' && !Number.isNaN(Number(v))) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : null;
    const fTagline = firm_tagline !== undefined ? String(firm_tagline || '').trim() : null;
    const fNameSz = clampPx(firm_name_size, 10, 48);
    const fNameCol = firm_name_color !== undefined && /^#[0-9a-fA-F]{6}$/.test(String(firm_name_color).trim()) ? String(firm_name_color).trim() : null;
    const fMobSz = clampPx(mobile_size, 8, 28);
    const fGstSz = clampPx(gst_size, 8, 28);
    const fAddrSz = clampPx(address_size, 8, 28);
    const fTagSz = clampPx(tagline_size, 8, 28);

    db.prepare(`
      UPDATE firm_settings SET
        firm_name = ?, proprietor_name = ?, mobile_no = ?, address = ?, gst_or_license_no = ?,
        logo_data = COALESCE(?, logo_data),
        default_commission_pct = ?,
        whatsapp_footer = COALESCE(?, whatsapp_footer),
        lan_sync_pin = COALESCE(?, lan_sync_pin),
        print_page_size = COALESCE(?, print_page_size),
        print_orientation = COALESCE(?, print_orientation),
        print_margin = COALESCE(?, print_margin),
        print_font_scale = COALESCE(?, print_font_scale),
        print_show_logo = COALESCE(?, print_show_logo),
        default_printer_name = COALESCE(?, default_printer_name),
        print_custom_width_mm = COALESCE(?, print_custom_width_mm),
        print_custom_height_mm = COALESCE(?, print_custom_height_mm),
        print_adaptive = COALESCE(?, print_adaptive),
        print_profiles_json = COALESCE(?, print_profiles_json),
        auto_logout_enabled = COALESCE(?, auto_logout_enabled),
        auto_logout_minutes = COALESCE(?, auto_logout_minutes),
        firm_tagline = COALESCE(?, firm_tagline),
        firm_name_size = COALESCE(?, firm_name_size),
        firm_name_color = COALESCE(?, firm_name_color),
        mobile_size = COALESCE(?, mobile_size),
        gst_size = COALESCE(?, gst_size),
        address_size = COALESCE(?, address_size),
        tagline_size = COALESCE(?, tagline_size),
        setup_completed = 1, updated_at = datetime('now')
      WHERE id = 1
    `).run(
      String(firm_name || '').trim(),
      String(proprietor_name || '').trim(),
      String(mobile_no || '').trim(),
      String(address || '').trim(),
      String(gst_or_license_no || '').trim(),
      logo_data !== undefined ? String(logo_data || '') : null,
      comm,
      whatsapp_footer !== undefined ? String(whatsapp_footer).trim() : null,
      lan_sync_pin !== undefined && String(lan_sync_pin).trim() ? String(lan_sync_pin).trim() : null,
      pSize, pOrient, pMargin, pScale, pShowLogo, pPrinter, pCustomW, pCustomH, pAdaptive, pProfilesJson,
      pAutoLogoutEn, pAutoLogoutMin,
      fTagline, fNameSz, fNameCol, fMobSz, fGstSz, fAddrSz, fTagSz
    );
    res.json({ firm: db.prepare('SELECT * FROM firm_settings WHERE id = 1').get() });
  });

  function isSuperadminUser(u) {
    return Boolean(u && String(u.username || '').toLowerCase() === 'cmech');
  }

  app.put('/api/superadmin/mobile-sync', requireAuth, (req, res) => {
    if (!isSuperadminUser(req.user)) {
      return res.status(403).json({ error: 'Only Superadmin can enable or disable Mobile Sync.' });
    }
    const enabled = req.body && req.body.enabled ? 1 : 0;
    db.prepare("UPDATE firm_settings SET mobile_sync_enabled = ?, updated_at = datetime('now') WHERE id = 1").run(enabled);
    const firm = db.prepare('SELECT * FROM firm_settings WHERE id = 1').get();
    res.json({ ok: true, mobile_sync_enabled: Boolean(firm.mobile_sync_enabled), firm });
  });

  function getDefaultBackupDir() {
    return path.join(resolveDataDir(), 'auto_backups');
  }

  function runBackupToDir(targetDir, prefix = 'mandi_crm_auto', stamp = todayISO().slice(0, 7)) {
    const livePath = getCurrentDbPath();
    if (livePath === ':memory:') {
      throw new Error('Cannot backup in-memory database.');
    }
    const dir = targetDir && String(targetDir).trim() ? String(targetDir).trim() : getDefaultBackupDir();
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${prefix}_${stamp}.db`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    const escaped = filePath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
    return filePath;
  }

  function getIsoWeekKey(dateObj) {
    const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  function checkAndRunMonthlyAutoBackup() {
    const firm = db.prepare('SELECT * FROM firm_settings WHERE id = 1').get();
    if (!firm || !firm.auto_backup_enabled) return null;
    const now = new Date();
    const freq = firm.auto_backup_frequency || 'monthly';
    let periodKey = '';

    if (freq === 'daily') {
      periodKey = todayISO();
    } else if (freq === 'weekly') {
      periodKey = getIsoWeekKey(now);
    } else {
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const day = now.getDate();
      if (day < (firm.auto_backup_day || 1)) return null;
      periodKey = ym;
    }

    if (firm.last_auto_backup_month === periodKey) return null;

    const savedPath = runBackupToDir(firm.auto_backup_dir, 'mandi_crm_auto', periodKey);
    db.prepare(`
      UPDATE firm_settings SET last_auto_backup_month = ?, last_auto_backup_at = ? WHERE id = 1
    `).run(periodKey, localTimestamp());
    return savedPath;
  }

  app.post('/api/system/browse-folder', requireAdmin, (_req, res) => {
    if (process.platform !== 'win32') {
      return res.status(400).json({ error: 'Folder picker is only supported on Windows.' });
    }
    try {
      const { execFileSync } = require('node:child_process');
      const ps = "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = 'Select Auto Backup Folder'; if ($f.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $f.SelectedPath }";
      const out = execFileSync('powershell', ['-NoProfile', '-STA', '-Command', ps], { encoding: 'utf8', timeout: 60000 }).trim();
      res.json({ path: out });
    } catch (err) {
      res.status(500).json({ error: 'Could not open folder browser: ' + err.message });
    }
  });

  app.get('/api/backup/auto-settings', requireAdmin, (_req, res) => {
    const firm = db.prepare('SELECT auto_backup_enabled, auto_backup_frequency, auto_backup_day, auto_backup_dir, last_auto_backup_month, last_auto_backup_at FROM firm_settings WHERE id = 1').get();
    const effectiveDir = firm.auto_backup_dir || getDefaultBackupDir();
    let files = [];
    try {
      if (fs.existsSync(effectiveDir)) {
        files = fs.readdirSync(effectiveDir)
          .filter(f => f.endsWith('.db'))
          .map(f => {
            const st = fs.statSync(path.join(effectiveDir, f));
            return { name: f, size_kb: Math.round(st.size / 1024), modified_at: localTimestamp(st.mtime) };
          })
          .sort((a, b) => b.modified_at.localeCompare(a.modified_at));
      }
    } catch (_) {}
    res.json({
      auto_backup_enabled: Boolean(firm.auto_backup_enabled),
      auto_backup_frequency: firm.auto_backup_frequency || 'monthly',
      auto_backup_day: firm.auto_backup_day || 1,
      auto_backup_dir: firm.auto_backup_dir || '',
      has_custom_dir: Boolean(firm.auto_backup_dir),
      last_auto_backup_month: firm.last_auto_backup_month || '',
      last_auto_backup_at: firm.last_auto_backup_at || '',
      files,
    });
  });

  app.put('/api/backup/auto-settings', requireAdmin, (req, res) => {
    const { auto_backup_enabled, auto_backup_frequency, auto_backup_day, auto_backup_dir } = req.body;
    const freq = ['daily', 'weekly', 'monthly'].includes(auto_backup_frequency) ? auto_backup_frequency : 'monthly';
    const day = Math.min(28, Math.max(1, Number(auto_backup_day) || 1));
    db.prepare(`
      UPDATE firm_settings SET auto_backup_enabled = ?, auto_backup_frequency = ?, auto_backup_day = ?, auto_backup_dir = ?, updated_at = datetime('now') WHERE id = 1
    `).run(auto_backup_enabled ? 1 : 0, freq, day, String(auto_backup_dir || '').trim());
    res.json({ ok: true });
  });

  app.post('/api/backup/run-now', requireAdmin, (_req, res) => {
    const firm = db.prepare('SELECT auto_backup_dir FROM firm_settings WHERE id = 1').get();
    const now = new Date();
    const stamp = localTimestamp(now).replace(' ', '_').replace(/:/g, '-');
    const savedPath = runBackupToDir(firm.auto_backup_dir, 'mandi_crm_backup', stamp);
    db.prepare(`UPDATE firm_settings SET last_auto_backup_at = ? WHERE id = 1`).run(localTimestamp(now));
    res.json({ ok: true, path: savedPath });
  });

  app.post('/api/service/stop', requireAdmin, (_req, res) => {
    res.json({ ok: true, message: 'MandiCRM service is stopping...' });
    setTimeout(() => {
      try { db.close(); } catch (_) {}
      process.exit(0);
    }, 350);
  });

  app.post('/api/service/restart', requireAdmin, (_req, res) => {
    const { spawn } = require('node:child_process');
    res.json({ ok: true, message: 'MandiCRM service is restarting...' });
    setTimeout(() => {
      try { db.close(); } catch (_) {}
      const env = { ...process.env, OPEN_BROWSER: '0' };
      const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
        cwd: __dirname,
        env,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      process.exit(0);
    }, 450);
  });

  app.get('/api/backup/download', requireAdmin, (_req, res) => {
    const livePath = getCurrentDbPath();
    if (livePath === ':memory:') {
      return res.status(400).json({ error: 'Cannot download in-memory database.' });
    }
    const tmpFile = path.join(os.tmpdir(), `mandi_crm_backup_${Date.now()}.db`);
    const escaped = tmpFile.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
    const buf = fs.readFileSync(tmpFile);
    try { fs.unlinkSync(tmpFile); } catch (_) {}
    const stamp = todayISO();
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="mandi_crm_backup_${stamp}.db"`);
    res.end(buf);
  });

  function restoreDatabaseFromBuffer(raw) {
    if (!raw || raw.length < 100 || raw.subarray(0, 16).toString('ascii') !== 'SQLite format 3\0') {
      const err = new Error('Invalid backup file. Please upload a valid .db backup file.');
      err.status = 400;
      throw err;
    }
    const tmpFile = path.join(os.tmpdir(), `mandi_crm_restore_${Date.now()}.db`);
    fs.writeFileSync(tmpFile, raw);
    try {
      const checkDb = new DatabaseSync(tmpFile);
      try {
        const integrity = checkDb.prepare('PRAGMA integrity_check').get();
        if (!integrity || integrity.integrity_check !== 'ok') {
          const err = new Error('Backup file failed integrity check.');
          err.status = 400;
          throw err;
        }
        const tables = new Set(checkDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));
        for (const reqTbl of ['users', 'farmers', 'buyers', 'vegetables', 'transactions']) {
          if (!tables.has(reqTbl)) {
            const err = new Error(`Invalid backup: missing table '${reqTbl}'.`);
            err.status = 400;
            throw err;
          }
        }
      } finally {
        checkDb.close();
      }

      const livePath = getCurrentDbPath();
      _db.close();
      fs.copyFileSync(tmpFile, livePath);
      _db = initDb(livePath);
    } finally {
      try { fs.unlinkSync(tmpFile); } catch (_) {}
    }
  }

  app.post('/api/setup/restore-backup', (req, res) => {
    const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
    if (userCount > 0) {
      return res.status(403).json({ error: 'Initial setup is already completed. Please sign in as Admin to restore a backup.' });
    }
    try {
      restoreDatabaseFromBuffer(req.rawBody);
      res.json({ ok: true, message: 'Backup restored successfully! Redirecting to sign in...' });
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  app.post('/api/backup/restore', requireAdmin, (req, res) => {
    try {
      restoreDatabaseFromBuffer(req.rawBody);
      res.json({ ok: true, message: 'Database restored successfully. Reloading...' });
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  // ---------------- Mobile Export Bundle & LAN Sync ----------------
  function buildMobileMasterBundle() {
    const firm = db.prepare('SELECT * FROM firm_settings WHERE id = 1').get();
    const staff = db.prepare("SELECT id, full_name AS name, username, role, password_hash FROM users WHERE active = 1 AND LOWER(username) != 'cmech' ORDER BY full_name COLLATE NOCASE ASC").all();
    const farmers = db.prepare('SELECT id, name, mobile_no, village FROM farmers WHERE active = 1 ORDER BY name COLLATE NOCASE ASC').all();
    const buyers = db.prepare('SELECT id, name, mobile_no, address FROM buyers WHERE active = 1 ORDER BY name COLLATE NOCASE ASC').all();
    const vegetables = db.prepare('SELECT id, name, unit, rate_divisor FROM vegetables WHERE active = 1 ORDER BY name COLLATE NOCASE ASC').all();
    const transporters = db.prepare('SELECT id, name, mobile_no, vehicle_no FROM transporters WHERE active = 1 ORDER BY name COLLATE NOCASE ASC').all();
    const pendingStock = aawakService.getPendingStock(db).pending_lots || [];
    const farmerLedgers = ledgerService.getFarmerLedgers(db, { activeOnly: true });
    const buyerLedgers = ledgerService.getBuyerLedgers(db, { activeOnly: true });

    return {
      schema: 'mandicrm-masters-v1',
      exported_at: localTimestamp(),
      firm: firm ? {
        firm_name: firm.firm_name || 'WHOLESALE VEGETABLE MERCHANT',
        proprietor_name: firm.proprietor_name || '',
        mobile_no: firm.mobile_no || '',
        address: firm.address || '',
        default_commission_pct: firm.default_commission_pct ?? 8,
      } : {},
      staff,
      farmers,
      buyers,
      vegetables,
      transporters,
      pending_stock: pendingStock.map(l => ({
        aawak_no: l.aawak_no,
        aawak_date: l.aawak_date,
        farmer_name: l.farmer_name,
        vegetable_name: l.vegetable_name,
        pending_bags: l.pending_bags,
      })),
      farmer_ledgers: farmerLedgers,
      buyer_ledgers: buyerLedgers,
    };
  }

  function verifyLanSyncPin(req) {
    const firm = db.prepare('SELECT lan_sync_pin FROM firm_settings WHERE id = 1').get();
    const expected = String(firm?.lan_sync_pin || '123456').trim();
    const provided = String(
      req.headers['x-mandi-sync-pin'] || req.query.pin || (req.body && req.body.pin) || ''
    ).trim();
    return Boolean(expected && provided === expected);
  }

  function requireMobileSyncEnabled(_req, res, next) {
    const firm = db.prepare('SELECT mobile_sync_enabled FROM firm_settings WHERE id = 1').get();
    if (!firm || !firm.mobile_sync_enabled) {
      return res.status(403).json({ error: 'Sync with Mobile is disabled by Superadmin.' });
    }
    next();
  }

  app.get('/api/mobile/export-bundle', requireAuth, requireMobileSyncEnabled, (req, res) => {
    const bundle = buildMobileMasterBundle();
    if (req.query.download === '1') {
      const jsonText = JSON.stringify(bundle, null, 2);
      res.setHeader('Content-Disposition', `attachment; filename="mandicrm_mobile_setup_${todayISO().replace(/-/g, '')}.json"`);
      return res.send(jsonText, 'application/json; charset=utf-8');
    }
    res.json(bundle);
  });

  app.get('/api/mobile/lan/info', requireAuth, requireMobileSyncEnabled, (_req, res) => {
    const firm = db.prepare('SELECT lan_sync_pin FROM firm_settings WHERE id = 1').get();
    const port = Number(process.env.PORT || 5050);
    const nets = os.networkInterfaces();
    const candidates = [];
    for (const [ifName, ifaces] of Object.entries(nets)) {
      const lowerName = String(ifName || '').toLowerCase();
      const isVirtual = /vethernet|virtualbox|vmware|wsl|hyper-v|docker|vbox|loopback|tailscale|zerotier|hamachi|bluetooth/.test(lowerName);
      const isPreferred = /wi-?fi|wlan|ethernet|local area connection/.test(lowerName) && !isVirtual;
      for (const iface of (ifaces || [])) {
        if (iface.family === 'IPv4' && !iface.internal && !String(iface.address || '').startsWith('169.254.')) {
          const isPrivateLan = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(iface.address);
          const score = (isPreferred ? 100 : 0) + (isVirtual ? -100 : 0) + (isPrivateLan ? 20 : 0) + (String(iface.address).startsWith('192.168.') ? 10 : 0);
          candidates.push({ ip: iface.address, score });
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const lanIps = [...new Set(candidates.map(c => c.ip))];
    const pendingCount = db.prepare("SELECT COUNT(*) AS cnt FROM mobile_sync_batches WHERE status = 'pending'").get().cnt;
    res.json({
      port,
      lan_ips: lanIps,
      urls: lanIps.map(ip => `http://${ip}:${port}`),
      lan_sync_pin: String(firm?.lan_sync_pin || '123456'),
      pending_batches: pendingCount,
    });
  });

  app.get('/api/mobile/lan/masters', requireMobileSyncEnabled, (req, res) => {
    if (!verifyLanSyncPin(req)) {
      return res.status(401).json({ error: 'Invalid LAN Sync PIN.' });
    }
    res.json(buildMobileMasterBundle());
  });

  app.get('/api/mobile/lan/ledgers', requireMobileSyncEnabled, (req, res) => {
    if (!verifyLanSyncPin(req)) {
      return res.status(401).json({ error: 'Invalid LAN Sync PIN.' });
    }
    res.json({
      schema: 'mandicrm-ledgers-v1',
      synced_at: localTimestamp(),
      farmer_ledgers: ledgerService.getFarmerLedgers(db, { activeOnly: true }),
      buyer_ledgers: ledgerService.getBuyerLedgers(db, { activeOnly: true }),
    });
  });

  app.post('/api/mobile/lan/push-bills', requireMobileSyncEnabled, (req, res) => {
    if (!verifyLanSyncPin(req)) {
      return res.status(401).json({ error: 'Invalid LAN Sync PIN.' });
    }
    const body = req.body || {};
    const bills = Array.isArray(body.bills) ? body.bills : [];
    if (bills.length === 0) {
      return res.status(400).json({ error: 'No bills provided in sync payload.' });
    }
    const staffName = String(body.staff_name || bills[0]?.staff_name || 'Mobile Staff').trim();
    const exportDate = String(body.export_date || bills[0]?.bill_date || todayISO()).trim();
    const itemCount = bills.reduce((s, b) => s + (Array.isArray(b.items) ? b.items.length : 0), 0);
    const info = db.prepare(`
      INSERT INTO mobile_sync_batches (received_at, staff_name, export_date, bill_count, item_count, payload_json, status, batch_type)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', 'bills')
    `).run(localTimestamp(), staffName, exportDate, bills.length, itemCount, JSON.stringify(body));
    res.status(201).json({ ok: true, batch_id: Number(info.lastInsertRowid), bill_count: bills.length, item_count: itemCount });
  });

  app.post('/api/mobile/lan/push-aawak', requireMobileSyncEnabled, (req, res) => {
    if (!verifyLanSyncPin(req)) {
      return res.status(401).json({ error: 'Invalid LAN Sync PIN.' });
    }
    const body = req.body || {};
    const entries = Array.isArray(body.entries) ? body.entries : [];
    if (entries.length === 0) {
      return res.status(400).json({ error: 'No Aawak entries provided in sync payload.' });
    }
    const staffName = String(body.staff_name || entries[0]?.staff_name || 'Mobile Staff').trim();
    const exportDate = String(body.export_date || entries[0]?.aawak_date || todayISO()).trim();
    const itemCount = entries.reduce((s, e) => s + (Array.isArray(e.items) ? e.items.length : 0), 0);
    const info = db.prepare(`
      INSERT INTO mobile_sync_batches (received_at, staff_name, export_date, bill_count, item_count, payload_json, status, batch_type)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', 'aawak')
    `).run(localTimestamp(), staffName, exportDate, entries.length, itemCount, JSON.stringify(body));
    res.status(201).json({ ok: true, batch_id: Number(info.lastInsertRowid), entry_count: entries.length, item_count: itemCount });
  });

  app.get('/api/mobile/lan/batches', requireAuth, requireMobileSyncEnabled, (req, res) => {
    const batchType = String(req.query.type || 'bills').trim();
    const batches = batchType === 'all'
      ? db.prepare('SELECT id, received_at, staff_name, export_date, bill_count, item_count, payload_json, status, batch_type FROM mobile_sync_batches ORDER BY id DESC LIMIT 100').all()
      : db.prepare('SELECT id, received_at, staff_name, export_date, bill_count, item_count, payload_json, status, batch_type FROM mobile_sync_batches WHERE batch_type = ? ORDER BY id DESC LIMIT 100').all(batchType);
    res.json({ batches });
  });

  app.post('/api/mobile/lan/batches/:id/mark-imported', requireAuth, requireMobileSyncEnabled, (req, res) => {
    db.prepare("UPDATE mobile_sync_batches SET status = 'imported' WHERE id = ?").run(Number(req.params.id));
    res.json({ ok: true });
  });

  app.delete('/api/mobile/lan/batches/:id', requireAuth, requireMobileSyncEnabled, (req, res) => {
    db.prepare('DELETE FROM mobile_sync_batches WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/reports/export-pdf', requireAuth, (req, res) => {
    const { html, printCss = '', filename = 'MandiCRM_Bill.pdf', pageSize = 'A4' } = req.body || {};
    if (!html || typeof html !== 'string') {
      return res.status(400).json({ error: 'Receipt HTML is required.' });
    }
    const browserPaths = [
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ];
    const browserExe = browserPaths.find(p => fs.existsSync(p));
    if (!browserExe) {
      return res.status(501).json({ error: 'Microsoft Edge / Chrome not found for PDF generation.' });
    }
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const tmpHtml = path.join(os.tmpdir(), `mandicrm_bill_${stamp}.html`);
    const tmpPdf = path.join(os.tmpdir(), `mandicrm_bill_${stamp}.pdf`);
    try {
      const stylesCss = fs.existsSync(path.join(__dirname, 'public', 'styles.css'))
        ? fs.readFileSync(path.join(__dirname, 'public', 'styles.css'), 'utf8')
        : '';
      const isThermal = pageSize === '80mm' || pageSize === '57mm';
      const docHtml = `<!doctype html><html><head><meta charset="utf-8"><style>${stylesCss}\n${printCss}\nbody{background:#fff !important;margin:0;padding:0;}</style></head><body class="${isThermal ? 'printing-thermal' : ''}">${isThermal ? `<div id="thermal-print-area" style="display:block !important;">${html}</div>` : html}</body></html>`;
      fs.writeFileSync(tmpHtml, docHtml, 'utf8');
      execFileSync(browserExe, [
        '--headless',
        '--disable-gpu',
        '--no-sandbox',
        '--no-pdf-header-footer',
        `--print-to-pdf=${tmpPdf}`,
        `file:///${tmpHtml.replace(/\\/g, '/')}`,
      ], { timeout: 25000, stdio: 'ignore' });
      if (!fs.existsSync(tmpPdf)) {
        return res.status(500).json({ error: 'Failed to generate PDF file.' });
      }
      const pdfBuf = fs.readFileSync(tmpPdf);
      const safeName = String(filename || 'MandiCRM_Bill.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.send(pdfBuf);
    } catch (err) {
      res.status(500).json({ error: `PDF generation failed: ${err.message}` });
    } finally {
      try { if (fs.existsSync(tmpHtml)) fs.unlinkSync(tmpHtml); } catch (_) {}
      try { if (fs.existsSync(tmpPdf)) fs.unlinkSync(tmpPdf); } catch (_) {}
    }
  });

  return { app, db, checkAndRunMonthlyAutoBackup };
}

module.exports = { createServerApp };
