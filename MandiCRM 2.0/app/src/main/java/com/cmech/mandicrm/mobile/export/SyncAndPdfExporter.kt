package com.cmech.mandicrm.mobile.export

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.util.Base64
import androidx.core.content.FileProvider
import com.cmech.mandicrm.mobile.data.AawakEntry
import com.cmech.mandicrm.mobile.data.AppSettings
import com.cmech.mandicrm.mobile.data.Bill
import com.cmech.mandicrm.mobile.data.FarmerReportRow
import com.cmech.mandicrm.mobile.data.VegetableItem
import com.cmech.mandicrm.mobile.util.QtyExprEvaluator
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.Locale

object SyncAndPdfExporter {

    private fun ensureExportDir(context: Context): File {
        val dir = File(context.cacheDir, "exports")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun buildJsonString(
        dateIso: String,
        activeStaff: String,
        bills: List<Bill>
    ): String {
        val root = JSONObject().apply {
            put("schema", "mandicrm-mobile-v1")
            put("export_date", dateIso)
            put("staff_name", activeStaff)
            put("bill_count", bills.size)
            val billsArr = JSONArray()
            for (b in bills) {
                val bObj = JSONObject().apply {
                    put("bill_no", b.billNo)
                    put("bill_date", b.billDate)
                    put("created_at", b.createdAt)
                    put("buyer_name", b.buyerName)
                    put("payment_mode", b.paymentMode)
                    put("staff_name", b.staffName)
                    put("grand_total", b.grandTotal)
                    val itemsArr = JSONArray()
                    for (it in b.items) {
                        itemsArr.put(JSONObject().apply {
                            put("farmer_name", it.farmerName)
                            put("vegetable_name", it.vegetableName)
                            put("bags", it.bags)
                            put("qty_expr", it.qtyExpr)
                            put("qty", it.qty)
                            put("unit", it.unit)
                            put("rate_divisor", it.rateDivisor)
                            put("rate", it.rate)
                            put("buyer_rate", it.rate)
                            put("amount", it.amount)
                            put("stock_type", it.stockType)
                        })
                    }
                    put("items", itemsArr)
                }
                billsArr.put(bObj)
            }
            put("bills", billsArr)
        }
        return root.toString(2)
    }

    /**
     * Generates JSON matching Desktop MandiCRM's "Import Staff Data" importer.
     */
    fun exportJsonForDesktop(
        context: Context,
        dateIso: String,
        activeStaff: String,
        bills: List<Bill>
    ): File {
        val stamp = dateIso.replace("-", "")
        val file = File(ensureExportDir(context), "mandicrm_staff_sync_$stamp.json")
        file.writeText(buildJsonString(dateIso, activeStaff, bills), Charsets.UTF_8)
        return file
    }

    fun buildAawakJsonString(
        dateIso: String,
        activeStaff: String,
        entries: List<AawakEntry>
    ): String {
        val root = JSONObject().apply {
            put("schema", "mandicrm-aawak-v1")
            put("export_date", dateIso)
            put("staff_name", activeStaff)
            put("entry_count", entries.size)
            val entriesArr = JSONArray()
            for (e in entries) {
                val eObj = JSONObject().apply {
                    put("aawak_no", e.aawakNo)
                    put("aawak_date", e.aawakDate)
                    put("driver_name", e.driverName)
                    put("vehicle_no", e.vehicleNo)
                    put("rent_paid_by", e.rentPaidBy)
                    put("staff_name", e.staffName)
                    put("total_bags", e.totalBags)
                    put("total_rent", e.totalRent)
                    val itemsArr = JSONArray()
                    for (it in e.items) {
                        itemsArr.put(JSONObject().apply {
                            put("farmer_name", it.farmerName)
                            put("vegetable_name", it.vegetableName)
                            put("bags", it.bags)
                            put("rent_per_bag", it.rentPerBag)
                            put("total_amount", it.totalAmount)
                        })
                    }
                    put("items", itemsArr)
                }
                entriesArr.put(eObj)
            }
            put("entries", entriesArr)
        }
        return root.toString(2)
    }

    fun exportAawakJsonForDesktop(
        context: Context,
        dateIso: String,
        activeStaff: String,
        entries: List<AawakEntry>
    ): File {
        val stamp = dateIso.replace("-", "")
        val file = File(ensureExportDir(context), "mandicrm_aawak_sync_$stamp.json")
        file.writeText(buildAawakJsonString(dateIso, activeStaff, entries), Charsets.UTF_8)
        return file
    }

    fun exportCsvForDesktop(context: Context, dateIso: String, bills: List<Bill>): File {
        val sb = StringBuilder()
        sb.appendLine("bill_no,bill_date,staff_name,buyer_name,payment_mode,farmer_name,vegetable_name,bags,qty_expr,qty,unit,rate_divisor,rate,buyer_rate,amount,stock_type")
        fun csvEsc(v: String): String = "\"${v.replace("\"", "\"\"")}\""
        for (b in bills) {
            for (it in b.items) {
                sb.appendLine(
                    listOf(
                        csvEsc(b.billNo),
                        csvEsc(b.billDate),
                        csvEsc(b.staffName),
                        csvEsc(b.buyerName),
                        csvEsc(b.paymentMode),
                        csvEsc(it.farmerName),
                        csvEsc(it.vegetableName),
                        it.bags.toString(),
                        csvEsc(it.qtyExpr),
                        it.qty.toString(),
                        csvEsc(it.unit),
                        it.rateDivisor.toString(),
                        it.rate.toString(),
                        it.rate.toString(),
                        it.amount.toString(),
                        csvEsc(it.stockType)
                    ).joinToString(",")
                )
            }
        }
        val stamp = dateIso.replace("-", "")
        val file = File(ensureExportDir(context), "mandicrm_staff_sync_$stamp.csv")
        file.writeText(sb.toString(), Charsets.UTF_8)
        return file
    }

    fun exportFarmerReportPdf(
        context: Context,
        settings: AppSettings,
        dateLabel: String,
        rows: List<FarmerReportRow>
    ): File {
        val doc = PdfDocument()
        val pageInfo = PdfDocument.PageInfo.Builder(595, 842, 1).create() // A4
        var page = doc.startPage(pageInfo)
        var canvas = page.canvas

        val titlePaint = Paint().apply { textSize = 18f; isFakeBoldText = true; color = Color.BLACK }
        val subPaint = Paint().apply { textSize = 11f; color = Color.DKGRAY }
        val headPaint = Paint().apply { textSize = 11f; isFakeBoldText = true; color = Color.BLACK }
        val cellPaint = Paint().apply { textSize = 11f; color = Color.BLACK }
        val linePaint = Paint().apply { color = Color.LTGRAY; strokeWidth = 1f }

        var y = 42f
        canvas.drawText(settings.shopName, 36f, y, titlePaint)
        y += 18f
        canvas.drawText("FARMER-WISE SALES REPORT ($dateLabel)", 36f, y, subPaint)
        y += 22f
        canvas.drawLine(36f, y, 559f, y, linePaint)
        y += 16f

        canvas.drawText("Farmer Name", 36f, y, headPaint)
        canvas.drawText("Bills", 270f, y, headPaint)
        canvas.drawText("Bags", 330f, y, headPaint)
        canvas.drawText("Total Qty", 395f, y, headPaint)
        canvas.drawText("Revenue (Rs.)", 475f, y, headPaint)
        y += 8f
        canvas.drawLine(36f, y, 559f, y, linePaint)
        y += 16f

        var totBags = 0
        var totQty = 0.0
        var totRev = 0.0

        for (r in rows) {
            if (y > 790f) {
                doc.finishPage(page)
                page = doc.startPage(pageInfo)
                canvas = page.canvas
                y = 44f
            }
            canvas.drawText(r.farmerName.take(30), 36f, y, cellPaint)
            canvas.drawText(r.billCount.toString(), 270f, y, cellPaint)
            canvas.drawText(r.totalBags.toString(), 330f, y, cellPaint)
            canvas.drawText(String.format(Locale.US, "%.2f", r.totalQty), 395f, y, cellPaint)
            canvas.drawText(String.format(Locale.US, "%.2f", r.totalRevenue), 475f, y, cellPaint)
            totBags += r.totalBags
            totQty += r.totalQty
            totRev += r.totalRevenue
            y += 18f
        }

        y += 4f
        canvas.drawLine(36f, y, 559f, y, linePaint)
        y += 16f
        canvas.drawText("TOTAL", 36f, y, headPaint)
        canvas.drawText(totBags.toString(), 330f, y, headPaint)
        canvas.drawText(String.format(Locale.US, "%.2f", totQty), 395f, y, headPaint)
        canvas.drawText(String.format(Locale.US, "%.2f", totRev), 475f, y, headPaint)

        doc.finishPage(page)
        val file = File(ensureExportDir(context), "farmer_sales_report_${dateLabel.replace("-", "")}.pdf")
        FileOutputStream(file).use { doc.writeTo(it) }
        doc.close()
        return file
    }

    /**
     * Generates an 80mm Thermal Receipt PDF (226pt wide) matching Desktop MandiCRM's thermal layout
     * when no Bluetooth thermal printer is configured.
     */
    fun exportThermalBillPdf(
        context: Context,
        settings: AppSettings,
        bill: Bill
    ): File {
        val is57 = settings.printerPaperWidth == "57mm"
        val pageWidth = if (is57) 162 else 226 // 57mm (~162pt) or 80mm (~226pt) at 72 dpi
        val margin = if (is57) 6f else 10f
        val rightEdge = pageWidth - margin
        val commPct = settings.buyerCommissionPct.coerceAtLeast(0.0)
        val itemsHeight = if (is57) {
            bill.items.fold(0) { acc, item -> acc + if (item.qtyExpr.isNotEmpty()) 34 else 24 }
        } else {
            bill.items.fold(0) { acc, item -> acc + if (item.qtyExpr.isNotEmpty()) 24 else 14 }
        }
        val estimatedHeight = ((if (is57) 265 else 230) + itemsHeight + if (commPct > 0.0) 14 else 0).coerceAtLeast(320)

        val doc = PdfDocument()
        val pageInfo = PdfDocument.PageInfo.Builder(pageWidth, estimatedHeight, 1).create()
        val page = doc.startPage(pageInfo)
        val canvas = page.canvas

        val centerBold = Paint().apply {
            textSize = if (is57) 9f else 11f
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            color = Color.BLACK
            textAlign = Paint.Align.CENTER
        }
        val centerSub = Paint().apply {
            textSize = if (is57) 7f else 8.5f
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.NORMAL)
            color = Color.BLACK
            textAlign = Paint.Align.CENTER
        }
        val leftText = Paint().apply {
            textSize = if (is57) 6.8f else 8.5f
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.NORMAL)
            color = Color.BLACK
            textAlign = Paint.Align.LEFT
        }
        val leftBold = Paint().apply {
            textSize = if (is57) 6.8f else 8.5f
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            color = Color.BLACK
            textAlign = Paint.Align.LEFT
        }
        val rightText = Paint().apply {
            textSize = if (is57) 6.8f else 8.5f
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.NORMAL)
            color = Color.BLACK
            textAlign = Paint.Align.RIGHT
        }
        val rightBold = Paint().apply {
            textSize = if (is57) 7.6f else 9.5f
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            color = Color.BLACK
            textAlign = Paint.Align.RIGHT
        }
        val smallSub = Paint().apply {
            textSize = if (is57) 6f else 7.2f
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.NORMAL)
            color = Color.DKGRAY
            textAlign = Paint.Align.LEFT
        }
        val dashPaint = Paint().apply {
            color = Color.BLACK
            strokeWidth = 0.7f
        }

        val cx = pageWidth / 2f
        var y = 18f

        canvas.drawText(settings.shopName.uppercase(Locale.US).take(if (is57) 22 else 26), cx, y, centerBold)
        y += 12f
        if (settings.shopMobile.isNotBlank()) {
            canvas.drawText("Ph: ${settings.shopMobile}", cx, y, centerSub)
            y += 11f
        }
        canvas.drawText("BUYER BILL (${bill.paymentMode.uppercase(Locale.US)})", cx, y, centerBold.apply { textSize = if (is57) 7.5f else 9f })
        y += 6f
        canvas.drawLine(margin, y, rightEdge, y, dashPaint)
        y += 12f

        if (is57) {
            canvas.drawText("Date: ${bill.billDate}", margin, y, leftText)
            y += 10f
            canvas.drawText("Bill: ${bill.billNo}", margin, y, leftText)
            y += 10f
            canvas.drawText("Buyer: ${bill.buyerName.take(22)}", margin, y, leftBold)
            y += 10f
            canvas.drawText("Staff: ${bill.staffName.take(22)}", margin, y, leftText)
            y += 6f
            canvas.drawLine(margin, y, rightEdge, y, dashPaint)
            y += 10f

            // Clean 57mm 2-line item layout (zero column overlap)
            canvas.drawText("Item / Details", margin, y, leftBold)
            canvas.drawText("Amt (Rs)", rightEdge, y, rightBold.apply { textSize = 7.2f })
            y += 5f
            canvas.drawLine(margin, y, rightEdge, y, dashPaint)
            y += 10f

            bill.items.forEachIndexed { idx, it ->
                canvas.drawText("${idx + 1}. ${it.vegetableName.take(16)}", margin, y, leftBold)
                canvas.drawText(String.format(Locale.US, "%.2f", it.amount), rightEdge, y, rightText)
                y += 10f
                val qtyStr = String.format(Locale.US, "%.1f", it.qty)
                val rateStr = String.format(Locale.US, "%.0f", it.rate)
                canvas.drawText("  ${it.bags}Bg x ${qtyStr}${it.unit} @${rateStr}", margin, y, smallSub)
                if (it.qtyExpr.isNotEmpty()) {
                    y += 9f
                    canvas.drawText("  (${it.qtyExpr.take(24)})", margin, y, smallSub)
                }
                y += 11f
            }

            canvas.drawLine(margin, y, rightEdge, y, dashPaint)
            y += 11f
            canvas.drawText("Bags: ${bill.totalBags} | Qty: ${String.format(Locale.US, "%.1f", bill.totalQty)}", margin, y, leftText)
            y += 10f
            canvas.drawText("Gross Total:", margin, y, leftBold)
            canvas.drawText(String.format(Locale.US, "%.2f", bill.grandTotal), rightEdge, y, rightBold)
            y += 12f
        } else {
            canvas.drawText("Date: ${bill.billDate}", margin, y, leftText)
            canvas.drawText("Bill: ${bill.billNo}", rightEdge, y, rightText)
            y += 11f
            canvas.drawText("Buyer: ${bill.buyerName.take(24)}", margin, y, leftBold)
            y += 11f
            canvas.drawText("Staff: ${bill.staffName.take(24)}", margin, y, leftText)
            y += 6f
            canvas.drawLine(margin, y, rightEdge, y, dashPaint)
            y += 11f

            // Table Header: Item | Bg | Qty | Rate | Amt
            canvas.drawText("Item", margin, y, leftBold)
            canvas.drawText("Bg", 104f, y, rightBold.apply { textSize = 8.2f })
            canvas.drawText("Qty", 138f, y, rightBold)
            canvas.drawText("Rate", 174f, y, rightBold)
            canvas.drawText("Amt", rightEdge, y, rightBold)
            y += 5f
            canvas.drawLine(margin, y, rightEdge, y, dashPaint)
            y += 11f

            for (it in bill.items) {
                canvas.drawText(it.vegetableName.take(12), margin, y, leftText)
                canvas.drawText(it.bags.toString(), 104f, y, rightText)
                canvas.drawText(String.format(Locale.US, "%.1f", it.qty), 138f, y, rightText)
                canvas.drawText(String.format(Locale.US, "%.0f", it.rate), 174f, y, rightText)
                canvas.drawText(String.format(Locale.US, "%.2f", it.amount), rightEdge, y, rightText)
                if (it.qtyExpr.isNotEmpty()) {
                    y += 10f
                    canvas.drawText("(${it.qtyExpr})", margin + 4f, y, smallSub)
                    y += 11f
                } else {
                    y += 13f
                }
            }

            canvas.drawLine(margin, y, rightEdge, y, dashPaint)
            y += 12f
            canvas.drawText("Total", margin, y, leftBold)
            canvas.drawText(bill.totalBags.toString(), 104f, y, rightBold)
            canvas.drawText(String.format(Locale.US, "%.1f", bill.totalQty), 138f, y, rightBold)
            canvas.drawText(String.format(Locale.US, "%.2f", bill.grandTotal), rightEdge, y, rightBold)
            y += 12f
        }

        val commAmt = QtyExprEvaluator.round2(bill.grandTotal * (commPct / 100.0))
        val netAmt = QtyExprEvaluator.round2(bill.grandTotal + commAmt)
        if (commPct > 0.0) {
            val pctStr = if (commPct % 1.0 == 0.0) commPct.toInt().toString() else String.format(Locale.US, "%.2f", commPct).trimEnd('0').trimEnd('.')
            canvas.drawText("Comm ($pctStr%):", margin, y, leftText)
            canvas.drawText(String.format(Locale.US, "%.2f", commAmt), rightEdge, y, rightText)
            y += 12f
        }

        canvas.drawText("Net Bill Amt:", margin, y, leftBold.apply { textSize = if (is57) 8.2f else 9.5f })
        canvas.drawText("Rs.${String.format(Locale.US, "%.2f", netAmt)}", rightEdge, y, rightBold.apply { textSize = if (is57) 8.2f else 9.5f })
        y += 8f
        canvas.drawLine(margin, y, rightEdge, y, dashPaint)
        y += 12f

        canvas.drawText("Software Developed by", cx, y, centerSub.apply { textSize = 7.5f })
        y += 10f
        canvas.drawText("Cmech Droid Tech Solution", cx, y, centerSub)

        doc.finishPage(page)
        val file = File(ensureExportDir(context), "${bill.billNo.replace(" ", "_")}_thermal.pdf")
        FileOutputStream(file).use { doc.writeTo(it) }
        doc.close()
        return file
    }

    fun exportSheetBillPdf(
        context: Context,
        settings: AppSettings,
        bill: Bill
    ): File {
        val (pageW, pageH) = when (settings.printerPaperWidth) {
            "5x7" -> 360 to 504
            "A6" -> 298 to 420
            else -> 288 to 432 // 4x6 inch
        }
        val is5x7 = settings.printerPaperWidth == "5x7"
        val margin = 12f
        val left = margin
        val right = pageW - margin
        val top = margin
        val bottom = pageH - margin
        val innerW = right - left

        val doc = PdfDocument()
        val pageInfo = PdfDocument.PageInfo.Builder(pageW, pageH, 1).create()
        val page = doc.startPage(pageInfo)
        val c = page.canvas

        val borderPaint = Paint().apply {
            color = Color.rgb(30, 41, 59)
            strokeWidth = 1.2f
            style = Paint.Style.STROKE
        }
        val gridPaint = Paint().apply {
            color = Color.rgb(71, 85, 105)
            strokeWidth = 0.7f
        }
        val dotPaint = Paint().apply {
            color = Color.rgb(203, 213, 225)
            strokeWidth = 0.5f
        }
        val fillHeader = Paint().apply {
            color = Color.rgb(248, 250, 252)
            style = Paint.Style.FILL
        }

        val scale = if (is5x7) 1.15f else 1f
        val shopPaint = Paint().apply {
            textSize = 11.5f * scale
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            color = Color.rgb(30, 58, 138)
            textAlign = Paint.Align.CENTER
        }
        val subCenter = Paint().apply {
            textSize = 7.5f * scale
            color = Color.rgb(51, 65, 85)
            textAlign = Paint.Align.CENTER
        }
        val tagCenter = Paint().apply {
            textSize = 8f * scale
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            color = Color.rgb(15, 23, 42)
            textAlign = Paint.Align.CENTER
        }
        val textPaint = Paint().apply {
            textSize = 7.8f * scale
            color = Color.rgb(15, 23, 42)
            textAlign = Paint.Align.LEFT
        }
        val boldPaint = Paint().apply {
            textSize = 8f * scale
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            color = Color.rgb(15, 23, 42)
            textAlign = Paint.Align.LEFT
        }
        val redBold = Paint().apply {
            textSize = 8f * scale
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            color = Color.rgb(185, 28, 28)
            textAlign = Paint.Align.LEFT
        }
        val rightPaint = Paint().apply {
            textSize = 7.8f * scale
            color = Color.rgb(15, 23, 42)
            textAlign = Paint.Align.RIGHT
        }
        val rightBold = Paint().apply {
            textSize = 8f * scale
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            color = Color.rgb(15, 23, 42)
            textAlign = Paint.Align.RIGHT
        }
        val emeraldBold = Paint().apply {
            textSize = 9.5f * scale
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            color = Color.rgb(5, 150, 105)
            textAlign = Paint.Align.RIGHT
        }

        // Outer box
        c.drawRect(left, top, right, bottom, borderPaint)

        // Header
        val cx = pageW / 2f
        var y = top + 16f
        c.drawText(settings.shopName.uppercase(Locale.US).take(32), cx, y, shopPaint)
        c.drawText("Original", right - 6f, y - 3f, rightPaint.apply { textSize = 7f * scale })
        y += 10f
        if (settings.shopMobile.isNotBlank()) {
            c.drawText("Phone: ${settings.shopMobile}", cx, y, subCenter)
            y += 9f
        }
        c.drawText("WHOLESALE VEGETABLE MERCHANT", cx, y, tagCenter)
        y += 6f
        c.drawLine(left, y, right, y, borderPaint)

        // Meta row
        y += 11f
        c.drawText("Bill No : ${bill.billNo}", left + 6f, y, redBold)
        c.drawText("Date : ${bill.billDate}", right - 6f, y, rightBold)
        y += 12f
        c.drawText(bill.buyerName.take(28), left + 6f, y, boldPaint.apply { textSize = 9.5f * scale })
        c.drawText(bill.paymentMode, right - 6f, y, rightPaint)
        y += 7f

        // Table coordinates
        val tableTop = y
        val summaryH = if (is5x7) 64f else 56f
        val footerH = 16f
        val totalRowH = 16f
        val tableBottom = bottom - footerH - summaryH
        val totalRowTop = tableBottom - totalRowH

        // Columns: SNo | Vegetable | Bags | Qty | Rate | Per | Amt
        val xSNo = left
        val xVeg = left + innerW * 0.08f
        val xBags = left + innerW * 0.42f
        val xQty = left + innerW * 0.52f
        val xRate = left + innerW * 0.65f
        val xPer = left + innerW * 0.76f
        val xAmt = left + innerW * 0.85f
        val colXs = listOf(xVeg, xBags, xQty, xRate, xPer, xAmt)

        val headH = 16f
        c.drawRect(left, tableTop, right, tableTop + headH, fillHeader)
        c.drawLine(left, tableTop, right, tableTop, borderPaint)
        c.drawLine(left, tableTop + headH, right, tableTop + headH, borderPaint)

        val headY = tableTop + 11f
        c.drawText("SNo", xSNo + 3f, headY, boldPaint.apply { textSize = 7.2f * scale })
        c.drawText("Vegetable", xVeg + 4f, headY, boldPaint)
        c.drawText("Bg", xQty - 3f, headY, rightBold.apply { textSize = 7.2f * scale })
        c.drawText("Qty", xRate - 3f, headY, rightBold)
        c.drawText("Rate", xPer - 3f, headY, rightBold)
        c.drawText("Per", xPer + 3f, headY, boldPaint)
        c.drawText("Amt", right - 4f, headY, rightBold)

        // Items
        var rowY = tableTop + headH + 11f
        val rowStep = if (bill.items.size > 10) 12f else 14f
        bill.items.forEachIndexed { idx, it ->
            if (rowY + 6f < totalRowTop) {
                c.drawText((idx + 1).toString(), xSNo + 4f, rowY, textPaint.apply { textSize = 7.2f * scale })
                c.drawText(it.vegetableName.take(18), xVeg + 4f, rowY, boldPaint.apply { textSize = 7.2f * scale })
                c.drawText(it.bags.toString(), xQty - 3f, rowY, rightPaint.apply { textSize = 7.2f * scale })
                c.drawText(String.format(Locale.US, "%.1f", it.qty), xRate - 3f, rowY, rightPaint)
                c.drawText(String.format(Locale.US, "%.0f", it.rate), xPer - 3f, rowY, rightPaint)
                c.drawText(if (it.rateDivisor == 10) "10K" else "${it.rateDivisor}", xPer + 3f, rowY, textPaint)
                c.drawText(String.format(Locale.US, "%.2f", it.amount), right - 4f, rowY, rightPaint)
                c.drawLine(left, rowY + 3f, right, rowY + 3f, dotPaint)
                rowY += rowStep
            }
        }

        // Gross Total Row
        c.drawRect(left, totalRowTop, right, tableBottom, fillHeader)
        c.drawLine(left, totalRowTop, right, totalRowTop, borderPaint)
        c.drawLine(left, tableBottom, right, tableBottom, borderPaint)
        val totY = totalRowTop + 11f
        c.drawText("Gross Total", xBags - 4f, totY, rightBold)
        c.drawText(bill.totalBags.toString(), xQty - 3f, totY, rightBold)
        c.drawText(String.format(Locale.US, "%.1f", bill.totalQty), xRate - 3f, totY, rightBold)
        c.drawText(String.format(Locale.US, "%.2f", bill.grandTotal), right - 4f, totY, rightBold)

        // Vertical Ledger Column Borders (full height from tableTop to tableBottom!)
        colXs.forEach { cxCol ->
            c.drawLine(cxCol, tableTop, cxCol, tableBottom, gridPaint)
        }

        // 2-Column Summary Box
        val midX = left + innerW * 0.5f
        c.drawLine(midX, tableBottom, midX, tableBottom + summaryH, borderPaint)
        c.drawLine(left, tableBottom + summaryH, right, tableBottom + summaryH, borderPaint)

        val commPct = settings.buyerCommissionPct.coerceAtLeast(0.0)
        val commAmt = QtyExprEvaluator.round2(bill.grandTotal * (commPct / 100.0))
        val netAmt = QtyExprEvaluator.round2(bill.grandTotal + commAmt)

        var sy = tableBottom + 13f
        c.drawText("Mode:", left + 6f, sy, textPaint)
        c.drawText(bill.paymentMode, midX - 6f, sy, rightBold)
        c.drawText("Sale (w/o Comm):", midX + 6f, sy, textPaint)
        c.drawText(String.format(Locale.US, "%.2f", bill.grandTotal), right - 6f, sy, rightBold)

        sy += 14f
        c.drawText("Staff:", left + 6f, sy, textPaint)
        c.drawText(bill.staffName.take(14), midX - 6f, sy, rightPaint)
        val pctStr = if (commPct % 1.0 == 0.0) commPct.toInt().toString() else String.format(Locale.US, "%.1f", commPct)
        c.drawText("COMM ($pctStr%):", midX + 6f, sy, textPaint)
        c.drawText(String.format(Locale.US, "%.2f", commAmt), right - 6f, sy, rightBold)

        sy += 16f
        c.drawText("Net Bill Amt:", left + 6f, sy, boldPaint.apply { color = Color.rgb(5, 150, 105) })
        c.drawText("Rs. ${String.format(Locale.US, "%.2f", netAmt)}", right - 6f, sy, emeraldBold)

        // Footer
        val fy = bottom - 5f
        c.drawText("Cmech Droid Tech Solution", left + 6f, fy, textPaint.apply { textSize = 6.5f * scale; color = Color.DKGRAY })
        c.drawText("Page # 1 of 1", right - 6f, fy, rightPaint.apply { textSize = 6.5f * scale; color = Color.DKGRAY })

        doc.finishPage(page)
        val file = File(ensureExportDir(context), "${bill.billNo.replace(" ", "_")}_${settings.printerPaperWidth}.pdf")
        FileOutputStream(file).use { doc.writeTo(it) }
        doc.close()
        return file
    }

    fun exportVegetableCatalogJson(
        context: Context,
        vegetables: List<VegetableItem>
    ): File {
        val arr = JSONArray()
        for (v in vegetables) {
            var imgBase64 = ""
            val iconVal = v.imageIcon.trim()
            if (iconVal.startsWith("/")) {
                runCatching {
                    val f = File(iconVal)
                    if (f.exists()) {
                        imgBase64 = Base64.encodeToString(f.readBytes(), Base64.NO_WRAP)
                    }
                }
            }
            arr.put(JSONObject().apply {
                put("name", v.name)
                put("unit", v.unit)
                put("rate_divisor", v.rateDivisor)
                put("local_name", v.localName)
                put("image_icon", if (iconVal.startsWith("/")) "" else iconVal)
                if (imgBase64.isNotEmpty()) put("image_base64", imgBase64)
            })
        }
        val root = JSONObject().apply {
            put("schema", "mandicrm-veg-catalog-v1")
            put("count", vegetables.size)
            put("vegetables", arr)
        }
        val file = File(ensureExportDir(context), "mandicrm_vegetable_catalog.json")
        file.writeText(root.toString(2), Charsets.UTF_8)
        return file
    }

    fun exportVegetableCatalogCsv(
        context: Context,
        vegetables: List<VegetableItem>
    ): File {
        fun csvEsc(v: String): String = "\"${v.replace("\"", "\"\"")}\""
        val sb = StringBuilder()
        sb.appendLine("name,unit,rate_divisor,image_icon,local_name")
        for (v in vegetables) {
            val iconOut = if (v.imageIcon.startsWith("/")) "" else v.imageIcon
            sb.appendLine("${csvEsc(v.name)},${csvEsc(v.unit)},${v.rateDivisor},${csvEsc(iconOut)},${csvEsc(v.localName)}")
        }
        val file = File(ensureExportDir(context), "mandicrm_vegetable_catalog.csv")
        file.writeText(sb.toString(), Charsets.UTF_8)
        return file
    }

    fun openOrSharePdf(context: Context, file: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/pdf")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            context.startActivity(viewIntent)
        } catch (_: ActivityNotFoundException) {
            shareFile(context, file, "application/pdf", "View / Share Thermal Bill PDF")
        }
    }

    fun shareFile(context: Context, file: File, mimeType: String, chooserTitle: String) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = mimeType
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(intent, chooserTitle))
    }
}
