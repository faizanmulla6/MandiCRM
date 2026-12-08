package com.cmech.mandicrm.mobile.ui

import android.util.Base64
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.clickable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.data.VegetableItem
import com.cmech.mandicrm.mobile.export.LanSyncClient
import com.cmech.mandicrm.mobile.export.SyncAndPdfExporter
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DataExportScreen(
    db: MandiDatabase,
    activeStaff: String,
    onNavigate: (AppScreen) -> Unit,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var exportDate by remember { mutableStateOf(db.todayISO()) }
    var settings by remember { mutableStateOf(db.getSettings()) }
    var lanUrl by remember { mutableStateOf(settings.lanServerUrl) }
    var lanPin by remember { mutableStateOf(settings.lanSyncPin) }
    val bills = remember(exportDate) { db.listBills(dateFilter = exportDate) }
    val aawakEntries = remember(exportDate) { db.listAawakEntries(exportDate) }
    var isSyncing by remember { mutableStateOf(false) }
    var lanMessage by remember { mutableStateOf("") }
    var vegCatalog by remember { mutableStateOf(db.getVegetables()) }
    var showManageVegDialog by remember { mutableStateOf(false) }
    var showBulkPasteDialog by remember { mutableStateOf(false) }

    fun parseBulkVegetablesText(raw: String): List<VegetableItem> {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return emptyList()
        if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
            val arr = if (trimmed.startsWith("[")) JSONArray(trimmed) else JSONObject(trimmed).optJSONArray("vegetables") ?: JSONArray()
            return buildList {
                for (i in 0 until arr.length()) {
                    when (val el = arr.opt(i)) {
                        is String -> if (el.isNotBlank()) add(VegetableItem(name = el.trim(), unit = "Kg", rateDivisor = 10))
                        is JSONObject -> {
                            val n = el.optString("name", "").trim()
                            if (n.isNotEmpty()) {
                                val u = el.optString("unit", "Kg").ifBlank { "Kg" }
                                val d = el.optInt("rate_divisor", if (u.equals("Kg", ignoreCase = true)) 10 else 1)
                                val loc = el.optString("local_name", "").trim()
                                var img = el.optString("image_icon", el.optString("image", "")).trim()
                                val b64 = el.optString("image_base64", "").trim()
                                if (b64.isNotEmpty()) {
                                    runCatching {
                                        val bytes = Base64.decode(b64, Base64.DEFAULT)
                                        val dir = File(context.filesDir, "veg_images").apply { if (!exists()) mkdirs() }
                                        val safeSlug = n.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(24)
                                        val outFile = File(dir, "veg_${safeSlug}_${System.currentTimeMillis()}.jpg")
                                        outFile.writeBytes(bytes)
                                        img = outFile.absolutePath
                                    }
                                }
                                add(VegetableItem(name = n, unit = u, rateDivisor = d, localName = loc, imageIcon = img))
                            }
                        }
                    }
                }
            }
        }
        return trimmed.lines().flatMap { line ->
            val cleanLine = line.trim()
            if (cleanLine.isEmpty()) emptyList()
            else if (cleanLine.contains(",") && !cleanLine.split(",")[1].trim().equals("Kg", true) && !cleanLine.split(",")[1].trim().equals("Qty", true)) {
                cleanLine.split(",").mapNotNull { token ->
                    val n = token.trim()
                    if (n.isEmpty()) null else VegetableItem(name = n, unit = "Kg", rateDivisor = 10)
                }
            } else {
                val parts = cleanLine.split(",")
                val n = parts[0].trim()
                if (n.isEmpty() || n.equals("name", ignoreCase = true) || n.equals("vegetable", ignoreCase = true)) emptyList()
                else {
                    val u = parts.getOrNull(1)?.trim()?.ifBlank { "Kg" } ?: "Kg"
                    val d = parts.getOrNull(2)?.trim()?.toIntOrNull() ?: if (u.equals("Kg", ignoreCase = true)) 10 else 1
                    val img = parts.getOrNull(3)?.trim().orEmpty()
                    val loc = parts.getOrNull(4)?.trim().orEmpty()
                    listOf(VegetableItem(name = n, unit = u, rateDivisor = d, localName = loc, imageIcon = img))
                }
            }
        }
    }

    val vegFilePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            try {
                val text = context.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                val items = parseBulkVegetablesText(text)
                if (items.isEmpty()) {
                    Toast.makeText(context, "No valid vegetable entries found in file", Toast.LENGTH_LONG).show()
                } else {
                    val count = db.bulkUpsertVegetables(items)
                    vegCatalog = db.getVegetables()
                    Toast.makeText(context, "Imported $count vegetable(s) into catalog!", Toast.LENGTH_LONG).show()
                }
            } catch (e: Exception) {
                Toast.makeText(context, "Catalog import failed: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    val masterFilePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            try {
                val text = context.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                val sum = db.importMasterBundleJson(text)
                settings = db.getSettings()
                val msg = "Synced: ${sum.farmerCount} farmers, ${sum.buyerCount} buyers, ${sum.vegetableCount} vegs, ${sum.buyerLedgerCount} buyer ledgers, ${sum.farmerLedgerCount} farmer ledgers"
                lanMessage = msg
                Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
            } catch (e: Exception) {
                lanMessage = "Import failed: ${e.message}"
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("LAN Sync & Export", fontWeight = FontWeight.ExtraBold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MandiColors.Primary, titleContentColor = Color.White)
            )
        },
        bottomBar = {
            MandiBottomNavBar(
                currentScreen = AppScreen.DATA_EXPORT,
                onNavigate = onNavigate
            )
        }
    ) { pad ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MandiColors.Bg)
                .padding(pad)
                .consumeWindowInsets(pad)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Direct Wi-Fi / LAN Sync Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, MandiColors.Divider),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    MandiSectionHeader(
                        title = "SYNC OVER SAME WI-FI / LAN",
                        icon = Icons.Default.Wifi
                    )
                    Text(
                        "Send bills directly to Desktop MandiCRM when phone and PC are on the same Wi-Fi/LAN.",
                        fontSize = 13.sp,
                        color = MandiColors.TextSub
                    )
                    OutlinedTextField(
                        value = lanUrl,
                        onValueChange = { lanUrl = it },
                        label = { Text("Desktop PC URL (from PC → Settings → Mobile Sync)", fontWeight = FontWeight.SemiBold) },
                        textStyle = TextStyle(fontSize = 15.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = MandiColors.Primary,
                            unfocusedBorderColor = MandiColors.Border
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = lanPin,
                            onValueChange = { lanPin = it },
                            label = { Text("LAN Sync PIN", fontWeight = FontWeight.SemiBold) },
                            textStyle = tabularStyle(TextStyle(fontSize = 15.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text)),
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = MandiColors.Primary,
                                unfocusedBorderColor = MandiColors.Border
                            ),
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = exportDate,
                            onValueChange = { exportDate = it },
                            label = { Text("Bill Date", fontWeight = FontWeight.SemiBold) },
                            textStyle = tabularStyle(TextStyle(fontSize = 15.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text)),
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = MandiColors.Primary,
                                unfocusedBorderColor = MandiColors.Border
                            ),
                            modifier = Modifier.weight(1.2f)
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        StatusBadge(
                            text = "Bills for $exportDate: ${bills.size}",
                            containerColor = MandiColors.EmeraldSoft,
                            contentColor = MandiColors.Emerald
                        )
                        StatusBadge(
                            text = "Aawak: ${aawakEntries.size}",
                            containerColor = MandiColors.PrimarySoft,
                            contentColor = MandiColors.Primary
                        )
                    }

                    Button(
                        onClick = {
                            if (bills.isEmpty()) {
                                Toast.makeText(context, "No bills for $exportDate", Toast.LENGTH_SHORT).show()
                                return@Button
                            }
                            val updated = settings.copy(lanServerUrl = lanUrl.trim(), lanSyncPin = lanPin.trim())
                            db.saveSettings(updated)
                            settings = updated
                            isSyncing = true
                            lanMessage = "Sending ${bills.size} bill(s) to $lanUrl..."
                            scope.launch {
                                val res = LanSyncClient.pushBillsOverLan(lanUrl, lanPin, exportDate, activeStaff, bills)
                                isSyncing = false
                                res.onSuccess { msg ->
                                    lanMessage = msg
                                    Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
                                }.onFailure { err ->
                                    lanMessage = err.message ?: "Sync failed"
                                    Toast.makeText(context, lanMessage, Toast.LENGTH_LONG).show()
                                }
                            }
                        },
                        enabled = !isSyncing,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                        modifier = Modifier.fillMaxWidth().height(52.dp)
                    ) {
                        Icon(Icons.Default.CloudUpload, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text(if (isSyncing) "SYNCING..." else "PUSH BILLS TO PC (WI-FI LAN)", fontWeight = FontWeight.ExtraBold)
                    }

                    OutlinedButton(
                        onClick = {
                            if (aawakEntries.isEmpty()) {
                                Toast.makeText(context, "No Aawak entries for $exportDate", Toast.LENGTH_SHORT).show()
                                return@OutlinedButton
                            }
                            val updated = settings.copy(lanServerUrl = lanUrl.trim(), lanSyncPin = lanPin.trim())
                            db.saveSettings(updated)
                            settings = updated
                            isSyncing = true
                            lanMessage = "Sending ${aawakEntries.size} Aawak entry(s) to $lanUrl..."
                            scope.launch {
                                val res = LanSyncClient.pushAawakOverLan(lanUrl, lanPin, exportDate, activeStaff, aawakEntries)
                                isSyncing = false
                                res.onSuccess { msg ->
                                    lanMessage = msg
                                    Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
                                }.onFailure { err ->
                                    lanMessage = err.message ?: "Aawak sync failed"
                                    Toast.makeText(context, lanMessage, Toast.LENGTH_LONG).show()
                                }
                            }
                        },
                        enabled = !isSyncing,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, MandiColors.Border),
                        modifier = Modifier.fillMaxWidth().height(48.dp)
                    ) {
                        Icon(Icons.Default.LocalShipping, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text(if (isSyncing) "SYNCING..." else "PUSH AAWAK TO PC (WI-FI LAN)", fontWeight = FontWeight.ExtraBold)
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                val updated = settings.copy(lanServerUrl = lanUrl.trim(), lanSyncPin = lanPin.trim())
                                db.saveSettings(updated)
                                settings = updated
                                isSyncing = true
                                lanMessage = "Syncing masters & ledgers from $lanUrl..."
                                scope.launch {
                                    val res = LanSyncClient.syncMastersAndLedgers(db, lanUrl, lanPin)
                                    isSyncing = false
                                    res.onSuccess { sum ->
                                        settings = db.getSettings()
                                        vegCatalog = db.getVegetables()
                                        lanMessage = "Synced ${sum.farmerCount} farmers, ${sum.buyerCount} buyers, ${sum.vegetableCount} vegs, ${sum.buyerLedgerCount} buyer ledgers, ${sum.farmerLedgerCount} farmer ledgers"
                                        Toast.makeText(context, "Masters & Ledgers synced!", Toast.LENGTH_SHORT).show()
                                    }.onFailure { err ->
                                        lanMessage = err.message ?: "Sync failed"
                                    }
                                }
                            },
                            enabled = !isSyncing,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, MandiColors.Border),
                            modifier = Modifier.weight(1.25f).height(46.dp)
                        ) {
                            Icon(Icons.Default.Sync, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Sync Masters & Ledgers", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                        OutlinedButton(
                            onClick = { masterFilePicker.launch(arrayOf("application/json", "*/*")) },
                            enabled = !isSyncing,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, MandiColors.Border),
                            modifier = Modifier.weight(1f).height(46.dp)
                        ) {
                            Icon(Icons.Default.FolderOpen, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Load Setup File", fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    if (lanMessage.isNotEmpty()) {
                        val isError = lanMessage.contains("failed", ignoreCase = true) || lanMessage.contains("error", ignoreCase = true)
                        Surface(
                            color = if (isError) MandiColors.DangerSoft else MandiColors.EmeraldSoft,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                lanMessage,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (isError) MandiColors.Danger else MandiColors.Emerald,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }
                }
            }

            // Offline File Export Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, MandiColors.Divider),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    MandiSectionHeader(
                        title = "OFFLINE FILE EXPORT (WHATSAPP / EMAIL)",
                        icon = Icons.Default.Share
                    )
                    Text(
                        "Export daily bills to import manually into Desktop MandiCRM → Transactions Entry → Import Staff Data.",
                        fontSize = 13.sp,
                        color = MandiColors.TextSub
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(
                            onClick = {
                                if (bills.isEmpty()) {
                                    Toast.makeText(context, "No bills for $exportDate", Toast.LENGTH_SHORT).show()
                                } else {
                                    val file = SyncAndPdfExporter.exportJsonForDesktop(context, exportDate, activeStaff, bills)
                                    SyncAndPdfExporter.shareFile(context, file, "application/json", "Share Desktop Sync JSON")
                                }
                            },
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1f).height(50.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary)
                        ) {
                            Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("EXPORT JSON", fontWeight = FontWeight.ExtraBold)
                        }
                        OutlinedButton(
                            onClick = {
                                if (bills.isEmpty()) {
                                    Toast.makeText(context, "No bills for $exportDate", Toast.LENGTH_SHORT).show()
                                } else {
                                    val file = SyncAndPdfExporter.exportCsvForDesktop(context, exportDate, bills)
                                    SyncAndPdfExporter.shareFile(context, file, "text/csv", "Share Desktop Sync CSV")
                                }
                            },
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MandiColors.Border),
                            modifier = Modifier.weight(1f).height(50.dp)
                        ) {
                            Text("EXPORT CSV", fontWeight = FontWeight.ExtraBold)
                        }
                    }

                    OutlinedButton(
                        onClick = {
                            if (aawakEntries.isEmpty()) {
                                Toast.makeText(context, "No Aawak entries for $exportDate", Toast.LENGTH_SHORT).show()
                            } else {
                                val file = SyncAndPdfExporter.exportAawakJsonForDesktop(context, exportDate, activeStaff, aawakEntries)
                                SyncAndPdfExporter.shareFile(context, file, "application/json", "Share Desktop Aawak JSON")
                            }
                        },
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, MandiColors.Border),
                        modifier = Modifier.fillMaxWidth().height(48.dp)
                    ) {
                        Icon(Icons.Default.LocalShipping, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("EXPORT AAWAK JSON", fontWeight = FontWeight.ExtraBold)
                    }
                }
            }

            // Manage Vegetable Catalog & Bulk Import Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, MandiColors.Divider),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    MandiSectionHeader(
                        title = "MANAGE VEGETABLE CATALOG",
                        icon = Icons.Default.Inventory2
                    )
                    Text(
                        "Manage your local vegetable catalog (${vegCatalog.size} saved) or bulk import from CSV / JSON / TXT or pasted list.",
                        fontSize = 13.sp,
                        color = MandiColors.TextSub
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Button(
                            onClick = { showManageVegDialog = true },
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary),
                            modifier = Modifier.weight(1f).height(46.dp)
                        ) {
                            Icon(Icons.Default.EditNote, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Manage (${vegCatalog.size})", fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                        }
                        OutlinedButton(
                            onClick = { vegFilePicker.launch(arrayOf("text/*", "application/json", "*/*")) },
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MandiColors.Border),
                            modifier = Modifier.weight(1f).height(46.dp)
                        ) {
                            Icon(Icons.Default.UploadFile, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Import File", fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedButton(
                            onClick = { showBulkPasteDialog = true },
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MandiColors.Border),
                            modifier = Modifier.weight(1f).height(44.dp)
                        ) {
                            Icon(Icons.Default.ContentPaste, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Paste Bulk List", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                        OutlinedButton(
                            onClick = {
                                val items = VegetableCatalog.commonIndianVegetables.map {
                                    VegetableItem(name = it.name, unit = "Kg", rateDivisor = 10)
                                }
                                val count = db.bulkUpsertVegetables(items)
                                vegCatalog = db.getVegetables()
                                Toast.makeText(context, "Loaded $count Indian vegetables!", Toast.LENGTH_SHORT).show()
                            },
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MandiColors.Emerald),
                            modifier = Modifier.weight(1f).height(44.dp)
                        ) {
                            Text("+45 Indian Vegs", fontWeight = FontWeight.Bold, fontSize = 12.sp, color = MandiColors.Emerald)
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedButton(
                            onClick = {
                                if (vegCatalog.isEmpty()) {
                                    Toast.makeText(context, "No saved vegetables to export", Toast.LENGTH_SHORT).show()
                                } else {
                                    val file = SyncAndPdfExporter.exportVegetableCatalogJson(context, vegCatalog)
                                    SyncAndPdfExporter.shareFile(context, file, "application/json", "Export Vegetable Catalog (With Images)")
                                }
                            },
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MandiColors.Primary),
                            modifier = Modifier.weight(1f).height(44.dp)
                        ) {
                            Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(16.dp), tint = MandiColors.Primary)
                            Spacer(Modifier.width(5.dp))
                            Text("Export Catalog (Img)", fontWeight = FontWeight.Bold, fontSize = 11.5.sp, color = MandiColors.Primary)
                        }
                        OutlinedButton(
                            onClick = {
                                if (vegCatalog.isEmpty()) {
                                    Toast.makeText(context, "No saved vegetables to export", Toast.LENGTH_SHORT).show()
                                } else {
                                    val file = SyncAndPdfExporter.exportVegetableCatalogCsv(context, vegCatalog)
                                    SyncAndPdfExporter.shareFile(context, file, "text/csv", "Export Vegetable Catalog CSV")
                                }
                            },
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MandiColors.Border),
                            modifier = Modifier.weight(0.85f).height(44.dp)
                        ) {
                            Text("Export CSV", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                    }
                }
            }
        }
    }

    if (showManageVegDialog) {
        var newVegName by remember { mutableStateOf("") }
        var newVegDiv by remember { mutableStateOf(10) }
        var newVegIcon by remember { mutableStateOf("") }
        var filterQuery by remember { mutableStateOf("") }
        val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
            if (uri != null) {
                runCatching {
                    val dir = File(context.filesDir, "veg_images").apply { if (!exists()) mkdirs() }
                    val outFile = File(dir, "veg_${System.currentTimeMillis()}.jpg")
                    context.contentResolver.openInputStream(uri)?.use { inp ->
                        FileOutputStream(outFile).use { out -> inp.copyTo(out) }
                    }
                    newVegIcon = outFile.absolutePath
                }.onFailure {
                    Toast.makeText(context, "Could not load image: ${it.message}", Toast.LENGTH_SHORT).show()
                }
            }
        }
        val filteredVegs = remember(vegCatalog, filterQuery) {
            val q = filterQuery.trim().lowercase()
            vegCatalog.filter { q.isEmpty() || it.name.lowercase().contains(q) }
        }
        AlertDialog(
            onDismissRequest = { showManageVegDialog = false },
            title = { Text("Vegetable Catalog (${vegCatalog.size})", fontWeight = FontWeight.ExtraBold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = newVegName,
                            onValueChange = { newVegName = it },
                            label = { Text("Add / Update Veg") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        Button(
                            onClick = {
                                val clean = newVegName.trim()
                                if (clean.isNotEmpty()) {
                                    db.bulkUpsertVegetables(listOf(
                                        VegetableItem(
                                            name = clean,
                                            unit = if (newVegDiv == 10) "Kg" else "Qty",
                                            rateDivisor = newVegDiv,
                                            imageIcon = newVegIcon
                                        )
                                    ))
                                    vegCatalog = db.getVegetables()
                                    newVegName = ""
                                    newVegIcon = ""
                                }
                            },
                            modifier = Modifier.height(50.dp)
                        ) { Text("Add") }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        FilterChip(selected = newVegDiv == 10, onClick = { newVegDiv = 10 }, label = { Text("Per 10Kg") })
                        FilterChip(selected = newVegDiv == 1, onClick = { newVegDiv = 1 }, label = { Text("Per 1 Qty/Kg") })
                        OutlinedButton(
                            onClick = { photoPicker.launch("image/*") },
                            contentPadding = PaddingValues(horizontal = 8.dp),
                            modifier = Modifier.height(32.dp)
                        ) {
                            Text(if (newVegIcon.startsWith("/")) "✓ Photo" else "📷 Photo", fontSize = 11.sp)
                        }
                    }
                    val quickIcons = listOf("🍅", "🥔", "🧅", "🌶️", "🍆", "🫛", "🥬", "🥦", "🥕", "🥒", "🍈", "🎃", "🫑", "🌿", "🫚", "🧄", "🍋", "🌽", "🍌", "🥭", "🍄")
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(quickIcons) { ico ->
                            val sel = newVegIcon == ico
                            Surface(
                                color = if (sel) MandiColors.PrimarySoft else MandiColors.CardMuted,
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(if (sel) 1.5.dp else 1.dp, if (sel) MandiColors.Primary else MandiColors.Divider),
                                modifier = Modifier.clickable { newVegIcon = if (sel) "" else ico }
                            ) {
                                Text(ico, fontSize = 18.sp, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
                            }
                        }
                    }
                    OutlinedTextField(
                        value = filterQuery,
                        onValueChange = { filterQuery = it },
                        placeholder = { Text("Search saved...") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    LazyColumn(modifier = Modifier.fillMaxWidth().heightIn(max = 200.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(filteredVegs, key = { it.name }) { v ->
                            val vis = VegetableCatalog.visualFor(v.name)
                            Surface(color = MandiColors.CardMuted, shape = RoundedCornerShape(8.dp), border = BorderStroke(1.dp, MandiColors.Divider)) {
                                Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    VegAvatar(visual = vis, imagePathOrIcon = v.imageIcon, size = 34.dp)
                                    Spacer(Modifier.width(8.dp))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(v.name, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                        Text("${v.unit} (/${v.rateDivisor})", fontSize = 11.sp, color = MandiColors.TextSub)
                                    }
                                    IconButton(onClick = {
                                        db.deleteVegetable(v.name)
                                        vegCatalog = db.getVegetables()
                                    }) {
                                        Icon(Icons.Default.Delete, contentDescription = "Delete", tint = MandiColors.Danger, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showManageVegDialog = false }) { Text("Done", fontWeight = FontWeight.Bold) }
            }
        )
    }

    if (showBulkPasteDialog) {
        var bulkText by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showBulkPasteDialog = false },
            title = { Text("Bulk Import Vegetables", fontWeight = FontWeight.ExtraBold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Format: Name,Unit,Divisor,VisualIcon (e.g. Tomato,Kg,10,🍅) or one name per line, or JSON with image_icon:",
                        fontSize = 12.sp,
                        color = MandiColors.TextSub
                    )
                    OutlinedTextField(
                        value = bulkText,
                        onValueChange = { bulkText = it },
                        placeholder = { Text("Tomato,Kg,10,🍅\nPotato,Kg,10,🥔\nOnion,Kg,10,🧅\nKarvand,Kg,10,🫐") },
                        minLines = 5,
                        maxLines = 8,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    val items = parseBulkVegetablesText(bulkText)
                    if (items.isEmpty()) {
                        Toast.makeText(context, "Enter at least one vegetable name", Toast.LENGTH_SHORT).show()
                    } else {
                        val count = db.bulkUpsertVegetables(items)
                        vegCatalog = db.getVegetables()
                        showBulkPasteDialog = false
                        Toast.makeText(context, "Imported $count vegetable(s)!", Toast.LENGTH_LONG).show()
                    }
                }) { Text("Import All", fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                TextButton(onClick = { showBulkPasteDialog = false }) { Text("Cancel") }
            }
        )
    }
}
