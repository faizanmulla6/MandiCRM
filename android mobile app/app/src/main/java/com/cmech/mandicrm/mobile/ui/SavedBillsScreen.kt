package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Print
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.Bill
import com.cmech.mandicrm.mobile.data.BillItem
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.printer.BluetoothThermalPrinter
import com.cmech.mandicrm.mobile.util.QtyExprEvaluator
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SavedBillsScreen(
    db: MandiDatabase,
    activeStaff: String,
    onNavigate: (AppScreen) -> Unit,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    var search by remember { mutableStateOf("") }
    var todayOnly by remember { mutableStateOf(true) }
    var modeFilter by remember { mutableStateOf("All") } // "All", "Cash", "Khata"
    var refreshTick by remember { mutableStateOf(0) }
    val today = remember { db.todayISO() }
    val bills = remember(search, todayOnly, modeFilter, refreshTick) {
        val raw = db.listBills(query = search, dateFilter = if (todayOnly) today else "")
        if (modeFilter == "All") raw else raw.filter { it.paymentMode.equals(modeFilter, ignoreCase = true) }
    }

    var editingBill by remember { mutableStateOf<Bill?>(null) }
    var deletingBill by remember { mutableStateOf<Bill?>(null) }
    val buyers = remember { db.getBuyers() }
    val farmers = remember { db.getFarmers() }
    val vegetables = remember { db.getVegetables() }
    val vegNames = remember(vegetables) { vegetables.map { it.name } }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Saved Bills (${bills.size})", fontWeight = FontWeight.ExtraBold) },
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
                currentScreen = AppScreen.SAVED_BILLS,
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
                .padding(14.dp)
        ) {
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                label = { Text("Search Bill No, Buyer, or Staff") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = MandiColors.TextSub) },
                trailingIcon = {
                    if (search.isNotEmpty()) {
                        IconButton(onClick = { search = "" }) {
                            Icon(Icons.Default.Clear, contentDescription = "Clear", tint = MandiColors.TextSub)
                        }
                    }
                },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = MandiColors.Primary,
                    unfocusedBorderColor = MandiColors.Border,
                    focusedContainerColor = Color.White,
                    unfocusedContainerColor = Color.White
                ),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(8.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    FilterChip(
                        selected = !todayOnly,
                        onClick = { todayOnly = false },
                        label = { Text("All Dates", fontWeight = FontWeight.Bold) }
                    )
                }
                item {
                    FilterChip(
                        selected = todayOnly,
                        onClick = { todayOnly = true },
                        label = { Text("Today ($today)", fontWeight = FontWeight.Bold) }
                    )
                }
                item {
                    FilterChip(
                        selected = modeFilter == "Cash",
                        onClick = { modeFilter = if (modeFilter == "Cash") "All" else "Cash" },
                        label = { Text("Cash", fontWeight = FontWeight.Bold) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = MandiColors.EmeraldSoft,
                            selectedLabelColor = MandiColors.Emerald
                        )
                    )
                }
                item {
                    FilterChip(
                        selected = modeFilter == "Khata",
                        onClick = { modeFilter = if (modeFilter == "Khata") "All" else "Khata" },
                        label = { Text("Khata", fontWeight = FontWeight.Bold) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = MandiColors.AmberSoft,
                            selectedLabelColor = MandiColors.Amber
                        )
                    )
                }
            }
            Spacer(Modifier.height(10.dp))

            if (bills.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.AutoMirrored.Filled.ReceiptLong,
                    title = "No Bills Found",
                    subtitle = if (search.isNotBlank() || todayOnly || modeFilter != "All") {
                        "Try clearing your search or filter chips."
                    } else {
                        "Saved buyer bills will appear here for editing, audit tracking, and printing."
                    }
                )
            } else {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(bills, key = { it.id }) { b ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            border = BorderStroke(1.dp, MandiColors.Divider),
                            shape = RoundedCornerShape(14.dp)
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.Top
                                ) {
                                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            Text(
                                                b.buyerName,
                                                fontWeight = FontWeight.ExtraBold,
                                                fontSize = 16.sp,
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
                                        Text("${b.billNo} • ${b.billDate} • Staff: ${b.staffName}", fontSize = 12.sp, color = MandiColors.TextSub)
                                    }
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        "₹${String.format(Locale.US, "%.2f", b.grandTotal)}",
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 17.sp,
                                        color = MandiColors.Primary
                                    )
                                }
                                Spacer(Modifier.height(8.dp))
                                Surface(
                                    color = MandiColors.CardMuted,
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                        b.items.forEach { it ->
                                            val tag = if (it.stockType == "shillak") " [SHILLAK]" else ""
                                            Text(
                                                "• ${it.vegetableName}$tag (${it.farmerName}): ${it.bags}bg, ${it.qty} ${it.unit} @ ₹${it.rate} = ₹${String.format(Locale.US, "%.2f", it.amount)}",
                                                fontSize = 12.5.sp,
                                                color = MandiColors.Text
                                            )
                                        }
                                    }
                                }
                                Spacer(Modifier.height(10.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(onClick = { editingBill = b }, shape = RoundedCornerShape(10.dp), modifier = Modifier.weight(1f)) {
                                        Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("Edit", fontWeight = FontWeight.Bold)
                                    }
                                    Button(
                                        onClick = {
                                            val res = BluetoothThermalPrinter.printBill(context, db.getSettings(), b)
                                            res.onSuccess { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
                                            res.onFailure { Toast.makeText(context, it.message ?: "Print failed", Toast.LENGTH_LONG).show() }
                                        },
                                        shape = RoundedCornerShape(10.dp),
                                        colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Icon(Icons.Default.Print, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("Print", fontWeight = FontWeight.Bold)
                                    }
                                    OutlinedButton(
                                        onClick = { deletingBill = b },
                                        shape = RoundedCornerShape(10.dp),
                                        colors = ButtonDefaults.outlinedButtonColors(contentColor = MandiColors.Danger)
                                    ) {
                                        Icon(Icons.Default.Delete, contentDescription = "Delete Bill", modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Full Edit Bill Dialog
    editingBill?.let { bill ->
        var billDate by remember(bill.id) { mutableStateOf(bill.billDate) }
        var staff by remember(bill.id) { mutableStateOf(bill.staffName) }
        var buyer by remember(bill.id) { mutableStateOf(bill.buyerName) }
        var mode by remember(bill.id) { mutableStateOf(bill.paymentMode) }
        val editableItems = remember(bill.id) { mutableStateListOf(*bill.items.toTypedArray()) }

        AlertDialog(
            onDismissRequest = { editingBill = null },
            title = { Text("Edit ${bill.billNo}", fontWeight = FontWeight.Bold) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = billDate,
                            onValueChange = { billDate = it },
                            label = { Text("Bill Date") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = staff,
                            onValueChange = { staff = it },
                            label = { Text("Staff") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    AutoSuggestTextField(
                        value = buyer,
                        onValueChange = { buyer = it },
                        label = "Buyer Name",
                        suggestions = buyers,
                        placeholder = "Buyer name..."
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = mode == "Cash", onClick = { mode = "Cash" }, label = { Text("Cash") })
                        FilterChip(selected = mode == "Khata", onClick = { mode = "Khata" }, label = { Text("Khata") })
                    }
                    HorizontalDivider()

                    editableItems.forEachIndexed { idx, item ->
                        key(idx, item.id) {
                            var bagsStr by remember { mutableStateOf(item.bags.toString()) }
                            var qtyStr by remember { mutableStateOf(item.qtyExpr.ifEmpty { item.qty.toString() }) }
                            var rateStr by remember { mutableStateOf(item.rate.toString()) }

                            Surface(
                                color = MandiColors.CardMuted,
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, MandiColors.Divider),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text("Item #${idx + 1} • ₹${String.format(Locale.US, "%.2f", item.amount)}", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = MandiColors.Primary)
                                        if (editableItems.size > 1) {
                                            IconButton(onClick = { editableItems.removeAt(idx) }, modifier = Modifier.size(28.dp)) {
                                                Icon(Icons.Default.Delete, contentDescription = "Remove Item", tint = MandiColors.Danger, modifier = Modifier.size(18.dp))
                                            }
                                        }
                                    }
                                    AutoSuggestTextField(
                                        value = item.farmerName,
                                        onValueChange = { s -> editableItems[idx] = editableItems[idx].copy(farmerName = s) },
                                        label = "Farmer Name",
                                        suggestions = farmers
                                    )
                                    AutoSuggestTextField(
                                        value = item.vegetableName,
                                        onValueChange = { s -> editableItems[idx] = editableItems[idx].copy(vegetableName = s) },
                                        label = "Vegetable Name",
                                        suggestions = vegNames,
                                        onPick = { picked ->
                                            val found = vegetables.firstOrNull { v -> v.name.equals(picked, ignoreCase = true) }
                                            if (found != null) {
                                                val amt = QtyExprEvaluator.computeAmount(editableItems[idx].qty, editableItems[idx].rate, found.rateDivisor)
                                                editableItems[idx] = editableItems[idx].copy(unit = found.unit, rateDivisor = found.rateDivisor, amount = amt)
                                            }
                                        }
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        FilterChip(
                                            selected = item.stockType != "shillak",
                                            onClick = { editableItems[idx] = editableItems[idx].copy(stockType = "fresh") },
                                            label = { Text("Fresh", fontSize = 11.5.sp) }
                                        )
                                        FilterChip(
                                            selected = item.stockType == "shillak",
                                            onClick = { editableItems[idx] = editableItems[idx].copy(stockType = "shillak") },
                                            label = { Text("Shillak", fontSize = 11.5.sp) }
                                        )
                                        FilterChip(
                                            selected = item.rateDivisor == 10,
                                            onClick = {
                                                val amt = QtyExprEvaluator.computeAmount(editableItems[idx].qty, editableItems[idx].rate, 10)
                                                editableItems[idx] = editableItems[idx].copy(unit = "Kg", rateDivisor = 10, amount = amt)
                                            },
                                            label = { Text("10Kg", fontSize = 11.5.sp) }
                                        )
                                        FilterChip(
                                            selected = item.rateDivisor == 1,
                                            onClick = {
                                                val amt = QtyExprEvaluator.computeAmount(editableItems[idx].qty, editableItems[idx].rate, 1)
                                                editableItems[idx] = editableItems[idx].copy(unit = "Qty", rateDivisor = 1, amount = amt)
                                            },
                                            label = { Text("1Qty", fontSize = 11.5.sp) }
                                        )
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        OutlinedTextField(
                                            value = bagsStr,
                                            onValueChange = { s ->
                                                bagsStr = s.filter { c -> c.isDigit() }
                                                editableItems[idx] = editableItems[idx].copy(bags = bagsStr.toIntOrNull() ?: 0)
                                            },
                                            label = { Text("Bags") },
                                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                            singleLine = true,
                                            modifier = Modifier.weight(0.7f)
                                        )
                                        OutlinedTextField(
                                            value = qtyStr,
                                            onValueChange = { s ->
                                                val filtered = QtyExprEvaluator.sanitizeWeightExpr(s)
                                                qtyStr = filtered
                                                val ev = QtyExprEvaluator.evaluate(filtered)
                                                val amt = QtyExprEvaluator.computeAmount(ev.netQty, editableItems[idx].rate, editableItems[idx].rateDivisor)
                                                editableItems[idx] = editableItems[idx].copy(qtyExpr = ev.expr, qty = ev.netQty, amount = amt)
                                            },
                                            label = { Text("Qty (+, ×)") },
                                            singleLine = true,
                                            modifier = Modifier.weight(1f)
                                        )
                                        OutlinedTextField(
                                            value = rateStr,
                                            onValueChange = { s ->
                                                rateStr = s
                                                val r = s.toDoubleOrNull() ?: 0.0
                                                val amt = QtyExprEvaluator.computeAmount(editableItems[idx].qty, r, editableItems[idx].rateDivisor)
                                                editableItems[idx] = editableItems[idx].copy(rate = r, amount = amt)
                                            },
                                            label = { Text("B.Rate") },
                                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                            singleLine = true,
                                            modifier = Modifier.weight(1f)
                                        )
                                    }
                                }
                            }
                        }
                    }

                    OutlinedButton(
                        onClick = {
                            editableItems.add(
                                BillItem(
                                    slNo = editableItems.size + 1,
                                    farmerName = editableItems.lastOrNull()?.farmerName ?: "",
                                    vegetableName = "",
                                    bags = 0,
                                    qtyExpr = "",
                                    qty = 0.0,
                                    unit = "Kg",
                                    rateDivisor = 10,
                                    rate = 0.0,
                                    amount = 0.0,
                                    stockType = "fresh"
                                )
                            )
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Add Item to Bill", fontWeight = FontWeight.Bold)
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val invalid = editableItems.any { it.farmerName.isBlank() || it.vegetableName.isBlank() || it.qty <= 0.0 }
                    if (invalid) {
                        Toast.makeText(context, "Each item needs Farmer, Vegetable & Qty > 0", Toast.LENGTH_SHORT).show()
                        return@Button
                    }
                    db.updateBill(
                        billId = bill.id,
                        buyerName = buyer,
                        paymentMode = mode,
                        modifiedByStaff = activeStaff,
                        items = editableItems.toList(),
                        billDate = billDate,
                        staffName = staff
                    )
                    Toast.makeText(context, "Updated ${bill.billNo}", Toast.LENGTH_SHORT).show()
                    editingBill = null
                    refreshTick++
                }) {
                    Text("Save Changes")
                }
            },
            dismissButton = {
                TextButton(onClick = { editingBill = null }) { Text("Cancel") }
            }
        )
    }

    deletingBill?.let { bill ->
        AlertDialog(
            onDismissRequest = { deletingBill = null },
            title = { Text("Delete ${bill.billNo}?", fontWeight = FontWeight.Bold) },
            text = { Text("Delete bill for ${bill.buyerName} (₹${String.format(Locale.US, "%.2f", bill.grandTotal)})? This cannot be undone.") },
            confirmButton = {
                Button(
                    onClick = {
                        db.deleteBill(bill.id)
                        Toast.makeText(context, "Deleted ${bill.billNo}", Toast.LENGTH_SHORT).show()
                        deletingBill = null
                        refreshTick++
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Danger)
                ) { Text("Delete") }
            },
            dismissButton = {
                TextButton(onClick = { deletingBill = null }) { Text("Cancel") }
            }
        )
    }
}
