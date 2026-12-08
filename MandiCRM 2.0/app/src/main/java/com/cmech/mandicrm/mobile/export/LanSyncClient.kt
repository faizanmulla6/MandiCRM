package com.cmech.mandicrm.mobile.export

import com.cmech.mandicrm.mobile.data.AawakEntry
import com.cmech.mandicrm.mobile.data.Bill
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.data.MasterImportSummary
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

object LanSyncClient {

    private fun normalizeBaseUrl(rawUrl: String): String {
        var u = rawUrl.trim().trimEnd('/')
        if (u.isNotEmpty() && !u.startsWith("http://", ignoreCase = true) && !u.startsWith("https://", ignoreCase = true)) {
            u = "http://$u"
        }
        require(u.startsWith("http://") || u.startsWith("https://")) {
            "Enter a valid Desktop URL starting with http:// (e.g. http://192.168.1.5:5050)"
        }
        return u
    }

    private fun friendlyLanError(prefix: String, e: Exception): String {
        val msg = e.message.orEmpty()
        return if (e is java.net.SocketTimeoutException || msg.contains("timed out", ignoreCase = true) || msg.contains("after ", ignoreCase = true)) {
            "$prefix: Cannot reach Desktop PC. Check that both devices are on the same Wi-Fi, the PC IP/port (:5050) is correct, and Windows Firewall allows MandiCRM / port 5050."
        } else {
            "$prefix: $msg"
        }
    }

    suspend fun pullMastersOverLan(serverUrl: String, pin: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val base = normalizeBaseUrl(serverUrl)
            val qPin = URLEncoder.encode(pin.trim(), "UTF-8")
            val conn = (URL("$base/api/mobile/lan/masters?pin=$qPin").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 10000
                readTimeout = 12000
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
            Result.failure(IllegalStateException(friendlyLanError("LAN connection failed", e)))
        }
    }

    suspend fun syncMastersAndLedgers(
        db: MandiDatabase,
        serverUrl: String? = null,
        pin: String? = null
    ): Result<MasterImportSummary> {
        val settings = db.getSettings()
        val url = (serverUrl ?: settings.lanServerUrl).trim()
        val syncPin = (pin ?: settings.lanSyncPin).trim()
        val pullRes = pullMastersOverLan(url, syncPin)
        return pullRes.mapCatching { body ->
            db.importMasterBundleJson(body)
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
                connectTimeout = 10000
                readTimeout = 12000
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
            Result.failure(IllegalStateException(friendlyLanError("LAN sync failed", e)))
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
                connectTimeout = 10000
                readTimeout = 12000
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
            Result.failure(IllegalStateException(friendlyLanError("LAN Aawak sync failed", e)))
        }
    }
}
