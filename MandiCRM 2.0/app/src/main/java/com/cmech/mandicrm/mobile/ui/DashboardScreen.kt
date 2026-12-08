package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.LoggedInUser
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.export.LanSyncClient
import com.cmech.mandicrm.mobile.printer.BluetoothThermalPrinter
import kotlinx.coroutines.launch
import java.util.Locale

enum class AppScreen {
    DASHBOARD, BUYER_BILL, AAWAK_ENTRY, SAVED_BILLS, FARMER_REPORT, LEDGER_SUMMARY, DATA_EXPORT, PRINTER_SETUP
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardScreen(
    db: MandiDatabase,
    activeUser: LoggedInUser,
    onNavigate: (AppScreen) -> Unit,
    onLogout: () -> Unit
) {
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val activeStaff = activeUser.displayName
    var showLogoutConfirm by remember { mutableStateOf(false) }
    var draftRefreshTick by remember { mutableIntStateOf(0) }
    var isSyncingAll by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    var settings by remember { mutableStateOf(db.getSettings()) }
    val today = remember { db.todayISO() }
    val todayBills = remember { db.listBills(dateFilter = today) }
    val todayAawakCount = remember(today) { db.listAawakEntries(today).size }
    val activeDraft = remember(draftRefreshTick) { db.getBillDraft() }
    val todayTotal = remember(todayBills) { todayBills.sumOf { it.grandTotal } }
    val todayBags = remember(todayBills) { todayBills.sumOf { it.totalBags } }
    val cashTotal = remember(todayBills) { todayBills.filter { it.paymentMode == "Cash" }.sumOf { it.grandTotal } }
    val khataTotal = remember(todayBills) { todayBills.filter { it.paymentMode == "Khata" }.sumOf { it.grandTotal } }
    val recentBills = remember(todayBills) { todayBills.take(4) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        MandiBrandLogo(size = 38.dp)
                        Column {
                            Text(
                                text = settings.shopName,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 15.5.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${activeUser.displayName} (@${activeUser.username})",
                                fontSize = 12.sp,
                                color = Color(0xFFDBEAFE)
                            )
                        }
                    }
                },
                actions = {
                    IconButton(
                        enabled = !isSyncingAll,
                        onClick = {
                            isSyncingAll = true
                            scope.launch {
                                val res = LanSyncClient.syncMastersAndLedgers(db)
                                isSyncingAll = false
                                res.onSuccess { sum ->
                                    settings = db.getSettings()
                                    Toast.makeText(
                                        context,
                                        "Synced ${sum.farmerCount} farmers, ${sum.buyerCount} buyers, ${sum.vegetableCount} vegs, ${sum.buyerLedgerCount} buyer & ${sum.farmerLedgerCount} farmer ledgers",
                                        Toast.LENGTH_LONG
                                    ).show()
                                }.onFailure { err ->
                                    Toast.makeText(
                                        context,
                                        err.message ?: "Sync failed. Check LAN URL & PIN in Export/Sync.",
                                        Toast.LENGTH_LONG
                                    ).show()
                                }
                            }
                        }
                    ) {
                        if (isSyncingAll) {
                            CircularProgressIndicator(
                                color = Color.White,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(20.dp)
                            )
                        } else {
                            Icon(
                                Icons.Default.Sync,
                                contentDescription = "Sync Masters & Ledgers",
                                tint = Color.White
                            )
                        }
                    }
                    IconButton(onClick = { showLogoutConfirm = true }) {
                        Icon(
                            Icons.AutoMirrored.Filled.Logout,
                            contentDescription = "Logout",
                            tint = Color.White
                        )
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MandiColors.Primary,
                    titleContentColor = Color.White
                )
            )
        },
        bottomBar = {
            MandiBottomNavBar(
                currentScreen = AppScreen.DASHBOARD,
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
                .verticalScroll(rememberScrollState())
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Unsaved Draft Resume Banner
            if (activeDraft != null) {
                val draftTotal = activeDraft.items.sumOf { it.amount }
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MandiColors.AmberSoft),
                    border = BorderStroke(1.dp, MandiColors.Amber.copy(alpha = 0.45f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onNavigate(AppScreen.BUYER_BILL) }
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Surface(
                            color = MandiColors.Amber.copy(alpha = 0.16f),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.size(42.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Default.EditNote, contentDescription = null, tint = MandiColors.Amber)
                            }
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Unsaved Bill Draft",
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 14.5.sp,
                                color = MandiColors.Text
                            )
                            Text(
                                text = buildString {
                                    if (activeDraft.buyerName.isNotBlank()) append("${activeDraft.buyerName} • ")
                                    append("${activeDraft.items.size} item(s)")
                                    if (draftTotal > 0) append(" • ₹${String.format(Locale.US, "%.0f", draftTotal)}")
                                },
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = MandiColors.TextSub,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Button(
                            onClick = { onNavigate(AppScreen.BUYER_BILL) },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Amber)
                        ) {
                            Text("Resume", fontSize = 12.5.sp, fontWeight = FontWeight.ExtraBold)
                        }
                        IconButton(
                            onClick = {
                                db.clearBillDraft()
                                draftRefreshTick++
                            },
                            modifier = Modifier.size(34.dp)
                        ) {
                            Icon(Icons.Default.Close, contentDescription = "Discard Draft", tint = MandiColors.TextSub, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }

            // Today's Hero Overview Card
            Card(
                shape = RoundedCornerShape(18.dp),
                elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            Brush.horizontalGradient(
                                listOf(MandiColors.Primary, MandiColors.PrimaryMid)
                            )
                        )
                        .padding(18.dp)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "TODAY • $today",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.ExtraBold,
                                letterSpacing = 0.5.sp,
                                color = Color(0xFFDBEAFE)
                            )
                            Surface(color = Color.White.copy(alpha = 0.18f), shape = RoundedCornerShape(999.dp)) {
                                Text(
                                    text = "${todayBills.size} Bills • $todayBags Bags",
                                    style = tabularStyle(
                                        TextStyle(color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.ExtraBold)
                                    ),
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                )
                            }
                        }
                        Text(
                            text = "₹ ${String.format(Locale.US, "%.2f", todayTotal)}",
                            style = tabularStyle(
                                TextStyle(fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                            )
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Surface(color = MandiColors.EmeraldSoft, shape = RoundedCornerShape(8.dp)) {
                                Text(
                                    "Cash: ₹${String.format(Locale.US, "%.0f", cashTotal)}",
                                    style = tabularStyle(
                                        TextStyle(color = MandiColors.Emerald, fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp)
                                    ),
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                )
                            }
                            Surface(color = MandiColors.AmberSoft, shape = RoundedCornerShape(8.dp)) {
                                Text(
                                    "Khata: ₹${String.format(Locale.US, "%.0f", khataTotal)}",
                                    style = tabularStyle(
                                        TextStyle(color = MandiColors.Amber, fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp)
                                    ),
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                )
                            }
                        }
                    }
                }
            }

            // Primary Action: New Buyer Bill (High-contrast prominent CTA)
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MandiColors.Emerald),
                elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        onNavigate(AppScreen.BUYER_BILL)
                    }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 18.dp, vertical = 18.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Surface(
                        color = Color.White.copy(alpha = 0.22f),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.size(52.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Default.AddShoppingCart, contentDescription = null, tint = Color.White, modifier = Modifier.size(28.dp))
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            if (activeDraft != null) "CONTINUE / NEW BUYER BILL" else "NEW BUYER BILL",
                            fontSize = 17.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = Color.White
                        )
                        Text(
                            "Fast Cash / Khata • +, × Keypad • Thermal Print",
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Medium,
                            color = Color(0xFFD1FAE5)
                        )
                    }
                    Icon(Icons.Default.ChevronRight, contentDescription = null, tint = Color.White, modifier = Modifier.size(28.dp))
                }
            }

            // 2-Column Secondary Actions Grid
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                DashboardGridCard(
                    title = "Saved Bills",
                    subtitle = "${todayBills.size} today • Edit / Print",
                    icon = Icons.AutoMirrored.Filled.ReceiptLong,
                    accent = MandiColors.Primary,
                    modifier = Modifier.weight(1f),
                    onClick = { onNavigate(AppScreen.SAVED_BILLS) }
                )
                DashboardGridCard(
                    title = "Farmer Report",
                    subtitle = "Bags, Qty & Sales",
                    icon = Icons.Default.Assessment,
                    accent = MandiColors.Amber,
                    modifier = Modifier.weight(1f),
                    onClick = { onNavigate(AppScreen.FARMER_REPORT) }
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                DashboardGridCard(
                    title = "LAN Sync & Export",
                    subtitle = "Push to PC • JSON/CSV",
                    icon = Icons.Default.Sync,
                    accent = MandiColors.Violet,
                    modifier = Modifier.weight(1f),
                    onClick = { onNavigate(AppScreen.DATA_EXPORT) }
                )
                DashboardGridCard(
                    title = "Printer Setup",
                    subtitle = "${settings.printerName.ifBlank { "PDF Mode" }} • ${settings.printerPaperWidth}",
                    icon = Icons.Default.Print,
                    accent = MandiColors.Emerald,
                    modifier = Modifier.weight(1f),
                    onClick = { onNavigate(AppScreen.PRINTER_SETUP) }
                )
            }

            // Aawak Entry Button (below the 4 cards)
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MandiColors.Primary.copy(alpha = 0.35f)),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onNavigate(AppScreen.AAWAK_ENTRY) }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Surface(
                        color = MandiColors.PrimarySoft,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.size(44.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Default.LocalShipping, contentDescription = null, tint = MandiColors.Primary, modifier = Modifier.size(24.dp))
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "Aawak Entry (Arrival Stock)",
                            fontSize = 15.5.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = MandiColors.Text
                        )
                        Text(
                            "$todayAawakCount today • Vehicle, Farmer & Bags",
                            fontSize = 12.5.sp,
                            color = MandiColors.TextSub
                        )
                    }
                    Icon(Icons.Default.ChevronRight, contentDescription = null, tint = MandiColors.Primary, modifier = Modifier.size(24.dp))
                }
            }

            // Ledger Summaries (Buyer & Farmer)
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.5.dp, MandiColors.Amber.copy(alpha = 0.35f)),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onNavigate(AppScreen.LEDGER_SUMMARY) }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Surface(
                        color = MandiColors.AmberSoft,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.size(44.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Default.AccountBalanceWallet, contentDescription = null, tint = MandiColors.Amber, modifier = Modifier.size(24.dp))
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "Ledger Summaries (Buyer & Farmer)",
                            fontSize = 15.5.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = MandiColors.Text
                        )
                        Text(
                            "Buyer Cash/Khata & Farmer Totals • PDF",
                            fontSize = 12.5.sp,
                            color = MandiColors.TextSub
                        )
                    }
                    Icon(Icons.Default.ChevronRight, contentDescription = null, tint = MandiColors.Amber, modifier = Modifier.size(24.dp))
                }
            }

            // Quick Recent Bills or Empty State
            if (recentBills.isNotEmpty()) {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, MandiColors.Divider),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("RECENT TODAY", fontSize = 12.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 0.5.sp, color = MandiColors.TextSub)
                            Text(
                                text = "View All →",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = MandiColors.Primary,
                                modifier = Modifier
                                    .clickable { onNavigate(AppScreen.SAVED_BILLS) }
                                    .padding(vertical = 4.dp, horizontal = 4.dp)
                            )
                        }
                        recentBills.forEachIndexed { idx, b ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Text(
                                            b.buyerName,
                                            fontWeight = FontWeight.ExtraBold,
                                            fontSize = 14.5.sp,
                                            color = MandiColors.Text,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f, fill = false)
                                        )
                                        StatusBadge(
                                            text = b.paymentMode.uppercase(Locale.US),
                                            containerColor = if (b.paymentMode == "Cash") MandiColors.EmeraldSoft else MandiColors.AmberSoft,
                                            contentColor = if (b.paymentMode == "Cash") MandiColors.Emerald else MandiColors.Amber
                                        )
                                    }
                                    Text("${b.billNo} • ${b.items.size} items • ${b.totalBags} bags", fontSize = 12.sp, color = MandiColors.TextSub)
                                }
                                Text(
                                    "₹${String.format(Locale.US, "%.0f", b.grandTotal)}",
                                    style = tabularStyle(
                                        TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = MandiColors.Primary)
                                    )
                                )
                                IconButton(onClick = {
                                    val res = BluetoothThermalPrinter.printBill(context, settings, b)
                                    res.onSuccess { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
                                    res.onFailure { Toast.makeText(context, it.message ?: "Print failed", Toast.LENGTH_LONG).show() }
                                }) {
                                    Icon(Icons.Default.Print, contentDescription = "Reprint", tint = MandiColors.Emerald, modifier = Modifier.size(22.dp))
                                }
                            }
                            if (idx < recentBills.lastIndex) HorizontalDivider(color = MandiColors.Divider)
                        }
                    }
                }
            } else {
                EmptyStateCard(
                    icon = Icons.AutoMirrored.Filled.ReceiptLong,
                    title = "No Bills Created Today",
                    subtitle = "Tap New Buyer Bill above to start billing with fast +, × weight calculation.",
                    actionLabel = "Create First Bill",
                    onAction = { onNavigate(AppScreen.BUYER_BILL) }
                )
            }
        }
    }

    if (showLogoutConfirm) {
        AlertDialog(
            onDismissRequest = { showLogoutConfirm = false },
            title = { Text("Logout?", fontWeight = FontWeight.Bold) },
            text = { Text("End session for $activeStaff (@${activeUser.username})?") },
            confirmButton = {
                Button(
                    onClick = {
                        showLogoutConfirm = false
                        onLogout()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Danger)
                ) { Text("Logout") }
            },
            dismissButton = {
                TextButton(onClick = { showLogoutConfirm = false }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun DashboardGridCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    accent: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, MandiColors.Divider),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        modifier = modifier.clickable(onClick = onClick)
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Surface(
                color = accent.copy(alpha = 0.14f),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.size(44.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(icon, contentDescription = null, tint = accent, modifier = Modifier.size(24.dp))
                }
            }
            Text(title, fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = MandiColors.TextSub, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
