package com.cmech.mandicrm.mobile.util

import kotlin.math.roundToLong

object QtyExprEvaluator {

    data class EvalResult(
        val netQty: Double,
        val expr: String
    )

    /**
     * Evaluates direct numbers ("45.5") as well as "+" and "*" / "×" expressions
     * such as "20+20+20" (= 60.0) or "20*6" (= 120.0) or "20×2+15" (= 55.0).
     */
    fun sanitizeWeightExpr(raw: String): String =
        raw.filter { it.isDigit() || it == '.' || it == '+' || it == '*' || it == '×' }

    fun evaluate(raw: String): EvalResult {
        val cleaned = raw.trim().replace(" ", "").replace('×', '*')
        if (cleaned.isEmpty()) return EvalResult(0.0, "")

        val hasOperator = cleaned.contains('+') || cleaned.contains('*')
        val sumParts = cleaned.split('+')
        var total = 0.0
        for (part in sumParts) {
            if (part.isEmpty()) continue
            val mulParts = part.split('*')
            var prod = 1.0
            var anyValid = false
            for (m in mulParts) {
                if (m.isEmpty()) continue
                val n = m.toDoubleOrNull() ?: return EvalResult(0.0, "")
                if (n < 0) return EvalResult(0.0, "")
                prod *= n
                anyValid = true
            }
            if (anyValid) total += prod
        }
        val rounded = (total * 1000.0).roundToLong() / 1000.0
        return EvalResult(rounded, if (hasOperator) cleaned else "")
    }

    fun round2(v: Double): Double = (v * 100.0).roundToLong() / 100.0

    fun computeAmount(qty: Double, rate: Double, rateDivisor: Int): Double {
        val div = if (rateDivisor > 0) rateDivisor else 1
        return round2((qty / div) * rate)
    }
}
