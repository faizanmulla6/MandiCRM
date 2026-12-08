package com.cmech.mandicrm.mobile

import com.cmech.mandicrm.mobile.data.AppSettings
import com.cmech.mandicrm.mobile.data.Bill
import com.cmech.mandicrm.mobile.data.BillItem
import com.cmech.mandicrm.mobile.printer.BluetoothThermalPrinter
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BuyerBillPrintTest {

    @Test
    fun thermalReceiptHidesFarmerNameAndAddsDefault5PercentCommission() {
        val bill = Bill(
            billNo = "MB-20261205-001",
            billDate = "2026-12-05",
            createdAt = "2026-12-05 10:00:00",
            buyerName = "Ganesh Traders",
            paymentMode = "Cash",
            staffName = "Raju",
            totalBags = 2,
            totalQty = 40.0,
            grandTotal = 1000.0,
            items = listOf(
                BillItem(
                    slNo = 1,
                    farmerName = "SecretFarmerName",
                    vegetableName = "Tomato",
                    bags = 2,
                    qtyExpr = "20+20",
                    qty = 40.0,
                    unit = "Kg",
                    rateDivisor = 10,
                    rate = 250.0,
                    amount = 1000.0
                )
            )
        )
        val receipt = BluetoothThermalPrinter.buildEscPosReceipt(AppSettings(), bill)
            .toString(Charsets.US_ASCII)

        assertFalse(receipt.contains("SecretFarmerName"))
        assertFalse(receipt.contains("F:"))
        assertTrue(receipt.contains("Tomato"))
        assertTrue(receipt.contains("(20+20)"))
        assertTrue(receipt.contains("Ganesh Traders"))
        assertTrue(receipt.contains("Comm (5%):"))
        assertTrue(receipt.contains("50.00"))
        assertTrue(receipt.contains("Net Bill Amt: Rs.1050.00"))
    }
}
