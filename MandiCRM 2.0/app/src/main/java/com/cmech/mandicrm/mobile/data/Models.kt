package com.cmech.mandicrm.mobile.data

data class VegetableItem(
    val id: Long = 0,
    val name: String,
    val unit: String = "Kg",      // "Kg" or "Qty"
    val rateDivisor: Int = 10,   // 10 for per 10Kg, 1 for per Kg/Qty
    val localName: String = "",
    val imageIcon: String = ""   // Emoji icon OR local image file path
)

data class BillItem(
    val id: Long = 0,
    val billId: Long = 0,
    val slNo: Int = 1,
    val farmerName: String,
    val vegetableName: String,
    val bags: Int,
    val qtyExpr: String,
    val qty: Double,
    val unit: String = "Kg",
    val rateDivisor: Int = 10,
    val rate: Double,
    val amount: Double,
    val stockType: String = "fresh" // "fresh" or "shillak"
)

data class Bill(
    val id: Long = 0,
    val billNo: String,
    val billDate: String,
    val createdAt: String,
    val buyerName: String,
    val paymentMode: String, // "Cash" or "Khata"
    val staffName: String,
    val totalBags: Int,
    val totalQty: Double,
    val grandTotal: Double,
    val items: List<BillItem> = emptyList()
)

data class BillAuditLog(
    val id: Long = 0,
    val billId: Long,
    val modifiedByStaff: String,
    val modifiedAt: String,
    val summary: String
)

data class FarmerReportItemDetail(
    val billId: Long,
    val billNo: String,
    val billDate: String,
    val buyerName: String,
    val paymentMode: String,
    val vegetableName: String,
    val bags: Int,
    val qtyExpr: String,
    val qty: Double,
    val unit: String,
    val rate: Double,
    val amount: Double,
    val stockType: String = "fresh"
)

data class FarmerReportRow(
    val farmerName: String,
    val billCount: Int,
    val totalBags: Int,
    val totalQty: Double,
    val totalRevenue: Double,
    val items: List<FarmerReportItemDetail> = emptyList()
)

data class AppSettings(
    val shopName: String = "WHOLESALE VEGETABLE MERCHANT",
    val shopMobile: String = "",
    val printerMac: String = "",
    val printerName: String = "",
    val lanServerUrl: String = "http://192.168.1.100:5050",
    val lanSyncPin: String = "123456",
    val buyerCommissionPct: Double = 5.0,
    val printerPaperWidth: String = "80mm"
)

data class StaffUser(
    val id: Long = 0,
    val username: String,
    val fullName: String,
    val role: String = "staff",
    val passwordHash: String = "",
    val active: Boolean = true
)

data class LoggedInUser(
    val username: String,
    val fullName: String,
    val role: String = "staff"
) {
    val displayName: String get() = fullName.ifBlank { username }
}

data class MasterImportSummary(
    val firmName: String,
    val staffCount: Int,
    val farmerCount: Int,
    val buyerCount: Int,
    val vegetableCount: Int,
    val buyerLedgerCount: Int = 0,
    val farmerLedgerCount: Int = 0
)

data class SyncedBuyerLedger(
    val id: Long = 0,
    val name: String,
    val mobileNo: String = "",
    val address: String = "",
    val openingBalance: Double = 0.0,
    val saleWithCommission: Double = 0.0,
    val receiptWithoutCommission: Double = 0.0,
    val totalCommissionCash: Double = 0.0,
    val amountReceived: Double = 0.0,
    val closingBalance: Double = 0.0,
    val syncedAt: String = ""
)

data class SyncedFarmerLedger(
    val id: Long = 0,
    val name: String,
    val mobileNo: String = "",
    val village: String = "",
    val openingBalance: Double = 0.0,
    val grossSales: Double = 0.0,
    val totalHamali: Double = 0.0,
    val totalTransport: Double = 0.0,
    val netPurchaseValue: Double = 0.0,
    val advances: Double = 0.0,
    val paymentPaid: Double = 0.0,
    val closingBalance: Double = 0.0,
    val syncedAt: String = ""
)

data class AawakItemEntry(
    val id: Long = 0,
    val aawakId: Long = 0,
    val farmerName: String,
    val vegetableName: String,
    val bags: Int,
    val rentPerBag: Double,
    val totalAmount: Double
)

data class AawakEntry(
    val id: Long = 0,
    val aawakNo: String,
    val aawakDate: String,
    val driverName: String,
    val vehicleNo: String = "",
    val rentPaidBy: String = "Farmer",
    val staffName: String,
    val totalBags: Int,
    val totalRent: Double,
    val createdAt: String = "",
    val items: List<AawakItemEntry> = emptyList()
)

data class BillDraft(
    val buyerName: String = "",
    val paymentMode: String = "Cash",
    val farmerName: String = "",
    val vegName: String = "",
    val bagsText: String = "",
    val qtyInput: String = "",
    val unit: String = "Kg",
    val rateDivisor: Int = 10,
    val rateText: String = "",
    val items: List<BillItem> = emptyList(),
    val updatedAt: String = ""
) {
    val hasAnyData: Boolean
        get() = items.isNotEmpty() ||
            buyerName.isNotBlank() ||
            farmerName.isNotBlank() ||
            vegName.isNotBlank() ||
            bagsText.isNotBlank() ||
            qtyInput.isNotBlank() ||
            rateText.isNotBlank()
}
