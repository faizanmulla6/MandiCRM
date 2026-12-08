package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.export.LanSyncClient
import kotlinx.coroutines.launch
import java.util.Locale
import kotlin.math.abs

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerSummaryScreen(
    db: MandiDatabase,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var syncTick by remember { mutableIntStateOf(0) }
    var isSyncing by remember { mutableStateOf(false) }
    var activeTab by remember { mutableStateOf("buyer") } // "buyer" or "farmer"
    var search by remember { mutableStateOf("") }

    val lastSyncTime = remember(syncTick) { db.getLastLedgerSyncTime() }

    val syncedBuyers = remember(syncTick, search) {
        db.getSyncedBuyerLedgers(search)
            .filter { abs(it.closingBalance) > 0.009 }
    }
    val syncedFarmers = remember(syncTick, search) {
        db.getSyncedFarmerLedgers(search)
            .filter { abs(it.closingBalance) > 0.009 }
    }

    fun triggerOneClickSync() {
        isSyncing = true
        scope.launch {
            val res = LanSyncClient.syncMastersAndLedgers(db)
            isSyncing = false
            res.onSuccess { sum ->
                syncTick++
                Toast.makeText(
                    context,
                    "Synced ${sum.buyerLedgerCount} buyer & ${sum.farmerLedgerCount} farmer ledgers + masters",
                    Toast.LENGTH_LONG
                ).show()
            }.onFailure { err ->
                Toast.makeText(context, err.message ?: "Sync failed", Toast.LENGTH_LONG).show()
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text("Ledger Summaries", fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                },
                actions = {
                    IconButton(enabled = !isSyncing, onClick = { triggerOneClickSync() }) {
                        if (isSyncing) {
                            CircularProgressIndicator(
                                color = Color.White,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(20.dp)
                            )
                        } else {
                            Icon(Icons.Default.Sync, contentDescription = "Sync Masters & Ledgers", tint = Color.White)
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MandiColors.Primary,
                    titleContentColor = Color.White
                )
            )
        }
    ) { pad ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MandiColors.Bg)
                .padding(pad)
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            MandiSegmentedToggle(
                options = listOf(
                    SegmentedOption("buyer", "📒 Buyer Ledger (${syncedBuyers.size})"),
                    SegmentedOption("farmer", "🌾 Farmer Ledger (${syncedFarmers.size})")
                ),
                selectedValue = activeTab,
                onSelect = { activeTab = it },
                height = 46.dp
            )

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (lastSyncTime.isNotEmpty()) "Last Sync: $lastSyncTime" else "Last Sync: Not synced yet",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MandiColors.TextSub
                )
            }

            VisualSearchBar(
                value = search,
                onValueChange = { search = it },
                placeholder = if (activeTab == "buyer") "Search Buyer name..." else "Search Farmer name..."
            )

            if (activeTab == "buyer") {
                val totalClosing = syncedBuyers.sumOf { it.closingBalance }
                Card(
                    colors = CardDefaults.cardColors(containerColor = MandiColors.Primary),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            "${syncedBuyers.size} Buyers",
                            color = Color(0xFFDBEAFE),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            "₹ ${String.format(Locale.US, "%.2f", totalClosing)}",
                            color = Color.White,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.ExtraBold
                        )
                    }
                }

                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                    if (syncedBuyers.isEmpty()) {
                        item {
                            EmptyStateCard(
                                icon = Icons.Default.Sync,
                                title = "No Non-Zero Buyer Balances",
                                subtitle = "Tap Sync at top-right to pull Desktop Buyer & Farmer Ledgers + Masters."
                            )
                        }
                        item {
                            Button(
                                onClick = { triggerOneClickSync() },
                                enabled = !isSyncing,
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary),
                                modifier = Modifier.fillMaxWidth().height(48.dp)
                            ) {
                                Icon(Icons.Default.Sync, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text(if (isSyncing) "SYNCING..." else "SYNC MASTERS & LEDGERS (1-CLICK)", fontWeight = FontWeight.ExtraBold)
                            }
                        }
                    } else {
                        items(syncedBuyers, key = { "DB_${it.id}_${it.name}" }) { row ->
                            Card(
                                colors = CardDefaults.cardColors(containerColor = Color.White),
                                border = BorderStroke(1.dp, MandiColors.Divider),
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 14.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        row.name,
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 15.sp,
                                        color = MandiColors.Text,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Text(
                                        "₹ ${String.format(Locale.US, "%.2f", row.closingBalance)}",
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 15.5.sp,
                                        color = if (row.closingBalance >= 0) MandiColors.Primary else MandiColors.Emerald
                                    )
                                }
                            }
                        }
                    }
                }
            } else {
                val totalClosing = syncedFarmers.sumOf { it.closingBalance }
                Card(
                    colors = CardDefaults.cardColors(containerColor = MandiColors.Emerald),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            "${syncedFarmers.size} Farmers",
                            color = Color(0xFFD1FAE5),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            "₹ ${String.format(Locale.US, "%.2f", totalClosing)}",
                            color = Color.White,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.ExtraBold
                        )
                    }
                }

                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                    if (syncedFarmers.isEmpty()) {
                        item {
                            EmptyStateCard(
                                icon = Icons.Default.Sync,
                                title = "No Non-Zero Farmer Balances",
                                subtitle = "Tap Sync at top-right to pull Desktop Buyer & Farmer Ledgers + Masters."
                            )
                        }
                        item {
                            Button(
                                onClick = { triggerOneClickSync() },
                                enabled = !isSyncing,
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                                modifier = Modifier.fillMaxWidth().height(48.dp)
                            ) {
                                Icon(Icons.Default.Sync, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text(if (isSyncing) "SYNCING..." else "SYNC MASTERS & LEDGERS (1-CLICK)", fontWeight = FontWeight.ExtraBold)
                            }
                        }
                    } else {
                        items(syncedFarmers, key = { "DF_${it.id}_${it.name}" }) { row ->
                            Card(
                                colors = CardDefaults.cardColors(containerColor = Color.White),
                                border = BorderStroke(1.dp, MandiColors.Divider),
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 14.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        row.name,
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 15.sp,
                                        color = MandiColors.Text,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Text(
                                        "₹ ${String.format(Locale.US, "%.2f", row.closingBalance)}",
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 15.5.sp,
                                        color = MandiColors.Emerald
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
