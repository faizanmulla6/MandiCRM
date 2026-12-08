package com.cmech.mandicrm.mobile.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.cmech.mandicrm.mobile.util.QtyExprEvaluator
import com.cmech.mandicrm.mobile.util.ScryptPasswordVerifier
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MandiDatabase(context: Context) : SQLiteOpenHelper(context, "mandicrm_mobile.db", null, 11) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""
            CREATE TABLE staff_members (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE
            )
        """)
        db.execSQL("""
            CREATE TABLE staff_users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'staff',
                password_hash TEXT NOT NULL DEFAULT '',
                active INTEGER NOT NULL DEFAULT 1
            )
        """)
        db.execSQL("""
            CREATE TABLE buyers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE
            )
        """)
        db.execSQL("""
            CREATE TABLE farmers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE
            )
        """)
        db.execSQL("""
            CREATE TABLE vegetables (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                unit TEXT NOT NULL DEFAULT 'Kg',
                rate_divisor INTEGER NOT NULL DEFAULT 10,
                local_name TEXT NOT NULL DEFAULT '',
                image_icon TEXT NOT NULL DEFAULT ''
            )
        """)
        db.execSQL("""
            CREATE TABLE bills (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                bill_no TEXT NOT NULL UNIQUE,
                bill_date TEXT NOT NULL,
                created_at TEXT NOT NULL,
                buyer_name TEXT NOT NULL,
                payment_mode TEXT NOT NULL,
                staff_name TEXT NOT NULL,
                total_bags INTEGER NOT NULL DEFAULT 0,
                total_qty REAL NOT NULL DEFAULT 0,
                grand_total REAL NOT NULL DEFAULT 0
            )
        """)
        db.execSQL("""
            CREATE TABLE bill_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
                sl_no INTEGER NOT NULL,
                farmer_name TEXT NOT NULL,
                vegetable_name TEXT NOT NULL,
                bags INTEGER NOT NULL DEFAULT 0,
                qty_expr TEXT NOT NULL DEFAULT '',
                qty REAL NOT NULL DEFAULT 0,
                unit TEXT NOT NULL DEFAULT 'Kg',
                rate_divisor INTEGER NOT NULL DEFAULT 10,
                rate REAL NOT NULL DEFAULT 0,
                amount REAL NOT NULL DEFAULT 0,
                stock_type TEXT NOT NULL DEFAULT 'fresh'
            )
        """)
        db.execSQL("""
            CREATE TABLE bill_audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
                modified_by_staff TEXT NOT NULL,
                modified_at TEXT NOT NULL,
                summary TEXT NOT NULL
            )
        """)
        db.execSQL("""
            CREATE TABLE app_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                shop_name TEXT NOT NULL DEFAULT 'WHOLESALE VEGETABLE MERCHANT',
                shop_mobile TEXT NOT NULL DEFAULT '',
                printer_mac TEXT NOT NULL DEFAULT '',
                printer_name TEXT NOT NULL DEFAULT '',
                lan_server_url TEXT NOT NULL DEFAULT 'http://192.168.1.100:5050',
                lan_sync_pin TEXT NOT NULL DEFAULT '123456',
                logged_in_username TEXT NOT NULL DEFAULT '',
                logged_in_full_name TEXT NOT NULL DEFAULT '',
                logged_in_role TEXT NOT NULL DEFAULT '',
                active_bill_draft_json TEXT NOT NULL DEFAULT '',
                buyer_commission_pct REAL NOT NULL DEFAULT 5.0,
                printer_paper_width TEXT NOT NULL DEFAULT '80mm'
            )
        """)
        db.execSQL("""
            CREATE TABLE transporters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                vehicle_no TEXT NOT NULL DEFAULT ''
            )
        """)
        db.execSQL("""
            CREATE TABLE aawak_entries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                aawak_no TEXT NOT NULL UNIQUE,
                aawak_date TEXT NOT NULL,
                created_at TEXT NOT NULL,
                driver_name TEXT NOT NULL,
                vehicle_no TEXT NOT NULL DEFAULT '',
                rent_paid_by TEXT NOT NULL DEFAULT 'Farmer',
                staff_name TEXT NOT NULL,
                total_bags INTEGER NOT NULL DEFAULT 0,
                total_rent REAL NOT NULL DEFAULT 0
            )
        """)
        db.execSQL("""
            CREATE TABLE aawak_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                aawak_id INTEGER NOT NULL REFERENCES aawak_entries(id) ON DELETE CASCADE,
                farmer_name TEXT NOT NULL,
                vegetable_name TEXT NOT NULL,
                bags INTEGER NOT NULL DEFAULT 0,
                rent_per_bag REAL NOT NULL DEFAULT 0,
                total_amount REAL NOT NULL DEFAULT 0
            )
        """)
        createLedgerSyncTables(db)
        seedDefaults(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            try { db.execSQL("ALTER TABLE app_settings ADD COLUMN lan_server_url TEXT NOT NULL DEFAULT 'http://192.168.1.100:5050'") } catch (_: Exception) {}
            try { db.execSQL("ALTER TABLE app_settings ADD COLUMN lan_sync_pin TEXT NOT NULL DEFAULT '123456'") } catch (_: Exception) {}
        }
        if (oldVersion < 3) {
            try {
                db.execSQL("""
                    CREATE TABLE IF NOT EXISTS staff_users (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                        full_name TEXT NOT NULL,
                        role TEXT NOT NULL DEFAULT 'staff',
                        password_hash TEXT NOT NULL DEFAULT '',
                        active INTEGER NOT NULL DEFAULT 1
                    )
                """)
            } catch (_: Exception) {}
            try { db.execSQL("ALTER TABLE app_settings ADD COLUMN logged_in_username TEXT NOT NULL DEFAULT ''") } catch (_: Exception) {}
            try { db.execSQL("ALTER TABLE app_settings ADD COLUMN logged_in_full_name TEXT NOT NULL DEFAULT ''") } catch (_: Exception) {}
            try { db.execSQL("ALTER TABLE app_settings ADD COLUMN logged_in_role TEXT NOT NULL DEFAULT ''") } catch (_: Exception) {}
        }
        if (oldVersion < 4) {
            try { db.execSQL("ALTER TABLE app_settings ADD COLUMN active_bill_draft_json TEXT NOT NULL DEFAULT ''") } catch (_: Exception) {}
        }
        if (oldVersion < 5) {
            try { db.execSQL("ALTER TABLE app_settings ADD COLUMN buyer_commission_pct REAL NOT NULL DEFAULT 5.0") } catch (_: Exception) {}
        }
        if (oldVersion < 6) {
            try { db.execSQL("ALTER TABLE bill_items ADD COLUMN stock_type TEXT NOT NULL DEFAULT 'fresh'") } catch (_: Exception) {}
        }
        if (oldVersion < 7) {
            try {
                db.execSQL("""
                    CREATE TABLE IF NOT EXISTS transporters (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                        vehicle_no TEXT NOT NULL DEFAULT ''
                    )
                """)
            } catch (_: Exception) {}
            try {
                db.execSQL("""
                    CREATE TABLE IF NOT EXISTS aawak_entries (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        aawak_no TEXT NOT NULL UNIQUE,
                        aawak_date TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        driver_name TEXT NOT NULL,
                        vehicle_no TEXT NOT NULL DEFAULT '',
                        rent_paid_by TEXT NOT NULL DEFAULT 'Farmer',
                        staff_name TEXT NOT NULL,
                        total_bags INTEGER NOT NULL DEFAULT 0,
                        total_rent REAL NOT NULL DEFAULT 0
                    )
                """)
            } catch (_: Exception) {}
            try {
                db.execSQL("""
                    CREATE TABLE IF NOT EXISTS aawak_items (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        aawak_id INTEGER NOT NULL REFERENCES aawak_entries(id) ON DELETE CASCADE,
                        farmer_name TEXT NOT NULL,
                        vegetable_name TEXT NOT NULL,
                        bags INTEGER NOT NULL DEFAULT 0,
                        rent_per_bag REAL NOT NULL DEFAULT 0,
                        total_amount REAL NOT NULL DEFAULT 0
                    )
                """)
            } catch (_: Exception) {}
        }
        if (oldVersion < 8) {
            try { db.execSQL("ALTER TABLE app_settings ADD COLUMN printer_paper_width TEXT NOT NULL DEFAULT '80mm'") } catch (_: Exception) {}
        }
        if (oldVersion < 9) {
            try { db.execSQL("ALTER TABLE vegetables ADD COLUMN local_name TEXT NOT NULL DEFAULT ''") } catch (_: Exception) {}
            try { db.execSQL("ALTER TABLE vegetables ADD COLUMN image_icon TEXT NOT NULL DEFAULT ''") } catch (_: Exception) {}
        }
        if (oldVersion < 10) {
            seedDefaultVegetables(db)
        }
        if (oldVersion < 11) {
            createLedgerSyncTables(db)
        }
    }

    private fun createLedgerSyncTables(db: SQLiteDatabase) {
        db.execSQL("""
            CREATE TABLE IF NOT EXISTS synced_buyer_ledgers (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                mobile_no TEXT NOT NULL DEFAULT '',
                address TEXT NOT NULL DEFAULT '',
                opening_balance REAL NOT NULL DEFAULT 0,
                sale_with_commission REAL NOT NULL DEFAULT 0,
                receipt_without_commission REAL NOT NULL DEFAULT 0,
                total_commission_cash REAL NOT NULL DEFAULT 0,
                amount_received REAL NOT NULL DEFAULT 0,
                closing_balance REAL NOT NULL DEFAULT 0,
                synced_at TEXT NOT NULL DEFAULT ''
            )
        """)
        db.execSQL("""
            CREATE TABLE IF NOT EXISTS synced_farmer_ledgers (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                mobile_no TEXT NOT NULL DEFAULT '',
                village TEXT NOT NULL DEFAULT '',
                opening_balance REAL NOT NULL DEFAULT 0,
                gross_sales REAL NOT NULL DEFAULT 0,
                total_hamali REAL NOT NULL DEFAULT 0,
                total_transport REAL NOT NULL DEFAULT 0,
                net_purchase_value REAL NOT NULL DEFAULT 0,
                advances REAL NOT NULL DEFAULT 0,
                payment_paid REAL NOT NULL DEFAULT 0,
                closing_balance REAL NOT NULL DEFAULT 0,
                synced_at TEXT NOT NULL DEFAULT ''
            )
        """)
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.setForeignKeyConstraintsEnabled(true)
    }

    private fun seedDefaults(db: SQLiteDatabase) {
        db.execSQL("INSERT OR IGNORE INTO app_settings (id, shop_name) VALUES (1, 'WHOLESALE VEGETABLE MERCHANT')")
        seedDefaultVegetables(db)
    }

    private fun seedDefaultVegetables(db: SQLiteDatabase) {
        val defaults = listOf(
            listOf("Bhendi", "Kg", 10, "Lady Finger", "🫛"),
            listOf("Cabbage", "Kg", 10, "Patta Gobhi", "🥬"),
            listOf("Flower", "Qty", 1, "Cauliflower", "🥦"),
            listOf("Tomato", "Qty", 1, "Tamatar", "🍅"),
            listOf("Potato (Batata)", "Kg", 10, "Batata / Aloo", "🥔"),
            listOf("Onion (Kanda • Eerulli)", "Kg", 10, "Kanda / Eerulli", "🧅"),
            listOf("Brinjal (Vangi, Badanekayi)", "Kg", 10, "Vangi / Badanekayi", "🍆"),
            listOf("Dudhi (Sorekayi)", "Qty", 12, "Sorekayi / Lauki", "🍈"),
            listOf("Dodki (Heerekayi)", "Kg", 10, "Heerekayi / Turai", "🥒"),
            listOf("Karle (Hagalakayi)", "Kg", 10, "Hagalakayi / Karela", "🥒"),
            listOf("G4 Mirchi", "Kg", 10, "Spicy Chilli", "🌶️"),
            listOf("Green Chilli (Hirvi Mirchi)", "Kg", 10, "Hirvi Mirchi", "🌶️"),
            listOf("Capsicum (Dabbu)", "Kg", 10, "Dabbu Mirchi", "🫑"),
            listOf("Jawari Kakdi", "Kg", 10, "Desi Cucumber", "🥒"),
            listOf("Pani Kakdi", "Kg", 10, "Water Cucumber", "🥒"),
            listOf("Carrot", "Kg", 10, "Gajar", "🥕"),
            listOf("Gajar", "Kg", 10, "Desi Carrot", "🥕"),
            listOf("Beetroot (Beet)", "Kg", 10, "Beet / Chukandar", "🫜"),
            listOf("Bhopla (Kumbalakayi)", "Kg", 10, "Kumbalakayi / Kaddu", "🎃"),
            listOf("Shevga (Nuggekayi)", "Kg", 10, "Nuggekayi / Drumstick", "🎋"),
            listOf("Matar (Batani)", "Kg", 10, "Batani / Green Peas", "🫛"),
            listOf("Beans", "Kg", 10, "French Beans", "🫛"),
            listOf("Gawar (Gorikayi)", "Kg", 10, "Gorikayi", "🫛"),
            listOf("Javari Gawar", "Kg", 10, "Desi Gawar", "🫛"),
            listOf("Val Papdi (Avarekalu)", "Kg", 10, "Avarekalu", "🫛"),
            listOf("Papdi (Chapparadavare)", "Kg", 10, "Chapparadavare", "🫛"),
            listOf("Tindli (Thondekayi)", "Kg", 10, "Thondekayi", "🥒"),
            listOf("Padwal", "Kg", 10, "Snake Gourd", "🥒"),
            listOf("Ratale (Genasu)", "Kg", 10, "Genasu / Sweet Potato", "🍠"),
            listOf("Suran", "Kg", 10, "Elephant Yam", "🥔"),
            listOf("Kadhipatta", "Kg", 10, "Curry Leaves", "🍃"),
            listOf("Garlic (Lasun)", "Kg", 10, "Lasun / Bellulli", "🧄"),
            listOf("Ginger (Ale)", "Kg", 10, "Ale / Shunti", "🫚"),
            listOf("Sweet Corn (Makka)", "Qty", 1, "Makka / Bhutta", "🌽"),
            listOf("Muli (Mullangi)", "Qty", 1, "Mullangi / Radish", "🫜"),
            listOf("Spring Onion (Kanda Paat)", "Qty", 100, "Kanda Paat", "🧅"),
            listOf("Palak", "Qty", 100, "Spinach", "🥬"),
            listOf("Methi", "Qty", 100, "Fenugreek", "🌿"),
            listOf("Kothimbir", "Qty", 100, "Coriander", "🌿"),
            listOf("Pudina", "Qty", 100, "Mint", "🌿"),
            listOf("Shepu", "Qty", 100, "Dill Leaves", "🌿"),
            listOf("Lal Bhaji", "Qty", 100, "Red Amaranth", "🥬")
        )
        defaults.forEach { row ->
            db.execSQL(
                "INSERT OR IGNORE INTO vegetables (name, unit, rate_divisor, local_name, image_icon) VALUES (?, ?, ?, ?, ?)",
                arrayOf(row[0], row[1], row[2], row[3], row[4])
            )
        }
    }

    fun todayISO(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
    fun nowStamp(): String = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())

    // ---------------- Auth & Persistent Session ----------------
    fun getStaffUsers(): List<StaffUser> = readableDatabase.rawQuery(
        "SELECT id, username, full_name, role, password_hash, active FROM staff_users WHERE active = 1 AND LOWER(username) != 'cmech' ORDER BY full_name COLLATE NOCASE ASC",
        null
    ).use { c ->
        buildList {
            while (c.moveToNext()) {
                add(StaffUser(c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4), c.getInt(5) == 1))
            }
        }
    }

    fun authenticateUser(username: String, password: String): Result<LoggedInUser> {
        val cleanUser = username.trim()
        if (cleanUser.isEmpty() || password.isEmpty()) {
            return Result.failure(IllegalArgumentException("Username and password are required."))
        }
        val activeUsers = getStaffUsers()
        if (activeUsers.isEmpty()) {
            return Result.failure(IllegalStateException("No system users loaded yet. Tap 'Load Desktop Masters (File / LAN)' first."))
        }
        val matched = activeUsers.firstOrNull { it.username.equals(cleanUser, ignoreCase = true) }
            ?: return Result.failure(IllegalArgumentException("Invalid username or password."))
        if (matched.passwordHash.isBlank()) {
            return Result.failure(IllegalStateException("User has no password hash in imported setup. Re-export Masters from Desktop MandiCRM."))
        }
        if (!ScryptPasswordVerifier.verify(password, matched.passwordHash)) {
            return Result.failure(IllegalArgumentException("Invalid username or password."))
        }
        val session = LoggedInUser(matched.username, matched.fullName, matched.role)
        setLoggedInUser(session)
        return Result.success(session)
    }

    fun setLoggedInUser(user: LoggedInUser) {
        val cv = ContentValues().apply {
            put("logged_in_username", user.username)
            put("logged_in_full_name", user.fullName)
            put("logged_in_role", user.role)
        }
        writableDatabase.update("app_settings", cv, "id = 1", null)
    }

    fun getLoggedInUser(): LoggedInUser? = readableDatabase.rawQuery(
        "SELECT logged_in_username, logged_in_full_name, logged_in_role FROM app_settings WHERE id = 1",
        null
    ).use { c ->
        if (c.moveToFirst()) {
            val uname = c.getString(0).trim()
            if (uname.isEmpty()) null else LoggedInUser(uname, c.getString(1).trim(), c.getString(2).trim())
        } else null
    }

    fun logoutUser() {
        val cv = ContentValues().apply {
            put("logged_in_username", "")
            put("logged_in_full_name", "")
            put("logged_in_role", "")
        }
        writableDatabase.update("app_settings", cv, "id = 1", null)
    }

    // ---------------- Masters ----------------
    fun getStaffList(): List<String> = readableDatabase.rawQuery(
        "SELECT name FROM staff_members ORDER BY name COLLATE NOCASE ASC", null
    ).use { c ->
        buildList { while (c.moveToNext()) add(c.getString(0)) }
    }

    fun ensureStaff(name: String): String {
        val clean = name.trim()
        if (clean.isNotEmpty()) {
            writableDatabase.execSQL("INSERT OR IGNORE INTO staff_members (name) VALUES (?)", arrayOf(clean))
        }
        return clean
    }

    fun getBuyers(): List<String> = readableDatabase.rawQuery(
        "SELECT name FROM buyers ORDER BY name COLLATE NOCASE ASC", null
    ).use { c ->
        buildList { while (c.moveToNext()) add(c.getString(0)) }
    }

    fun ensureBuyer(db: SQLiteDatabase, name: String) {
        val clean = name.trim()
        if (clean.isNotEmpty()) {
            db.execSQL("INSERT OR IGNORE INTO buyers (name) VALUES (?)", arrayOf(clean))
        }
    }

    fun getFarmers(): List<String> = readableDatabase.rawQuery(
        "SELECT name FROM farmers ORDER BY name COLLATE NOCASE ASC", null
    ).use { c ->
        buildList { while (c.moveToNext()) add(c.getString(0)) }
    }

    fun ensureFarmer(db: SQLiteDatabase, name: String) {
        val clean = name.trim()
        if (clean.isNotEmpty()) {
            db.execSQL("INSERT OR IGNORE INTO farmers (name) VALUES (?)", arrayOf(clean))
        }
    }

    fun getVegetables(): List<VegetableItem> = readableDatabase.rawQuery(
        "SELECT id, name, unit, rate_divisor, local_name, image_icon FROM vegetables ORDER BY name COLLATE NOCASE ASC", null
    ).use { c ->
        buildList {
            while (c.moveToNext()) {
                add(VegetableItem(c.getLong(0), c.getString(1), c.getString(2), c.getInt(3), c.getString(4), c.getString(5)))
            }
        }
    }

    fun ensureVegetable(db: SQLiteDatabase, name: String, unit: String, divisor: Int) {
        val clean = name.trim()
        if (clean.isNotEmpty()) {
            db.execSQL(
                "INSERT OR IGNORE INTO vegetables (name, unit, rate_divisor) VALUES (?, ?, ?)",
                arrayOf(clean, unit, divisor)
            )
        }
    }

    fun getVegetableUsageCounts(): Map<String, Int> = readableDatabase.rawQuery(
        """
        SELECT LOWER(vegetable_name) AS v, COUNT(*) AS cnt FROM (
            SELECT vegetable_name FROM bill_items
            UNION ALL
            SELECT vegetable_name FROM aawak_items
        ) GROUP BY LOWER(vegetable_name)
        """.trimIndent(),
        null
    ).use { c ->
        buildMap {
            while (c.moveToNext()) {
                val k = c.getString(0)?.trim().orEmpty()
                if (k.isNotEmpty()) put(k, c.getInt(1))
            }
        }
    }

    fun bulkUpsertVegetables(items: List<VegetableItem>): Int {
        val db = writableDatabase
        var count = 0
        db.beginTransaction()
        try {
            items.forEach { v ->
                val clean = v.name.trim()
                if (clean.isNotEmpty()) {
                    val unit = v.unit.trim().ifBlank { "Kg" }
                    val div = if (v.rateDivisor > 0) v.rateDivisor else if (unit.equals("Kg", ignoreCase = true)) 10 else 1
                    val localName = v.localName.trim()
                    val imageIcon = v.imageIcon.trim()
                    db.execSQL(
                        """
                        INSERT OR REPLACE INTO vegetables (id, name, unit, rate_divisor, local_name, image_icon)
                        VALUES (
                            (SELECT id FROM vegetables WHERE LOWER(name) = LOWER(?)),
                            ?, ?, ?,
                            CASE WHEN ? != '' THEN ? ELSE COALESCE((SELECT local_name FROM vegetables WHERE LOWER(name) = LOWER(?)), '') END,
                            CASE WHEN ? != '' THEN ? ELSE COALESCE((SELECT image_icon FROM vegetables WHERE LOWER(name) = LOWER(?)), '') END
                        )
                        """.trimIndent(),
                        arrayOf(clean, clean, unit, div, localName, localName, clean, imageIcon, imageIcon, clean)
                    )
                    count++
                }
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return count
    }

    fun deleteVegetable(name: String) {
        writableDatabase.delete("vegetables", "LOWER(name) = LOWER(?)", arrayOf(name.trim()))
    }

    // ---------------- Bills & Audit ----------------
    private fun nextBillNo(db: SQLiteDatabase, dateIso: String): String {
        val compact = dateIso.replace("-", "")
        val count = db.rawQuery(
            "SELECT COUNT(*) FROM bills WHERE bill_date = ?", arrayOf(dateIso)
        ).use { c -> if (c.moveToFirst()) c.getInt(0) else 0 }
        return "MB-$compact-${String.format(Locale.US, "%03d", count + 1)}"
    }

    fun saveBill(
        buyerName: String,
        paymentMode: String,
        staffName: String,
        items: List<BillItem>,
        dateIso: String = todayISO()
    ): Bill {
        val db = writableDatabase
        val cleanBuyer = if (paymentMode.equals("Cash", ignoreCase = true) && buyerName.isBlank()) "Cash Business" else buyerName.trim()
        val totalBags = items.sumOf { it.bags }
        val totalQty = QtyExprEvaluator.round2(items.sumOf { it.qty })
        val grandTotal = QtyExprEvaluator.round2(items.sumOf { it.amount })
        val createdAt = nowStamp()
        val billNo = nextBillNo(db, dateIso)

        db.beginTransaction()
        try {
            ensureBuyer(db, cleanBuyer)
            val cv = ContentValues().apply {
                put("bill_no", billNo)
                put("bill_date", dateIso)
                put("created_at", createdAt)
                put("buyer_name", cleanBuyer)
                put("payment_mode", paymentMode)
                put("staff_name", staffName)
                put("total_bags", totalBags)
                put("total_qty", totalQty)
                put("grand_total", grandTotal)
            }
            val billId = db.insertOrThrow("bills", null, cv)

            items.forEachIndexed { idx, it ->
                ensureFarmer(db, it.farmerName)
                ensureVegetable(db, it.vegetableName, it.unit, it.rateDivisor)
                val iv = ContentValues().apply {
                    put("bill_id", billId)
                    put("sl_no", idx + 1)
                    put("farmer_name", it.farmerName.trim())
                    put("vegetable_name", it.vegetableName.trim())
                    put("bags", it.bags)
                    put("qty_expr", it.qtyExpr)
                    put("qty", it.qty)
                    put("unit", it.unit)
                    put("rate_divisor", it.rateDivisor)
                    put("rate", it.rate)
                    put("amount", it.amount)
                    put("stock_type", if (it.stockType.equals("shillak", ignoreCase = true)) "shillak" else "fresh")
                }
                db.insertOrThrow("bill_items", null, iv)
            }

            val av = ContentValues().apply {
                put("bill_id", billId)
                put("modified_by_staff", staffName)
                put("modified_at", createdAt)
                put("summary", "Created $billNo ($paymentMode) with ${items.size} item(s), Total ₹$grandTotal")
            }
            db.insertOrThrow("bill_audit_logs", null, av)

            db.setTransactionSuccessful()
            return getBillById(billId)!!
        } finally {
            db.endTransaction()
        }
    }

    fun updateBill(
        billId: Long,
        buyerName: String,
        paymentMode: String,
        modifiedByStaff: String,
        items: List<BillItem>,
        billDate: String? = null,
        staffName: String? = null
    ): Bill {
        val db = writableDatabase
        val existing = getBillById(billId) ?: error("Bill not found")
        val cleanBuyer = if (paymentMode.equals("Cash", ignoreCase = true) && buyerName.isBlank()) "Cash Business" else buyerName.trim().ifBlank { existing.buyerName }
        val cleanDate = billDate?.trim()?.ifBlank { existing.billDate } ?: existing.billDate
        val cleanStaff = staffName?.trim()?.ifBlank { existing.staffName } ?: existing.staffName
        val totalBags = items.sumOf { it.bags }
        val totalQty = QtyExprEvaluator.round2(items.sumOf { it.qty })
        val grandTotal = QtyExprEvaluator.round2(items.sumOf { it.amount })
        val modAt = nowStamp()

        db.beginTransaction()
        try {
            ensureBuyer(db, cleanBuyer)
            val cv = ContentValues().apply {
                put("bill_date", cleanDate)
                put("buyer_name", cleanBuyer)
                put("payment_mode", paymentMode)
                put("staff_name", cleanStaff)
                put("total_bags", totalBags)
                put("total_qty", totalQty)
                put("grand_total", grandTotal)
            }
            db.update("bills", cv, "id = ?", arrayOf(billId.toString()))
            db.delete("bill_items", "bill_id = ?", arrayOf(billId.toString()))

            items.forEachIndexed { idx, it ->
                ensureFarmer(db, it.farmerName)
                ensureVegetable(db, it.vegetableName, it.unit, it.rateDivisor)
                val iv = ContentValues().apply {
                    put("bill_id", billId)
                    put("sl_no", idx + 1)
                    put("farmer_name", it.farmerName.trim())
                    put("vegetable_name", it.vegetableName.trim())
                    put("bags", it.bags)
                    put("qty_expr", it.qtyExpr)
                    put("qty", it.qty)
                    put("unit", it.unit)
                    put("rate_divisor", it.rateDivisor)
                    put("rate", it.rate)
                    put("amount", it.amount)
                    put("stock_type", if (it.stockType.equals("shillak", ignoreCase = true)) "shillak" else "fresh")
                }
                db.insertOrThrow("bill_items", null, iv)
            }

            val av = ContentValues().apply {
                put("bill_id", billId)
                put("modified_by_staff", modifiedByStaff)
                put("modified_at", modAt)
                put("summary", "Edited by $modifiedByStaff: Buyer=$cleanBuyer ($paymentMode), Total ₹$grandTotal")
            }
            db.insertOrThrow("bill_audit_logs", null, av)

            db.setTransactionSuccessful()
            return getBillById(billId)!!
        } finally {
            db.endTransaction()
        }
    }

    fun deleteBill(billId: Long): Boolean {
        return writableDatabase.delete("bills", "id = ?", arrayOf(billId.toString())) > 0
    }

    fun getBillById(billId: Long): Bill? {
        val db = readableDatabase
        return db.rawQuery(
            "SELECT id, bill_no, bill_date, created_at, buyer_name, payment_mode, staff_name, total_bags, total_qty, grand_total FROM bills WHERE id = ?",
            arrayOf(billId.toString())
        ).use { c ->
            if (!c.moveToFirst()) return@use null
            val items = getItemsForBill(billId)
            Bill(
                id = c.getLong(0),
                billNo = c.getString(1),
                billDate = c.getString(2),
                createdAt = c.getString(3),
                buyerName = c.getString(4),
                paymentMode = c.getString(5),
                staffName = c.getString(6),
                totalBags = c.getInt(7),
                totalQty = c.getDouble(8),
                grandTotal = c.getDouble(9),
                items = items
            )
        }
    }

    private fun getItemsForBill(billId: Long): List<BillItem> = readableDatabase.rawQuery(
        "SELECT id, bill_id, sl_no, farmer_name, vegetable_name, bags, qty_expr, qty, unit, rate_divisor, rate, amount, stock_type FROM bill_items WHERE bill_id = ? ORDER BY sl_no ASC",
        arrayOf(billId.toString())
    ).use { c ->
        buildList {
            while (c.moveToNext()) {
                add(
                    BillItem(
                        id = c.getLong(0),
                        billId = c.getLong(1),
                        slNo = c.getInt(2),
                        farmerName = c.getString(3),
                        vegetableName = c.getString(4),
                        bags = c.getInt(5),
                        qtyExpr = c.getString(6),
                        qty = c.getDouble(7),
                        unit = c.getString(8),
                        rateDivisor = c.getInt(9),
                        rate = c.getDouble(10),
                        amount = c.getDouble(11),
                        stockType = c.getString(12).ifBlank { "fresh" }
                    )
                )
            }
        }
    }

    fun listBills(query: String = "", dateFilter: String = ""): List<Bill> {
        val where = mutableListOf<String>()
        val args = mutableListOf<String>()
        if (dateFilter.isNotBlank()) {
            where.add("bill_date = ?")
            args.add(dateFilter.trim())
        }
        if (query.isNotBlank()) {
            where.add("(bill_no LIKE ? OR buyer_name LIKE ? OR staff_name LIKE ?)")
            val q = "%${query.trim()}%"
            args.add(q); args.add(q); args.add(q)
        }
        val whereSql = if (where.isNotEmpty()) "WHERE ${where.joinToString(" AND ")}" else ""
        return readableDatabase.rawQuery(
            "SELECT id, bill_no, bill_date, created_at, buyer_name, payment_mode, staff_name, total_bags, total_qty, grand_total FROM bills $whereSql ORDER BY id DESC LIMIT 200",
            args.toTypedArray()
        ).use { c ->
            buildList {
                while (c.moveToNext()) {
                    val id = c.getLong(0)
                    add(
                        Bill(
                            id = id,
                            billNo = c.getString(1),
                            billDate = c.getString(2),
                            createdAt = c.getString(3),
                            buyerName = c.getString(4),
                            paymentMode = c.getString(5),
                            staffName = c.getString(6),
                            totalBags = c.getInt(7),
                            totalQty = c.getDouble(8),
                            grandTotal = c.getDouble(9),
                            items = getItemsForBill(id)
                        )
                    )
                }
            }
        }
    }

    fun getAuditLogsForBill(billId: Long): List<BillAuditLog> = readableDatabase.rawQuery(
        "SELECT id, bill_id, modified_by_staff, modified_at, summary FROM bill_audit_logs WHERE bill_id = ? ORDER BY id DESC",
        arrayOf(billId.toString())
    ).use { c ->
        buildList {
            while (c.moveToNext()) {
                add(BillAuditLog(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4)))
            }
        }
    }

    fun getFarmerWiseReport(dateFilter: String = "", query: String = ""): List<FarmerReportRow> {
        val whereSql = if (dateFilter.isNotBlank()) "WHERE b.bill_date = ?" else ""
        val args = if (dateFilter.isNotBlank()) arrayOf(dateFilter.trim()) else null

        val detailsByFarmer = linkedMapOf<String, MutableList<FarmerReportItemDetail>>()
        val billIdsByFarmer = linkedMapOf<String, MutableSet<Long>>()

        readableDatabase.rawQuery("""
            SELECT bi.farmer_name,
                   b.id,
                   b.bill_no,
                   b.bill_date,
                   b.buyer_name,
                   b.payment_mode,
                   bi.vegetable_name,
                   bi.bags,
                   bi.qty_expr,
                   bi.qty,
                   bi.unit,
                   bi.rate,
                   bi.amount,
                   bi.stock_type
            FROM bill_items bi
            JOIN bills b ON b.id = bi.bill_id
            $whereSql
            ORDER BY b.id DESC, bi.sl_no ASC
        """, args).use { c ->
            while (c.moveToNext()) {
                val fName = c.getString(0).trim()
                val key = fName.lowercase(Locale.US)
                val detail = FarmerReportItemDetail(
                    billId = c.getLong(1),
                    billNo = c.getString(2),
                    billDate = c.getString(3),
                    buyerName = c.getString(4),
                    paymentMode = c.getString(5),
                    vegetableName = c.getString(6),
                    bags = c.getInt(7),
                    qtyExpr = c.getString(8),
                    qty = c.getDouble(9),
                    unit = c.getString(10),
                    rate = c.getDouble(11),
                    amount = c.getDouble(12),
                    stockType = c.getString(13).ifBlank { "fresh" }
                )
                detailsByFarmer.getOrPut(key) { mutableListOf() }.add(detail)
                billIdsByFarmer.getOrPut(key) { linkedSetOf() }.add(detail.billId)
            }
        }

        val q = query.trim().lowercase(Locale.US)
        return detailsByFarmer.entries.mapNotNull { (key, itemList) ->
            val displayName = itemList.firstOrNull()?.let {
                // Retrieve original casing via query or map
                readableDatabase.rawQuery(
                    "SELECT farmer_name FROM bill_items WHERE LOWER(farmer_name) = ? ORDER BY id DESC LIMIT 1",
                    arrayOf(key)
                ).use { nc -> if (nc.moveToFirst()) nc.getString(0) else key }
            } ?: key

            val filteredItems = if (q.isEmpty()) {
                itemList
            } else {
                val farmerMatches = displayName.lowercase(Locale.US).contains(q)
                if (farmerMatches) itemList
                else itemList.filter {
                    it.vegetableName.lowercase(Locale.US).contains(q) ||
                        it.buyerName.lowercase(Locale.US).contains(q)
                }
            }

            if (filteredItems.isEmpty()) return@mapNotNull null

            FarmerReportRow(
                farmerName = displayName,
                billCount = filteredItems.map { it.billId }.distinct().size,
                totalBags = filteredItems.sumOf { it.bags },
                totalQty = QtyExprEvaluator.round2(filteredItems.sumOf { it.qty }),
                totalRevenue = QtyExprEvaluator.round2(filteredItems.sumOf { it.amount }),
                items = filteredItems
            )
        }.sortedByDescending { it.totalRevenue }
    }

    fun getSettings(): AppSettings = readableDatabase.rawQuery(
        "SELECT shop_name, shop_mobile, printer_mac, printer_name, lan_server_url, lan_sync_pin, buyer_commission_pct, printer_paper_width FROM app_settings WHERE id = 1", null
    ).use { c ->
        if (c.moveToFirst()) {
            AppSettings(
                shopName = c.getString(0),
                shopMobile = c.getString(1),
                printerMac = c.getString(2),
                printerName = c.getString(3),
                lanServerUrl = c.getString(4),
                lanSyncPin = c.getString(5),
                buyerCommissionPct = c.getDouble(6),
                printerPaperWidth = c.getString(7).ifBlank { "80mm" }
            )
        } else AppSettings()
    }

    fun saveSettings(s: AppSettings) {
        val cv = ContentValues().apply {
            put("shop_name", s.shopName.trim().ifBlank { "WHOLESALE VEGETABLE MERCHANT" })
            put("shop_mobile", s.shopMobile.trim())
            put("printer_mac", s.printerMac.trim())
            put("printer_name", s.printerName.trim())
            put("lan_server_url", s.lanServerUrl.trim())
            put("lan_sync_pin", s.lanSyncPin.trim().ifBlank { "123456" })
            put("buyer_commission_pct", s.buyerCommissionPct.coerceAtLeast(0.0))
            val allowedWidths = setOf("80mm", "57mm", "4x6", "5x7", "A6")
            put("printer_paper_width", if (s.printerPaperWidth in allowedWidths) s.printerPaperWidth else "80mm")
        }
        writableDatabase.update("app_settings", cv, "id = 1", null)
    }

    fun importMasterBundleJson(jsonText: String): MasterImportSummary {
        val root = JSONObject(jsonText)
        val db = writableDatabase
        var staffCount = 0
        var farmerCount = 0
        var buyerCount = 0
        var vegCount = 0
        var buyerLedgerCount = 0
        var farmerLedgerCount = 0
        var firmName = ""
        val syncedAt = root.optString("exported_at", "").ifBlank {
            root.optString("synced_at", "").ifBlank { nowStamp() }
        }

        db.beginTransaction()
        try {
            val firm = root.optJSONObject("firm")
            if (firm != null) {
                firmName = firm.optString("firm_name", "").trim()
                val mobile = firm.optString("mobile_no", "").trim()
                val cv = ContentValues()
                if (firmName.isNotEmpty()) cv.put("shop_name", firmName)
                if (mobile.isNotEmpty()) cv.put("shop_mobile", mobile)
                if (cv.size() > 0) {
                    db.update("app_settings", cv, "id = 1", null)
                }
            }

            val staffArr = root.optJSONArray("staff")
            if (staffArr != null) {
                val syncedUsernames = mutableListOf<String>()
                for (i in 0 until staffArr.length()) {
                    val obj = staffArr.optJSONObject(i) ?: continue
                    val fullName = (obj.optString("name", "").ifBlank { obj.optString("full_name", "") }).trim()
                    val username = obj.optString("username", "").trim().ifBlank { fullName }
                    val role = obj.optString("role", "staff").ifBlank { "staff" }
                    val passwordHash = obj.optString("password_hash", "").trim()
                    if (username.equals("cmech", ignoreCase = true) || fullName.equals("cmech superadmin", ignoreCase = true)) {
                        continue
                    }
                    if (username.isNotEmpty()) {
                        val existingId = db.rawQuery(
                            "SELECT id FROM staff_users WHERE LOWER(username) = LOWER(?) LIMIT 1",
                            arrayOf(username)
                        ).use { c -> if (c.moveToFirst()) c.getLong(0) else null }

                        val cv = ContentValues().apply {
                            put("username", username)
                            put("full_name", fullName.ifBlank { username })
                            put("role", role)
                            if (passwordHash.isNotEmpty() || existingId == null) {
                                put("password_hash", passwordHash)
                            }
                            put("active", 1)
                        }
                        if (existingId != null) {
                            db.update("staff_users", cv, "id = ?", arrayOf(existingId.toString()))
                        } else {
                            db.insert("staff_users", null, cv)
                        }
                        syncedUsernames.add(username.lowercase(Locale.US))
                        db.execSQL("INSERT OR IGNORE INTO staff_members (name) VALUES (?)", arrayOf(fullName.ifBlank { username }))
                        staffCount++
                    }
                }
                if (syncedUsernames.isNotEmpty()) {
                    val placeholders = syncedUsernames.joinToString(",") { "?" }
                    db.execSQL(
                        "UPDATE staff_users SET active = 0 WHERE LOWER(username) NOT IN ($placeholders)",
                        syncedUsernames.toTypedArray()
                    )
                }
            }

            val farmerArr = root.optJSONArray("farmers")
            if (farmerArr != null) {
                for (i in 0 until farmerArr.length()) {
                    val obj = farmerArr.optJSONObject(i) ?: continue
                    val name = obj.optString("name", "").trim()
                    if (name.isNotEmpty()) {
                        db.execSQL("INSERT OR IGNORE INTO farmers (name) VALUES (?)", arrayOf(name))
                        farmerCount++
                    }
                }
            }

            val buyerArr = root.optJSONArray("buyers")
            if (buyerArr != null) {
                for (i in 0 until buyerArr.length()) {
                    val obj = buyerArr.optJSONObject(i) ?: continue
                    val name = obj.optString("name", "").trim()
                    if (name.isNotEmpty()) {
                        db.execSQL("INSERT OR IGNORE INTO buyers (name) VALUES (?)", arrayOf(name))
                        buyerCount++
                    }
                }
            }

            val vegArr = root.optJSONArray("vegetables")
            if (vegArr != null) {
                for (i in 0 until vegArr.length()) {
                    val obj = vegArr.optJSONObject(i) ?: continue
                    val name = obj.optString("name", "").trim()
                    if (name.isNotEmpty()) {
                        val unit = obj.optString("unit", "Kg").ifBlank { "Kg" }
                        val div = obj.optInt("rate_divisor", if (unit.equals("Kg", ignoreCase = true)) 10 else 1)
                        db.execSQL(
                            "INSERT OR REPLACE INTO vegetables (id, name, unit, rate_divisor) VALUES ((SELECT id FROM vegetables WHERE LOWER(name) = LOWER(?)), ?, ?, ?)",
                            arrayOf(name, name, unit, div)
                        )
                        vegCount++
                    }
                }
            }

            val transArr = root.optJSONArray("transporters")
            if (transArr != null) {
                for (i in 0 until transArr.length()) {
                    val obj = transArr.optJSONObject(i) ?: continue
                    val name = obj.optString("name", "").trim()
                    val veh = obj.optString("vehicle_no", "").trim()
                    if (name.isNotEmpty()) {
                        db.execSQL(
                            "INSERT OR REPLACE INTO transporters (id, name, vehicle_no) VALUES ((SELECT id FROM transporters WHERE LOWER(name) = LOWER(?)), ?, ?)",
                            arrayOf(name, name, veh)
                        )
                    }
                }
            }

            val buyerLedgersArr = root.optJSONArray("buyer_ledgers")
            if (buyerLedgersArr != null) {
                db.delete("synced_buyer_ledgers", null, null)
                for (i in 0 until buyerLedgersArr.length()) {
                    val obj = buyerLedgersArr.optJSONObject(i) ?: continue
                    val name = obj.optString("name", "").trim()
                    if (name.isNotEmpty()) {
                        val cv = ContentValues().apply {
                            put("id", obj.optLong("id", (i + 1).toLong()))
                            put("name", name)
                            put("mobile_no", obj.optString("mobile_no", ""))
                            put("address", obj.optString("address", ""))
                            put("opening_balance", obj.optDouble("opening_balance", 0.0))
                            put("sale_with_commission", obj.optDouble("sale_with_commission", obj.optDouble("credit_amount", 0.0)))
                            put("receipt_without_commission", obj.optDouble("receipt_without_commission", 0.0))
                            put("total_commission_cash", obj.optDouble("total_commission_cash", 0.0))
                            put("amount_received", obj.optDouble("amount_received", 0.0))
                            put("closing_balance", obj.optDouble("closing_balance", 0.0))
                            put("synced_at", syncedAt)
                        }
                        db.insertWithOnConflict("synced_buyer_ledgers", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
                        buyerLedgerCount++
                    }
                }
            }

            val farmerLedgersArr = root.optJSONArray("farmer_ledgers")
            if (farmerLedgersArr != null) {
                db.delete("synced_farmer_ledgers", null, null)
                for (i in 0 until farmerLedgersArr.length()) {
                    val obj = farmerLedgersArr.optJSONObject(i) ?: continue
                    val name = obj.optString("name", "").trim()
                    if (name.isNotEmpty()) {
                        val cv = ContentValues().apply {
                            put("id", obj.optLong("id", (i + 1).toLong()))
                            put("name", name)
                            put("mobile_no", obj.optString("mobile_no", ""))
                            put("village", obj.optString("village", ""))
                            put("opening_balance", obj.optDouble("opening_balance", 0.0))
                            put("gross_sales", obj.optDouble("gross_sales", 0.0))
                            put("total_hamali", obj.optDouble("total_hamali", 0.0))
                            put("total_transport", obj.optDouble("total_transport", 0.0))
                            put("net_purchase_value", obj.optDouble("net_purchase_value", 0.0))
                            put("advances", obj.optDouble("advances", 0.0))
                            put("payment_paid", obj.optDouble("payment_paid", 0.0))
                            put("closing_balance", obj.optDouble("closing_balance", 0.0))
                            put("synced_at", syncedAt)
                        }
                        db.insertWithOnConflict("synced_farmer_ledgers", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
                        farmerLedgerCount++
                    }
                }
            }

            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return MasterImportSummary(firmName, staffCount, farmerCount, buyerCount, vegCount, buyerLedgerCount, farmerLedgerCount)
    }

    fun getLastLedgerSyncTime(): String {
        val bTime = readableDatabase.rawQuery("SELECT synced_at FROM synced_buyer_ledgers LIMIT 1", null).use { c ->
            if (c.moveToFirst()) c.getString(0) ?: "" else ""
        }
        if (bTime.isNotEmpty()) return bTime
        return readableDatabase.rawQuery("SELECT synced_at FROM synced_farmer_ledgers LIMIT 1", null).use { c ->
            if (c.moveToFirst()) c.getString(0) ?: "" else ""
        }
    }

    fun getSyncedBuyerLedgers(query: String = ""): List<SyncedBuyerLedger> {
        val q = query.trim()
        val sql = if (q.isEmpty()) {
            "SELECT id, name, mobile_no, address, opening_balance, sale_with_commission, receipt_without_commission, total_commission_cash, amount_received, closing_balance, synced_at FROM synced_buyer_ledgers ORDER BY closing_balance DESC, name COLLATE NOCASE ASC"
        } else {
            "SELECT id, name, mobile_no, address, opening_balance, sale_with_commission, receipt_without_commission, total_commission_cash, amount_received, closing_balance, synced_at FROM synced_buyer_ledgers WHERE name LIKE ? OR mobile_no LIKE ? ORDER BY closing_balance DESC, name COLLATE NOCASE ASC"
        }
        val args = if (q.isEmpty()) null else arrayOf("%$q%", "%$q%")
        return readableDatabase.rawQuery(sql, args).use { c ->
            buildList {
                while (c.moveToNext()) {
                    add(
                        SyncedBuyerLedger(
                            id = c.getLong(0),
                            name = c.getString(1),
                            mobileNo = c.getString(2),
                            address = c.getString(3),
                            openingBalance = c.getDouble(4),
                            saleWithCommission = c.getDouble(5),
                            receiptWithoutCommission = c.getDouble(6),
                            totalCommissionCash = c.getDouble(7),
                            amountReceived = c.getDouble(8),
                            closingBalance = c.getDouble(9),
                            syncedAt = c.getString(10)
                        )
                    )
                }
            }
        }
    }

    fun getSyncedFarmerLedgers(query: String = ""): List<SyncedFarmerLedger> {
        val q = query.trim()
        val sql = if (q.isEmpty()) {
            "SELECT id, name, mobile_no, village, opening_balance, gross_sales, total_hamali, total_transport, net_purchase_value, advances, payment_paid, closing_balance, synced_at FROM synced_farmer_ledgers ORDER BY closing_balance DESC, name COLLATE NOCASE ASC"
        } else {
            "SELECT id, name, mobile_no, village, opening_balance, gross_sales, total_hamali, total_transport, net_purchase_value, advances, payment_paid, closing_balance, synced_at FROM synced_farmer_ledgers WHERE name LIKE ? OR mobile_no LIKE ? OR village LIKE ? ORDER BY closing_balance DESC, name COLLATE NOCASE ASC"
        }
        val args = if (q.isEmpty()) null else arrayOf("%$q%", "%$q%", "%$q%")
        return readableDatabase.rawQuery(sql, args).use { c ->
            buildList {
                while (c.moveToNext()) {
                    add(
                        SyncedFarmerLedger(
                            id = c.getLong(0),
                            name = c.getString(1),
                            mobileNo = c.getString(2),
                            village = c.getString(3),
                            openingBalance = c.getDouble(4),
                            grossSales = c.getDouble(5),
                            totalHamali = c.getDouble(6),
                            totalTransport = c.getDouble(7),
                            netPurchaseValue = c.getDouble(8),
                            advances = c.getDouble(9),
                            paymentPaid = c.getDouble(10),
                            closingBalance = c.getDouble(11),
                            syncedAt = c.getString(12)
                        )
                    )
                }
            }
        }
    }

    // ---------------- Unsaved Bill Draft Persistence ----------------
    fun saveBillDraft(draft: BillDraft) {
        if (!draft.hasAnyData) {
            clearBillDraft()
            return
        }
        val itemsArr = JSONArray()
        draft.items.forEach { item ->
            itemsArr.put(JSONObject().apply {
                put("slNo", item.slNo)
                put("farmerName", item.farmerName)
                put("vegetableName", item.vegetableName)
                put("bags", item.bags)
                put("qtyExpr", item.qtyExpr)
                put("qty", item.qty)
                put("unit", item.unit)
                put("rateDivisor", item.rateDivisor)
                put("rate", item.rate)
                put("amount", item.amount)
            })
        }
        val root = JSONObject().apply {
            put("buyerName", draft.buyerName)
            put("paymentMode", draft.paymentMode)
            put("farmerName", draft.farmerName)
            put("vegName", draft.vegName)
            put("bagsText", draft.bagsText)
            put("qtyInput", draft.qtyInput)
            put("unit", draft.unit)
            put("rateDivisor", draft.rateDivisor)
            put("rateText", draft.rateText)
            put("updatedAt", draft.updatedAt.ifBlank { nowStamp() })
            put("items", itemsArr)
        }
        val cv = ContentValues().apply {
            put("active_bill_draft_json", root.toString())
        }
        writableDatabase.update("app_settings", cv, "id = 1", null)
    }

    fun getBillDraft(): BillDraft? {
        val json = readableDatabase.rawQuery(
            "SELECT active_bill_draft_json FROM app_settings WHERE id = 1", null
        ).use { c -> if (c.moveToFirst()) c.getString(0) else "" }
        if (json.isBlank()) return null
        return runCatching {
            val root = JSONObject(json)
            val itemsArr = root.optJSONArray("items")
            val items = buildList {
                if (itemsArr != null) {
                    for (i in 0 until itemsArr.length()) {
                        val o = itemsArr.optJSONObject(i) ?: continue
                        add(
                            BillItem(
                                slNo = o.optInt("slNo", i + 1),
                                farmerName = o.optString("farmerName", ""),
                                vegetableName = o.optString("vegetableName", ""),
                                bags = o.optInt("bags", 0),
                                qtyExpr = o.optString("qtyExpr", ""),
                                qty = o.optDouble("qty", 0.0),
                                unit = o.optString("unit", "Kg"),
                                rateDivisor = o.optInt("rateDivisor", 10),
                                rate = o.optDouble("rate", 0.0),
                                amount = o.optDouble("amount", 0.0)
                            )
                        )
                    }
                }
            }
            val draft = BillDraft(
                buyerName = root.optString("buyerName", ""),
                paymentMode = root.optString("paymentMode", "Cash"),
                farmerName = root.optString("farmerName", ""),
                vegName = root.optString("vegName", ""),
                bagsText = root.optString("bagsText", ""),
                qtyInput = root.optString("qtyInput", ""),
                unit = root.optString("unit", "Kg"),
                rateDivisor = root.optInt("rateDivisor", 10),
                rateText = root.optString("rateText", ""),
                items = items,
                updatedAt = root.optString("updatedAt", "")
            )
            if (draft.hasAnyData) draft else null
        }.getOrNull()
    }

    fun clearBillDraft() {
        val cv = ContentValues().apply {
            put("active_bill_draft_json", "")
        }
        writableDatabase.update("app_settings", cv, "id = 1", null)
    }

    // ---------------- Mobile Aawak Entries ----------------
    fun getTransporters(): List<Pair<String, String>> = readableDatabase.rawQuery(
        "SELECT name, vehicle_no FROM transporters ORDER BY name COLLATE NOCASE ASC",
        null
    ).use { c ->
        buildList {
            while (c.moveToNext()) {
                add(c.getString(0) to c.getString(1))
            }
        }
    }

    fun nextAawakNo(dateIso: String = todayISO()): String {
        val compact = dateIso.replace("-", "")
        val prefix = "MAWK-$compact-"
        var maxSeq = 0
        readableDatabase.rawQuery(
            "SELECT aawak_no FROM aawak_entries WHERE aawak_no LIKE ?",
            arrayOf("$prefix%")
        ).use { c ->
            while (c.moveToNext()) {
                val tail = c.getString(0).removePrefix(prefix).toIntOrNull() ?: 0
                if (tail > maxSeq) maxSeq = tail
            }
        }
        return "$prefix${String.format(Locale.US, "%03d", maxSeq + 1)}"
    }

    fun saveAawakEntry(
        driverName: String,
        vehicleNo: String,
        rentPaidBy: String,
        staffName: String,
        items: List<AawakItemEntry>,
        aawakDate: String = todayISO()
    ): AawakEntry {
        val cleanDriver = driverName.trim()
        val cleanVehicle = vehicleNo.trim()
        val cleanStaff = staffName.trim().ifBlank { "Staff" }
        val cleanPaidBy = rentPaidBy.trim().ifBlank { cleanStaff }
        val db = writableDatabase
        val aawakNo = nextAawakNo(aawakDate)
        val createdAt = nowStamp()
        val totalBags = items.sumOf { it.bags }
        val totalRent = QtyExprEvaluator.round2(items.sumOf { it.totalAmount })

        db.beginTransaction()
        val entryId: Long
        try {
            if (cleanDriver.isNotEmpty()) {
                db.execSQL(
                    "INSERT OR REPLACE INTO transporters (id, name, vehicle_no) VALUES ((SELECT id FROM transporters WHERE LOWER(name) = LOWER(?)), ?, ?)",
                    arrayOf(cleanDriver, cleanDriver, cleanVehicle)
                )
            }
            val cv = ContentValues().apply {
                put("aawak_no", aawakNo)
                put("aawak_date", aawakDate)
                put("created_at", createdAt)
                put("driver_name", cleanDriver)
                put("vehicle_no", cleanVehicle)
                put("rent_paid_by", cleanPaidBy)
                put("staff_name", cleanStaff)
                put("total_bags", totalBags)
                put("total_rent", totalRent)
            }
            entryId = db.insertOrThrow("aawak_entries", null, cv)

            items.forEach { item ->
                val cleanFarmer = item.farmerName.trim()
                val cleanVeg = item.vegetableName.trim()
                if (cleanFarmer.isNotEmpty()) {
                    db.execSQL("INSERT OR IGNORE INTO farmers (name) VALUES (?)", arrayOf(cleanFarmer))
                }
                if (cleanVeg.isNotEmpty()) {
                    db.execSQL("INSERT OR IGNORE INTO vegetables (name) VALUES (?)", arrayOf(cleanVeg))
                }
                val icv = ContentValues().apply {
                    put("aawak_id", entryId)
                    put("farmer_name", cleanFarmer)
                    put("vegetable_name", cleanVeg)
                    put("bags", item.bags)
                    put("rent_per_bag", QtyExprEvaluator.round2(item.rentPerBag))
                    put("total_amount", QtyExprEvaluator.round2(item.totalAmount))
                }
                db.insertOrThrow("aawak_items", null, icv)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return listAawakEntries(dateFilter = null).first { it.id == entryId }
    }

    fun listAawakEntries(dateFilter: String? = todayISO()): List<AawakEntry> {
        val whereClause = if (!dateFilter.isNullOrBlank()) "WHERE aawak_date = ?" else ""
        val args = if (!dateFilter.isNullOrBlank()) arrayOf(dateFilter) else null
        val entries = mutableListOf<AawakEntry>()
        readableDatabase.rawQuery(
            "SELECT id, aawak_no, aawak_date, created_at, driver_name, vehicle_no, rent_paid_by, staff_name, total_bags, total_rent FROM aawak_entries $whereClause ORDER BY id DESC",
            args
        ).use { c ->
            while (c.moveToNext()) {
                val id = c.getLong(0)
                val items = readableDatabase.rawQuery(
                    "SELECT id, aawak_id, farmer_name, vegetable_name, bags, rent_per_bag, total_amount FROM aawak_items WHERE aawak_id = ? ORDER BY id ASC",
                    arrayOf(id.toString())
                ).use { ic ->
                    buildList {
                        while (ic.moveToNext()) {
                            add(
                                AawakItemEntry(
                                    id = ic.getLong(0),
                                    aawakId = ic.getLong(1),
                                    farmerName = ic.getString(2),
                                    vegetableName = ic.getString(3),
                                    bags = ic.getInt(4),
                                    rentPerBag = ic.getDouble(5),
                                    totalAmount = ic.getDouble(6)
                                )
                            )
                        }
                    }
                }
                entries.add(
                    AawakEntry(
                        id = id,
                        aawakNo = c.getString(1),
                        aawakDate = c.getString(2),
                        createdAt = c.getString(3),
                        driverName = c.getString(4),
                        vehicleNo = c.getString(5),
                        rentPaidBy = c.getString(6),
                        staffName = c.getString(7),
                        totalBags = c.getInt(8),
                        totalRent = c.getDouble(9),
                        items = items
                    )
                )
            }
        }
        return entries
    }

    fun deleteAawakEntry(id: Long) {
        writableDatabase.delete("aawak_entries", "id = ?", arrayOf(id.toString()))
    }
}
