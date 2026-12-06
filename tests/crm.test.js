const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable, Writable } = require('node:stream');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServerApp } = require('../app');

function makeInProcessClient(app) {
  let cookie = '';
  async function req(method, urlPath, body = null) {
    const bodyBuf = body === null
      ? Buffer.alloc(0)
      : (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body), 'utf8'));

    const headers = { host: 'localhost' };
    if (cookie) headers['cookie'] = cookie;
    if (body !== null && !Buffer.isBuffer(body)) {
      headers['content-type'] = 'application/json';
    }

    const mockReq = new Readable({
      read() {
        if (bodyBuf.length > 0) this.push(bodyBuf);
        this.push(null);
      },
    });
    mockReq.method = method;
    mockReq.url = urlPath;
    mockReq.headers = headers;

    const chunks = [];
    const resHeaders = {};
    let statusCode = 200;
    let ended = false;

    const done = new Promise((resolve) => {
      const mockRes = new Writable({
        write(chunk, _enc, cb) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          cb();
        },
        final(cb) {
          ended = true;
          cb();
          resolve();
        },
      });
      mockRes.statusCode = 200;
      mockRes.headersSent = false;
      mockRes.setHeader = (k, v) => { resHeaders[k.toLowerCase()] = v; };
      mockRes.getHeader = (k) => resHeaders[k.toLowerCase()];
      const origEnd = mockRes.end.bind(mockRes);
      mockRes.end = (data) => {
        statusCode = mockRes.statusCode;
        mockRes.headersSent = true;
        if (data !== undefined && data !== null) {
          chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
        }
        origEnd();
      };

      app.handler(mockReq, mockRes);
    });

    await done;
    if (resHeaders['set-cookie']) {
      cookie = String(resHeaders['set-cookie']).split(';')[0];
    }
    const fullBuf = Buffer.concat(chunks);
    const ct = resHeaders['content-type'] || '';
    const data = ct.includes('application/json') ? JSON.parse(fullBuf.toString('utf8')) : fullBuf;
    return { status: statusCode, data, headers: resHeaders };
  }

  return {
    get: (p) => req('GET', p),
    post: (p, b) => req('POST', p, b),
    put: (p, b) => req('PUT', p, b),
    del: (p) => req('DELETE', p),
  };
}

test('End-to-end Wholesale Vegetable Commission CRM workflow', async () => {
  const tmpDb = path.join(os.tmpdir(), `mandi_test_${Date.now()}.db`);
  const { app, db } = createServerApp(tmpDb);
  const client = makeInProcessClient(app);

  try {
    // 1. Bootstrap & First Admin Setup
    let r = await client.get('/api/bootstrap');
    assert.equal(r.status, 200);
    assert.equal(r.data.needs_admin, true);

    r = await client.post('/api/setup/first-admin', {
      username: 'admin',
      full_name: 'Rajesh Agent',
      password: 'secret123',
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.role, 'admin');

    // Complete Firm Onboarding with 8% default commission
    r = await client.post('/api/setup/complete', {
      firm_name: 'Shree Ganesh Vegetables',
      proprietor_name: 'Rajesh',
      mobile_no: '9876543210',
      default_commission_pct: 8,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.firm.setup_completed, 1);

    // 2. CSV Import for Farmers and Buyers
    r = await client.post('/api/farmers/import-csv', {
      csv: 'Name,Mobile_no,Current_Balance\nRamesh Farmer,9000011111,500\nSuresh Farmer,9000022222,0',
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.imported, 2);

    r = await client.post('/api/buyers/import-csv', {
      csv: 'Name,Mobile_no,Current_Balance\nMahesh Trader,9111122222,1000',
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.imported, 1);

    const farmers = (await client.get('/api/farmers')).data.farmers;
    const buyers = (await client.get('/api/buyers')).data.buyers;
    const vegetables = (await client.get('/api/vegetables')).data.vegetables;

    const ramesh = farmers.find(f => f.name === 'Ramesh Farmer');
    const mahesh = buyers.find(b => b.name === 'Mahesh Trader');
    const cabbage = vegetables.find(v => v.name === 'Cabbage'); // Kg, divisor 10
    const tomato = vegetables.find(v => v.name === 'Tomato');   // Qty, divisor 1

    assert.equal(cabbage.unit, 'Kg');
    assert.equal(cabbage.rate_divisor, 10);

    // Set item-wise Hamali for Cabbage: ₹15 per bag (default is ₹10 per bag)
    r = await client.post('/api/hamali', {
      vegetable_id: cabbage.id,
      charge_type: 'per_bag',
      rate: 15,
      description: 'Heavy cabbage bag hamali',
    });
    assert.equal(r.status, 201);

    // 3. Create Transaction:
    // Row 1: Ramesh, Cabbage, 3 bags, 230 kg, rate 70 (per 10kg) -> 23 * 70 = 1610, comm 8% = 128.80, total = 1738.80, hamali = 3 * 15 = 45
    // Row 2: Ramesh, Tomato, 10 bags, 10 qty, rate 200 -> 2000, comm 8% = 160, total = 2160, hamali = 10 * 10 = 100
    // Transport deduction for Ramesh = 55
    r = await client.post('/api/transactions', {
      txn_date: '2026-11-29',
      buyer_id: mahesh.id,
      commission_pct: 8,
      items: [
        { farmer_id: ramesh.id, vegetable_id: cabbage.id, bags: 3, qty: 230, rate: 70 },
        { farmer_id: ramesh.id, vegetable_id: tomato.id, bags: 10, qty: 10, rate: 200 },
      ],
      farmer_deductions: [
        { farmer_id: ramesh.id, hamali_amount: 145, transport_amount: 55 },
      ],
    });
    assert.equal(r.status, 201);
    const txn = r.data.transaction;
    assert.equal(txn.txn_no, 'TXN-20261129-001');
    assert.equal(txn.gross_amount, 3610);
    assert.equal(txn.total_commission, 288.8);
    assert.equal(txn.grand_total, 3898.8);
    assert.equal(txn.total_hamali, 145);
    assert.equal(txn.total_transport, 55);
    assert.equal(txn.net_farmer_payable, 3410);

    // 4. Record Farmer Payment & Advance, and Buyer Payment
    await client.post('/api/payments/farmers', {
      farmer_id: ramesh.id,
      payment_date: '2026-11-29',
      payment_type: 'advance',
      amount: 400,
      mode: 'Cash',
    });
    await client.post('/api/payments/farmers', {
      farmer_id: ramesh.id,
      payment_date: '2026-11-29',
      payment_type: 'payment',
      amount: 1000,
      mode: 'UPI',
    });
    await client.post('/api/payments/buyers', {
      buyer_id: mahesh.id,
      payment_date: '2026-11-29',
      amount: 2000,
      mode: 'Cash',
    });

    // 5. Verify Farmer Ledger:
    // Opening (500) + Net Purchase (3410) - Advance (400) - Paid (1000) = 2510
    const fLedgers = (await client.get('/api/ledgers/farmers')).data.ledgers;
    const rameshLedger = fLedgers.find(l => l.id === ramesh.id);
    assert.equal(rameshLedger.opening_balance, 500);
    assert.equal(rameshLedger.net_purchase_value, 3410);
    assert.equal(rameshLedger.advances, 400);
    assert.equal(rameshLedger.payment_paid, 1000);
    assert.equal(rameshLedger.closing_balance, 2510);

    // 6. Verify Buyer Ledger (WITH commission included in Closing Balance):
    // Opening (1000) + Sale w/o comm (3610) + Comm (288.80) = 3898.80 - Received (2000) = 2898.80
    const bLedgers = (await client.get('/api/ledgers/buyers')).data.ledgers;
    const maheshLedger = bLedgers.find(l => l.id === mahesh.id);
    assert.equal(maheshLedger.opening_balance, 1000);
    assert.equal(maheshLedger.receipt_without_commission, 3610);
    assert.equal(maheshLedger.total_commission_cash, 288.8);
    assert.equal(maheshLedger.sale_with_commission, 3898.8);
    assert.equal(maheshLedger.amount_received, 2000);
    assert.equal(maheshLedger.closing_balance, 2898.8);

    // 7. Verify Reports
    const fDay = (await client.get('/api/reports/farmer-day?date=2026-11-29')).data.receipts;
    assert.equal(fDay.length, 1);
    assert.equal(fDay[0].net_payable, 3010); // 3410 - 400 advance on 2026-11-29

    const bDay = (await client.get('/api/reports/buyer-day?date=2026-11-29')).data.receipts;
    assert.equal(bDay.length, 1);
    assert.equal(bDay[0].gross_amount, 3610);
    assert.equal(bDay[0].total_commission, 288.8);
    assert.equal(bDay[0].grand_total, 3898.8);

    const mComm = (await client.get('/api/reports/monthly-commission?year=2026')).data.months;
    const nov = mComm.find(m => m.month_key === '2026-11');
    assert.equal(nov.commission_earned, 288.8);

    // 8. Verify Backup Download returns valid SQLite header
    const bak = await client.get('/api/backup/download');
    assert.equal(bak.status, 200);
    const header = bak.data.subarray(0, 16).toString('ascii');
    assert.equal(header, 'SQLite format 3\0');

    // 9. Verify Vegetables CSV Import
    r = await client.post('/api/vegetables/import-csv', {
      csv: 'Name,Unit,Rate_Divisor,Notes\nKakadi,Kg,10,Per 10Kg\nCoriander,Qty,1,Per bunch',
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.imported, 2);

    // 10. Verify Per-Row Multi-Buyer Entry creates ONLY ONE Transaction ID
    r = await client.post('/api/buyers', { name: 'Second Buyer', mobile_no: '9222233333', opening_balance: 0 });
    const buyer2 = r.data.buyer;
    r = await client.post('/api/transactions', {
      txn_date: '2026-11-30',
      items: [
        { farmer_id: ramesh.id, buyer_id: mahesh.id, vegetable_id: tomato.id, bags: 2, qty: 2, rate: 100 },
        { farmer_id: ramesh.id, buyer_id: buyer2.id, vegetable_id: cabbage.id, bags: 1, qty: 50, rate: 100 },
      ],
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.transactions.length, 1);
    assert.equal(r.data.transaction.txn_no, 'TXN-20261130-001');

    // Verify Buyer2 ledger only got their item (50kg @ 100/10kg = 500)
    const b2Ledgers = (await client.get('/api/ledgers/buyers')).data.ledgers;
    const buyer2Ledger = b2Ledgers.find(l => l.id === buyer2.id);
    assert.equal(buyer2Ledger.receipt_without_commission, 500);

    // Verify Farmer Statement has vegetable details & NO Buyer names
    const fStmt = (await client.get(`/api/ledgers/farmers/${ramesh.id}/statement`)).data;
    assert.ok(fStmt.entries.some(e => e.description.includes('Cabbage') && e.description.includes('Tomato')));
    assert.equal(fStmt.entries.some(e => e.description.includes('Mahesh Trader') || e.description.includes('Second Buyer')), false);

    // Verify Buyer Statement has vegetable details & NO Farmer names
    const bStmt = (await client.get(`/api/ledgers/buyers/${buyer2.id}/statement`)).data;
    assert.ok(bStmt.entries.some(e => e.description.includes('Cabbage')));
    assert.equal(bStmt.entries.some(e => e.description.includes('Ramesh Farmer')), false);

    // 11. Verify User Privileges (Staff without ledgers gets 403)
    r = await client.post('/api/users', {
      username: 'staff1',
      full_name: 'Operator One',
      password: 'pass123',
      role: 'staff',
      permissions: { txn_entry: true, reports: true, ledgers: false },
    });
    assert.equal(r.status, 201);
    const staffClient = makeInProcessClient(app);
    await staffClient.post('/api/auth/login', { username: 'staff1', password: 'pass123' });
    const denied = await staffClient.post('/api/vegetables/import-csv', { csv: 'Name,Unit\nTest,Qty' });
    assert.equal(denied.status, 403);

    // 12. Verify License Key & Anti-Copy Machine Binding
    const lm = require('../license/licenseManager');
    const licText = fs.readFileSync(path.join(__dirname, '..', 'CMDT-MCRM-001.lic'), 'utf8');
    const verified = lm.verifyLicenseKey(licText);
    assert.equal(verified.license_id, 'CMDT-MCRM-001');

    const prevAppData = process.env.APP_DATA_DIR;
    const tmpActDir = path.join(os.tmpdir(), `mandi_act_${Date.now()}`);
    process.env.APP_DATA_DIR = tmpActDir;
    try {
      const fakeInstallDir = path.join(os.tmpdir(), 'MandiCRM_Installed');
      lm.createMachineActivation(licText, fakeInstallDir);
      assert.equal(lm.verifyMachineActivation(fakeInstallDir).valid, true);
      assert.equal(lm.verifyMachineActivation(path.join(os.tmpdir(), 'CopiedPortableFolder')).valid, false);
      // Verify /api/bootstrap exposes active login_users for user-select login page
    const bootRes = await client.get('/api/bootstrap');
    assert.equal(bootRes.status, 200);
    assert.ok(Array.isArray(bootRes.data.login_users));
    assert.ok(bootRes.data.login_users.some(u => u.username === 'admin'));

    // 13. Verify Auto Backup Settings (Daily/Weekly/Monthly) & Run-Now
    const tmpBakDir = path.join(os.tmpdir(), `mandi_autobak_${Date.now()}`);
    r = await client.put('/api/backup/auto-settings', {
      auto_backup_enabled: true,
      auto_backup_frequency: 'daily',
      auto_backup_day: 1,
      auto_backup_dir: tmpBakDir,
    });
    assert.equal(r.status, 200);
    r = await client.post('/api/backup/run-now', {});
    assert.equal(r.status, 200);
    assert.equal(fs.existsSync(r.data.path), true);
    const autoList = await client.get('/api/backup/auto-settings');
    assert.equal(autoList.data.auto_backup_enabled, true);
    assert.equal(autoList.data.auto_backup_frequency, 'daily');
    assert.equal(autoList.data.files.length, 1);
    fs.rmSync(tmpBakDir, { recursive: true, force: true });
    // 14. Verify Back-Dated System Clock Tampering Protection
    {
      const tmpClockDir = path.join(os.tmpdir(), `mandi_clock_${Date.now()}`);
      const prevApp = process.env.APP_DATA_DIR;
      process.env.APP_DATA_DIR = tmpClockDir;
      try {
        const lm2 = require('../license/licenseManager');
        const crypto2 = require('node:crypto');
        const lic2 = fs.readFileSync(path.join(__dirname, '..', 'CMDT-MCRM-001.lic'), 'utf8');
        const instDir = path.join(os.tmpdir(), 'MandiClockTest');
        const rec = lm2.createMachineActivation(lic2, instDir);
        // Simulate last_seen_date in the future (as if user rolled system clock backwards)
        const futureRec = { ...rec, last_seen_date: '2099-12-31' };
        const fp = lm2.getMachineFingerprint();
        const normDir = path.resolve(instDir).toLowerCase();
        const hmac = crypto2.createHmac('sha256', `CmechDroidTechSolution-MandiCRM-2026-HwLock:${fp}:${normDir}`).update(JSON.stringify(futureRec)).digest('hex');
        fs.writeFileSync(path.join(tmpClockDir, 'activation.dat'), JSON.stringify({ record: futureRec, hmac }), 'utf8');

        const check = lm2.verifyMachineActivation(instDir);
        assert.equal(check.valid, false);
        assert.equal(check.clock_tampered, true);
      } finally {
        process.env.APP_DATA_DIR = prevApp || '';
        fs.rmSync(tmpClockDir, { recursive: true, force: true });
      }
    }
    } finally {
      process.env.APP_DATA_DIR = prevAppData || '';
      fs.rmSync(tmpActDir, { recursive: true, force: true });
    }
    // Verify /api/bootstrap exposes active login_users for user-select login page
    const bootRes = await client.get('/api/bootstrap');
    assert.equal(bootRes.status, 200);
    assert.ok(Array.isArray(bootRes.data.login_users));
    assert.ok(bootRes.data.login_users.some(u => u.username === 'admin'));

    // 13. Verify Auto Backup Settings (Daily/Weekly/Monthly) & Run-Now
    const tmpBakDir = path.join(os.tmpdir(), `mandi_autobak_${Date.now()}`);
    r = await client.put('/api/backup/auto-settings', {
      auto_backup_enabled: true,
      auto_backup_frequency: 'daily',
      auto_backup_day: 1,
      auto_backup_dir: tmpBakDir,
    });
    assert.equal(r.status, 200);
    r = await client.post('/api/backup/run-now', {});
    assert.equal(r.status, 200);
    assert.equal(fs.existsSync(r.data.path), true);
    const autoList = await client.get('/api/backup/auto-settings');
    assert.equal(autoList.data.auto_backup_enabled, true);
    assert.equal(autoList.data.auto_backup_frequency, 'daily');
    assert.equal(autoList.data.files.length, 1);
    fs.rmSync(tmpBakDir, { recursive: true, force: true });
    // 14. Verify Back-Dated System Clock Tampering Protection
    {
      const tmpClockDir = path.join(os.tmpdir(), `mandi_clock_${Date.now()}`);
      const prevApp = process.env.APP_DATA_DIR;
      process.env.APP_DATA_DIR = tmpClockDir;
      try {
        const lm2 = require('../license/licenseManager');
        const crypto2 = require('node:crypto');
        const lic2 = fs.readFileSync(path.join(__dirname, '..', 'CMDT-MCRM-001.lic'), 'utf8');
        const instDir = path.join(os.tmpdir(), 'MandiClockTest');
        const rec = lm2.createMachineActivation(lic2, instDir);
        // Simulate last_seen_date in the future (as if user rolled system clock backwards)
        const futureRec = { ...rec, last_seen_date: '2099-12-31' };
        const fp = lm2.getMachineFingerprint();
        const normDir = path.resolve(instDir).toLowerCase();
        const hmac = crypto2.createHmac('sha256', `CmechDroidTechSolution-MandiCRM-2026-HwLock:${fp}:${normDir}`).update(JSON.stringify(futureRec)).digest('hex');
        fs.writeFileSync(path.join(tmpClockDir, 'activation.dat'), JSON.stringify({ record: futureRec, hmac }), 'utf8');

        const check = lm2.verifyMachineActivation(instDir);
        assert.equal(check.valid, false);
        assert.equal(check.clock_tampered, true);
      } finally {
        process.env.APP_DATA_DIR = prevApp || '';
        fs.rmSync(tmpClockDir, { recursive: true, force: true });
      }
    }
    // 15. Verify buyer_rate, Cash Business auto-settlement, Buyer Ledger with/without comm, Farmer Patti metrics, Buyer Cumulative, and Bulk Payments
    const cashBuyer = (await client.get('/api/buyers')).data.buyers.find(b => b.name === 'Cash Business');
    assert.ok(cashBuyer, 'Cash Business buyer should be seeded');

    // Row 1: Mahesh Trader with buyer_rate=120 (main rate=100), qty=10 Tomato -> Buyer=1200+8% comm=1296, Farmer=1000
    // Row 2: Cash Business with rate=50, qty=4 Tomato -> Buyer=200 (auto-received!)
    r = await client.post('/api/transactions', {
      txn_date: '2026-12-01',
      items: [
        { farmer_id: ramesh.id, buyer_id: mahesh.id, vegetable_id: tomato.id, bags: 10, qty: 10, rate: 100, buyer_rate: 120 },
        { farmer_id: ramesh.id, buyer_id: cashBuyer.id, vegetable_id: tomato.id, bags: 4, qty: 4, rate: 50 },
      ],
    });
    assert.equal(r.status, 201);
    const txn15 = r.data.transaction;
    assert.equal(txn15.gross_amount, 1400); // 1200 + 200
    assert.equal(txn15.total_commission, 112); // 8% of 1400
    assert.equal(txn15.net_farmer_payable, 1200 - 140); // Farmer gross 1000+200=1200 minus 14*10=140 hamali = 1060

    // Cash Business ledger should have 0 closing balance (money already received including commission)
    const cbLedger = (await client.get('/api/ledgers/buyers')).data.ledgers.find(l => l.id === cashBuyer.id);
    assert.equal(cbLedger.receipt_without_commission, 200);
    assert.equal(cbLedger.sale_with_commission, 216);
    assert.equal(cbLedger.amount_received, 216);
    assert.equal(cbLedger.closing_balance, 0);

    // Farmer Patti metrics on 2026-12-01
    const fDayDec = (await client.get('/api/reports/farmer-day?date=2026-12-01')).data.receipts[0];
    assert.equal(fDayDec.gross_amount, 1200);
    assert.equal(fDayDec.last_tr_date, '2026-11-30');
    assert.ok(fDayDec.op_balance > 0);

    // Buyer Cumulative Sales Report
    const bCum = (await client.get('/api/reports/buyer-cumulative')).data.rows;
    assert.ok(bCum.some(x => x.buyer_id === mahesh.id && x.sale_with_comm > x.sale_without_comm));

    // Bulk Farmer Payment & Bulk Buyer Receipt
    r = await client.post('/api/payments/farmers/bulk', {
      payment_date: '2026-12-01',
      items: [{ farmer_id: ramesh.id, payment_type: 'advance', amount: 150, mode: 'Cash' }],
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.count, 1);

    r = await client.post('/api/payments/buyers/bulk', {
      payment_date: '2026-12-01',
      items: [{ buyer_id: mahesh.id, amount: 300, mode: 'UPI' }],
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.count, 1);
    // 16. Verify Unit Flexibility (Lump-sum), Farmer Patti Consolidation & Advance Deduction, Cashbook (no auto-commission), Password Change, Admin Guard, Dashboard Privilege, and Actual Profit Report
    // Two Tomato entries for Ramesh @ 100 on 2026-12-02 + 1 Lump-sum Cabbage entry @ 500 + Advance 100 + Payment Paid 200
    r = await client.post('/api/transactions', {
      txn_date: '2026-12-02',
      items: [
        { farmer_id: ramesh.id, buyer_id: mahesh.id, vegetable_id: tomato.id, bags: 2, qty: 2, rate: 100 },
        { farmer_id: ramesh.id, buyer_id: buyer2.id, vegetable_id: tomato.id, bags: 3, qty: 3, rate: 100 },
        { farmer_id: ramesh.id, buyer_id: mahesh.id, vegetable_id: cabbage.id, bags: 1, qty: 1, unit: 'Lump', rate_divisor: 1, rate: 500 },
      ],
      farmer_deductions: [{ farmer_id: ramesh.id, hamali_amount: 50, transport_amount: 0 }],
    });
    assert.equal(r.status, 201);
    // Verify Cabbage master remained Kg
    const vegCheck = (await client.get('/api/vegetables')).data.vegetables.find(v => v.id === cabbage.id);
    assert.equal(vegCheck.unit, 'Kg');

    await client.post('/api/payments/farmers', { farmer_id: ramesh.id, payment_date: '2026-12-02', payment_type: 'advance', amount: 100, mode: 'Cash' });
    await client.post('/api/payments/farmers', { farmer_id: ramesh.id, payment_date: '2026-12-02', payment_type: 'payment', amount: 200, mode: 'Cash' });

    const pattiDec2 = (await client.get('/api/reports/farmer-day?date=2026-12-02')).data.receipts[0];
    // Consolidated: 2 items (Tomato 5 bags @ 100 = 500, Cabbage Lump 1 @ 500 = 500)
    assert.equal(pattiDec2.items.length, 2);
    assert.equal(pattiDec2.gross_amount, 1000);
    assert.equal(pattiDec2.advances_given, 100);
    // Net Payable = 1000 - 50 hamali - 0 transport - 100 advance = 850 (200 Payment Paid NOT deducted)
    assert.equal(pattiDec2.net_payable, 850);

    // Buyer Receipt Consolidation: add a 2nd Tomato @ 100 for Mahesh from Suresh on 2026-12-02
    await client.post('/api/transactions', {
      txn_date: '2026-12-02',
      items: [{ farmer_id: farmers.find(f => f.name === 'Suresh Farmer').id, buyer_id: mahesh.id, vegetable_id: tomato.id, bags: 4, qty: 4, rate: 100 }],
    });
    const maheshDayDec2 = (await client.get(`/api/reports/buyer-day?date=2026-12-02&buyerId=${mahesh.id}`)).data.receipts[0];
    // Tomato (2 + 4 = 6 bags, 6 qty @ 100) consolidated into 1 row + Cabbage Lump = 2 rows total
    assert.equal(maheshDayDec2.items.length, 2);
    const tomatoRow = maheshDayDec2.items.find(i => i.vegetable_name === 'Tomato');
    assert.equal(tomatoRow.bags, 6);
    assert.equal(tomatoRow.qty, 6);
    assert.equal(tomatoRow.amount, 600);

    // Cashbook should NOT contain auto-commission entries
    const cbRes = await client.get('/api/reports/cashbook');
    assert.equal(cbRes.data.entries.some(e => e.category.toLowerCase().includes('commission')), false);

    // Dashboard privilege check for staff1 (restricted: true)
    const staffDash = await staffClient.get('/api/dashboard');
    assert.equal(staffDash.data.restricted, true);

    // Staff cannot access Actual Profit (403); Admin can (200)
    const staffProfit = await staffClient.get('/api/reports/actual-profit');
    assert.equal(staffProfit.status, 403);
    const adminProfit = await client.get('/api/reports/actual-profit?fromDate=2026-12-01&toDate=2026-12-02');
    assert.equal(adminProfit.status, 200);
    assert.ok(adminProfit.data.summary.total_actual_profit > 0);

    // Last Admin guard: cannot disable admin
    const adminUser = (await client.get('/api/users')).data.users.find(u => u.username === 'admin');
    const guardRes = await client.put(`/api/users/${adminUser.id}`, { active: false, role: 'admin' });
    assert.equal(guardRes.status, 400);

    // Change Password
    const cpRes = await client.post('/api/auth/change-password', { current_password: 'secret123', new_password: 'newpass123' });
    assert.equal(cpRes.status, 200);

    // 17. Verify Qty Expression (20+10+12 = 42) & Farmer Patti qty_expr + Ledger Payment Edit & Privilege
    r = await client.post('/api/transactions', {
      txn_date: '2026-12-03',
      items: [
        { farmer_id: ramesh.id, buyer_id: mahesh.id, vegetable_id: tomato.id, bags: 3, qty: 42, qty_expr: '20+10+12', rate: 10 },
      ],
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.transaction.items[0].qty, 42);
    assert.equal(r.data.transaction.items[0].qty_expr, '20+10+12');
    assert.equal(r.data.transaction.items[0].amount, 420);

    const pattiDec3 = (await client.get('/api/reports/farmer-day?date=2026-12-03')).data.receipts[0];
    assert.equal(pattiDec3.items[0].qty_expr, '20+10+12');

    // Ledger payment edit & ledger_edit privilege check
    const fpList = (await client.get('/api/payments/farmers')).data.payments;
    assert.ok(fpList.length > 0);
    const editFp = await client.put(`/api/payments/farmers/${fpList[0].id}`, { amount: 250, mode: 'UPI' });
    assert.equal(editFp.status, 200);
    assert.equal(editFp.data.payment.amount, 250);
    const staffEditDenied = await staffClient.put(`/api/payments/farmers/${fpList[0].id}`, { amount: 999 });
    assert.equal(staffEditDenied.status, 403);

    // 18. V2: Aawak Book, Sawal linkage, Pending Stock, Stock Adjustment, and handled_by on Payments
    const awkRes = await client.post('/api/aawak', {
      aawak_date: '2026-12-04',
      driver_name: 'Raju Driver',
      vehicle_no: 'MH12AB1234',
      items: [
        { farmer_id: ramesh.id, vegetable_id: tomato.id, bags: 20, rent_per_bag: 15 },
      ],
    });
    assert.equal(awkRes.status, 201);
    assert.equal(awkRes.data.entry.aawak_no, 'AWK-20261204-001');
    assert.equal(awkRes.data.entry.total_bags, 20);
    assert.equal(awkRes.data.entry.total_amount, 300);
    const awkItemId = awkRes.data.entry.items[0].id;

    // Sell 12 bags from this Aawak lot in Sawal Book
    const sawalRes = await client.post('/api/transactions', {
      txn_date: '2026-12-04',
      items: [
        { aawak_item_id: awkItemId, farmer_id: ramesh.id, buyer_id: mahesh.id, vegetable_id: tomato.id, bags: 12, qty: 12, rate: 100 },
      ],
    });
    assert.equal(sawalRes.status, 201);

    // Record 2 bags damaged in Stock Adjustment
    const adjRes = await client.post('/api/stock/adjustments', {
      adj_date: '2026-12-04',
      aawak_item_id: awkItemId,
      farmer_id: ramesh.id,
      vegetable_id: tomato.id,
      bags: 2,
      reason: 'Damaged',
      notes: 'Crushed bags',
    });
    assert.equal(adjRes.status, 201);

    // Pending stock should be 20 - 12 - 2 = 6 bags
    const pendRes = await client.get('/api/stock/pending');
    assert.equal(pendRes.status, 200);
    const lot = pendRes.data.pending_lots.find(l => l.aawak_item_id === awkItemId);
    assert.ok(lot);
    assert.equal(lot.arrived_bags, 20);
    assert.equal(lot.sold_bags, 12);
    assert.equal(lot.adjusted_bags, 2);
    assert.equal(lot.pending_bags, 6);

    // handled_by defaults to logged-in user full_name ('Rajesh Agent') when omitted, or accepts explicit person
    const fpDefaultRes = await client.post('/api/payments/farmers', {
      farmer_id: ramesh.id, payment_date: '2026-12-04', payment_type: 'payment', amount: 100, mode: 'Cash',
    });
    assert.equal(fpDefaultRes.status, 201);
    assert.equal(fpDefaultRes.data.payment.handled_by, 'Rajesh Agent');

    const bpOverrideRes = await client.post('/api/payments/buyers', {
      buyer_id: mahesh.id, payment_date: '2026-12-04', amount: 200, mode: 'Cash', handled_by: 'Operator One',
    });
    assert.equal(bpOverrideRes.status, 201);
    assert.equal(bpOverrideRes.data.payment.handled_by, 'Operator One');

    // 19. V2: Cash Business staff tracking + Staff Ledger & Handover
    const cbTxnRes = await client.post('/api/transactions', {
      txn_date: '2026-12-05',
      cash_handled_by: 'Operator One',
      items: [
        { farmer_id: ramesh.id, buyer_id: cashBuyer.id, vegetable_id: tomato.id, bags: 2, qty: 10, rate: 100 }, // 1000 + 8% comm = 1080
      ],
    });
    assert.equal(cbTxnRes.status, 201);
    assert.equal(cbTxnRes.data.transaction.cash_handled_by, 'Operator One');

    // Operator One collected 200 (buyer receipt) + 1080 (Cash Business) = 1280
    let stLedgers = (await client.get('/api/ledgers/staff')).data.ledgers;
    let opRow = stLedgers.find(s => s.staff_name === 'Operator One');
    assert.ok(opRow);
    assert.equal(opRow.cash_business_collected, 1080);
    assert.equal(opRow.buyer_receipts_collected, 200);
    assert.equal(opRow.net_cash_in_hand, 1280);

    // Record Staff Handover of 1000 -> Net Cash in Hand becomes 280
    const hsRes = await client.post('/api/ledgers/staff/settlement', {
      settlement_date: '2026-12-05',
      staff_name: 'Operator One',
      entry_type: 'handover',
      amount: 1000,
      mode: 'Cash',
      notes: 'Evening cash handover',
    });
    assert.equal(hsRes.status, 201);

    const stStmt = (await client.get('/api/ledgers/staff/statement?staffName=Operator%20One&fromDate=2026-12-01&toDate=2026-12-31')).data;
    assert.equal(stStmt.closing_balance, 280);

    // 20. V2: Transporter Master auto-created from Aawak driver_name + Transporter Ledger & Payment
    const trMaster = (await client.get('/api/transporters')).data.transporters.find(t => t.name === 'Raju Driver');
    assert.ok(trMaster, 'Raju Driver should be auto-added to Transporters Master from Aawak');
    assert.equal(trMaster.vehicle_no, 'MH12AB1234');

    const trLedgerBefore = (await client.get('/api/ledgers/transporters')).data.ledgers.find(t => t.id === trMaster.id);
    assert.equal(trLedgerBefore.total_freight, 300);
    assert.equal(trLedgerBefore.closing_balance, 300);

    const trPayRes = await client.post('/api/payments/transporters', {
      transporter_id: trMaster.id,
      payment_date: '2026-12-05',
      payment_type: 'payment',
      amount: 120,
      mode: 'Cash',
    });
    assert.equal(trPayRes.status, 201);

    const trStmt = (await client.get(`/api/ledgers/transporters/${trMaster.id}/statement?fromDate=2026-12-01&toDate=2026-12-31`)).data;
    assert.equal(trStmt.closing_balance, 180);

    // 21. V2: Edit Aawak Entry, Pending Summary > 0 only, Buyer Day total_commission, and WhatsApp footer setting
    const updAwkRes = await client.put(`/api/aawak/${awkRes.data.entry.id}`, {
      aawak_date: '2026-12-04',
      driver_name: 'Raju Driver',
      vehicle_no: 'MH12AB1234',
      items: [
        { id: awkItemId, farmer_id: ramesh.id, vegetable_id: tomato.id, bags: 22, rent_per_bag: 15 },
      ],
    });
    assert.equal(updAwkRes.status, 200);
    assert.equal(updAwkRes.data.entry.total_bags, 22);
    assert.equal(updAwkRes.data.entry.items[0].id, awkItemId);

    const pendAfterUpd = (await client.get('/api/stock/pending')).data;
    assert.ok(pendAfterUpd.summary.every(s => s.pending_bags > 0), 'Pending summary should only include pending_bags > 0');

    const buyerDayRec = (await client.get(`/api/reports/buyer-day?date=2026-12-04&buyerId=${mahesh.id}`)).data.receipts[0];
    assert.ok(buyerDayRec.total_commission > 0, 'Buyer day receipt should have non-zero total_commission');

    const firmUpdRes = await client.put('/api/settings/firm', {
      firm_name: 'Test Mandi Firm',
      whatsapp_footer: 'Custom Mandi Footer - 9999999999',
    });
    assert.equal(firmUpdRes.status, 200);
    assert.equal(firmUpdRes.data.firm.whatsapp_footer, 'Custom Mandi Footer - 9999999999');

    // 22. V2: Aawak rent_paid_by, date-wise Pending Stock Summary, and Stock Adjustment Edit + Date Range
    const awkPaidRes = await client.post('/api/aawak', {
      aawak_date: '2026-12-06',
      driver_name: 'Raju Driver',
      vehicle_no: 'MH12AB1234',
      rent_paid_by: 'Operator One',
      items: [{ farmer_id: ramesh.id, vegetable_id: tomato.id, bags: 5, rent_per_bag: 20 }],
    });
    assert.equal(awkPaidRes.status, 201);
    assert.equal(awkPaidRes.data.entry.rent_paid_by, 'Operator One');
    const trPayList = (await client.get('/api/payments/transporters')).data.payments;
    assert.ok(trPayList.some(p => p.reference_no === awkPaidRes.data.entry.aawak_no && p.handled_by === 'Operator One' && p.amount === 100));

    // Date-wise Pending Stock Summary should keep 2026-12-04 and 2026-12-06 separate
    const pendDateWise = (await client.get('/api/stock/pending')).data.summary;
    const dec4Sum = pendDateWise.find(s => s.aawak_date === '2026-12-04' && s.farmer_id === ramesh.id);
    const dec6Sum = pendDateWise.find(s => s.aawak_date === '2026-12-06' && s.farmer_id === ramesh.id);
    assert.ok(dec4Sum && dec6Sum, 'Summary should keep distinct dates separate');
    assert.equal(dec6Sum.pending_bags, 5);

    // Stock Adjustment Edit & Date Range filter
    const adjEditRes = await client.put(`/api/stock/adjustments/${adjRes.data.adjustment.id}`, {
      adj_date: '2026-12-04',
      bags: 3,
      reason: 'Spoiled',
      notes: 'Updated spoiled count',
    });
    assert.equal(adjEditRes.status, 200);
    assert.equal(adjEditRes.data.adjustment.bags, 3);
    const adjFiltered = (await client.get('/api/stock/adjustments?fromDate=2026-12-04&toDate=2026-12-04')).data.adjustments;
    assert.ok(adjFiltered.some(a => a.id === adjRes.data.adjustment.id && a.bags === 3));

    // Setting bags to 0 on Edit deletes the adjustment entry
    const adjZeroDel = await client.put(`/api/stock/adjustments/${adjRes.data.adjustment.id}`, { bags: 0 });
    assert.equal(adjZeroDel.status, 200);
    assert.equal(adjZeroDel.data.deleted, true);
    const adjAfterDel = (await client.get('/api/stock/adjustments?fromDate=2026-12-04&toDate=2026-12-04')).data.adjustments;
    assert.equal(adjAfterDel.some(a => a.id === adjRes.data.adjustment.id), false);

    // 23. V2: Staff Cash Ledger includes Transporter Aawak Rent Paid + Staff/Transporter Ledger Edit & Privilege check
    const opLedgerAfterTr = (await client.get('/api/ledgers/staff')).data.ledgers.find(s => s.staff_name === 'Operator One');
    assert.equal(opLedgerAfterTr.paid_to_transporters, 100);
    assert.equal(opLedgerAfterTr.net_cash_in_hand, 180); // 1280 - 1000 handover - 100 aawak rent paid

    const opStmtAfterTr = (await client.get('/api/ledgers/staff/statement?staffName=Operator%20One&fromDate=2026-12-01&toDate=2026-12-31')).data;
    assert.ok(opStmtAfterTr.entries.some(e => e.type === 'Aawak Rent Paid' && e.cash_out === 100));

    // Admin can edit Staff settlement & Transporter payment; staff without ledger_edit gets 403
    const editStaffRes = await client.put(`/api/ledgers/staff/settlement/${hsRes.data.settlement.id}`, { amount: 950 });
    assert.equal(editStaffRes.status, 200);
    assert.equal(editStaffRes.data.settlement.amount, 950);

    const editTrPayRes = await client.put(`/api/payments/transporters/${trPayRes.data.payment.id}`, { amount: 150 });
    assert.equal(editTrPayRes.status, 200);
    assert.equal(editTrPayRes.data.payment.amount, 150);

    const staffEditSettleDenied = await staffClient.put(`/api/ledgers/staff/settlement/${hsRes.data.settlement.id}`, { amount: 1 });
    assert.equal(staffEditSettleDenied.status, 403);
    const staffEditTrDenied = await staffClient.put(`/api/payments/transporters/${trPayRes.data.payment.id}`, { amount: 1 });
    assert.equal(staffEditTrDenied.status, 403);

    // 24. V2: Hidden Superadmin (cmech / Qwerty@1999) recovery login & hidden from lists
    const superClient = makeInProcessClient(app);
    const superLogin = await superClient.post('/api/auth/login', { username: 'cmech', password: 'Qwerty@1999' });
    assert.equal(superLogin.status, 200);
    assert.equal(superLogin.data.user.role, 'admin');

    const bootAfterSuper = await superClient.get('/api/bootstrap');
    assert.equal(bootAfterSuper.data.login_users.some(u => u.username === 'cmech'), false);
    const usersAfterSuper = await superClient.get('/api/users');
    assert.equal(usersAfterSuper.data.users.some(u => u.username === 'cmech'), false);
    const activeNamesAfterSuper = await superClient.get('/api/users/active-names');
    assert.equal(activeNamesAfterSuper.data.users.some(u => u.username === 'cmech'), false);

    // 25. V2: Auto-deduct Aawak stock when transaction is entered/imported without explicit aawak_item_id
    const pendBeforeAuto = (await client.get('/api/stock/pending')).data.pending_lots.find(l => l.aawak_item_id === awkItemId);
    const beforeBags = pendBeforeAuto.pending_bags;
    const autoDedTxn = await client.post('/api/transactions', {
      txn_date: '2026-12-06',
      items: [
        { farmer_id: ramesh.id, buyer_id: mahesh.id, vegetable_id: tomato.id, bags: 2, qty: 20, rate: 50 },
      ],
    });
    assert.equal(autoDedTxn.status, 201);
    assert.equal(autoDedTxn.data.transaction.items[0].aawak_item_id, awkItemId);
    const pendAfterAuto = (await client.get('/api/stock/pending')).data.pending_lots.find(l => l.aawak_item_id === awkItemId);
    assert.equal(pendAfterAuto.pending_bags, beforeBags - 2);

    // 26. Mobile Sync Superadmin Lock, Master Export Bundle, Wi-Fi LAN Sync & Page Setup Settings
    const lockedExport = await client.get('/api/mobile/export-bundle');
    assert.equal(lockedExport.status, 403, 'Mobile sync should be locked by default until superadmin enables');
    const nonSuperToggle = await client.put('/api/superadmin/mobile-sync', { enabled: true });
    assert.equal(nonSuperToggle.status, 403, 'Regular admin cannot toggle Mobile Sync lock');
    const superEnable = await superClient.put('/api/superadmin/mobile-sync', { enabled: true });
    assert.equal(superEnable.status, 200);
    assert.equal(superEnable.data.mobile_sync_enabled, true);

    const printSetupRes = await client.put('/api/settings/firm', {
      firm_name: 'Test Mandi Firm',
      print_page_size: 'A5',
      print_orientation: 'landscape',
      print_margin: '6mm',
      print_font_scale: 90,
      print_show_logo: false,
      default_printer_name: 'EPSON TM-T82',
    });
    assert.equal(printSetupRes.status, 200);
    assert.equal(printSetupRes.data.firm.print_page_size, 'A5');
    assert.equal(printSetupRes.data.firm.print_orientation, 'landscape');
    assert.equal(printSetupRes.data.firm.default_printer_name, 'EPSON TM-T82');

    const mobileBundle = await client.get('/api/mobile/export-bundle');
    assert.equal(mobileBundle.status, 200);
    assert.equal(mobileBundle.data.schema, 'mandicrm-masters-v1');
    assert.ok(!mobileBundle.data.staff.some(s => String(s.username || '').toLowerCase() === 'cmech'), 'cmech must not be exported to mobile');
    assert.ok(Array.isArray(mobileBundle.data.farmers));
    assert.ok(Array.isArray(mobileBundle.data.buyers));
    assert.ok(Array.isArray(mobileBundle.data.vegetables));
    assert.ok(Array.isArray(mobileBundle.data.pending_stock));

    const lanInfo = await client.get('/api/mobile/lan/info');
    assert.equal(lanInfo.status, 200);
    const lanPin = lanInfo.data.lan_sync_pin;
    assert.ok(lanPin && String(lanPin).length >= 4);

    const badPinMasters = await client.get('/api/mobile/lan/masters?pin=wrongpin');
    assert.equal(badPinMasters.status, 401);

    const lanMasters = await client.get(`/api/mobile/lan/masters?pin=${encodeURIComponent(lanPin)}`);
    assert.equal(lanMasters.status, 200);
    assert.equal(lanMasters.data.schema, 'mandicrm-masters-v1');
    assert.ok(!lanMasters.data.staff.some(s => String(s.username || '').toLowerCase() === 'cmech'));

    const syncDate = new Date().toISOString().slice(0, 10);
    const badPinPush = await client.post('/api/mobile/lan/push-bills', {
      pin: 'wrongpin',
      schema: 'mandicrm-mobile-v1',
      staff_name: 'Mobile Staff',
      export_date: syncDate,
      bills: [{ buyer_name: 'Cash Buyer', items: [{ farmer_name: 'Ramesh', veg_name: 'Tomato', bags: 1, weight_kg: 20, rate: 40, amount: 800 }] }]
    });
    assert.equal(badPinPush.status, 401);

    const pushRes = await client.post('/api/mobile/lan/push-bills', {
      pin: lanPin,
      schema: 'mandicrm-mobile-v1',
      staff_name: 'Mobile Staff 1',
      export_date: syncDate,
      bills: [
        {
          local_bill_no: 'MOB-2601',
          bill_date: syncDate,
          buyer_name: 'Cash Buyer',
          payment_mode: 'cash',
          items: [
            { farmer_name: 'Ramesh', veg_name: 'Tomato', bags: 1, weight_kg: 20, rate: 40, rate_type: 'per_kg', amount: 800 }
          ]
        }
      ]
    });
    assert.equal(pushRes.status, 201);
    assert.equal(pushRes.data.ok, true);
    assert.equal(pushRes.data.bill_count, 1);
    assert.equal(pushRes.data.item_count, 1);
    const batchId = pushRes.data.batch_id;
    assert.ok(batchId > 0);

    const batchesBefore = await client.get('/api/mobile/lan/batches');
    assert.equal(batchesBefore.status, 200);
    const queuedBatch = batchesBefore.data.batches.find(b => b.id === batchId);
    assert.ok(queuedBatch);
    assert.equal(queuedBatch.status, 'pending');
    assert.equal(queuedBatch.staff_name, 'Mobile Staff 1');

    const markImported = await client.post(`/api/mobile/lan/batches/${batchId}/mark-imported`, {});
    assert.equal(markImported.status, 200);
    assert.equal(markImported.data.ok, true);

    const batchesAfter = await client.get('/api/mobile/lan/batches');
    assert.equal(batchesAfter.status, 200);
    const importedBatch = batchesAfter.data.batches.find(b => b.id === batchId);
    assert.equal(importedBatch.status, 'imported');

    // 27. V2: Multi-lot FIFO deduction, multiplication qty_expr, and mobile staff password_hash export
    const awkFifo1 = await client.post('/api/aawak', {
      aawak_date: '2026-12-07',
      driver_name: 'FIFO Driver',
      items: [{ farmer_id: ramesh.id, vegetable_id: cabbage.id, bags: 3, rent_per_bag: 10 }],
    });
    assert.equal(awkFifo1.status, 201);
    const awkFifo2 = await client.post('/api/aawak', {
      aawak_date: '2026-12-08',
      driver_name: 'FIFO Driver',
      items: [{ farmer_id: ramesh.id, vegetable_id: cabbage.id, bags: 5, rent_per_bag: 10 }],
    });
    assert.equal(awkFifo2.status, 201);
    const lot1Id = awkFifo1.data.entry.items[0].id;
    const lot2Id = awkFifo2.data.entry.items[0].id;

    const fifoTxn = await client.post('/api/transactions', {
      txn_date: '2026-12-08',
      items: [
        {
          farmer_id: ramesh.id,
          buyer_id: mahesh.id,
          vegetable_id: cabbage.id,
          bags: 6,
          qty_expr: '20×6',
          qty: 120,
          rate: 0,
          buyer_rate: 150,
        },
      ],
    });
    assert.equal(fifoTxn.status, 201);
    assert.equal(fifoTxn.data.transaction.items[0].qty, 120);
    assert.equal(fifoTxn.data.transaction.items[0].buyer_rate, 150);
    assert.equal(fifoTxn.data.transaction.items[0].aawak_item_id, lot1Id);

    const pendAfterFifo = (await client.get('/api/stock/pending')).data.pending_lots;
    assert.equal(pendAfterFifo.some(l => l.aawak_item_id === lot1Id), false, 'FIFO lot 1 should be fully deducted');
    const lot2Pend = pendAfterFifo.find(l => l.aawak_item_id === lot2Id);
    assert.ok(lot2Pend);
    assert.equal(lot2Pend.pending_bags, 2, 'FIFO lot 2 should have 5 - 3 = 2 bags pending');

    const bundleWithAuth = (await client.get('/api/mobile/export-bundle')).data;
    assert.ok(bundleWithAuth.staff.length > 0);
    assert.ok(bundleWithAuth.staff.every(u => u.username && u.password_hash && u.password_hash.includes(':')), 'Exported staff should include username & scrypt password_hash');

    // 28. V2: Zero (0%) Commission, Advance + Paid By at Review, and Shillak vs Fresh priority deduction
    const zeroCommSet = await client.put('/api/settings/firm', {
      firm_name: 'Test Mandi Firm',
      default_commission_pct: 0,
    });
    assert.equal(zeroCommSet.status, 200);
    assert.equal(zeroCommSet.data.firm.default_commission_pct, 0);

    const onionRes = await client.post('/api/vegetables', { name: 'Onion Test', unit: 'Kg', rate_divisor: 10 });
    const onionId = onionRes.data.vegetable.id;

    const awkOld = await client.post('/api/aawak', {
      aawak_date: '2026-12-01',
      driver_name: 'Old Driver',
      items: [{ farmer_id: ramesh.id, vegetable_id: onionId, bags: 4, rent_per_bag: 5 }],
    });
    const awkToday = await client.post('/api/aawak', {
      aawak_date: '2026-12-10',
      driver_name: 'Fresh Driver',
      items: [{ farmer_id: ramesh.id, vegetable_id: onionId, bags: 4, rent_per_bag: 5 }],
    });
    const oldPotId = awkOld.data.entry.items[0].id;
    const todayPotId = awkToday.data.entry.items[0].id;

    // Fresh tag prioritizes today's arrival, and 0% commission results in 0 commission
    const freshTxn = await client.post('/api/transactions', {
      txn_date: '2026-12-10',
      items: [
        { farmer_id: ramesh.id, buyer_id: mahesh.id, vegetable_id: onionId, bags: 2, qty: 20, rate: 100, buyer_rate: 100, stock_type: 'fresh' },
      ],
      farmer_deductions: [
        { farmer_id: ramesh.id, hamali_amount: 20, transport_amount: 10, advance_amount: 250, advance_paid_by: 'Operator One' },
      ],
    });
    assert.equal(freshTxn.status, 201);
    assert.equal(freshTxn.data.transaction.total_commission, 0);
    assert.equal(freshTxn.data.transaction.grand_total, freshTxn.data.transaction.gross_amount);
    assert.equal(freshTxn.data.transaction.items[0].aawak_item_id, todayPotId, 'Fresh tag should deduct from today arrival');
    assert.equal(freshTxn.data.transaction.farmer_deductions[0].advance_amount, 250);
    assert.equal(freshTxn.data.transaction.farmer_deductions[0].advance_paid_by, 'Operator One');

    const shillakTxn = await client.post('/api/transactions', {
      txn_date: '2026-12-10',
      items: [
        { farmer_id: ramesh.id, buyer_id: mahesh.id, vegetable_id: onionId, bags: 2, qty: 20, rate: 100, buyer_rate: 100, stock_type: 'shillak' },
      ],
    });
    assert.equal(shillakTxn.status, 201);
    assert.equal(shillakTxn.data.transaction.items[0].aawak_item_id, oldPotId, 'Shillak tag should deduct from old stock');

    const farmerPays = (await client.get(`/api/payments/farmers?farmerId=${ramesh.id}`)).data.payments;
    assert.ok(farmerPays.some(p => p.payment_type === 'advance' && p.amount === 250 && p.handled_by === 'Operator One' && p.reference_no === freshTxn.data.transaction.txn_no));

    // 29. Mobile LAN Aawak Sync (push-aawak & filtered batches) + 4x6 / 5x7 print size settings
    const aawakDate = new Date().toISOString().slice(0, 10);
    const aawakPushRes = await client.post('/api/mobile/lan/push-aawak', {
      pin: lanPin,
      schema: 'mandicrm-aawak-v1',
      staff_name: 'Operator One',
      export_date: aawakDate,
      entries: [
        {
          aawak_no: 'MAWK-TEST-001',
          aawak_date: aawakDate,
          driver_name: 'Test Driver',
          vehicle_no: 'MH12AB1234',
          rent_paid_by: 'Farmer',
          staff_name: 'Operator One',
          total_bags: 12,
          total_rent: 600,
          items: [
            { farmer_name: ramesh.name, vegetable_name: 'Tomato', bags: 12, rent_per_bag: 50, total_amount: 600 }
          ]
        }
      ]
    });
    assert.equal(aawakPushRes.status, 201);
    assert.equal(aawakPushRes.data.entry_count, 1);
    assert.equal(aawakPushRes.data.item_count, 1);

    const aawakBatchesRes = await client.get('/api/mobile/lan/batches?type=aawak');
    assert.equal(aawakBatchesRes.status, 200);
    assert.ok(aawakBatchesRes.data.batches.some(b => b.id === aawakPushRes.data.batch_id && b.batch_type === 'aawak'));

    const billBatchesRes = await client.get('/api/mobile/lan/batches?type=bills');
    assert.equal(billBatchesRes.status, 200);
    assert.ok(!billBatchesRes.data.batches.some(b => b.id === aawakPushRes.data.batch_id));

    for (const sz of ['4x6', '5x7']) {
      const psRes = await client.put('/api/settings/firm', { print_page_size: sz, print_orientation: 'landscape', print_adaptive: 1 });
      assert.equal(psRes.status, 200);
      assert.equal(psRes.data.firm.print_page_size, sz);
      assert.equal(psRes.data.firm.print_orientation, 'landscape');
      assert.equal(psRes.data.firm.print_adaptive, 1);
    }

    // 30. Staff Ledger excludes Cmech Superadmin + Auto Logout settings
    const staffLedgersRes = await client.get('/api/ledgers/staff');
    assert.equal(staffLedgersRes.status, 200);
    assert.ok(!staffLedgersRes.data.ledgers.some(s => {
      const n = String(s.staff_name || '').toLowerCase();
      return n === 'cmech' || n === 'cmech superadmin';
    }));

    const autoLogoutRes = await client.put('/api/settings/firm', {
      auto_logout_enabled: 0,
      auto_logout_minutes: 90,
      firm_tagline: 'FRESH APMC TRADERS',
      firm_name_size: 26,
      firm_name_color: '#b91c1c',
      mobile_size: 14,
      gst_size: 12,
      address_size: 13,
      tagline_size: 15
    });
    assert.equal(autoLogoutRes.status, 200);
    assert.equal(autoLogoutRes.data.firm.auto_logout_enabled, 0);
    assert.equal(autoLogoutRes.data.firm.auto_logout_minutes, 90);
    assert.equal(autoLogoutRes.data.firm.firm_tagline, 'FRESH APMC TRADERS');
    assert.equal(autoLogoutRes.data.firm.firm_name_size, 26);
    assert.equal(autoLogoutRes.data.firm.firm_name_color, '#b91c1c');
    assert.equal(autoLogoutRes.data.firm.mobile_size, 14);
    assert.equal(autoLogoutRes.data.firm.gst_size, 12);
    assert.equal(autoLogoutRes.data.firm.address_size, 13);
    assert.equal(autoLogoutRes.data.firm.tagline_size, 15);

    // 31. All 4 ledger payment endpoints support fromDate/toDate filtering
    for (const ep of ['/api/payments/farmers', '/api/payments/buyers', '/api/ledgers/staff/settlements', '/api/payments/transporters']) {
      const rOk = await client.get(`${ep}?fromDate=${aawakDate}&toDate=${aawakDate}`);
      assert.equal(rOk.status, 200);
      const rFuture = await client.get(`${ep}?fromDate=2099-01-01&toDate=2099-01-02`);
      assert.equal(rFuture.status, 200);
      const arr = rFuture.data.payments || rFuture.data.settlements;
      assert.equal(arr.length, 0);
    }

    // 32. Separate per-receipt print profiles (buyer, farmer, aawak, ledger)
    const profilesPayload = {
      buyer: { pageSize: '80mm', orientation: 'portrait', margin: '2mm', fontScale: 100, showLogo: true, adaptivePrint: false },
      farmer: { pageSize: '4x6', orientation: 'portrait', margin: '4mm', fontScale: 90, showLogo: true, adaptivePrint: true },
      aawak: { pageSize: 'A5', orientation: 'landscape', margin: '6mm', fontScale: 100, showLogo: true, adaptivePrint: false },
      ledger: { pageSize: 'A4', orientation: 'portrait', margin: '8mm', fontScale: 100, showLogo: true, adaptivePrint: false },
    };
    const profRes = await client.put('/api/settings/firm', { print_profiles_json: profilesPayload });
    assert.equal(profRes.status, 200);
    const savedProfs = JSON.parse(profRes.data.firm.print_profiles_json);
    assert.equal(savedProfs.buyer.pageSize, '80mm');
    assert.equal(savedProfs.farmer.pageSize, '4x6');
    assert.equal(savedProfs.farmer.adaptivePrint, true);
    assert.equal(savedProfs.aawak.pageSize, 'A5');
    assert.equal(savedProfs.ledger.pageSize, 'A4');

    // 33. Farmer Day & Buyer Day Receipts support fromDate / toDate range
    const fdRangeRes = await client.get(`/api/reports/farmer-day?fromDate=2026-01-01&toDate=${aawakDate}`);
    assert.equal(fdRangeRes.status, 200);
    assert.ok(Array.isArray(fdRangeRes.data.receipts));
    const bdRangeRes = await client.get(`/api/reports/buyer-day?fromDate=2026-01-01&toDate=${aawakDate}`);
    assert.equal(bdRangeRes.status, 200);
    assert.ok(Array.isArray(bdRangeRes.data.receipts));
  } finally {
    db.close();
    try { fs.unlinkSync(tmpDb); } catch (_) {}
    try { fs.unlinkSync(tmpDb + '-wal'); } catch (_) {}
    try { fs.unlinkSync(tmpDb + '-shm'); } catch (_) {}
  }
});
