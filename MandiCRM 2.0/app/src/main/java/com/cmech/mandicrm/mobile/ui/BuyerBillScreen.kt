package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.material.icons.automirrored.filled.Backspace
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.BillDraft
import com.cmech.mandicrm.mobile.data.BillItem
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.printer.BluetoothThermalPrinter
import com.cmech.mandicrm.mobile.util.QtyExprEvaluator
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun BuyerBillScreen(
    db: MandiDatabase,
    activeStaff: String,
    onBack: () -> Unit,
    onBillSaved: () -> Unit
) {
    val context = LocalContext.current
    val keyboardController = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    val haptic = LocalHapticFeedback.current

    val buyers = remember { db.getBuyers() }
    val farmers = remember { db.getFarmers() }
    val vegetables = remember { db.getVegetables() }
    val vegNames = remember(vegetables) { vegetables.map { it.name } }
    val vegUsageCounts = remember { db.getVegetableUsageCounts() }

    val initialDraft = remember { db.getBillDraft() }

    var buyerName by remember { mutableStateOf(initialDraft?.buyerName ?: "") }
    var paymentMode by remember { mutableStateOf(initialDraft?.paymentMode ?: "Cash") }
    var farmerName by remember { mutableStateOf(initialDraft?.farmerName ?: "") }
    var vegName by remember { mutableStateOf(initialDraft?.vegName ?: "") }
    var bagsText by remember { mutableStateOf(initialDraft?.bagsText ?: "") }
    var qtyInput by remember { mutableStateOf(initialDraft?.qtyInput ?: "") }
    var unit by remember { mutableStateOf(initialDraft?.unit ?: "Kg") }
    var rateDivisor by remember { mutableStateOf(initialDraft?.rateDivisor ?: 10) }
    var rateText by remember { mutableStateOf(initialDraft?.rateText ?: "") }
    var stockType by remember { mutableStateOf("fresh") }

    // 1 = Buyer, 2 = Farmer, 3 = Vegetable, 4 = Item Details
    var step by remember {
        mutableStateOf(
            when {
                !initialDraft?.vegName.isNullOrBlank() -> 4
                !initialDraft?.farmerName.isNullOrBlank() -> 3
                !initialDraft?.buyerName.isNullOrBlank() -> 2
                else -> 1
            }
        )
    }

    var buyerSearch by remember { mutableStateOf("") }
    var farmerSearch by remember { mutableStateOf("") }
    var vegSearch by remember { mutableStateOf("") }

    var weightKeypadOpen by remember { mutableStateOf(false) }
    var showViewItemsSheet by remember { mutableStateOf(false) }
    var showExitConfirm by remember { mutableStateOf(false) }
    var showDiscardAllConfirm by remember { mutableStateOf(false) }

    val itemsList = remember {
        mutableStateListOf<BillItem>().apply {
            initialDraft?.items?.let { addAll(it) }
        }
    }

    val currentDraft = BillDraft(
        buyerName = buyerName,
        paymentMode = paymentMode,
        farmerName = farmerName,
        vegName = vegName,
        bagsText = bagsText,
        qtyInput = qtyInput,
        unit = unit,
        rateDivisor = rateDivisor,
        rateText = rateText,
        items = itemsList.toList()
    )

    LaunchedEffect(
        buyerName, paymentMode, farmerName, vegName, bagsText, qtyInput,
        unit, rateDivisor, rateText, itemsList.toList()
    ) {
        if (currentDraft.hasAnyData) db.saveBillDraft(currentDraft) else db.clearBillDraft()
    }

    fun handleBackPress() {
        when {
            weightKeypadOpen -> weightKeypadOpen = false
            step > 1 -> step -= 1
            currentDraft.hasAnyData -> {
                keyboardController?.hide()
                focusManager.clearFocus()
                showExitConfirm = true
            }
            else -> onBack()
        }
    }

    BackHandler { handleBackPress() }

    val evalQty = remember(qtyInput) { QtyExprEvaluator.evaluate(qtyInput) }
    val rateVal = rateText.toDoubleOrNull() ?: 0.0
    val previewAmt = remember(evalQty, rateVal, rateDivisor) {
        QtyExprEvaluator.computeAmount(evalQty.netQty, rateVal, rateDivisor)
    }
    val grandTotal = itemsList.sumOf { it.amount }
    val totalBags = itemsList.sumOf { it.bags }

    fun appendWeightToken(token: String) {
        when (token) {
            "C" -> qtyInput = ""
            "DEL" -> if (qtyInput.isNotEmpty()) qtyInput = qtyInput.dropLast(1)
            "+", "×" -> {
                if (qtyInput.isNotEmpty()) {
                    val last = qtyInput.last()
                    if (last != '+' && last != '×' && last != '*' && last != '.') {
                        qtyInput += token
                    }
                }
            }
            "." -> {
                val lastSegment = qtyInput.split('+', '×', '*').lastOrNull() ?: ""
                if (!lastSegment.contains('.')) {
                    qtyInput += if (lastSegment.isEmpty()) "0." else "."
                }
            }
            else -> qtyInput += token
        }
    }

    fun addItemAndLoop() {
        val f = farmerName.trim()
        val v = vegName.trim()
        val bags = bagsText.toIntOrNull() ?: 0
        if (f.isEmpty()) {
            Toast.makeText(context, "Select Farmer first", Toast.LENGTH_SHORT).show()
            step = 2
            return
        }
        if (v.isEmpty()) {
            Toast.makeText(context, "Select Vegetable first", Toast.LENGTH_SHORT).show()
            step = 3
            return
        }
        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
        itemsList.add(
            BillItem(
                slNo = itemsList.size + 1,
                farmerName = f,
                vegetableName = v,
                bags = bags,
                qtyExpr = evalQty.expr,
                qty = evalQty.netQty,
                unit = unit,
                rateDivisor = rateDivisor,
                rate = rateVal,
                amount = previewAmt,
                stockType = stockType
            )
        )
        vegName = ""
        bagsText = ""
        qtyInput = ""
        rateText = ""
        stockType = "fresh"
        farmerSearch = ""
        vegSearch = ""
        weightKeypadOpen = false
        keyboardController?.hide()
        focusManager.clearFocus()
        Toast.makeText(context, "Added $v! Pick next Farmer", Toast.LENGTH_SHORT).show()
        step = 2
    }

    fun editExistingItem(idx: Int) {
        val it = itemsList.removeAt(idx)
        farmerName = it.farmerName
        vegName = it.vegetableName
        bagsText = if (it.bags > 0) it.bags.toString() else ""
        qtyInput = it.qtyExpr.ifEmpty { if (it.qty > 0) it.qty.toString() else "" }
        unit = it.unit
        rateDivisor = it.rateDivisor
        rateText = if (it.rate > 0) it.rate.toString() else ""
        stockType = it.stockType
        weightKeypadOpen = false
        showViewItemsSheet = false
        step = 4
    }

    fun saveAndMaybePrint(doPrint: Boolean) {
        if (itemsList.isEmpty()) {
            Toast.makeText(context, "Add at least one item first", Toast.LENGTH_SHORT).show()
            return
        }
        val effBuyer = if (paymentMode == "Khata" && buyerName.trim().isEmpty()) {
            Toast.makeText(context, "Select Buyer for Khata bill", Toast.LENGTH_SHORT).show()
            step = 1
            return
        } else buyerName.trim().ifEmpty { "Cash Business" }

        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
        val saved = db.saveBill(
            buyerName = effBuyer,
            paymentMode = paymentMode,
            staffName = activeStaff,
            items = itemsList.toList()
        )
        db.clearBillDraft()
        Toast.makeText(context, "Saved ${saved.billNo} (₹${String.format(Locale.US, "%.2f", saved.grandTotal)})", Toast.LENGTH_SHORT).show()
        if (doPrint) {
            val res = BluetoothThermalPrinter.printBill(context, db.getSettings(), saved)
            res.onSuccess { msg -> Toast.makeText(context, msg, Toast.LENGTH_SHORT).show() }
            res.onFailure { err -> Toast.makeText(context, err.message ?: "Print failed", Toast.LENGTH_LONG).show() }
        }
        onBillSaved()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    val stepTitle = when (step) {
                        1 -> "1. Select Buyer"
                        2 -> "2. Select Farmer"
                        3 -> "3. Select Vegetable"
                        else -> "4. Enter Qty & Rate"
                    }
                    Column {
                        Text(stepTitle, fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                        Text("Staff: $activeStaff • ${paymentMode.uppercase(Locale.US)}", fontSize = 11.5.sp, color = Color(0xFFDBEAFE))
                    }
                },
                navigationIcon = {
                    IconButton(onClick = { handleBackPress() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                },
                actions = {
                    if (currentDraft.hasAnyData) {
                        IconButton(onClick = { showDiscardAllConfirm = true }) {
                            Icon(Icons.Default.DeleteSweep, contentDescription = "Clear Draft", tint = Color.White)
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MandiColors.Primary, titleContentColor = Color.White)
            )
        },
        bottomBar = {
            if (weightKeypadOpen && step == 4) {
                CustomWeightKeypad(
                    qtyInput = qtyInput,
                    netQty = evalQty.netQty,
                    unit = unit,
                    onKey = { appendWeightToken(it) },
                    onDone = { weightKeypadOpen = false }
                )
            } else {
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
                                text = "${itemsList.size} Item(s) • $totalBags Bags",
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = MandiColors.TextSub
                            )
                            Text(
                                text = "₹ ${String.format(Locale.US, "%.2f", grandTotal)}",
                                style = tabularStyle(TextStyle(fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Primary))
                            )
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedButton(
                                onClick = { showViewItemsSheet = true },
                                shape = RoundedCornerShape(10.dp),
                                contentPadding = PaddingValues(horizontal = 8.dp),
                                modifier = Modifier.weight(1f).height(46.dp)
                            ) {
                                Icon(Icons.Default.Visibility, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Items (${itemsList.size})", fontWeight = FontWeight.Bold, fontSize = 12.5.sp, maxLines = 1)
                            }
                            Button(
                                onClick = { saveAndMaybePrint(doPrint = false) },
                                enabled = itemsList.isNotEmpty(),
                                shape = RoundedCornerShape(10.dp),
                                contentPadding = PaddingValues(horizontal = 8.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary),
                                modifier = Modifier.weight(1f).height(46.dp)
                            ) {
                                Icon(Icons.Default.Save, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Save", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, maxLines = 1)
                            }
                            Button(
                                onClick = { saveAndMaybePrint(doPrint = true) },
                                enabled = itemsList.isNotEmpty(),
                                shape = RoundedCornerShape(10.dp),
                                contentPadding = PaddingValues(horizontal = 8.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                                modifier = Modifier.weight(1.25f).height(46.dp)
                            ) {
                                Icon(Icons.Default.Print, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Save & Print", fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp, maxLines = 1)
                            }
                        }
                    }
                }
            }
        }
    ) { pad ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MandiColors.Bg)
                .padding(pad)
                .consumeWindowInsets(pad)
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // Visual 4-Step Progress Strip
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                listOf(1 to "1.Buyer", 2 to "2.Farmer", 3 to "3.Veg", 4 to "4.Entry").forEach { (sNum, label) ->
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
                            if (sNum < step || (sNum == 2 && buyerName.isNotBlank()) || (sNum == 3 && farmerName.isNotBlank()) || (sNum == 4 && vegName.isNotBlank())) {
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
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center
                        )
                    }
                }
            }

            when (step) {
                // PAGE 1: Cash/Khata + Buyer Search + 3-col Square Name Grid
                1 -> {
                    MandiSegmentedToggle(
                        options = listOf(
                            SegmentedOption("Cash", "💵 Cash Bill"),
                            SegmentedOption("Khata", "📒 Khata (Credit)")
                        ),
                        selectedValue = paymentMode,
                        onSelect = { paymentMode = it },
                        height = 46.dp
                    )
                    VisualSearchBar(
                        value = buyerSearch,
                        onValueChange = { buyerSearch = it },
                        placeholder = "Search Buyer or type new..."
                    )
                    val buyerList = remember(buyers, paymentMode) {
                        if (paymentMode == "Cash") (listOf("Cash Business") + buyers).distinct() else buyers
                    }
                    NameSquareGrid(
                        names = buyerList,
                        searchQuery = buyerSearch,
                        selectedName = buyerName,
                        accentColor = MandiColors.Primary,
                        softBgColor = MandiColors.PrimarySoft,
                        addNewLabel = "+ Add Buyer",
                        onSelect = { chosen ->
                            buyerName = chosen
                            keyboardController?.hide()
                            focusManager.clearFocus()
                            step = 2
                        },
                        modifier = Modifier.weight(1f)
                    )
                }

                // PAGE 2: Farmer Search + 3-col Square Name Grid
                2 -> {
                    SelectedSummaryBar(
                        label1 = "Buyer",
                        value1 = buyerName.ifBlank { "Cash Business" },
                        onClick1 = { step = 1 }
                    )
                    VisualSearchBar(
                        value = farmerSearch,
                        onValueChange = { farmerSearch = it },
                        placeholder = "Search Farmer or type new..."
                    )
                    NameSquareGrid(
                        names = farmers,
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

                // PAGE 3: Indian Vegetable Pictures + Names Grid
                3 -> {
                    SelectedSummaryBar(
                        label1 = "Buyer",
                        value1 = buyerName.ifBlank { "Cash Business" },
                        onClick1 = { step = 1 },
                        label2 = "Farmer",
                        value2 = farmerName,
                        onClick2 = { step = 2 }
                    )
                    VisualSearchBar(
                        value = vegSearch,
                        onValueChange = { vegSearch = it },
                        placeholder = "Search Vegetable (e.g. Tomato, Aloo, Mirchi)..."
                    )
                    VegetablePictureGrid(
                        masterVegNames = vegNames,
                        searchQuery = vegSearch,
                        selectedVeg = vegName,
                        usageCounts = vegUsageCounts,
                        masterVegItems = vegetables,
                        onSelect = { chosen ->
                            vegName = chosen
                            val matched = vegetables.firstOrNull { it.name.equals(chosen, ignoreCase = true) }
                            if (matched != null) {
                                unit = matched.unit
                                rateDivisor = matched.rateDivisor
                            } else {
                                val catMatch = VegetableCatalog.commonIndianVegetables.firstOrNull { it.name.equals(chosen, ignoreCase = true) }
                                if (catMatch != null) {
                                    unit = catMatch.unit
                                    rateDivisor = catMatch.rateDivisor
                                }
                            }
                            keyboardController?.hide()
                            focusManager.clearFocus()
                            step = 4
                        },
                        modifier = Modifier.weight(1f)
                    )
                }

                // PAGE 4: Selected Vegetable Details + Add Item -> Loop to Page 2
                else -> {
                    val vegVisual = remember(vegName) { VegetableCatalog.visualFor(vegName) }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        // Top Selected Vegetable Picture Banner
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
                                    Text(
                                        vegName.ifBlank { "Vegetable" },
                                        fontSize = 19.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = MandiColors.Text
                                    )
                                    Text(
                                        "Farmer: $farmerName • Buyer: ${buyerName.ifBlank { "Cash" }}",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = MandiColors.TextSub,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                TextButton(onClick = { step = 3 }) {
                                    Text("Change", fontWeight = FontWeight.Bold)
                                }
                            }
                        }

                        // Stock Type
                        MandiSegmentedToggle(
                            options = listOf(
                                SegmentedOption("fresh", "🌿 Fresh (Today)"),
                                SegmentedOption("shillak", "📦 Shillak (Old)")
                            ),
                            selectedValue = stockType,
                            onSelect = { stockType = it },
                            height = 44.dp
                        )

                        // Bags + Weight/Qty
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                            OutlinedTextField(
                                value = bagsText,
                                onValueChange = { s -> bagsText = s.filter { it.isDigit() } },
                                label = { Text("Bags") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.weight(0.85f)
                            )
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = Color.White,
                                border = BorderStroke(if (weightKeypadOpen) 2.dp else 1.dp, if (weightKeypadOpen) MandiColors.Primary else MandiColors.Border),
                                modifier = Modifier
                                    .weight(1.4f)
                                    .height(58.dp)
                                    .clickable {
                                        keyboardController?.hide()
                                        focusManager.clearFocus()
                                        weightKeypadOpen = true
                                    }
                            ) {
                                Column(
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                    verticalArrangement = Arrangement.Center
                                ) {
                                    Text("Weight / Qty ($unit) • +, ×", fontSize = 11.sp, color = MandiColors.Primary, fontWeight = FontWeight.Bold)
                                    Text(
                                        text = if (qtyInput.isEmpty()) "Tap to enter" else "$qtyInput = ${String.format(Locale.US, "%.2f", evalQty.netQty)}",
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = if (qtyInput.isEmpty()) MandiColors.TextSub else MandiColors.Text,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        }

                        // Buyer Rate + Rate Unit
                        OutlinedTextField(
                            value = rateText,
                            onValueChange = { s ->
                                val clean = s.filter { ch -> ch.isDigit() || ch == '.' }
                                if (clean.count { it == '.' } <= 1) rateText = clean
                            },
                            label = { Text("Buyer Rate (₹)") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        )

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            listOf(10 to "Per 10Kg", 1 to "Per 1 Qty", 12 to "Per 12", 100 to "Per 100").forEach { (div, label) ->
                                val sel = rateDivisor == div
                                FilterChip(
                                    selected = sel,
                                    onClick = {
                                        rateDivisor = div
                                        unit = if (div == 10) "Kg" else "Qty"
                                    },
                                    label = { Text(label, fontWeight = FontWeight.Bold, fontSize = 11.5.sp, maxLines = 1) },
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }

                        Button(
                            onClick = { addItemAndLoop() },
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth().height(54.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary)
                        ) {
                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(22.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = "ADD ITEM • ₹${String.format(Locale.US, "%.2f", previewAmt)}",
                                style = tabularStyle(TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 16.sp))
                            )
                        }
                    }
                }
            }
        }
    }

    // View Items Dialog
    if (showViewItemsSheet) {
        AlertDialog(
            onDismissRequest = { showViewItemsSheet = false },
            title = { Text("Added Items (${itemsList.size})", fontWeight = FontWeight.ExtraBold) },
            text = {
                if (itemsList.isEmpty()) {
                    Text("No items added yet.", color = MandiColors.TextSub)
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxWidth().heightIn(max = 360.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        itemsIndexed(itemsList) { idx, it ->
                            val vis = VegetableCatalog.visualFor(it.vegetableName)
                            Surface(
                                color = MandiColors.CardMuted,
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, MandiColors.Divider)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(vis.picture, fontSize = 22.sp)
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${idx + 1}. ${it.vegetableName}", fontWeight = FontWeight.Bold, fontSize = 13.5.sp)
                                        Text("${it.farmerName} • ${it.bags}Bg • ${it.qty} ${it.unit}", fontSize = 11.5.sp, color = MandiColors.TextSub)
                                        Text("₹${String.format(Locale.US, "%.2f", it.amount)}", fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp, color = MandiColors.Emerald)
                                    }
                                    IconButton(onClick = { editExistingItem(idx) }) {
                                        Icon(Icons.Default.Edit, contentDescription = "Edit", tint = MandiColors.Primary)
                                    }
                                    IconButton(onClick = { itemsList.removeAt(idx) }) {
                                        Icon(Icons.Default.Delete, contentDescription = "Remove", tint = MandiColors.Danger)
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showViewItemsSheet = false }) {
                    Text("Close", fontWeight = FontWeight.Bold)
                }
            }
        )
    }

    if (showExitConfirm) {
        AlertDialog(
            onDismissRequest = { showExitConfirm = false },
            title = { Text("Unsaved Bill Draft", fontWeight = FontWeight.ExtraBold) },
            text = { Text("Keep current draft (${itemsList.size} item(s)) or discard it?") },
            confirmButton = {
                Button(
                    onClick = {
                        db.saveBillDraft(currentDraft)
                        showExitConfirm = false
                        onBack()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary)
                ) { Text("Keep & Exit", fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                Row {
                    TextButton(onClick = {
                        db.clearBillDraft()
                        showExitConfirm = false
                        onBack()
                    }) { Text("Discard", color = MandiColors.Danger, fontWeight = FontWeight.Bold) }
                    TextButton(onClick = { showExitConfirm = false }) { Text("Stay") }
                }
            }
        )
    }

    if (showDiscardAllConfirm) {
        AlertDialog(
            onDismissRequest = { showDiscardAllConfirm = false },
            title = { Text("Clear Current Bill?", fontWeight = FontWeight.ExtraBold) },
            text = { Text("Clear all items and start fresh?") },
            confirmButton = {
                Button(
                    onClick = {
                        buyerName = ""
                        paymentMode = "Cash"
                        farmerName = ""
                        vegName = ""
                        bagsText = ""
                        qtyInput = ""
                        rateText = ""
                        itemsList.clear()
                        db.clearBillDraft()
                        step = 1
                        weightKeypadOpen = false
                        showDiscardAllConfirm = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Danger)
                ) { Text("Clear All", fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                TextButton(onClick = { showDiscardAllConfirm = false }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun SelectedSummaryBar(
    label1: String,
    value1: String,
    onClick1: () -> Unit,
    label2: String? = null,
    value2: String? = null,
    onClick2: (() -> Unit)? = null
) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        Surface(
            color = MandiColors.PrimarySoft,
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.weight(1f).clickable { onClick1() }
        ) {
            Text(
                text = "$label1: $value1",
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = MandiColors.Primary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
            )
        }
        if (label2 != null && value2 != null && onClick2 != null) {
            Surface(
                color = MandiColors.EmeraldSoft,
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.weight(1f).clickable { onClick2() }
            ) {
                Text(
                    text = "$label2: $value2",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = MandiColors.Emerald,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                )
            }
        }
    }
}

@Composable
private fun CustomWeightKeypad(
    qtyInput: String,
    netQty: Double,
    unit: String,
    onKey: (String) -> Unit,
    onDone: () -> Unit
) {
    val haptic = LocalHapticFeedback.current
    Surface(shadowElevation = 14.dp, color = MandiColors.KeypadBg) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .border(width = 1.dp, color = MandiColors.Border)
                .padding(horizontal = 10.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color.White, RoundedCornerShape(12.dp))
                    .border(2.dp, MandiColors.Primary, RoundedCornerShape(12.dp))
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = qtyInput,
                    style = tabularStyle(TextStyle(fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Text)),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                if (qtyInput.isNotEmpty() || netQty > 0.0) {
                    Spacer(Modifier.width(8.dp))
                    Surface(color = MandiColors.EmeraldSoft, shape = RoundedCornerShape(8.dp)) {
                        Text(
                            text = "= ${String.format(Locale.US, "%.2f", netQty)} $unit",
                            style = tabularStyle(TextStyle(fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Emerald)),
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                }
            }

            val rows = listOf(
                listOf("7", "8", "9", "DEL"),
                listOf("4", "5", "6", "×"),
                listOf("1", "2", "3", "+"),
                listOf("C", "0", ".", "DONE")
            )
            rows.forEach { rowKeys ->
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    rowKeys.forEach { k ->
                        val isOp = k == "+" || k == "×"
                        val isDone = k == "DONE"
                        val isClearOrDel = k == "C" || k == "DEL"
                        val bg = when {
                            isDone -> MandiColors.Emerald
                            isOp -> MandiColors.Primary
                            isClearOrDel -> MandiColors.DangerSoft
                            else -> Color.White
                        }
                        val fg = when {
                            isDone || isOp -> Color.White
                            isClearOrDel -> MandiColors.Danger
                            else -> MandiColors.Text
                        }
                        Surface(
                            color = bg,
                            shape = RoundedCornerShape(12.dp),
                            shadowElevation = 1.dp,
                            modifier = Modifier
                                .weight(1f)
                                .height(54.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable {
                                    haptic.performHapticFeedback(if (isDone) HapticFeedbackType.LongPress else HapticFeedbackType.TextHandleMove)
                                    if (isDone) onDone() else onKey(k)
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                when (k) {
                                    "DEL" -> Icon(Icons.AutoMirrored.Filled.Backspace, contentDescription = "Backspace", tint = fg, modifier = Modifier.size(22.dp))
                                    "DONE" -> Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(Icons.Default.Check, contentDescription = null, tint = fg, modifier = Modifier.size(20.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("DONE", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = fg)
                                    }
                                    else -> Text(k, style = tabularStyle(TextStyle(fontSize = if (isOp) 24.sp else 21.sp, fontWeight = FontWeight.ExtraBold, color = fg)))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
