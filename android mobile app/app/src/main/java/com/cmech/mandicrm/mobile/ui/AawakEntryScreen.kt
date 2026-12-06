package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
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
    val context = LocalContext.current
    val keyboardController = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    val haptic = LocalHapticFeedback.current

    val transporters = remember { db.getTransporters() }
    val driverNames = remember(transporters) { transporters.map { it.first } }
    val farmersList = remember { db.getFarmers() }
    val vegList = remember { db.getVegetables().map { it.name } }
    val staffOptions = remember(activeStaff) {
        val fromUsers = db.getStaffUsers().map { it.fullName.ifBlank { it.username } }
        (listOf(activeStaff) + fromUsers)
            .map { it.trim() }
            .filter { it.isNotEmpty() && !it.equals("cmech", ignoreCase = true) && !it.equals("cmech superadmin", ignoreCase = true) }
            .distinctBy { it.lowercase(Locale.US) }
    }

    var driverName by remember { mutableStateOf("") }
    var vehicleNo by remember { mutableStateOf("") }
    var rentPaidBy by remember { mutableStateOf(activeStaff.trim().ifBlank { staffOptions.firstOrNull() ?: "Staff" }) }
    var staffDropdownExpanded by remember { mutableStateOf(false) }

    var farmerName by remember { mutableStateOf("") }
    var vegName by remember { mutableStateOf("") }
    var bagsText by remember { mutableStateOf("") }
    var rentPerBagText by remember { mutableStateOf("") }

    val vegFocusRequester = remember { FocusRequester() }
    val bagsFocusRequester = remember { FocusRequester() }
    val rentFocusRequester = remember { FocusRequester() }

    var draftItems by remember { mutableStateOf<List<AawakItemEntry>>(emptyList()) }
    var savedEntries by remember { mutableStateOf(db.listAawakEntries(db.todayISO())) }
    var showDiscardDialog by remember { mutableStateOf(false) }

    val parsedBags = bagsText.trim().toIntOrNull() ?: 0
    val parsedRentPerBag = rentPerBagText.trim().toDoubleOrNull() ?: 0.0
    val liveLotTotal = QtyExprEvaluator.round2(parsedBags * parsedRentPerBag)

    val totalDraftBags = draftItems.sumOf { it.bags }
    val totalDraftRent = QtyExprEvaluator.round2(draftItems.sumOf { it.totalAmount })
    val hasUnsaved = driverName.isNotBlank() || draftItems.isNotEmpty() || farmerName.isNotBlank() || bagsText.isNotBlank()

    fun addLot() {
        val cleanFarmer = farmerName.trim()
        val cleanVeg = vegName.trim()
        if (cleanFarmer.isEmpty() || cleanVeg.isEmpty() || parsedBags <= 0) {
            Toast.makeText(context, "Enter Farmer, Vegetable, and Bags (> 0)", Toast.LENGTH_SHORT).show()
            return
        }
        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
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
        keyboardController?.hide()
        focusManager.clearFocus()
    }

    BackHandler {
        if (hasUnsaved) showDiscardDialog = true else onBack()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Aawak Entry (Arrival)", fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                        Text("Staff: $activeStaff • ${db.todayISO()}", fontSize = 12.sp, color = Color(0xFFDBEAFE))
                    }
                },
                navigationIcon = {
                    IconButton(onClick = { if (hasUnsaved) showDiscardDialog = true else onBack() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                },
                actions = {
                    TextButton(onClick = onNavigateToExport) {
                        Icon(Icons.Default.Sync, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Sync", color = Color.White, fontWeight = FontWeight.ExtraBold)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MandiColors.Primary,
                    titleContentColor = Color.White
                )
            )
        },
        bottomBar = {
            if (draftItems.isNotEmpty()) {
                Surface(
                    color = Color.White,
                    shadowElevation = 12.dp
                ) {
                    Column(modifier = Modifier.fillMaxWidth().navigationBarsPadding()) {
                        HorizontalDivider(color = MandiColors.Divider, thickness = 1.dp)
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    "${draftItems.size} Lot(s) • $totalDraftBags Bags",
                                    style = tabularStyle(TextStyle(fontWeight = FontWeight.Bold, fontSize = 13.5.sp, color = MandiColors.TextSub))
                                )
                                Text(
                                    "Total Rent: ₹${String.format(Locale.US, "%.2f", totalDraftRent)}",
                                    style = tabularStyle(TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 18.sp, color = MandiColors.Primary))
                                )
                            }
                            Button(
                                onClick = {
                                    val cleanDriver = driverName.trim()
                                    if (cleanDriver.isEmpty()) {
                                        Toast.makeText(context, "Enter Driver / Transporter Name first", Toast.LENGTH_SHORT).show()
                                        return@Button
                                    }
                                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                    keyboardController?.hide()
                                    focusManager.clearFocus()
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
                                    Toast.makeText(context, "Saved ${saved.aawakNo} (${saved.totalBags} Bags)", Toast.LENGTH_LONG).show()
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth().height(54.dp)
                            ) {
                                Icon(Icons.Default.CheckCircle, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text("SAVE AAWAK ENTRY", fontWeight = FontWeight.ExtraBold, fontSize = 15.5.sp)
                            }
                        }
                    }
                }
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MandiColors.Bg)
                .padding(padding)
                .consumeWindowInsets(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // 1. Transport & Rent Paid By Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MandiColors.Divider),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    MandiSectionHeader(
                        title = "1. TRANSPORT & STAFF PAYMENT",
                        icon = Icons.Default.LocalShipping
                    )

                    AutoSuggestTextField(
                        value = driverName,
                        onValueChange = { typed ->
                            driverName = typed
                            val match = transporters.firstOrNull { it.first.equals(typed.trim(), ignoreCase = true) }
                            if (match != null && match.second.isNotBlank()) {
                                vehicleNo = match.second
                            }
                        },
                        label = "Driver / Transporter Name *",
                        leadingIcon = Icons.Default.Person,
                        suggestions = driverNames
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = vehicleNo,
                            onValueChange = { vehicleNo = it },
                            label = { Text("Vehicle No.", fontWeight = FontWeight.SemiBold) },
                            textStyle = TextStyle(fontSize = 15.5.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = MandiColors.Primary,
                                unfocusedBorderColor = MandiColors.Border,
                                focusedContainerColor = Color.White,
                                unfocusedContainerColor = Color.White
                            ),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                            modifier = Modifier.weight(1f)
                        )

                        ExposedDropdownMenuBox(
                            expanded = staffDropdownExpanded,
                            onExpandedChange = { staffDropdownExpanded = !staffDropdownExpanded },
                            modifier = Modifier.weight(1.15f)
                        ) {
                            OutlinedTextField(
                                value = rentPaidBy,
                                onValueChange = {},
                                readOnly = true,
                                label = { Text("Rent Paid By (Staff)", fontWeight = FontWeight.SemiBold) },
                                textStyle = TextStyle(fontSize = 15.5.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
                                trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = staffDropdownExpanded) },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = MandiColors.Primary,
                                    unfocusedBorderColor = MandiColors.Border,
                                    focusedContainerColor = Color.White,
                                    unfocusedContainerColor = Color.White
                                ),
                                modifier = Modifier.menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable).fillMaxWidth()
                            )
                            ExposedDropdownMenu(
                                expanded = staffDropdownExpanded,
                                onDismissRequest = { staffDropdownExpanded = false }
                            ) {
                                staffOptions.forEach { staffOpt ->
                                    DropdownMenuItem(
                                        text = {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                Text(
                                                    staffOpt,
                                                    fontWeight = if (staffOpt.equals(rentPaidBy, ignoreCase = true)) FontWeight.ExtraBold else FontWeight.Medium
                                                )
                                                if (staffOpt.equals(activeStaff, ignoreCase = true)) {
                                                    StatusBadge("You", MandiColors.EmeraldSoft, MandiColors.Emerald)
                                                }
                                            }
                                        },
                                        onClick = {
                                            rentPaidBy = staffOpt
                                            staffDropdownExpanded = false
                                        }
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // 2. Added Lots Card
            if (draftItems.isNotEmpty()) {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.5.dp, MandiColors.Emerald.copy(alpha = 0.6f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("ADDED LOTS (${draftItems.size})", fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp, color = MandiColors.Emerald)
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
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text("${idx + 1}. ${item.farmerName} • ${item.vegetableName}", fontWeight = FontWeight.ExtraBold, fontSize = 14.5.sp, color = MandiColors.Text)
                                    Text(
                                        "${item.bags} Bags × ₹${String.format(Locale.US, "%.2f", item.rentPerBag)} = ₹${String.format(Locale.US, "%.2f", item.totalAmount)}",
                                        style = tabularStyle(TextStyle(fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = MandiColors.TextSub))
                                    )
                                }
                                IconButton(onClick = {
                                    draftItems = draftItems.toMutableList().also { it.removeAt(idx) }
                                }) {
                                    Icon(Icons.Default.Delete, contentDescription = "Remove Lot", tint = MandiColors.Danger)
                                }
                            }
                        }
                    }
                }
            }

            // 3. Add Farmer Stock Lot Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MandiColors.Divider),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    MandiSectionHeader(
                        title = "2. ADD FARMER STOCK LOT",
                        icon = Icons.Default.Inventory2
                    )

                    AutoSuggestTextField(
                        value = farmerName,
                        onValueChange = { farmerName = it },
                        label = "Farmer Name *",
                        leadingIcon = Icons.Default.Agriculture,
                        suggestions = farmersList,
                        onImeAction = { vegFocusRequester.requestFocus() },
                        onPick = { vegFocusRequester.requestFocus() }
                    )

                    AutoSuggestTextField(
                        value = vegName,
                        onValueChange = { vegName = it },
                        label = "Vegetable Name *",
                        leadingIcon = Icons.Default.Eco,
                        focusRequester = vegFocusRequester,
                        suggestions = vegList,
                        onImeAction = { bagsFocusRequester.requestFocus() },
                        onPick = { bagsFocusRequester.requestFocus() }
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = bagsText,
                            onValueChange = { v -> bagsText = v.filter { it.isDigit() } },
                            label = { Text("Bags *", fontWeight = FontWeight.Bold) },
                            textStyle = tabularStyle(TextStyle(fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Text)),
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = MandiColors.Primary,
                                unfocusedBorderColor = MandiColors.Border
                            ),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                            keyboardActions = KeyboardActions(onNext = { rentFocusRequester.requestFocus() }),
                            modifier = Modifier.weight(1f).focusRequester(bagsFocusRequester)
                        )
                        OutlinedTextField(
                            value = rentPerBagText,
                            onValueChange = { v ->
                                if (v.count { it == '.' } <= 1 && v.all { it.isDigit() || it == '.' }) rentPerBagText = v
                            },
                            label = { Text("Rent / Bag (₹)", fontWeight = FontWeight.Bold) },
                            textStyle = tabularStyle(TextStyle(fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Text)),
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = MandiColors.Primary,
                                unfocusedBorderColor = MandiColors.Border
                            ),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = { addLot() }),
                            modifier = Modifier.weight(1f).focusRequester(rentFocusRequester)
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Surface(color = MandiColors.PrimarySoft, shape = RoundedCornerShape(10.dp)) {
                            Text(
                                text = "Lot Rent: ₹ ${String.format(Locale.US, "%.2f", liveLotTotal)}",
                                style = tabularStyle(TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = MandiColors.Primary)),
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                            )
                        }
                        Button(
                            onClick = { addLot() },
                            colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.height(48.dp)
                        ) {
                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("ADD LOT", fontWeight = FontWeight.ExtraBold)
                        }
                    }
                }
            }

            // 4. Today's Saved Aawak Entries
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
                        Text("TODAY'S SAVED AAWAK (${savedEntries.size})", fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp, color = MandiColors.TextSub)
                        Text(
                            "${savedEntries.sumOf { it.totalBags }} Bags",
                            style = tabularStyle(TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = MandiColors.Primary))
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

            Spacer(Modifier.height(16.dp))
        }
    }

    if (showDiscardDialog) {
        AlertDialog(
            onDismissRequest = { showDiscardDialog = false },
            title = { Text("Discard Unsaved Aawak?", fontWeight = FontWeight.Bold) },
            text = { Text("You have unsaved Aawak details. Leave without saving?") },
            confirmButton = {
                TextButton(onClick = {
                    showDiscardDialog = false
                    onBack()
                }) {
                    Text("Discard", color = MandiColors.Danger, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showDiscardDialog = false }) {
                    Text("Keep Editing", fontWeight = FontWeight.Bold)
                }
            }
        )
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
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(entry.aawakNo, fontWeight = FontWeight.ExtraBold, fontSize = 13.5.sp, color = MandiColors.Text)
                StatusBadge(
                    text = "Paid: ${entry.rentPaidBy}",
                    containerColor = MandiColors.PrimarySoft,
                    contentColor = MandiColors.Primary
                )
            }
            Text(
                "${entry.driverName}${if (entry.vehicleNo.isNotBlank()) " (${entry.vehicleNo})" else ""}",
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp,
                color = MandiColors.Text
            )
            Text(
                "${entry.items.size} lot(s) • ${entry.totalBags} Bags • Rent ₹${String.format(Locale.US, "%.2f", entry.totalRent)}",
                style = tabularStyle(TextStyle(fontSize = 12.sp, color = MandiColors.TextSub))
            )
        }
        IconButton(onClick = onDelete) {
            Icon(Icons.Default.Delete, contentDescription = "Delete Aawak", tint = MandiColors.Danger)
        }
    }
}
