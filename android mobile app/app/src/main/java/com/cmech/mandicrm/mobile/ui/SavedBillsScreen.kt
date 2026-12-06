package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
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
import androidx.compose.material.icons.filled.Close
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
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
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
    var refreshTick by remember { mutableIntStateOf(0) }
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
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                label = { Text("Search Bill No, Buyer, or Staff", fontWeight = FontWeight.SemiBold) },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = MandiColors.TextSub) },
                trailingIcon = {
                    if (search.isNotEmpty()) {
                        IconButton(onClick = { search = "" }) {
                            Icon(Icons.Default.Clear, contentDescription = "Clear", tint = MandiColors.TextSub)
                        }
                    }
                },
                textStyle = TextStyle(fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, color = MandiColors.Text),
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

            MandiSegmentedToggle(
                options = listOf(
                    SegmentedOption(true, "Today ($today)"),
                    SegmentedOption(false, "All Dates")
                ),
                selectedValue = todayOnly,
                onSelect = { todayOnly = it },
                height = 42.dp
            )

            MandiSegmentedToggle(
                options = listOf(
                    SegmentedOption("All", "All Modes"),
                    SegmentedOption("Cash", "Cash", MandiColors.EmeraldSoft, MandiColors.Emerald),
                    SegmentedOption("Khata", "Khata", MandiColors.AmberSoft, MandiColors.Amber)
                ),
                selectedValue = modeFilter,
                onSelect = { modeFilter = it },
                height = 42.dp
            )

            if (bills.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.AutoMirrored.Filled.ReceiptLong,
                    title = "No Bills Found",
                    subtitle = if (search.isNotBlank() || todayOnly || modeFilter != "All") {
                        "Try clearing your search or switching date/mode filters."
                    } else {
                        "Saved buyer bills will appear here for editing, audit tracking, and printing."
                    }
                )
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxSize()
                ) {
                    items(
                        items = bills,
                        key = { it.id },
                        contentType = { "saved_bill_card" }
                    ) { b ->
                        val isCash = b.paymentMode == "Cash"
                        Card(
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            border = BorderStroke(1.dp, MandiColors.Divider),
                            elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                            shape = RoundedCornerShape(16.dp)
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
                                                fontSize = 16.5.sp,
                                                color = MandiColors.Text,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f, fill = false)
                                            )
                                            StatusBadge(
                                                text = b.paymentMode.uppercase(Locale.US),
                                                containerColor = if (isCash) MandiColors.EmeraldSoft else MandiColors.AmberSoft,
                                                contentColor = if (isCash) MandiColors.Emerald else MandiColors.Amber
                                            )
                                        }
                                        Text("${b.billNo} • ${b.billDate} • Staff: ${b.staffName}", fontSize = 12.sp, color = MandiColors.TextSub)
                                    }
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        "₹${String.format(Locale.US, "%.2f", b.grandTotal)}",
                                        style = tabularStyle(
                                            TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 18.sp, color = MandiColors.Primary)
                                        )
                                    )
                                }
                                Spacer(Modifier.height(8.dp))
                                Surface(
                                    color = MandiColors.CardMuted,
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        b.items.forEach { item ->
                                            val tag = if (item.stockType == "shillak") " [SHILLAK]" else ""
                                            val qtyPart = if (item.qty > 0.0) ", ${item.qty} ${item.unit}" else ""
                                            Text(
                                                "• ${item.vegetableName}$tag (${item.farmerName}): ${item.bags}bg$qtyPart @ ₹${item.rate} = ₹${String.format(Locale.US, "%.2f", item.amount)}",
                                                fontSize = 12.5.sp,
                                                fontWeight = FontWeight.Medium,
                                                color = MandiColors.Text
                                            )
                                        }
                                    }
                                }
                                Spacer(Modifier.height(10.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(
                                        onClick = { editingBill = b },
                                        shape = RoundedCornerShape(10.dp),
                                        modifier = Modifier.weight(1f).height(46.dp)
                                    ) {
                                        Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(17.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("Edit", fontWeight = FontWeight.ExtraBold)
                                    }
                                    Button(
                                        onClick = {
                                            val res = BluetoothThermalPrinter.printBill(context, db.getSettings(), b)
                                            res.onSuccess { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
                                            res.onFailure { Toast.makeText(context, it.message ?: "Print failed", Toast.LENGTH_LONG).show() }
                                        },
                                        shape = RoundedCornerShape(10.dp),
                                        colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                                        modifier = Modifier.weight(1f).height(46.dp)
                                    ) {
                                        Icon(Icons.Default.Print, contentDescription = null, modifier = Modifier.size(17.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("Print", fontWeight = FontWeight.ExtraBold)
                                    }
                                    OutlinedButton(
                                        onClick = { deletingBill = b },
                                        shape = RoundedCornerShape(10.dp),
                                        colors = ButtonDefaults.outlinedButtonColors(contentColor = MandiColors.Danger),
                                        modifier = Modifier.height(46.dp)
                                    ) {
                                        Icon(Icons.Default.Delete, contentDescription = "Delete Bill", modifier = Modifier.size(19.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Wide, ergonomic Full-Width Edit Bill Dialog
    editingBill?.let { bill ->
        var billDate by remember(bill.id) { mutableStateOf(bill.billDate) }
        var staff by remember(bill.id) { mutableStateOf(bill.staffName) }
        var buyer by remember(bill.id) { mutableStateOf(bill.buyerName) }
        var mode by remember(bill.id) { mutableStateOf(bill.paymentMode) }
        val editableItems = remember(bill.id) { mutableStateListOf(*bill.items.toTypedArray()) }
        val editedTotal = editableItems.sumOf { it.amount }

        Dialog(
            onDismissRequest = { editingBill = null },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = Color.White,
                tonalElevation = 0.dp,
                modifier = Modifier
                    .fillMaxWidth(0.95f)
                    .fillMaxHeight(0.88f)
                    .imePadding()
            ) {
                Column(modifier = Modifier.fillMaxSize()) {
                    // Header
                    Surface(color = MandiColors.Primary) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text("Edit ${bill.billNo}", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp, color = Color.White)
                                Text(
                                    "Total: ₹${String.format(Locale.US, "%.2f", editedTotal)}",
                                    style = tabularStyle(TextStyle(fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color(0xFFD1FAE5)))
                                )
                            }
                            IconButton(onClick = { editingBill = null }) {
                                Icon(Icons.Default.Close, contentDescription = "Close", tint = Color.White)
                            }
                        }
                    }

                    // Body
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .verticalScroll(rememberScrollState())
                            .padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = billDate,
                                onValueChange = { billDate = it },
                                label = { Text("Bill Date") },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = staff,
                                onValueChange = { staff = it },
                                label = { Text("Staff") },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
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
                        MandiSegmentedToggle(
                            options = listOf(
                                SegmentedOption("Cash", "CASH", MandiColors.EmeraldSoft, MandiColors.Emerald),
                                SegmentedOption("Khata", "KHATA", MandiColors.AmberSoft, MandiColors.Amber)
                            ),
                            selectedValue = mode,
                            onSelect = { mode = it },
                            height = 44.dp
                        )
                        HorizontalDivider(color = MandiColors.Divider)

                        editableItems.forEachIndexed { idx, item ->
                            key(idx, item.id) {
                                var bagsStr by remember { mutableStateOf(item.bags.toString()) }
                                var qtyStr by remember { mutableStateOf(item.qtyExpr.ifEmpty { item.qty.toString() }) }
                                var rateStr by remember { mutableStateOf(item.rate.toString()) }

                                Surface(
                                    color = MandiColors.CardMuted,
                                    shape = RoundedCornerShape(12.dp),
                                    border = BorderStroke(1.dp, MandiColors.Divider),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                "Item #${idx + 1} • ₹${String.format(Locale.US, "%.2f", item.amount)}",
                                                style = tabularStyle(TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = MandiColors.Primary))
                                            )
                                            if (editableItems.size > 1) {
                                                IconButton(onClick = { editableItems.removeAt(idx) }, modifier = Modifier.size(32.dp)) {
                                                    Icon(Icons.Default.Delete, contentDescription = "Remove Item", tint = MandiColors.Danger, modifier = Modifier.size(20.dp))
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
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            MandiSegmentedToggle(
                                                options = listOf(
                                                    SegmentedOption("fresh", "Fresh", MandiColors.EmeraldSoft, MandiColors.Emerald),
                                                    SegmentedOption("shillak", "Shillak", MandiColors.AmberSoft, MandiColors.Amber)
                                                ),
                                                selectedValue = if (item.stockType == "shillak") "shillak" else "fresh",
                                                onSelect = { st -> editableItems[idx] = editableItems[idx].copy(stockType = st) },
                                                height = 40.dp,
                                                modifier = Modifier.weight(1f)
                                            )
                                            MandiSegmentedToggle(
                                                options = listOf(
                                                    SegmentedOption(10, "10Kg"),
                                                    SegmentedOption(1, "1Qty")
                                                ),
                                                selectedValue = item.rateDivisor,
                                                onSelect = { div ->
                                                    val amt = QtyExprEvaluator.computeAmount(editableItems[idx].qty, editableItems[idx].rate, div)
                                                    editableItems[idx] = editableItems[idx].copy(
                                                        unit = if (div == 10) "Kg" else "Qty",
                                                        rateDivisor = div,
                                                        amount = amt
                                                    )
                                                },
                                                height = 40.dp,
                                                modifier = Modifier.weight(0.9f)
                                            )
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            OutlinedTextField(
                                                value = bagsStr,
                                                onValueChange = { s ->
                                                    bagsStr = s.filter { c -> c.isDigit() }
                                                    editableItems[idx] = editableItems[idx].copy(bags = bagsStr.toIntOrNull() ?: 0)
                                                },
                                                label = { Text("Bags") },
                                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                                singleLine = true,
                                                shape = RoundedCornerShape(10.dp),
                                                modifier = Modifier.weight(0.75f)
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
                                                shape = RoundedCornerShape(10.dp),
                                                modifier = Modifier.weight(1.1f)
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
                                                shape = RoundedCornerShape(10.dp),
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
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth().height(46.dp)
                        ) {
                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Add Item to Bill", fontWeight = FontWeight.ExtraBold)
                        }
                    }

                    // Footer
                    HorizontalDivider(color = MandiColors.Divider)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        OutlinedButton(
                            onClick = { editingBill = null },
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1f).height(50.dp)
                        ) {
                            Text("Cancel", fontWeight = FontWeight.Bold)
                        }
                        Button(
                            onClick = {
                                val invalid = editableItems.any { it.farmerName.isBlank() || it.vegetableName.isBlank() }
                                if (invalid) {
                                    Toast.makeText(context, "Each item needs Farmer & Vegetable", Toast.LENGTH_SHORT).show()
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
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1.4f).height(50.dp)
                        ) {
                            Text("Save Changes", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                        }
                    }
                }
            }
        }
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
