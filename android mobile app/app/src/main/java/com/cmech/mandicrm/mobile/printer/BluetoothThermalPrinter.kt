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
        val mac = settings.printerMac.trim()
        if (mac.isEmpty()) {
            // Thermal printer not configured: generate & open 80mm thermal-format PDF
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
        val buf = ByteArrayOutputStream()
        fun cmd(vararg bytes: Int) = bytes.forEach { buf.write(it) }
        fun text(s: String) = buf.write(s.toByteArray(Charsets.US_ASCII))
        fun line(s: String = "") = text(s + "\n")

        cmd(0x1B, 0x40) // ESC @ Init
        cmd(0x1B, 0x61, 0x01) // Center
        cmd(0x1B, 0x45, 0x01) // Bold on
        line(settings.shopName.uppercase(Locale.US).take(32))
        cmd(0x1B, 0x45, 0x00)
        if (settings.shopMobile.isNotBlank()) line("Ph: ${settings.shopMobile}")
        cmd(0x1B, 0x45, 0x01)
        line("BUYER BILL / RECEIPT (${bill.paymentMode.uppercase(Locale.US)})")
        cmd(0x1B, 0x45, 0x00)
        line("--------------------------------")

        cmd(0x1B, 0x61, 0x00) // Left
        line("Date: ${bill.billDate}  Bill:${bill.billNo.takeLast(10)}")
        cmd(0x1B, 0x45, 0x01)
        line("Buyer: ${bill.buyerName.take(25)}")
        cmd(0x1B, 0x45, 0x00)
        line("Staff: ${bill.staffName.take(25)}")
        line("--------------------------------")
        line("Item       Bg  Qty  Rate     Amt")
        line("--------------------------------")

        for (it in bill.items) {
            val itemTitle = it.vegetableName.take(10).padEnd(10)
            val bg = it.bags.toString().padStart(2)
            val qty = String.format(Locale.US, "%.1f", it.qty).padStart(5)
            val rate = String.format(Locale.US, "%.0f", it.rate).padStart(5)
            val amt = String.format(Locale.US, "%.2f", it.amount).padStart(7)
            line("$itemTitle $bg$qty$rate$amt")
            if (it.qtyExpr.isNotEmpty()) {
                line("  (${it.qtyExpr.take(28)})")
            }
        }

        line("--------------------------------")
        val totBg = bill.totalBags.toString().padStart(2)
        val totQty = String.format(Locale.US, "%.1f", bill.totalQty).padStart(5)
        val totAmt = String.format(Locale.US, "%.2f", bill.grandTotal).padStart(12)
        line("Total      $totBg$totQty$totAmt")
        val commPct = settings.buyerCommissionPct.coerceAtLeast(0.0)
        val commAmt = QtyExprEvaluator.round2(bill.grandTotal * (commPct / 100.0))
        val netAmt = QtyExprEvaluator.round2(bill.grandTotal + commAmt)
        if (commPct > 0.0) {
            val pctStr = if (commPct % 1.0 == 0.0) commPct.toInt().toString() else String.format(Locale.US, "%.2f", commPct).trimEnd('0').trimEnd('.')
            val commLabel = "Comm ($pctStr%):".padEnd(18)
            val commVal = String.format(Locale.US, "%.2f", commAmt).padStart(12)
            line("$commLabel$commVal")
        }
        cmd(0x1B, 0x45, 0x01)
        line("Net Bill Amt: Rs.${String.format(Locale.US, "%.2f", netAmt)}")
        cmd(0x1B, 0x45, 0x00)
        line("--------------------------------")
        cmd(0x1B, 0x61, 0x01) // Center
        line("Software Developed by")
        line("Cmech Droid Tech Solution")
        line("\n\n\n")
        cmd(0x1D, 0x56, 0x00) // Cut if supported
        return buf.toByteArray()
    }
}
