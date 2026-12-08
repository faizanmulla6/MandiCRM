package com.cmech.mandicrm.mobile

import com.cmech.mandicrm.mobile.util.QtyExprEvaluator
import org.junit.Assert.assertEquals
import org.junit.Test

class QtyExprEvaluatorTest {

    @Test
    fun evaluatesAdditionAndMultiplication() {
        val addRes = QtyExprEvaluator.evaluate("20+20+20")
        assertEquals(60.0, addRes.netQty, 0.001)
        assertEquals("20+20+20", addRes.expr)

        val mulRes = QtyExprEvaluator.evaluate("20*6")
        assertEquals(120.0, mulRes.netQty, 0.001)
        assertEquals("20*6", mulRes.expr)

        val unicodeMulRes = QtyExprEvaluator.evaluate("20×2+15")
        assertEquals(55.0, unicodeMulRes.netQty, 0.001)
        assertEquals("20*2+15", unicodeMulRes.expr)

        assertEquals("20×6+5.5", QtyExprEvaluator.sanitizeWeightExpr("abc20×6+5.5xyz"))

        val directRes = QtyExprEvaluator.evaluate("45.5")
        assertEquals(45.5, directRes.netQty, 0.001)
        assertEquals("", directRes.expr)
    }

    @Test
    fun computesRatePer10KgAndPerUnit() {
        assertEquals(1500.0, QtyExprEvaluator.computeAmount(60.0, 250.0, 10), 0.001)
        assertEquals(600.0, QtyExprEvaluator.computeAmount(12.0, 50.0, 1), 0.001)
    }
}
