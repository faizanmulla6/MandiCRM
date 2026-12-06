package com.cmech.mandicrm.mobile.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Assessment
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.MandiDatabase
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private fun shiftIsoDate(isoDate: String, deltaDays: Int): String {
    return runCatching {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val parsed = fmt.parse(isoDate) ?: Date()
        val cal = Calendar.getInstance().apply {
            time = parsed
            add(Calendar.DAY_OF_MONTH, deltaDays)
        }
        fmt.format(cal.time)
    }.getOrElse { isoDate }
}

private fun isoDateToUtcMillis(isoDate: String): Long? {
    return runCatching {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        fmt.parse(isoDate)?.time
    }.getOrNull()
}

private fun utcMillisToIsoDate(millis: Long): String {
    val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }
    return fmt.format(Date(millis))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FarmerReportScreen(
    db: MandiDatabase,
    onNavigate: (AppScreen) -> Unit,
    onBack: () -> Unit
) {
    val today = remember { db.todayISO() }
    var dateFilter by remember { mutableStateOf(today) }
    var showAllDates by remember { mutableStateOf(false) }
    var search by remember { mutableStateOf("") }
    var showDatePicker by remember { mutableStateOf(false) }

    val rows = remember(dateFilter, showAllDates, search) {
        db.getFarmerWiseReport(
            dateFilter = if (showAllDates) "" else dateFilter,
            query = search
        )
    }
    val totalRev = rows.sumOf { it.totalRevenue }
    val totalBags = rows.sumOf { it.totalBags }
    val totalBills = rows.sumOf { it.billCount }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Farmer Report (${rows.size})", fontWeight = FontWeight.ExtraBold) },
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
                currentScreen = AppScreen.FARMER_REPORT,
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
                label = { Text("Search Farmer, Vegetable, or Buyer", fontWeight = FontWeight.SemiBold) },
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

            // Interactive Date Stepper + Calendar Picker Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, MandiColors.Divider),
                shape = RoundedCornerShape(12.dp)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 6.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    IconButton(onClick = {
                        showAllDates = false
                        dateFilter = shiftIsoDate(dateFilter, -1)
                    }) {
                        Icon(Icons.Default.ChevronLeft, contentDescription = "Previous Day", tint = MandiColors.Primary)
                    }

                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { showDatePicker = true }
                            .padding(horizontal = 10.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.CalendarMonth, contentDescription = "Select Date", tint = MandiColors.Primary, modifier = Modifier.size(19.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = if (showAllDates) "All Dates (Tap to pick date)" else dateFilter,
                            style = tabularStyle(TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 15.5.sp, color = MandiColors.Primary))
                        )
                    }

                    IconButton(onClick = {
                        showAllDates = false
                        dateFilter = shiftIsoDate(dateFilter, 1)
                    }) {
                        Icon(Icons.Default.ChevronRight, contentDescription = "Next Day", tint = MandiColors.Primary)
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                MandiSegmentedToggle(
                    options = listOf(
                        SegmentedOption(false, "Today ($today)"),
                        SegmentedOption(true, "All Dates")
                    ),
                    selectedValue = showAllDates,
                    onSelect = { all ->
                        showAllDates = all
                        if (!all && dateFilter.isBlank()) dateFilter = today
                    },
                    height = 42.dp,
                    modifier = Modifier.weight(1f)
                )
                OutlinedButton(
                    onClick = { showDatePicker = true },
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, MandiColors.Border),
                    colors = ButtonDefaults.outlinedButtonColors(containerColor = Color.White),
                    modifier = Modifier.height(42.dp)
                ) {
                    Icon(Icons.Default.CalendarMonth, contentDescription = null, modifier = Modifier.size(17.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Pick", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                }
            }

            // Summary KPI Bar
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, MandiColors.Divider),
                shape = RoundedCornerShape(14.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "Farmers: ${rows.size} • Bills: $totalBills • Bags: $totalBags",
                        style = tabularStyle(TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 13.5.sp, color = MandiColors.Text))
                    )
                    Text(
                        "₹ ${String.format(Locale.US, "%.2f", totalRev)}",
                        style = tabularStyle(TextStyle(fontWeight = FontWeight.ExtraBold, color = MandiColors.Emerald, fontSize = 19.sp))
                    )
                }
            }

            if (rows.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.Default.Assessment,
                    title = "No Farmer Sales Yet",
                    subtitle = if (search.isNotBlank()) {
                        "No farmer sales match \"$search\"."
                    } else {
                        "Once bills are created for ${if (showAllDates) "any date" else dateFilter}, farmer details will appear here."
                    }
                )
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxSize()
                ) {
                    items(
                        items = rows,
                        key = { it.farmerName.lowercase(Locale.US) },
                        contentType = { "farmer_report_card" }
                    ) { r ->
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
                                                r.farmerName,
                                                fontWeight = FontWeight.ExtraBold,
                                                fontSize = 16.5.sp,
                                                color = MandiColors.Text,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f, fill = false)
                                            )
                                            StatusBadge(
                                                text = "${r.billCount} BILL${if (r.billCount == 1) "" else "S"}",
                                                containerColor = MandiColors.PrimarySoft,
                                                contentColor = MandiColors.Primary
                                            )
                                        }
                                        Text(
                                            "${r.items.size} item(s) • ${r.totalBags} bags • ${String.format(Locale.US, "%.2f", r.totalQty)} qty/kg",
                                            style = tabularStyle(TextStyle(fontSize = 12.5.sp, fontWeight = FontWeight.Medium, color = MandiColors.TextSub))
                                        )
                                    }
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        "₹${String.format(Locale.US, "%.2f", r.totalRevenue)}",
                                        style = tabularStyle(TextStyle(fontWeight = FontWeight.ExtraBold, fontSize = 18.sp, color = MandiColors.Primary))
                                    )
                                }

                                Spacer(Modifier.height(8.dp))

                                Surface(
                                    color = MandiColors.CardMuted,
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(
                                        modifier = Modifier.padding(10.dp),
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        r.items.forEach { item ->
                                            val tag = if (item.stockType == "shillak") " [SHILLAK]" else ""
                                            val datePart = if (showAllDates) " • ${item.billDate}" else ""
                                            val qtyPart = if (item.qty > 0.0) ", ${item.qty} ${item.unit}" else ""
                                            Text(
                                                "• ${item.vegetableName}$tag (${item.buyerName}$datePart • ${item.paymentMode}): ${item.bags}bg$qtyPart @ ₹${item.rate} = ₹${String.format(Locale.US, "%.2f", item.amount)}",
                                                fontSize = 12.5.sp,
                                                fontWeight = FontWeight.Medium,
                                                color = MandiColors.Text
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
    }

    if (showDatePicker) {
        val datePickerState = rememberDatePickerState(
            initialSelectedDateMillis = isoDateToUtcMillis(dateFilter) ?: System.currentTimeMillis()
        )
        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                TextButton(onClick = {
                    val millis = datePickerState.selectedDateMillis
                    if (millis != null) {
                        dateFilter = utcMillisToIsoDate(millis)
                        showAllDates = false
                    }
                    showDatePicker = false
                }) {
                    Text("OK", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showDatePicker = false }) {
                    Text("Cancel")
                }
            }
        ) {
            DatePicker(state = datePickerState)
        }
    }
}
