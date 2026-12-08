package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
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

    val transporters = remember { db.getTransporters() }
    val driverNames = remember(transporters) { transporters.map { it.first } }
    val farmersList = remember { db.getFarmers() }
    val vegItems = remember { db.getVegetables() }
    val vegList = remember(vegItems) { vegItems.map { it.name } }
    val vegUsageCounts = remember { db.getVegetableUsageCounts() }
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

    // 1 = Driver/Transport, 2 = Farmer, 3 = Vegetable, 4 = Lot Details
    var step by remember { mutableStateOf(1) }
    var driverSearch by remember { mutableStateOf("") }
    var farmerSearch by remember { mutableStateOf("") }
    var vegSearch by remember { mutableStateOf("") }

    var draftItems by remember { mutableStateOf<List<AawakItemEntry>>(emptyList()) }
    var savedEntries by remember { mutableStateOf(db.listAawakEntries(db.todayISO())) }
    var showLotsDialog by remember { mutableStateOf(false) }
    var showDiscardDialog by remember { mutableStateOf(false) }

    val parsedBags = bagsText.trim().toIntOrNull() ?: 0
    val parsedRentPerBag = rentPerBagText.trim().toDoubleOrNull() ?: 0.0
    val liveLotTotal = QtyExprEvaluator.round2(parsedBags * parsedRentPerBag)

    val totalDraftBags = draftItems.sumOf { it.bags }
    val totalDraftRent = QtyExprEvaluator.round2(draftItems.sumOf { it.totalAmount })
    val hasUnsaved = driverName.isNotBlank() || draftItems.isNotEmpty() || farmerName.isNotBlank() || bagsText.isNotBlank()

    BackHandler {
        when {
            step > 1 -> step -= 1
            hasUnsaved -> showDiscardDialog = true
            else -> onBack()
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    val stepTitle = when (step) {
                        1 -> "1. Select Driver"
                        2 -> "2. Select Farmer"
                        3 -> "3. Select Vegetable"
                        else -> "4. Enter Bags & Rent"
                    }
                    Column {
                        Text(stepTitle, fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                        Text("Aawak • Staff: $activeStaff", fontSize = 11.5.sp, color = Color(0xFFCBD5E1))
                    }
                },
                navigationIcon = {
                    IconButton(onClick = {
                        when {
                            step > 1 -> step -= 1
                            hasUnsaved -> showDiscardDialog = true
                            else -> onBack()
                        }
                    }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                },
                actions = {
                    TextButton(onClick = onNavigateToExport) {
                        Icon(Icons.Default.Sync, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Sync", color = Color.White, fontWeight = FontWeight.Bold)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MandiColors.Primary, titleContentColor = Color.White)
            )
        },
        bottomBar = {
            Surface(
                color = Color.White,
                shadowElevation = 10.dp,
                border = BorderStroke(1.dp, MandiColors.Divider)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            "${draftItems.size} Lot(s) • $totalDraftBags Bags • Today Saved: ${savedEntries.size}",
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = MandiColors.TextSub
                        )
                        Text(
                            "₹ ${String.format(Locale.US, "%.2f", totalDraftRent)}",
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 16.sp,
                            color = MandiColors.Primary
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = { showLotsDialog = true },
                            shape = RoundedCornerShape(10.dp),
                            contentPadding = PaddingValues(horizontal = 10.dp),
                            modifier = Modifier.weight(1f).height(46.dp)
                        ) {
                            Icon(Icons.Default.Visibility, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("View Lots (${draftItems.size})", fontWeight = FontWeight.Bold, fontSize = 12.5.sp, maxLines = 1)
                        }
                        Button(
                            onClick = {
                                val cleanDriver = driverName.trim()
                                if (cleanDriver.isEmpty()) {
                                    Toast.makeText(context, "Select Driver first", Toast.LENGTH_SHORT).show()
                                    step = 1
                                    return@Button
                                }
                                if (draftItems.isEmpty()) {
                                    Toast.makeText(context, "Add at least one lot first", Toast.LENGTH_SHORT).show()
                                    return@Button
                                }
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
                                farmerName = ""
                                vegName = ""
                                step = 1
                                savedEntries = db.listAawakEntries(db.todayISO())
                                Toast.makeText(context, "Saved ${saved.aawakNo} (${saved.totalBags} Bags)", Toast.LENGTH_LONG).show()
                            },
                            enabled = draftItems.isNotEmpty(),
                            colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.weight(1.2f).height(46.dp)
                        ) {
                            Icon(Icons.Default.CheckCircle, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Save Aawak", fontWeight = FontWeight.ExtraBold, fontSize = 13.5.sp)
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
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // 4-Step Visual Progress Bar
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(1 to "1.Driver", 2 to "2.Farmer", 3 to "3.Veg", 4 to "4.Lots").forEach { (sNum, label) ->
                    val active = step == sNum
                    val done = step > sNum
                    Surface(
                        color = when {
                            active -> MandiColors.Primary
                            done -> MandiColors.EmeraldSoft
                            else -> Color.White
                        },
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, if (active) MandiColors.Primary else if (done) MandiColors.Emerald else MandiColors.Divider),
                        modifier = Modifier.weight(1f).clickable {
                            if (sNum < step || (sNum == 2 && driverName.isNotBlank()) || (sNum == 3 && farmerName.isNotBlank()) || (sNum == 4 && vegName.isNotBlank())) {
                                step = sNum
                            }
                        }
                    ) {
                        Text(
                            text = label,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = if (active) Color.White else if (done) MandiColors.Emerald else MandiColors.TextSub,
                            maxLines = 1,
                            modifier = Modifier.padding(vertical = 6.dp, horizontal = 4.dp),
                            textAlign = TextAlign.Center
                        )
                    }
                }
            }

            when (step) {
                // PAGE 1: Vehicle + Staff Rent Paid By + Driver Grid
                1 -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = vehicleNo,
                            onValueChange = { vehicleNo = it },
                            label = { Text("Vehicle No.") },
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(0.95f)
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
                                label = { Text("Rent Paid By") },
                                trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = staffDropdownExpanded) },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.menuAnchor().fillMaxWidth()
                            )
                            ExposedDropdownMenu(
                                expanded = staffDropdownExpanded,
                                onDismissRequest = { staffDropdownExpanded = false }
                            ) {
                                staffOptions.forEach { staffOpt ->
                                    DropdownMenuItem(
                                        text = {
                                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Text(staffOpt, fontWeight = if (staffOpt.equals(rentPaidBy, ignoreCase = true)) FontWeight.Bold else FontWeight.Normal)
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

                    VisualSearchBar(
                        value = driverSearch,
                        onValueChange = { driverSearch = it },
                        placeholder = "Search Driver or type new..."
                    )

                    NameSquareGrid(
                        names = driverNames,
                        searchQuery = driverSearch,
                        selectedName = driverName,
                        accentColor = MandiColors.Primary,
                        softBgColor = MandiColors.PrimarySoft,
                        addNewLabel = "+ Add Driver",
                        onSelect = { chosen ->
                            driverName = chosen
                            val match = transporters.firstOrNull { it.first.equals(chosen.trim(), ignoreCase = true) }
                            if (match != null && match.second.isNotBlank()) {
                                vehicleNo = match.second
                            }
                            keyboardController?.hide()
                            focusManager.clearFocus()
                            step = 2
                        },
                        modifier = Modifier.weight(1f)
                    )
                }

                // PAGE 2: Farmer Grid
                2 -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Surface(
                            color = MandiColors.PrimarySoft,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.weight(1f).clickable { step = 1 }
                        ) {
                            Text(
                                text = "Driver: $driverName",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = MandiColors.Primary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                        Surface(color = MandiColors.AmberSoft, shape = RoundedCornerShape(10.dp)) {
                            Text(
                                text = "Paid: $rentPaidBy",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = MandiColors.Amber,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                    }
                    VisualSearchBar(
                        value = farmerSearch,
                        onValueChange = { farmerSearch = it },
                        placeholder = "Search Farmer or type new..."
                    )
                    NameSquareGrid(
                        names = farmersList,
                        searchQuery = farmerSearch,
                        selectedName = farmerName,
                        accentColor = MandiColors.Emerald,
                        softBgColor = MandiColors.EmeraldSoft,
                        addNewLabel = "+ Add Farmer",
                        onSelect = { chosen ->
                            farmerName = chosen
                            keyboardController?.hide()
                            focusManager.clearFocus()
                            step = 3
                        },
                        modifier = Modifier.weight(1f)
                    )
                }

                // PAGE 3: Indian Vegetable Picture Grid
                3 -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Surface(
                            color = MandiColors.PrimarySoft,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.weight(1f).clickable { step = 1 }
                        ) {
                            Text(
                                text = "Driver: $driverName",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = MandiColors.Primary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                        Surface(
                            color = MandiColors.EmeraldSoft,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.weight(1f).clickable { step = 2 }
                        ) {
                            Text(
                                text = "Farmer: $farmerName",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = MandiColors.Emerald,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                            )
                        }
                    }
                    VisualSearchBar(
                        value = vegSearch,
                        onValueChange = { vegSearch = it },
                        placeholder = "Search Indian Vegetable..."
                    )
                    VegetablePictureGrid(
                        masterVegNames = vegList,
                        searchQuery = vegSearch,
                        selectedVeg = vegName,
                        usageCounts = vegUsageCounts,
                        masterVegItems = vegItems,
                        onSelect = { chosen ->
                            vegName = chosen
                            keyboardController?.hide()
                            focusManager.clearFocus()
                            step = 4
                        },
                        modifier = Modifier.weight(1f)
                    )
                }

                // PAGE 4: Selected Vegetable Lot Details -> Loop to Page 2
                else -> {
                    val vegVisual = remember(vegName) { VegetableCatalog.visualFor(vegName) }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = vegVisual.bgColor),
                            border = BorderStroke(1.5.dp, vegVisual.accentColor),
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Box(
                                    modifier = Modifier.size(54.dp).clip(CircleShape).background(Color.White),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(vegVisual.picture, fontSize = 32.sp)
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(vegName.ifBlank { "Vegetable" }, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Text)
                                    Text("Farmer: $farmerName • Driver: $driverName", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = MandiColors.TextSub, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                TextButton(onClick = { step = 3 }) {
                                    Text("Change", fontWeight = FontWeight.Bold)
                                }
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                            OutlinedTextField(
                                value = bagsText,
                                onValueChange = { v -> bagsText = v.filter { it.isDigit() } },
                                label = { Text("Bags *") },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = rentPerBagText,
                                onValueChange = { v ->
                                    if (v.count { it == '.' } <= 1 && v.all { it.isDigit() || it == '.' }) rentPerBagText = v
                                },
                                label = { Text("Rent / Bag (₹)") },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
                                modifier = Modifier.weight(1f)
                            )
                        }

                        Button(
                            onClick = {
                                val cleanFarmer = farmerName.trim()
                                val cleanVeg = vegName.trim()
                                if (cleanFarmer.isEmpty() || cleanVeg.isEmpty() || parsedBags <= 0) {
                                    Toast.makeText(context, "Enter Bags (> 0)", Toast.LENGTH_SHORT).show()
                                    return@Button
                                }
                                draftItems = draftItems + AawakItemEntry(
                                    farmerName = cleanFarmer,
                                    vegetableName = cleanVeg,
                                    bags = parsedBags,
                                    rentPerBag = QtyExprEvaluator.round2(parsedRentPerBag),
                                    totalAmount = liveLotTotal
                                )
                                vegName = ""
                                bagsText = ""
                                rentPerBagText = ""
                                farmerSearch = ""
                                vegSearch = ""
                                keyboardController?.hide()
                                focusManager.clearFocus()
                                Toast.makeText(context, "Added $cleanVeg! Pick next Farmer", Toast.LENGTH_SHORT).show()
                                step = 2
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary),
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth().height(54.dp)
                        ) {
                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(22.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(
                                "ADD LOT • ₹${String.format(Locale.US, "%.2f", liveLotTotal)}",
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 16.sp
                            )
                        }
                    }
                }
            }
        }
    }

    if (showLotsDialog) {
        AlertDialog(
            onDismissRequest = { showLotsDialog = false },
            title = { Text("Lots (${draftItems.size}) & Today's Saved (${savedEntries.size})", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp) },
            text = {
                LazyColumn(
                    modifier = Modifier.fillMaxWidth().heightIn(max = 380.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (draftItems.isNotEmpty()) {
                        item {
                            Text("CURRENT DRAFT LOTS", fontSize = 11.5.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Primary)
                        }
                        itemsIndexed(draftItems) { idx, item ->
                            val vis = VegetableCatalog.visualFor(item.vegetableName)
                            Surface(color = MandiColors.CardMuted, shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp, MandiColors.Divider)) {
                                Row(modifier = Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(vis.picture, fontSize = 20.sp)
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${idx + 1}. ${item.vegetableName} • ${item.farmerName}", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                        Text("${item.bags} Bags × ₹${String.format(Locale.US, "%.2f", item.rentPerBag)} = ₹${String.format(Locale.US, "%.2f", item.totalAmount)}", fontSize = 11.5.sp, color = MandiColors.TextSub)
                                    }
                                    IconButton(onClick = { draftItems = draftItems.toMutableList().also { it.removeAt(idx) } }) {
                                        Icon(Icons.Default.Delete, contentDescription = "Remove", tint = MandiColors.Danger)
                                    }
                                }
                            }
                        }
                    }
                    if (savedEntries.isNotEmpty()) {
                        item {
                            Text("TODAY'S SAVED AAWAK", fontSize = 11.5.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Emerald, modifier = Modifier.padding(top = 6.dp))
                        }
                        itemsIndexed(savedEntries) { _, entry ->
                            Surface(color = Color.White, shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp, MandiColors.Divider)) {
                                Row(modifier = Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${entry.aawakNo} • ${entry.driverName}", fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                                        Text("${entry.items.size} lot(s) • ${entry.totalBags} Bags • Paid: ${entry.rentPaidBy}", fontSize = 11.5.sp, color = MandiColors.TextSub)
                                    }
                                    IconButton(onClick = {
                                        db.deleteAawakEntry(entry.id)
                                        savedEntries = db.listAawakEntries(db.todayISO())
                                    }) {
                                        Icon(Icons.Default.Delete, contentDescription = "Delete", tint = MandiColors.Danger)
                                    }
                                }
                            }
                        }
                    }
                    if (draftItems.isEmpty() && savedEntries.isEmpty()) {
                        item {
                            Text("No lots or saved Aawak entries yet.", color = MandiColors.TextSub)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showLotsDialog = false }) { Text("Close", fontWeight = FontWeight.Bold) }
            }
        )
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
                }) { Text("Discard", color = MandiColors.Danger, fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                TextButton(onClick = { showDiscardDialog = false }) { Text("Keep Editing", fontWeight = FontWeight.Bold) }
            }
        )
    }
}
