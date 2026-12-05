package com.cmech.mandicrm.mobile.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.AawakEntry
import com.cmech.mandicrm.mobile.data.AawakItemEntry
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.util.QtyExprEvaluator
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AawakEntryScreen(
    db: MandiDatabase,
    activeStaff: String,
    onNavigateToExport: () -> Unit,
    onBack: () -> Unit
) {
    val transporters = remember { db.getTransporters() }
    val driverNames = remember(transporters) { transporters.map { it.first } }
    val farmersList = remember { db.getFarmers() }
    val vegList = remember { db.getVegetables().map { it.name } }

    var driverName by remember { mutableStateOf("") }
    var vehicleNo by remember { mutableStateOf("") }
    var rentPaidBy by remember { mutableStateOf("Farmer") }

    var farmerName by remember { mutableStateOf("") }
    var vegName by remember { mutableStateOf("") }
    var bagsText by remember { mutableStateOf("") }
    var rentPerBagText by remember { mutableStateOf("") }

    var draftItems by remember { mutableStateOf<List<AawakItemEntry>>(emptyList()) }
    var savedEntries by remember { mutableStateOf(db.listAawakEntries(db.todayISO())) }
    var statusMsg by remember { mutableStateOf<String?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    val parsedBags = bagsText.trim().toIntOrNull() ?: 0
    val parsedRentPerBag = rentPerBagText.trim().toDoubleOrNull() ?: 0.0
    val liveLotTotal = QtyExprEvaluator.round2(parsedBags * parsedRentPerBag)

    val totalDraftBags = draftItems.sumOf { it.bags }
    val totalDraftRent = QtyExprEvaluator.round2(draftItems.sumOf { it.totalAmount })

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Aawak Entry (Arrival)", fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                        Text("Staff: $activeStaff • ${db.todayISO()}", fontSize = 12.sp, color = MandiColors.TextSub)
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    TextButton(onClick = onNavigateToExport) {
                        Icon(Icons.Default.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Sync", fontWeight = FontWeight.Bold)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White)
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(MandiColors.Bg)
                .padding(padding)
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (!errorMsg.isNullOrBlank()) {
                item {
                    Surface(
                        color = MandiColors.DangerSoft,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, MandiColors.Danger.copy(alpha = 0.3f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = errorMsg!!,
                            color = MandiColors.Danger,
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }
            }

            if (!statusMsg.isNullOrBlank()) {
                item {
                    Surface(
                        color = MandiColors.EmeraldSoft,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, MandiColors.Emerald.copy(alpha = 0.3f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(Icons.Default.CheckCircle, contentDescription = null, tint = MandiColors.Emerald, modifier = Modifier.size(18.dp))
                            Text(
                                text = statusMsg!!,
                                color = MandiColors.Emerald,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp
                            )
                        }
                    }
                }
            }

            // 1. Transport & Rent Details
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, MandiColors.Divider),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Default.LocalShipping, contentDescription = null, tint = MandiColors.Primary, modifier = Modifier.size(20.dp))
                            Text("1. Transport & Vehicle Details", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = MandiColors.Text)
                        }

                        AutoSuggestTextField(
                            value = driverName,
                            onValueChange = { typed ->
                                driverName = typed
                                val match = transporters.firstOrNull { it.first.equals(typed.trim(), ignoreCase = true) }
                                if (match != null && match.second.isNotBlank()) {
                                    vehicleNo = match.second
                                }
                            },
                            label = "Driver / Transporter Name",
                            suggestions = driverNames
                        )

                        OutlinedTextField(
                            value = vehicleNo,
                            onValueChange = { vehicleNo = it },
                            label = { Text("Vehicle No. (Optional)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )

                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Rent Paid By", fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = MandiColors.TextSub)
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                                listOf("Farmer", "Merchant").forEach { option ->
                                    val selected = rentPaidBy == option
                                    FilterChip(
                                        selected = selected,
                                        onClick = { rentPaidBy = option },
                                        label = {
                                            Text(
                                                option,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 13.sp
                                            )
                                        },
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // 2. Add Farmer Lot
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, MandiColors.Divider),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("2. Add Farmer Stock Lot", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = MandiColors.Text)

                        AutoSuggestTextField(
                            value = farmerName,
                            onValueChange = { farmerName = it },
                            label = "Farmer Name *",
                            suggestions = farmersList
                        )

                        AutoSuggestTextField(
                            value = vegName,
                            onValueChange = { vegName = it },
                            label = "Vegetable Name *",
                            suggestions = vegList
                        )

                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                            OutlinedTextField(
                                value = bagsText,
                                onValueChange = { v -> bagsText = v.filter { it.isDigit() } },
                                label = { Text("Bags *") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = rentPerBagText,
                                onValueChange = { v ->
                                    if (v.all { it.isDigit() || it == '.' }) rentPerBagText = v
                                },
                                label = { Text("Rent / Bag (₹)") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                modifier = Modifier.weight(1f)
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Lot Rent: ₹ ${String.format(Locale.US, "%.2f", liveLotTotal)}",
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 14.sp,
                                color = MandiColors.Primary
                            )
                            Button(
                                onClick = {
                                    errorMsg = null
                                    statusMsg = null
                                    val cleanFarmer = farmerName.trim()
                                    val cleanVeg = vegName.trim()
                                    if (cleanFarmer.isEmpty() || cleanVeg.isEmpty() || parsedBags <= 0) {
                                        errorMsg = "Enter Farmer, Vegetable, and Bags (> 0)."
                                        return@Button
                                    }
                                    draftItems = draftItems + AawakItemEntry(
                                        farmerName = cleanFarmer,
                                        vegetableName = cleanVeg,
                                        bags = parsedBags,
                                        rentPerBag = QtyExprEvaluator.round2(parsedRentPerBag),
                                        totalAmount = liveLotTotal
                                    )
                                    farmerName = ""
                                    vegName = ""
                                    bagsText = ""
                                    rentPerBagText = ""
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary)
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Add Lot", fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }

            // 3. Draft Lots & Save
            if (draftItems.isNotEmpty()) {
                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(1.5.dp, MandiColors.Emerald),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("3. Lots in Current Aawak (${draftItems.size})", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = MandiColors.Text)
                                StatusBadge(
                                    text = "$totalDraftBags Bags • ₹${String.format(Locale.US, "%.0f", totalDraftRent)}",
                                    containerColor = MandiColors.EmeraldSoft,
                                    contentColor = MandiColors.Emerald
                                )
                            }

                            draftItems.forEachIndexed { idx, item ->
                                HorizontalDivider(color = MandiColors.Divider)
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${idx + 1}. ${item.farmerName} • ${item.vegetableName}", fontWeight = FontWeight.Bold, fontSize = 13.5.sp)
                                        Text(
                                            "${item.bags} Bags × ₹${String.format(Locale.US, "%.2f", item.rentPerBag)} = ₹${String.format(Locale.US, "%.2f", item.totalAmount)}",
                                            fontSize = 12.sp,
                                            color = MandiColors.TextSub
                                        )
                                    }
                                    IconButton(onClick = {
                                        draftItems = draftItems.toMutableList().also { it.removeAt(idx) }
                                    }) {
                                        Icon(Icons.Default.Delete, contentDescription = "Remove", tint = MandiColors.Danger)
                                    }
                                }
                            }

                            Button(
                                onClick = {
                                    errorMsg = null
                                    statusMsg = null
                                    val cleanDriver = driverName.trim()
                                    if (cleanDriver.isEmpty()) {
                                        errorMsg = "Enter Driver / Transporter Name before saving."
                                        return@Button
                                    }
                                    val saved = db.saveAawakEntry(
                                        driverName = cleanDriver,
                                        vehicleNo = vehicleNo.trim(),
                                        rentPaidBy = rentPaidBy,
                                        staffName = activeStaff,
                                        items = draftItems
                                    )
                                    draftItems = emptyList()
                                    driverName = ""
                                    vehicleNo = ""
                                    savedEntries = db.listAawakEntries(db.todayISO())
                                    statusMsg = "Saved ${saved.aawakNo} (${saved.totalBags} Bags)! Go to LAN Sync & Export to send to PC."
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                                modifier = Modifier.fillMaxWidth().height(48.dp)
                            ) {
                                Text("SAVE AAWAK ENTRY", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
                            }
                        }
                    }
                }
            }

            // 4. Today's Saved Aawak Entries
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, MandiColors.Divider),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("TODAY'S SAVED AAWAK (${savedEntries.size})", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = MandiColors.TextSub)
                            Text(
                                "${savedEntries.sumOf { it.totalBags }} Bags",
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.5.sp,
                                color = MandiColors.Primary
                            )
                        }
                        if (savedEntries.isEmpty()) {
                            Text("No Aawak entries saved today yet.", fontSize = 13.sp, color = MandiColors.TextSub)
                        } else {
                            savedEntries.forEachIndexed { idx, entry ->
                                if (idx > 0) HorizontalDivider(color = MandiColors.Divider)
                                AawakSavedRow(
                                    entry = entry,
                                    onDelete = {
                                        db.deleteAawakEntry(entry.id)
                                        savedEntries = db.listAawakEntries(db.todayISO())
                                    }
                                )
                            }
                        }
                    }
                }
            }

            item { Spacer(Modifier.height(18.dp)) }
        }
    }
}

@Composable
private fun AawakSavedRow(
    entry: AawakEntry,
    onDelete: () -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(entry.aawakNo, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = MandiColors.Text)
                StatusBadge(
                    text = entry.rentPaidBy,
                    containerColor = if (entry.rentPaidBy == "Merchant") MandiColors.AmberSoft else MandiColors.PrimarySoft,
                    contentColor = if (entry.rentPaidBy == "Merchant") MandiColors.Amber else MandiColors.Primary
                )
            }
            Text(
                "${entry.driverName}${if (entry.vehicleNo.isNotBlank()) " (${entry.vehicleNo})" else ""}",
                fontWeight = FontWeight.SemiBold,
                fontSize = 12.5.sp,
                color = MandiColors.Text
            )
            Text(
                "${entry.items.size} lot(s) • ${entry.totalBags} Bags • Rent ₹${String.format(Locale.US, "%.2f", entry.totalRent)}",
                fontSize = 12.sp,
                color = MandiColors.TextSub
            )
        }
        IconButton(onClick = onDelete) {
            Icon(Icons.Default.Delete, contentDescription = "Delete Aawak", tint = MandiColors.Danger)
        }
    }
}
