package com.cmech.mandicrm.mobile.export

import com.cmech.mandicrm.mobile.data.AawakEntry
import com.cmech.mandicrm.mobile.data.Bill
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

object LanSyncClient {

    private fun normalizeBaseUrl(rawUrl: String): String {
        val u = rawUrl.trim().trimEnd('/')
        require(u.startsWith("http://") || u.startsWith("https://")) {
            "Enter a valid Desktop URL starting with http:// (e.g. http://192.168.1.5:5050)"
        }
        return u
    }

    suspend fun pullMastersOverLan(serverUrl: String, pin: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val base = normalizeBaseUrl(serverUrl)
            val qPin = URLEncoder.encode(pin.trim(), "UTF-8")
            val conn = (URL("$base/api/mobile/lan/masters?pin=$qPin").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 6000
                readTimeout = 10000
                setRequestProperty("X-Mandi-Sync-Pin", pin.trim())
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) {
                val msg = runCatching { JSONObject(body).optString("error") }.getOrNull().orEmpty()
                return@withContext Result.failure(IllegalStateException(msg.ifBlank { "Server returned HTTP $code" }))
            }
            Result.success(body)
        } catch (e: Exception) {
            Result.failure(IllegalStateException("LAN connection failed: ${e.message}"))
        }
    }

    suspend fun pushBillsOverLan(
        serverUrl: String,
        pin: String,
        dateIso: String,
        activeStaff: String,
        bills: List<Bill>
    ): Result<String> = withContext(Dispatchers.IO) {
        try {
            val base = normalizeBaseUrl(serverUrl)
            val jsonPayload = SyncAndPdfExporter.buildJsonString(dateIso, activeStaff, bills)
            val conn = (URL("$base/api/mobile/lan/push-bills").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 6000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                setRequestProperty("X-Mandi-Sync-Pin", pin.trim())
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(jsonPayload) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) {
                val msg = runCatching { JSONObject(body).optString("error") }.getOrNull().orEmpty()
                return@withContext Result.failure(IllegalStateException(msg.ifBlank { "Sync failed (HTTP $code)" }))
            }
            val resObj = JSONObject(body)
            val bCount = resObj.optInt("bill_count", bills.size)
            val iCount = resObj.optInt("item_count", 0)
            Result.success("Synced $bCount bill(s) ($iCount item(s)) to Desktop PC!")
        } catch (e: Exception) {
            Result.failure(IllegalStateException("LAN sync failed: ${e.message}"))
        }
    }

    suspend fun pushAawakOverLan(
        serverUrl: String,
        pin: String,
        dateIso: String,
        activeStaff: String,
        entries: List<AawakEntry>
    ): Result<String> = withContext(Dispatchers.IO) {
        try {
            val base = normalizeBaseUrl(serverUrl)
            val jsonPayload = SyncAndPdfExporter.buildAawakJsonString(dateIso, activeStaff, entries)
            val conn = (URL("$base/api/mobile/lan/push-aawak").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 6000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                setRequestProperty("X-Mandi-Sync-Pin", pin.trim())
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(jsonPayload) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) {
                val msg = runCatching { JSONObject(body).optString("error") }.getOrNull().orEmpty()
                return@withContext Result.failure(IllegalStateException(msg.ifBlank { "Sync failed (HTTP $code)" }))
            }
            val resObj = JSONObject(body)
            val eCount = resObj.optInt("entry_count", entries.size)
            val iCount = resObj.optInt("item_count", 0)
            Result.success("Synced $eCount Aawak entry(s) ($iCount lot(s)) to Desktop PC!")
        } catch (e: Exception) {
            Result.failure(IllegalStateException("LAN Aawak sync failed: ${e.message}"))
        }
    }
}
