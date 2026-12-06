package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.export.LanSyncClient
import com.cmech.mandicrm.mobile.export.SyncAndPdfExporter
import kotlinx.coroutines.launch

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

    val masterFilePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            try {
                val text = context.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                val sum = db.importMasterBundleJson(text)
                settings = db.getSettings()
                val msg = "Imported: ${sum.staffCount} staff, ${sum.farmerCount} farmers, ${sum.buyerCount} buyers, ${sum.vegetableCount} vegs"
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
                                lanMessage = "Pulling masters from $lanUrl..."
                                scope.launch {
                                    val res = LanSyncClient.pullMastersOverLan(lanUrl, lanPin)
                                    isSyncing = false
                                    res.onSuccess { body ->
                                        val sum = db.importMasterBundleJson(body)
                                        settings = db.getSettings()
                                        lanMessage = "Pulled ${sum.farmerCount} farmers, ${sum.buyerCount} buyers, ${sum.vegetableCount} vegs"
                                    }.onFailure { err ->
                                        lanMessage = err.message ?: "Pull failed"
                                    }
                                }
                            },
                            enabled = !isSyncing,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, MandiColors.Border),
                            modifier = Modifier.weight(1f).height(46.dp)
                        ) {
                            Icon(Icons.Default.CloudDownload, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Pull Masters (LAN)", fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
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
        }
    }
}
