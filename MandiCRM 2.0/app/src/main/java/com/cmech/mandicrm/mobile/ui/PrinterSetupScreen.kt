package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Bluetooth
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Print
import androidx.compose.material.icons.filled.Receipt
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.printer.BluetoothThermalPrinter

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PrinterSetupScreen(
    db: MandiDatabase,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    var settings by remember { mutableStateOf(db.getSettings()) }
    var shopName by remember { mutableStateOf(settings.shopName) }
    var shopMobile by remember { mutableStateOf(settings.shopMobile) }
    var buyerCommText by remember {
        mutableStateOf(
            if (settings.buyerCommissionPct % 1.0 == 0.0) settings.buyerCommissionPct.toInt().toString()
            else settings.buyerCommissionPct.toString()
        )
    }
    var pairedDevices by remember { mutableStateOf(BluetoothThermalPrinter.getPairedDevices(context)) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Printer Setup", fontWeight = FontWeight.ExtraBold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MandiColors.Primary, titleContentColor = Color.White)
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
                .verticalScroll(rememberScrollState())
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Bluetooth Thermal Printer Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, MandiColors.Divider),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    MandiSectionHeader(
                        title = "BLUETOOTH THERMAL PRINTER",
                        icon = Icons.Default.Bluetooth
                    )

                    Surface(
                        color = if (settings.printerMac.isNotBlank()) MandiColors.EmeraldSoft else MandiColors.AmberSoft,
                        border = BorderStroke(
                            1.dp,
                            if (settings.printerMac.isNotBlank()) MandiColors.Emerald.copy(alpha = 0.25f) else MandiColors.Amber.copy(alpha = 0.25f)
                        ),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    "Thermal Printer Status",
                                    fontSize = 12.sp,
                                    color = MandiColors.TextSub,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = if (settings.printerMac.isNotBlank()) {
                                        "Connected (${settings.printerPaperWidth}): ${settings.printerName.ifBlank { settings.printerMac }}"
                                    } else {
                                        "Not Configured — Uses ${settings.printerPaperWidth} Thermal PDF"
                                    },
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 13.5.sp,
                                    color = if (settings.printerMac.isNotBlank()) MandiColors.Emerald else MandiColors.Amber
                                )
                            }
                            if (settings.printerMac.isNotBlank()) {
                                TextButton(onClick = {
                                    val updated = settings.copy(printerName = "", printerMac = "")
                                    db.saveSettings(updated)
                                    settings = updated
                                    Toast.makeText(context, "Cleared printer — will use Thermal PDF", Toast.LENGTH_SHORT).show()
                                }) {
                                    Text("Clear", color = MandiColors.Danger, fontWeight = FontWeight.ExtraBold)
                                }
                            }
                        }
                    }

                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Paper / Receipt Format", fontSize = 12.5.sp, color = MandiColors.TextSub, fontWeight = FontWeight.ExtraBold)
                        MandiSegmentedToggle(
                            options = listOf(
                                SegmentedOption("80mm", "80mm"),
                                SegmentedOption("57mm", "57mm")
                            ),
                            selectedValue = settings.printerPaperWidth,
                            onSelect = { code ->
                                val updated = settings.copy(printerPaperWidth = code)
                                db.saveSettings(updated)
                                settings = updated
                                Toast.makeText(context, "Format set to $code", Toast.LENGTH_SHORT).show()
                            },
                            height = 44.dp
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            listOf("4x6" to "4×6 in PDF", "5x7" to "5×7 in PDF", "A6" to "A6 PDF").forEach { (code, label) ->
                                val sel = settings.printerPaperWidth == code
                                FilterChip(
                                    selected = sel,
                                    onClick = {
                                        val updated = settings.copy(printerPaperWidth = code)
                                        db.saveSettings(updated)
                                        settings = updated
                                        Toast.makeText(context, "Format set to $label", Toast.LENGTH_SHORT).show()
                                    },
                                    label = { Text(label, fontWeight = FontWeight.Bold, fontSize = 11.5.sp) },
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }

                    OutlinedButton(
                        onClick = { pairedDevices = BluetoothThermalPrinter.getPairedDevices(context) },
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, MandiColors.Border),
                        modifier = Modifier.fillMaxWidth().height(48.dp)
                    ) {
                        Icon(Icons.Default.Bluetooth, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text("Refresh Paired Bluetooth Printers", fontWeight = FontWeight.ExtraBold)
                    }

                    if (pairedDevices.isEmpty()) {
                        Text(
                            "No paired Bluetooth devices found. Pair your thermal printer in Android Bluetooth settings, or use ${settings.printerPaperWidth} Thermal PDF preview below.",
                            fontSize = 12.5.sp,
                            color = MandiColors.TextSub
                        )
                    } else {
                        pairedDevices.forEach { (name, mac) ->
                            val isSelected = settings.printerMac == mac
                            OutlinedButton(
                                onClick = {
                                    val updated = settings.copy(printerName = name, printerMac = mac)
                                    db.saveSettings(updated)
                                    settings = updated
                                    Toast.makeText(context, "Selected $name", Toast.LENGTH_SHORT).show()
                                },
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = if (isSelected) MandiColors.EmeraldSoft else Color.White
                                ),
                                border = BorderStroke(
                                    if (isSelected) 1.5.dp else 1.dp,
                                    if (isSelected) MandiColors.Emerald else MandiColors.Border
                                ),
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth().height(48.dp)
                            ) {
                                if (isSelected) {
                                    Icon(Icons.Default.CheckCircle, contentDescription = null, tint = MandiColors.Emerald, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(6.dp))
                                }
                                Text(
                                    text = "$name ($mac)",
                                    fontWeight = if (isSelected) FontWeight.ExtraBold else FontWeight.SemiBold,
                                    color = if (isSelected) MandiColors.Emerald else MandiColors.Primary
                                )
                            }
                        }
                    }

                    Button(
                        onClick = {
                            val res = BluetoothThermalPrinter.printTest(context, settings)
                            res.onSuccess { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
                            res.onFailure { Toast.makeText(context, it.message ?: "Test print failed", Toast.LENGTH_LONG).show() }
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                        modifier = Modifier.fillMaxWidth().height(52.dp)
                    ) {
                        Icon(Icons.Default.Print, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = if (settings.printerMac.isNotBlank()) "TEST THERMAL PRINT (${settings.printerPaperWidth})" else "PREVIEW ${settings.printerPaperWidth} THERMAL PDF",
                            fontWeight = FontWeight.ExtraBold
                        )
                    }
                }
            }

            // Receipt Header & Print Commission Settings Card
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, MandiColors.Divider),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    MandiSectionHeader(
                        title = "RECEIPT HEADER & PRINT COMMISSION",
                        icon = Icons.Default.Receipt
                    )
                    OutlinedTextField(
                        value = shopName,
                        onValueChange = { shopName = it },
                        label = { Text("Print Header Name", fontWeight = FontWeight.SemiBold) },
                        textStyle = TextStyle(fontSize = 15.5.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = MandiColors.Primary,
                            unfocusedBorderColor = MandiColors.Border
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = shopMobile,
                        onValueChange = { shopMobile = it },
                        label = { Text("Print Phone No.", fontWeight = FontWeight.SemiBold) },
                        textStyle = tabularStyle(TextStyle(fontSize = 15.5.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text)),
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = MandiColors.Primary,
                            unfocusedBorderColor = MandiColors.Border
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = buyerCommText,
                        onValueChange = { s ->
                            val clean = s.filter { ch -> ch.isDigit() || ch == '.' }
                            if (clean.count { it == '.' } <= 1) buyerCommText = clean
                        },
                        label = { Text("Buyer Bill Print Commission (%)", fontWeight = FontWeight.SemiBold) },
                        textStyle = tabularStyle(TextStyle(fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = MandiColors.Text)),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = MandiColors.Primary,
                            unfocusedBorderColor = MandiColors.Border
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            val commVal = (buyerCommText.toDoubleOrNull() ?: 5.0).coerceAtLeast(0.0)
                            val updated = settings.copy(
                                shopName = shopName,
                                shopMobile = shopMobile,
                                buyerCommissionPct = commVal
                            )
                            db.saveSettings(updated)
                            settings = updated
                            Toast.makeText(context, "Print settings saved", Toast.LENGTH_SHORT).show()
                        },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth().height(52.dp)
                    ) {
                        Text("Save Print Settings", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                    }
                }
            }
        }
    }
}
