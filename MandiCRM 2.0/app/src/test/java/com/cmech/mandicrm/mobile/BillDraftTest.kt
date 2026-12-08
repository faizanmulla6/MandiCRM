package com.cmech.mandicrm.mobile

import com.cmech.mandicrm.mobile.data.BillDraft
import com.cmech.mandicrm.mobile.data.BillItem
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BillDraftTest {

    @Test
    fun emptyDraftHasNoData() {
        val empty = BillDraft()
        assertFalse(empty.hasAnyData)

        val whitespaceOnly = BillDraft(buyerName = "   ", farmerName = " ")
        assertFalse(whitespaceOnly.hasAnyData)
    }

    @Test
    fun populatedDraftDetectsUnsavedData() {
        assertTrue(BillDraft(buyerName = "Ganesh Traders").hasAnyData)
        assertTrue(BillDraft(qtyInput = "20+20").hasAnyData)
        assertTrue(
            BillDraft(
                items = listOf(
                    BillItem(
                        farmerName = "Ramesh",
                        vegetableName = "Tomato",
                        bags = 2,
                        qtyExpr = "20+20",
                        qty = 40.0,
                        rate = 250.0,
                        amount = 1000.0
                    )
                )
            ).hasAnyData
        )
    }
}
