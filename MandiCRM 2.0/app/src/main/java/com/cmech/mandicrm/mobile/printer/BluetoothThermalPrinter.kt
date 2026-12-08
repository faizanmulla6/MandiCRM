package com.cmech.mandicrm.mobile.printer

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.Context
import com.cmech.mandicrm.mobile.data.AppSettings
import com.cmech.mandicrm.mobile.data.Bill
import com.cmech.mandicrm.mobile.data.BillItem
import com.cmech.mandicrm.mobile.export.SyncAndPdfExporter
import com.cmech.mandicrm.mobile.util.QtyExprEvaluator
import java.io.ByteArrayOutputStream
import java.util.Locale
import java.util.UUID

object BluetoothThermalPrinter {
    private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

    @SuppressLint("MissingPermission")
    fun getPairedDevices(context: Context): List<Pair<String, String>> {
        val bm = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter: BluetoothAdapter = bm?.adapter ?: return emptyList()
        return try {
            adapter.bondedDevices?.map { (it.name ?: "Unknown Printer") to it.address } ?: emptyList()
        } catch (_: SecurityException) {
            emptyList()
        }
    }

    @SuppressLint("MissingPermission")
    fun printBill(context: Context, settings: AppSettings, bill: Bill): Result<String> {
        val isSheetFormat = settings.printerPaperWidth in setOf("4x6", "5x7", "A6")
        if (isSheetFormat) {
            return try {
                val pdf = SyncAndPdfExporter.exportSheetBillPdf(context, settings, bill)
                SyncAndPdfExporter.openOrSharePdf(context, pdf)
                Result.success("Opened ${settings.printerPaperWidth} Desktop-format PDF (${bill.billNo})")
            } catch (e: Exception) {
                Result.failure(IllegalStateException("Sheet PDF failed: ${e.message}"))
            }
        }
        val mac = settings.printerMac.trim()
        if (mac.isEmpty()) {
            // Thermal printer not configured: generate & open thermal-format PDF
            return try {
                val pdf = SyncAndPdfExporter.exportThermalBillPdf(context, settings, bill)
                SyncAndPdfExporter.openOrSharePdf(context, pdf)
                Result.success("Thermal printer not set — opened Thermal PDF (${bill.billNo})")
            } catch (e: Exception) {
                Result.failure(IllegalStateException("Thermal PDF failed: ${e.message}"))
            }
        }

        val bm = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter: BluetoothAdapter = bm?.adapter ?: return Result.failure(IllegalStateException("Bluetooth not supported on this device"))
        if (!adapter.isEnabled) return Result.failure(IllegalStateException("Please turn on Bluetooth"))

        return try {
            val device: BluetoothDevice = adapter.getRemoteDevice(mac)
            adapter.cancelDiscovery()
            device.createRfcommSocketToServiceRecord(SPP_UUID).use { socket ->
                socket.connect()
                val out = socket.outputStream
                out.write(buildEscPosReceipt(settings, bill))
                out.flush()
            }
            Result.success("Printed ${bill.billNo} to ${settings.printerName.ifBlank { mac }}")
        } catch (e: SecurityException) {
            Result.failure(IllegalStateException("Bluetooth permission required"))
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Print failed: ${e.message}"))
        }
    }

    @SuppressLint("MissingPermission")
    fun printTest(context: Context, settings: AppSettings): Result<String> {
        val dummy = Bill(
            billNo = "TEST-001",
            billDate = "2026-12-04",
            createdAt = "2026-12-04 10:00:00",
            buyerName = "Sample Buyer",
            paymentMode = "Cash",
            staffName = "Staff Test",
            totalBags = 2,
            totalQty = 20.0,
            grandTotal = 500.0,
            items = listOf(
                BillItem(
                    slNo = 1,
                    farmerName = "Sample Farmer",
                    vegetableName = "Tomato",
                    bags = 2,
                    qtyExpr = "10+10",
                    qty = 20.0,
                    unit = "Kg",
                    rateDivisor = 10,
                    rate = 250.0,
                    amount = 500.0
                )
            )
        )
        return printBill(context, settings, dummy)
    }

    /**
     * ESC/POS 32-column thermal receipt matching Desktop MandiCRM's thermal Buyer Receipt format.
     */
    fun buildEscPosReceipt(settings: AppSettings, bill: Bill): ByteArray {
        val is57 = settings.printerPaperWidth == "57mm"
        val cols = if (is57) 32 else 48
        val sep = "-".repeat(cols)
        val buf = ByteArrayOutputStream()
        fun cmd(vararg bytes: Int) = bytes.forEach { buf.write(it) }
        fun text(s: String) = buf.write(s.toByteArray(Charsets.US_ASCII))
        fun line(s: String = "") = text(s + "\n")

        cmd(0x1B, 0x40) // ESC @ Init
        cmd(0x1B, 0x61, 0x01) // Center
        cmd(0x1B, 0x45, 0x01) // Bold on
        line(settings.shopName.uppercase(Locale.US).take(cols))
        cmd(0x1B, 0x45, 0x00)
        if (settings.shopMobile.isNotBlank()) line("Ph: ${settings.shopMobile}")
        cmd(0x1B, 0x45, 0x01)
        line("BUYER BILL (${bill.paymentMode.uppercase(Locale.US)})".take(cols))
        cmd(0x1B, 0x45, 0x00)
        line(sep)

        cmd(0x1B, 0x61, 0x00) // Left
        if (is57) {
            line("Date: ${bill.billDate}")
            line("Bill: ${bill.billNo.take(26)}")
        } else {
            line("Date: ${bill.billDate}  Bill:${bill.billNo.takeLast(14)}")
        }
        cmd(0x1B, 0x45, 0x01)
        line("Buyer: ${bill.buyerName.take(cols - 7)}")
        cmd(0x1B, 0x45, 0x00)
        line("Staff: ${bill.staffName.take(cols - 7)}")
        line(sep)
        if (is57) {
            line("Item                    Amt(Rs)")
        } else {
            line("Item                 Bg    Qty    Rate       Amt")
        }
        line(sep)

        bill.items.forEachIndexed { idx, it ->
            if (is57) {
                val prefix = "${idx + 1}.${it.vegetableName}".take(21).padEnd(22)
                val amtStr = String.format(Locale.US, "%.2f", it.amount).padStart(10)
                line("$prefix$amtStr")
                val qtyStr = String.format(Locale.US, "%.1f", it.qty)
                val rateStr = String.format(Locale.US, "%.0f", it.rate)
                line("  ${it.bags}Bg x ${qtyStr}${it.unit} @${rateStr}".take(32))
            } else {
                val itemTitle = it.vegetableName.take(20).padEnd(20)
                val bg = it.bags.toString().padStart(3)
                val qty = String.format(Locale.US, "%.1f", it.qty).padStart(7)
                val rate = String.format(Locale.US, "%.0f", it.rate).padStart(7)
                val amt = String.format(Locale.US, "%.2f", it.amount).padStart(10)
                line("$itemTitle $bg$qty$rate$amt")
            }
            if (it.qtyExpr.isNotEmpty()) {
                line("  (${it.qtyExpr.take(cols - 4)})")
            }
        }

        line(sep)
        if (is57) {
            val totQtyStr = String.format(Locale.US, "%.1f", bill.totalQty)
            line("Bags: ${bill.totalBags}  Qty: $totQtyStr")
            val grossVal = String.format(Locale.US, "%.2f", bill.grandTotal).padStart(14)
            line("${"Gross Total:".padEnd(18)}$grossVal")
        } else {
            val totBg = bill.totalBags.toString().padStart(3)
            val totQty = String.format(Locale.US, "%.1f", bill.totalQty).padStart(7)
            val totAmt = String.format(Locale.US, "%.2f", bill.grandTotal).padStart(17)
            line("Total                $totBg$totQty$totAmt")
        }
        val commPct = settings.buyerCommissionPct.coerceAtLeast(0.0)
        val commAmt = QtyExprEvaluator.round2(bill.grandTotal * (commPct / 100.0))
        val netAmt = QtyExprEvaluator.round2(bill.grandTotal + commAmt)
        if (commPct > 0.0) {
            val pctStr = if (commPct % 1.0 == 0.0) commPct.toInt().toString() else String.format(Locale.US, "%.2f", commPct).trimEnd('0').trimEnd('.')
            val labelWidth = cols - 12
            val commLabel = "Comm ($pctStr%):".padEnd(labelWidth)
            val commVal = String.format(Locale.US, "%.2f", commAmt).padStart(12)
            line("$commLabel$commVal")
        }
        cmd(0x1B, 0x45, 0x01)
        line("Net Bill Amt: Rs.${String.format(Locale.US, "%.2f", netAmt)}")
        cmd(0x1B, 0x45, 0x00)
        line(sep)
        cmd(0x1B, 0x61, 0x01) // Center
        line("Software Developed by")
        line("Cmech Droid Tech Solution")
        line("\n\n\n")
        cmd(0x1D, 0x56, 0x00) // Cut if supported
        return buf.toByteArray()
    }
}
