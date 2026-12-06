const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function resolveDataDir() {
  if (process.env.APP_DATA_DIR) {
    return process.env.APP_DATA_DIR;
  }
  if (process.pkg || process.env.STANDALONE_MODE === '1') {
    const base = process.env.LOCALAPPDATA || process.env.APPDATA || __dirname;
    return path.join(base, 'VegetableCommissionCRM');
  }
  return path.join(__dirname, 'data');
}

function getDbPath() {
  if (process.env.DB_PATH) {
    return process.env.DB_PATH;
  }
  const dir = resolveDataDir();
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'mandi_crm.db');
}

let dbInstance = null;
let currentDbPath = null;

function initDb(customPath = null) {
  const dbPath = customPath || getDbPath();
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  if (dbInstance) {
    try { dbInstance.close(); } catch (_) {}
  }
  currentDbPath = dbPath;
  dbInstance = new DatabaseSync(dbPath);
  dbInstance.exec('PRAGMA foreign_keys = ON;');
  dbInstance.exec('PRAGMA journal_mode = WAL;');
  createSchema(dbInstance);
  runMigrations(dbInstance);
  seedDefaults(dbInstance);
  return dbInstance;
}

function getDb() {
  if (!dbInstance) {
    return initDb();
  }
  return dbInstance;
}

function getCurrentDbPath() {
  return currentDbPath || getDbPath();
}

const DEFAULT_STAFF_PERMISSIONS = {
  dashboard_summary: false,
  aawak: true,
  stock_adj: false,
  txn_entry: true,
  txn_edit: false,
  reports: true,
  ledgers: false,
  ledger_edit: false,
  masters: false,
  accounts: false,
};

const ALL_ADMIN_PERMISSIONS = {
  dashboard_summary: true,
  aawak: true,
  stock_adj: true,
  txn_entry: true,
  txn_edit: true,
  reports: true,
  ledgers: true,
  ledger_edit: true,
  masters: true,
  accounts: true,
};

function createSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS firm_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      firm_name TEXT NOT NULL DEFAULT '',
      proprietor_name TEXT NOT NULL DEFAULT '',
      mobile_no TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      gst_or_license_no TEXT NOT NULL DEFAULT '',
      logo_data TEXT NOT NULL DEFAULT '',
      default_commission_pct REAL NOT NULL DEFAULT 8.0,
      setup_completed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
      permissions TEXT NOT NULL DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS farmers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE,
      mobile_no TEXT NOT NULL DEFAULT '',
      village TEXT NOT NULL DEFAULT '',
      opening_balance REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_farmers_name ON farmers(name);

    CREATE TABLE IF NOT EXISTS buyers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE,
      mobile_no TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      opening_balance REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_buyers_name ON buyers(name);

    CREATE TABLE IF NOT EXISTS vegetables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      unit TEXT NOT NULL DEFAULT 'Qty' CHECK (unit IN ('Qty', 'Kg')),
      rate_divisor REAL NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hamali_rates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vegetable_id INTEGER UNIQUE REFERENCES vegetables(id) ON DELETE CASCADE,
      charge_type TEXT NOT NULL DEFAULT 'per_bag' CHECK (charge_type IN ('per_bag', 'per_qty', 'per_10kg', 'fixed')),
      rate REAL NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_no TEXT NOT NULL UNIQUE,
      txn_date TEXT NOT NULL,
      entry_seq INTEGER NOT NULL,
      buyer_id INTEGER NOT NULL REFERENCES buyers(id),
      commission_pct REAL NOT NULL DEFAULT 8.0,
      total_bags REAL NOT NULL DEFAULT 0,
      total_qty REAL NOT NULL DEFAULT 0,
      gross_amount REAL NOT NULL DEFAULT 0,
      total_commission REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      total_hamali REAL NOT NULL DEFAULT 0,
      total_transport REAL NOT NULL DEFAULT 0,
      net_farmer_payable REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(txn_date);
    CREATE INDEX IF NOT EXISTS idx_transactions_buyer ON transactions(buyer_id);

    CREATE TABLE IF NOT EXISTS transaction_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      sl_no INTEGER NOT NULL,
      farmer_id INTEGER NOT NULL REFERENCES farmers(id),
      buyer_id INTEGER REFERENCES buyers(id),
      aawak_item_id INTEGER REFERENCES aawak_items(id) ON DELETE SET NULL,
      vegetable_id INTEGER NOT NULL REFERENCES vegetables(id),
      bags REAL NOT NULL DEFAULT 0,
      qty REAL NOT NULL DEFAULT 0,
      qty_expr TEXT NOT NULL DEFAULT '',
      rate REAL NOT NULL DEFAULT 0,
      buyer_rate REAL,
      unit TEXT NOT NULL DEFAULT '',
      rate_divisor REAL NOT NULL DEFAULT 1,
      amount REAL NOT NULL DEFAULT 0,
      buyer_amount REAL NOT NULL DEFAULT 0,
      commission_pct REAL NOT NULL DEFAULT 8.0,
      commission_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      hamali_rate REAL NOT NULL DEFAULT 0,
      hamali_amount REAL NOT NULL DEFAULT 0,
      staff_name TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_txn_items_txn ON transaction_items(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_txn_items_farmer ON transaction_items(farmer_id);

    CREATE TABLE IF NOT EXISTS transaction_farmer_deductions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      farmer_id INTEGER NOT NULL REFERENCES farmers(id),
      hamali_amount REAL NOT NULL DEFAULT 0,
      transport_amount REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      UNIQUE(transaction_id, farmer_id)
    );

    CREATE TABLE IF NOT EXISTS farmer_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_date TEXT NOT NULL,
      farmer_id INTEGER NOT NULL REFERENCES farmers(id),
      payment_type TEXT NOT NULL DEFAULT 'payment' CHECK (payment_type IN ('payment', 'advance')),
      amount REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'Cash',
      reference_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      handled_by TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_farmer_payments_farmer ON farmer_payments(farmer_id);

    CREATE TABLE IF NOT EXISTS buyer_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_date TEXT NOT NULL,
      buyer_id INTEGER NOT NULL REFERENCES buyers(id),
      amount REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'Cash',
      reference_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      handled_by TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_buyer_payments_buyer ON buyer_payments(buyer_id);

    CREATE TABLE IF NOT EXISTS aawak_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aawak_no TEXT NOT NULL UNIQUE,
      aawak_date TEXT NOT NULL,
      entry_seq INTEGER NOT NULL,
      driver_name TEXT NOT NULL DEFAULT '',
      vehicle_no TEXT NOT NULL DEFAULT '',
      total_bags REAL NOT NULL DEFAULT 0,
      total_rent REAL NOT NULL DEFAULT 0,
      rent_paid_by TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_aawak_date ON aawak_entries(aawak_date);

    CREATE TABLE IF NOT EXISTS aawak_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aawak_id INTEGER NOT NULL REFERENCES aawak_entries(id) ON DELETE CASCADE,
      sl_no INTEGER NOT NULL,
      farmer_id INTEGER NOT NULL REFERENCES farmers(id),
      vegetable_id INTEGER NOT NULL REFERENCES vegetables(id),
      bags REAL NOT NULL DEFAULT 0,
      rent_per_bag REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_aawak_items_aawak ON aawak_items(aawak_id);
    CREATE INDEX IF NOT EXISTS idx_aawak_items_farmer ON aawak_items(farmer_id);

    CREATE TABLE IF NOT EXISTS stock_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      adj_date TEXT NOT NULL,
      aawak_item_id INTEGER REFERENCES aawak_items(id) ON DELETE SET NULL,
      farmer_id INTEGER NOT NULL REFERENCES farmers(id),
      vegetable_id INTEGER NOT NULL REFERENCES vegetables(id),
      bags REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT 'Damaged',
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_stock_adj_farmer ON stock_adjustments(farmer_id);

    CREATE TABLE IF NOT EXISTS staff_settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      settlement_date TEXT NOT NULL,
      staff_name TEXT NOT NULL,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('handover', 'advance_to_staff')),
      amount REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'Cash',
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_staff_settlements_name ON staff_settlements(staff_name);

    CREATE TABLE IF NOT EXISTS transporters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      mobile_no TEXT NOT NULL DEFAULT '',
      vehicle_no TEXT NOT NULL DEFAULT '',
      opening_balance REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transporter_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_date TEXT NOT NULL,
      transporter_id INTEGER NOT NULL REFERENCES transporters(id),
      payment_type TEXT NOT NULL DEFAULT 'payment' CHECK (payment_type IN ('payment', 'advance')),
      amount REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'Cash',
      reference_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      handled_by TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_transporter_payments_tr ON transporter_payments(transporter_id);

    CREATE TABLE IF NOT EXISTS mobile_sync_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      received_at TEXT NOT NULL,
      staff_name TEXT NOT NULL DEFAULT '',
      export_date TEXT NOT NULL DEFAULT '',
      bill_count INTEGER NOT NULL DEFAULT 0,
      item_count INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'imported'))
    );

    CREATE TABLE IF NOT EXISTS transaction_aawak_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      transaction_item_id INTEGER NOT NULL REFERENCES transaction_items(id) ON DELETE CASCADE,
      aawak_item_id INTEGER NOT NULL REFERENCES aawak_items(id) ON DELETE CASCADE,
      bags REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_txn_awk_alloc_item ON transaction_aawak_allocations(transaction_item_id);
    CREATE INDEX IF NOT EXISTS idx_txn_awk_alloc_awk ON transaction_aawak_allocations(aawak_item_id);
  `);
}

function runMigrations(db) {
  const addColIfMissing = (table, col, defSql) => {
    const cols = db.prepare(`PRAGMA table_info("${table}")`).all().map(c => c.name);
    if (!cols.includes(col)) {
      db.exec(`ALTER TABLE "${table}" ADD COLUMN ${col} ${defSql}`);
    }
  };
  addColIfMissing('firm_settings', 'logo_data', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('firm_settings', 'whatsapp_footer', "TEXT NOT NULL DEFAULT 'Software Developed by Cmech Droid Tech Solution - Mob no: 9591157740'");
  addColIfMissing('firm_settings', 'lan_sync_pin', "TEXT NOT NULL DEFAULT '123456'");
  addColIfMissing('firm_settings', 'mobile_sync_enabled', 'INTEGER NOT NULL DEFAULT 0');
  addColIfMissing('firm_settings', 'print_page_size', "TEXT NOT NULL DEFAULT 'A4'");
  addColIfMissing('firm_settings', 'print_orientation', "TEXT NOT NULL DEFAULT 'portrait'");
  addColIfMissing('firm_settings', 'print_margin', "TEXT NOT NULL DEFAULT '8mm'");
  addColIfMissing('firm_settings', 'print_font_scale', 'INTEGER NOT NULL DEFAULT 100');
  addColIfMissing('firm_settings', 'print_show_logo', 'INTEGER NOT NULL DEFAULT 1');
  addColIfMissing('firm_settings', 'default_printer_name', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('firm_settings', 'print_custom_width_mm', 'REAL NOT NULL DEFAULT 210');
  addColIfMissing('firm_settings', 'print_custom_height_mm', 'REAL NOT NULL DEFAULT 297');
  addColIfMissing('transaction_farmer_deductions', 'advance_amount', 'REAL NOT NULL DEFAULT 0');
  addColIfMissing('transaction_farmer_deductions', 'advance_paid_by', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('transaction_items', 'stock_type', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('mobile_sync_batches', 'batch_type', "TEXT NOT NULL DEFAULT 'bills'");
  addColIfMissing('firm_settings', 'auto_backup_enabled', 'INTEGER NOT NULL DEFAULT 0');
  addColIfMissing('firm_settings', 'auto_backup_frequency', "TEXT NOT NULL DEFAULT 'monthly'");
  addColIfMissing('firm_settings', 'auto_backup_day', 'INTEGER NOT NULL DEFAULT 1');
  addColIfMissing('firm_settings', 'auto_backup_dir', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('firm_settings', 'last_auto_backup_month', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('firm_settings', 'auto_logout_enabled', 'INTEGER NOT NULL DEFAULT 1');
  addColIfMissing('firm_settings', 'auto_logout_minutes', 'INTEGER NOT NULL DEFAULT 60');
  addColIfMissing('firm_settings', 'firm_tagline', "TEXT NOT NULL DEFAULT 'WHOLESALE VEGETABLE MERCHANT'");
  addColIfMissing('firm_settings', 'firm_name_size', 'INTEGER NOT NULL DEFAULT 21');
  addColIfMissing('firm_settings', 'firm_name_color', "TEXT NOT NULL DEFAULT '#1e3a8a'");
  addColIfMissing('firm_settings', 'mobile_size', 'INTEGER NOT NULL DEFAULT 12');
  addColIfMissing('firm_settings', 'gst_size', 'INTEGER NOT NULL DEFAULT 11');
  addColIfMissing('firm_settings', 'address_size', 'INTEGER NOT NULL DEFAULT 12');
  addColIfMissing('firm_settings', 'tagline_size', 'INTEGER NOT NULL DEFAULT 13');
  addColIfMissing('firm_settings', 'print_adaptive', 'INTEGER NOT NULL DEFAULT 0');
  addColIfMissing('firm_settings', 'print_profiles_json', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('firm_settings', 'last_auto_backup_at', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('users', 'permissions', "TEXT NOT NULL DEFAULT '{}'");
  addColIfMissing('transaction_items', 'buyer_id', 'INTEGER REFERENCES buyers(id)');
  addColIfMissing('transaction_items', 'aawak_item_id', 'INTEGER REFERENCES aawak_items(id) ON DELETE SET NULL');
  addColIfMissing('transaction_items', 'staff_name', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('farmer_payments', 'handled_by', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('buyer_payments', 'handled_by', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('aawak_entries', 'rent_paid_by', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('transaction_items', 'buyer_rate', 'REAL');
  addColIfMissing('transaction_items', 'buyer_amount', 'REAL NOT NULL DEFAULT 0');
  addColIfMissing('transaction_items', 'unit', "TEXT NOT NULL DEFAULT ''");
  addColIfMissing('transaction_items', 'qty_expr', "TEXT NOT NULL DEFAULT ''");
  db.exec('UPDATE transaction_items SET buyer_amount = amount WHERE buyer_amount = 0 AND amount != 0');
  db.exec(`
    INSERT INTO transaction_aawak_allocations (transaction_id, transaction_item_id, aawak_item_id, bags)
    SELECT ti.transaction_id, ti.id, ti.aawak_item_id, ti.bags
    FROM transaction_items ti
    WHERE ti.aawak_item_id IS NOT NULL
      AND ti.bags > 0
      AND EXISTS (SELECT 1 FROM aawak_items ai WHERE ai.id = ti.aawak_item_id)
      AND NOT EXISTS (
        SELECT 1 FROM transaction_aawak_allocations taa WHERE taa.transaction_item_id = ti.id
      )
  `);
}

function seedDefaults(db) {
  const firm = db.prepare('SELECT id FROM firm_settings WHERE id = 1').get();
  if (!firm) {
    db.prepare(`
      INSERT INTO firm_settings (id, firm_name, default_commission_pct, setup_completed)
      VALUES (1, '', 8.0, 0)
    `).run();
  }

  const vegCount = db.prepare('SELECT COUNT(*) AS cnt FROM vegetables').get().cnt;
  if (vegCount === 0) {
    const ins = db.prepare('INSERT INTO vegetables (name, unit, rate_divisor, notes) VALUES (?, ?, ?, ?)');
    ins.run('Tomato', 'Qty', 1, 'Rate per Qty (Qty * Rate)');
    ins.run('Cauliflower', 'Qty', 1, 'Rate per Qty (Qty * Rate)');
    ins.run('Cabbage', 'Kg', 10, 'Rate per 10 Kg ((Kg / 10) * Rate)');
    ins.run('Bhendi', 'Kg', 10, 'Rate per 10 Kg ((Kg / 10) * Rate)');
  }

  const hamaliDefault = db.prepare('SELECT id FROM hamali_rates WHERE vegetable_id IS NULL').get();
  if (!hamaliDefault) {
    db.prepare(`
      INSERT INTO hamali_rates (vegetable_id, charge_type, rate, description)
      VALUES (NULL, 'per_bag', 10, 'Default per-bag hamali charge')
    `).run();
  }

  const cashBuyer = db.prepare("SELECT id FROM buyers WHERE LOWER(name) = 'cash business'").get();
  if (!cashBuyer) {
    db.prepare(`
      INSERT INTO buyers (name, mobile_no, address, opening_balance, active, notes)
      VALUES ('Cash Business', '', 'Local Cash Sale', 0, 1, 'Auto-settled cash sales (no credit)')
    `).run();
  }
}

module.exports = {
  initDb,
  getDb,
  getCurrentDbPath,
  resolveDataDir,
  DEFAULT_STAFF_PERMISSIONS,
  ALL_ADMIN_PERMISSIONS,
};
