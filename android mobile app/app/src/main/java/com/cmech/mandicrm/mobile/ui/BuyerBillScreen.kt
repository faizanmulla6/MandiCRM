package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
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
import kotlinx.coroutines.launch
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
    val scope = rememberCoroutineScope()
    val keyboardController = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current

    val buyers = remember { db.getBuyers() }
    val farmers = remember { db.getFarmers() }
    val vegetables = remember { db.getVegetables() }
    val vegNames = remember(vegetables) { vegetables.map { it.name } }

    val initialDraft = remember { db.getBillDraft() }

    var buyerName by remember { mutableStateOf(initialDraft?.buyerName ?: "") }
    var paymentMode by remember { mutableStateOf(initialDraft?.paymentMode ?: "Cash") }

    // Current item entry inputs
    var farmerName by remember { mutableStateOf(initialDraft?.farmerName ?: "") }
    var vegName by remember { mutableStateOf(initialDraft?.vegName ?: "") }
    var bagsText by remember { mutableStateOf(initialDraft?.bagsText ?: "") }
    var qtyInput by remember { mutableStateOf(initialDraft?.qtyInput ?: "") }
    var unit by remember { mutableStateOf(initialDraft?.unit ?: "Kg") }
    var rateDivisor by remember { mutableStateOf(initialDraft?.rateDivisor ?: 10) }
    var rateText by remember { mutableStateOf(initialDraft?.rateText ?: "") }
    var stockType by remember { mutableStateOf("fresh") } // "fresh" or "shillak"

    var weightKeypadOpen by remember { mutableStateOf(false) }
    var showExitConfirm by remember { mutableStateOf(false) }
    var showDiscardAllConfirm by remember { mutableStateOf(false) }

    val bagsBringIntoView = remember { BringIntoViewRequester() }
    val weightBringIntoView = remember { BringIntoViewRequester() }
    val rateBringIntoView = remember { BringIntoViewRequester() }
    val rateFocusRequester = remember { FocusRequester() }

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

    // Continuously persist unsaved bill draft so Home/Back/App-switch never loses work
    LaunchedEffect(
        buyerName,
        paymentMode,
        farmerName,
        vegName,
        bagsText,
        qtyInput,
        unit,
        rateDivisor,
        rateText,
        itemsList.toList()
    ) {
        if (currentDraft.hasAnyData) {
            db.saveBillDraft(currentDraft)
        } else {
            db.clearBillDraft()
        }
    }

    fun handleBackPress() {
        when {
            weightKeypadOpen -> weightKeypadOpen = false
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

    fun addItem() {
        val f = farmerName.trim()
        val v = vegName.trim()
        val bags = bagsText.toIntOrNull() ?: 0
        if (f.isEmpty()) {
            Toast.makeText(context, "Enter Farmer Name", Toast.LENGTH_SHORT).show()
            return
        }
        if (v.isEmpty()) {
            Toast.makeText(context, "Enter Vegetable Name", Toast.LENGTH_SHORT).show()
            return
        }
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
        weightKeypadOpen = false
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
        Toast.makeText(context, "Loaded item #${idx + 1} for editing", Toast.LENGTH_SHORT).show()
    }

    fun saveAndMaybePrint(doPrint: Boolean) {
        if (itemsList.isEmpty()) {
            Toast.makeText(context, "Add at least one item first", Toast.LENGTH_SHORT).show()
            return
        }
        val effBuyer = if (paymentMode == "Khata" && buyerName.trim().isEmpty()) {
            Toast.makeText(context, "Enter Buyer Name for Khata bill", Toast.LENGTH_SHORT).show()
            return
        } else buyerName.trim().ifEmpty { "Cash Business" }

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
                    Column {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text("New Buyer Bill", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                            if (currentDraft.hasAnyData) {
                                Surface(
                                    color = MandiColors.Emerald.copy(alpha = 0.28f),
                                    shape = RoundedCornerShape(999.dp)
                                ) {
                                    Text(
                                        text = "AUTO-SAVED",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = Color(0xFFD1FAE5),
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                    )
                                }
                            }
                        }
                        Text("Staff: $activeStaff", fontSize = 11.5.sp, color = Color(0xFFCBD5E1))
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
            if (weightKeypadOpen) {
                CustomWeightKeypad(
                    qtyInput = qtyInput,
                    netQty = evalQty.netQty,
                    unit = unit,
                    onKey = { appendWeightToken(it) },
                    onDone = {
                        weightKeypadOpen = false
                        rateFocusRequester.requestFocus()
                    }
                )
            } else {
                Surface(shadowElevation = 10.dp, color = Color.White) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(horizontal = 14.dp, vertical = 10.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text(
                                    "${itemsList.size} Item(s) • $totalBags Bag(s)",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp,
                                    color = MandiColors.TextSub
                                )
                                Text(
                                    buyerName.trim().ifEmpty { if (paymentMode == "Cash") "Cash Business" else "Select Buyer" },
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MandiColors.Primary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Text(
                                "₹ ${String.format(Locale.US, "%.2f", grandTotal)}",
                                fontSize = 23.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = MandiColors.Primary
                            )
                        }
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                onClick = { saveAndMaybePrint(false) },
                                modifier = Modifier.weight(1f).height(50.dp),
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary)
                            ) {
                                Icon(Icons.Default.Save, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("SAVE", fontWeight = FontWeight.Bold)
                            }
                            Button(
                                onClick = { saveAndMaybePrint(true) },
                                modifier = Modifier.weight(1.25f).height(50.dp),
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald)
                            ) {
                                Icon(Icons.Default.Print, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("SAVE & PRINT", fontWeight = FontWeight.Bold)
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
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // Buyer & Payment Mode Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, MandiColors.Divider),
                shape = RoundedCornerShape(14.dp)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = paymentMode == "Cash",
                            onClick = { paymentMode = "Cash"; weightKeypadOpen = false },
                            label = { Text("CASH BILL", fontWeight = FontWeight.ExtraBold) },
                            leadingIcon = if (paymentMode == "Cash") { { Icon(Icons.Default.Check, null, modifier = Modifier.size(16.dp)) } } else null,
                            colors = FilterChipDefaults.filterChipColors(selectedContainerColor = MandiColors.EmeraldSoft, selectedLabelColor = MandiColors.Emerald),
                            modifier = Modifier.weight(1f)
                        )
                        FilterChip(
                            selected = paymentMode == "Khata",
                            onClick = { paymentMode = "Khata"; weightKeypadOpen = false },
                            label = { Text("KHATA (CREDIT)", fontWeight = FontWeight.ExtraBold) },
                            leadingIcon = if (paymentMode == "Khata") { { Icon(Icons.Default.Check, null, modifier = Modifier.size(16.dp)) } } else null,
                            colors = FilterChipDefaults.filterChipColors(selectedContainerColor = MandiColors.AmberSoft, selectedLabelColor = MandiColors.Amber),
                            modifier = Modifier.weight(1f)
                        )
                    }
                    AutoSuggestTextField(
                        value = buyerName,
                        onValueChange = { buyerName = it },
                        label = "Buyer Name",
                        suggestions = buyers,
                        quickPicks = buyers.take(4),
                        placeholder = if (paymentMode == "Cash") "Cash Business (optional)" else "Select or type buyer...",
                        onFocused = { weightKeypadOpen = false }
                    )
                }
            }

            // Added Items Card — Always shown ABOVE the Add Item card
            AnimatedVisibility(visible = itemsList.isNotEmpty()) {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, MandiColors.Emerald.copy(alpha = 0.35f)),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            StatusBadge(
                                text = "ADDED ITEMS (${itemsList.size})",
                                containerColor = MandiColors.EmeraldSoft,
                                contentColor = MandiColors.Emerald
                            )
                            Text("Tap row to edit", fontSize = 11.sp, color = MandiColors.TextSub, fontWeight = FontWeight.Medium)
                        }
                        HorizontalDivider(color = MandiColors.Divider)
                        itemsList.forEachIndexed { idx, it ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(MandiColors.CardMuted)
                                    .clickable { editExistingItem(idx) }
                                    .padding(vertical = 8.dp, horizontal = 10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        val qtyPart = if (it.qty > 0.0) " • ${it.qty} ${it.unit}" else ""
                                        Text(
                                            "${idx + 1}. ${it.vegetableName} • ${it.bags}bg$qtyPart",
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 14.sp,
                                            color = MandiColors.Text,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f, fill = false)
                                        )
                                        if (it.stockType == "shillak") {
                                            StatusBadge(
                                                text = "SHILLAK",
                                                containerColor = MandiColors.AmberSoft,
                                                contentColor = MandiColors.Amber
                                            )
                                        }
                                    }
                                    Text(
                                        "${it.farmerName}${if (it.qtyExpr.isNotEmpty()) " (${it.qtyExpr})" else ""} @ ₹${it.rate}",
                                        fontSize = 12.sp,
                                        color = MandiColors.TextSub
                                    )
                                }
                                Text(
                                    "₹${String.format(Locale.US, "%.2f", it.amount)}",
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 15.sp,
                                    color = MandiColors.Primary
                                )
                                IconButton(onClick = { itemsList.removeAt(idx) }) {
                                    Icon(Icons.Default.Delete, contentDescription = "Remove", tint = MandiColors.Danger, modifier = Modifier.size(20.dp))
                                }
                            }
                            if (idx < itemsList.lastIndex) Spacer(Modifier.height(2.dp))
                        }
                    }
                }
            }

            // Add Vegetable Item Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, MandiColors.Divider),
                shape = RoundedCornerShape(14.dp)
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("ADD VEGETABLE ITEM", fontSize = 12.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Primary)
                        if (evalQty.netQty > 0.0 || rateVal > 0.0) {
                            StatusBadge(
                                text = "₹ ${String.format(Locale.US, "%.2f", previewAmt)}",
                                containerColor = MandiColors.PrimarySoft,
                                contentColor = MandiColors.Primary
                            )
                        }
                    }

                    AutoSuggestTextField(
                        value = farmerName,
                        onValueChange = { farmerName = it },
                        label = "Farmer Name",
                        suggestions = farmers,
                        quickPicks = farmers.take(4),
                        placeholder = "Select or type farmer...",
                        onFocused = { weightKeypadOpen = false }
                    )

                    AutoSuggestTextField(
                        value = vegName,
                        onValueChange = { vegName = it },
                        label = "Vegetable Name",
                        suggestions = vegNames,
                        quickPicks = vegNames.take(6),
                        placeholder = "Tomato, Onion, Potato...",
                        onFocused = { weightKeypadOpen = false },
                        onPick = { picked ->
                            val found = vegetables.firstOrNull { it.name.equals(picked, ignoreCase = true) }
                            if (found != null) {
                                unit = found.unit
                                rateDivisor = found.rateDivisor
                            }
                        }
                    )

                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Stock:", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = MandiColors.TextSub)
                        FilterChip(
                            selected = stockType == "fresh",
                            onClick = { stockType = "fresh"; weightKeypadOpen = false },
                            label = { Text("Fresh (Today)", fontWeight = FontWeight.Bold) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MandiColors.EmeraldSoft,
                                selectedLabelColor = MandiColors.Emerald
                            )
                        )
                        FilterChip(
                            selected = stockType == "shillak",
                            onClick = { stockType = "shillak"; weightKeypadOpen = false },
                            label = { Text("Shillak (Old Stock)", fontWeight = FontWeight.Bold) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MandiColors.AmberSoft,
                                selectedLabelColor = MandiColors.Amber
                            )
                        )
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                        OutlinedTextField(
                            value = bagsText,
                            onValueChange = { bagsText = it.filter { ch -> ch.isDigit() } },
                            label = { Text("Bags") },
                            textStyle = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = MandiColors.Primary,
                                unfocusedBorderColor = MandiColors.Border
                            ),
                            modifier = Modifier
                                .weight(0.35f)
                                .bringIntoViewRequester(bagsBringIntoView)
                                .onFocusChanged { st ->
                                    if (st.isFocused) {
                                        weightKeypadOpen = false
                                        scope.launch { bagsBringIntoView.bringIntoView() }
                                    }
                                }
                        )

                        // Custom-keypad Weight/Qty Box (no pretext inside cell)
                        Box(
                            modifier = Modifier
                                .weight(0.65f)
                                .bringIntoViewRequester(weightBringIntoView)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable {
                                    focusManager.clearFocus()
                                    keyboardController?.hide()
                                    weightKeypadOpen = true
                                    scope.launch { weightBringIntoView.bringIntoView() }
                                }
                        ) {
                            OutlinedTextField(
                                value = qtyInput,
                                onValueChange = {},
                                readOnly = true,
                                enabled = false,
                                label = { Text("Weight / Qty") },
                                textStyle = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
                                trailingIcon = {
                                    if (qtyInput.isNotEmpty()) {
                                        IconButton(onClick = { qtyInput = "" }) {
                                            Icon(Icons.Default.Clear, contentDescription = "Clear", tint = MandiColors.Danger, modifier = Modifier.size(18.dp))
                                        }
                                    } else {
                                        Icon(Icons.Default.Calculate, contentDescription = "Keypad", tint = MandiColors.Primary)
                                    }
                                },
                                colors = OutlinedTextFieldDefaults.colors(
                                    disabledTextColor = MandiColors.Text,
                                    disabledBorderColor = if (weightKeypadOpen) MandiColors.Primary else MandiColors.Border,
                                    disabledLabelColor = if (weightKeypadOpen) MandiColors.Primary else MandiColors.TextSub,
                                    disabledContainerColor = if (weightKeypadOpen) Color(0xFFF0F7FF) else Color.White
                                ),
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    if (evalQty.expr.isNotEmpty() || evalQty.netQty > 0) {
                        Surface(color = MandiColors.EmeraldSoft, shape = RoundedCornerShape(8.dp)) {
                            Text(
                                text = "Net Weight / Qty: ${String.format(Locale.US, "%.2f", evalQty.netQty)} $unit",
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = MandiColors.Emerald,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                            )
                        }
                    }

                    OutlinedTextField(
                        value = rateText,
                        onValueChange = { s ->
                            val clean = s.filter { ch -> ch.isDigit() || ch == '.' }
                            if (clean.count { it == '.' } <= 1) rateText = clean
                        },
                        label = { Text(if (rateDivisor == 10) "Buyer Rate / 10Kg (B.Rate ₹)" else "Buyer Rate / Unit (B.Rate ₹)") },
                        placeholder = { Text("Enter B.Rate") },
                        textStyle = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = MandiColors.Primary,
                            unfocusedBorderColor = MandiColors.Border
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .focusRequester(rateFocusRequester)
                            .bringIntoViewRequester(rateBringIntoView)
                            .onFocusChanged { st ->
                                if (st.isFocused) {
                                    weightKeypadOpen = false
                                    scope.launch { rateBringIntoView.bringIntoView() }
                                }
                            }
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Rate Unit:", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = MandiColors.TextSub)
                        FilterChip(
                            selected = rateDivisor == 10,
                            onClick = { unit = "Kg"; rateDivisor = 10 },
                            label = { Text("Per 10Kg", fontWeight = FontWeight.Bold) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MandiColors.PrimarySoft,
                                selectedLabelColor = MandiColors.Primary
                            )
                        )
                        FilterChip(
                            selected = rateDivisor == 1,
                            onClick = { unit = "Qty"; rateDivisor = 1 },
                            label = { Text("Per 1 Qty/Kg", fontWeight = FontWeight.Bold) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MandiColors.PrimarySoft,
                                selectedLabelColor = MandiColors.Primary
                            )
                        )
                    }

                    Button(
                        onClick = { addItem() },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth().height(50.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary)
                    ) {
                        Icon(Icons.Default.Add, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = "ADD ITEM • ₹${String.format(Locale.US, "%.2f", previewAmt)}",
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 15.sp
                        )
                    }
                }
            }
        }
    }

    if (showExitConfirm) {
        AlertDialog(
            onDismissRequest = { showExitConfirm = false },
            title = { Text("Unsaved Bill Draft", fontWeight = FontWeight.ExtraBold) },
            text = {
                Text(
                    "Your current work${if (itemsList.isNotEmpty()) " (${itemsList.size} item(s), ₹${String.format(Locale.US, "%.2f", grandTotal)})" else ""} is saved as a draft. Do you want to keep it so you can resume later, or discard it?"
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        db.saveBillDraft(currentDraft)
                        showExitConfirm = false
                        onBack()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary)
                ) {
                    Text("Keep Draft & Exit", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(
                        onClick = {
                            db.clearBillDraft()
                            showExitConfirm = false
                            onBack()
                        }
                    ) {
                        Text("Discard", color = MandiColors.Danger, fontWeight = FontWeight.Bold)
                    }
                    TextButton(onClick = { showExitConfirm = false }) {
                        Text("Stay", fontWeight = FontWeight.Bold)
                    }
                }
            }
        )
    }

    if (showDiscardAllConfirm) {
        AlertDialog(
            onDismissRequest = { showDiscardAllConfirm = false },
            title = { Text("Clear Current Bill?", fontWeight = FontWeight.ExtraBold) },
            text = { Text("This will clear all unsaved items and inputs in this bill draft.") },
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
private fun CustomWeightKeypad(
    qtyInput: String,
    netQty: Double,
    unit: String,
    onKey: (String) -> Unit,
    onDone: () -> Unit
) {
    Surface(
        shadowElevation = 12.dp,
        color = Color(0xFFF8FAFC)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .border(width = 1.dp, color = MandiColors.Border)
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color.White, RoundedCornerShape(10.dp))
                    .border(1.5.dp, MandiColors.Primary, RoundedCornerShape(10.dp))
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = qtyInput,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = MandiColors.Text,
                    modifier = Modifier.weight(1f)
                )
                if (qtyInput.isNotEmpty() || netQty > 0.0) {
                    Text(
                        text = "= ${String.format(Locale.US, "%.2f", netQty)} $unit",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = MandiColors.Emerald
                    )
                }
            }

            val rows = listOf(
                listOf("7", "8", "9", "DEL"),
                listOf("4", "5", "6", "×"),
                listOf("1", "2", "3", "+"),
                listOf("C", "0", ".", "DONE")
            )
            rows.forEach { rowKeys ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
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
                            shape = RoundedCornerShape(10.dp),
                            shadowElevation = 1.dp,
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable {
                                    if (isDone) onDone() else onKey(k)
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                when (k) {
                                    "DEL" -> Icon(Icons.AutoMirrored.Filled.Backspace, contentDescription = "Backspace", tint = fg)
                                    "DONE" -> Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(Icons.Default.Check, contentDescription = null, tint = fg, modifier = Modifier.size(18.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("DONE", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = fg)
                                    }
                                    else -> Text(k, fontSize = if (isOp) 22.sp else 19.sp, fontWeight = FontWeight.Bold, color = fg)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
