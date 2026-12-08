package com.cmech.mandicrm.mobile.license

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

data class LicensePayload(
    val product: String,
    val licenseId: String,
    val customer: String,
    val issuedAt: String,
    val expiresAt: String
)

data class LicenseVerificationStatus(
    val valid: Boolean,
    val expired: Boolean = false,
    val deviceMismatch: Boolean = false,
    val clockTampered: Boolean = false,
    val reason: String = "",
    val customer: String = "",
    val licenseId: String = "",
    val expiresAt: String = "",
    val deviceShortId: String = ""
)

object MobileLicenseManager {
    private const val EXPECTED_PACKAGE = "com.cmech.mandicrm.mobile"
    private const val PUBLIC_KEY_SPKI_BASE64 = "MCowBQYDK2VwAyEA0Vvr02QaEcvTXL1irDDHYkmhR/LLDUE2xIsOzgWtUmc="
    private const val ACTIVATION_PEPPER = "CmechDroidTechSolution-MandiCRM-2026-HwLock"
    private const val ACTIVATION_FILE = "activation.dat"

    private val publicKey32: ByteArray by lazy {
        Ed25519Verifier.decodeSpkiPublicKey(PUBLIC_KEY_SPKI_BASE64)
    }

    fun todayISODate(): String {
        return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
    }

    @SuppressLint("HardwareIds")
    fun getDeviceFingerprint(context: Context): String {
        val androidId = runCatching {
            Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
        }.getOrNull().orEmpty()
        val raw = "$ACTIVATION_PEPPER:$androidId:${context.packageName}:${Build.BRAND}:${Build.MODEL}:${Build.HARDWARE}"
        return sha256Hex(raw)
    }

    fun getDeviceShortId(context: Context): String {
        return getDeviceFingerprint(context).take(12).uppercase(Locale.US)
    }

    private fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun hmacSha256Hex(key: String, data: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(data.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }

    /**
     * Extracts the exact raw JSON object text for `"payload": { ... }` so Ed25519 signature
     * verification matches `JSON.stringify(payload)` byte-for-byte regardless of JSONObject key order.
     */
    internal fun extractRawPayloadJson(jsonStr: String): String? {
        val keyRegex = Regex("\"payload\"\\s*:\\s*\\{")
        val match = keyRegex.find(jsonStr) ?: return null
        val startBrace = match.range.last
        var depth = 0
        var inString = false
        var escaped = false
        for (i in startBrace until jsonStr.length) {
            val ch = jsonStr[i]
            if (escaped) {
                escaped = false
                continue
            }
            if (ch == '\\' && inString) {
                escaped = true
                continue
            }
            if (ch == '"') {
                inString = !inString
                continue
            }
            if (!inString) {
                if (ch == '{') depth++
                else if (ch == '}') {
                    depth--
                    if (depth == 0) {
                        return jsonStr.substring(startBrace, i + 1)
                    }
                }
            }
        }
        return null
    }

    fun verifyLicenseKey(rawText: String, checkExpiry: Boolean = true, today: String = todayISODate()): LicensePayload {
        val text = rawText.trim()
        require(text.isNotEmpty()) { "License key is empty." }

        val jsonStr = if (text.startsWith("CMDT-LIC-")) {
            val encoded = text.removePrefix("CMDT-LIC-")
            String(Ed25519Verifier.decodeBase64(encoded), Charsets.UTF_8)
        } else {
            text
        }

        val root = JSONObject(jsonStr)
        val payloadObj = root.optJSONObject("payload") ?: throw IllegalArgumentException("Malformed license key.")
        val signatureB64 = root.optString("signature", "").trim()
        if (signatureB64.isEmpty()) throw IllegalArgumentException("Malformed license key signature.")

        val rawPayload = extractRawPayloadJson(jsonStr)
            ?: throw IllegalArgumentException("Malformed license payload.")

        val sigBytes = Ed25519Verifier.decodeBase64(signatureB64)
        val ok = Ed25519Verifier.verify(
            publicKey32 = publicKey32,
            message = rawPayload.toByteArray(Charsets.UTF_8),
            signature64 = sigBytes
        )
        if (!ok) {
            throw SecurityException("Invalid license key signature.")
        }

        val product = payloadObj.optString("product", "").trim()
        if (product != "MandiCRM" && product != "MandiCRM-Mobile") {
            throw IllegalArgumentException("License key is not valid for MandiCRM.")
        }

        val expiresAt = payloadObj.optString("expires_at", "").trim()
        if (checkExpiry && expiresAt.isNotEmpty()) {
            require(Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(expiresAt)) {
                "Invalid license expiry date format."
            }
            if (today > expiresAt) {
                throw IllegalStateException("License expired on $expiresAt. Please enter a new license key.")
            }
        }

        return LicensePayload(
            product = product,
            licenseId = payloadObj.optString("license_id", "").trim(),
            customer = payloadObj.optString("customer", "").trim(),
            issuedAt = payloadObj.optString("issued_at", "").trim(),
            expiresAt = expiresAt
        )
    }

    private fun canonicalRecordString(
        licenseId: String,
        customer: String,
        issuedAt: String,
        expiresAt: String,
        lastSeenDate: String,
        lockedExpired: Boolean,
        deviceFp: String,
        packageName: String
    ): String {
        return "$licenseId|$customer|$issuedAt|$expiresAt|$lastSeenDate|$lockedExpired|$deviceFp|$packageName"
    }

    private fun writeActivation(
        context: Context,
        licenseId: String,
        customer: String,
        issuedAt: String,
        expiresAt: String,
        lastSeenDate: String,
        lockedExpired: Boolean,
        deviceFp: String,
        packageName: String
    ) {
        val canonical = canonicalRecordString(
            licenseId, customer, issuedAt, expiresAt, lastSeenDate, lockedExpired, deviceFp, packageName
        )
        val hmac = hmacSha256Hex("$ACTIVATION_PEPPER:$deviceFp:$packageName", canonical)
        val obj = JSONObject().apply {
            put("license_id", licenseId)
            put("customer", customer)
            put("issued_at", issuedAt)
            put("expires_at", expiresAt)
            put("last_seen_date", lastSeenDate)
            put("locked_expired", lockedExpired)
            put("device_fp", deviceFp)
            put("package_name", packageName)
            put("hmac", hmac)
        }
        File(context.filesDir, ACTIVATION_FILE).writeText(obj.toString(), Charsets.UTF_8)
    }

    fun activateWithLicense(context: Context, rawLicenseText: String): LicenseVerificationStatus {
        if (context.packageName != EXPECTED_PACKAGE) {
            return LicenseVerificationStatus(
                valid = false,
                deviceMismatch = true,
                reason = "Unauthorized APK package (${context.packageName}).",
                deviceShortId = getDeviceShortId(context)
            )
        }
        return try {
            val today = todayISODate()
            val payload = verifyLicenseKey(rawLicenseText, checkExpiry = true, today = today)
            val fp = getDeviceFingerprint(context)
            writeActivation(
                context = context,
                licenseId = payload.licenseId,
                customer = payload.customer,
                issuedAt = payload.issuedAt,
                expiresAt = payload.expiresAt,
                lastSeenDate = today,
                lockedExpired = false,
                deviceFp = fp,
                packageName = context.packageName
            )
            LicenseVerificationStatus(
                valid = true,
                customer = payload.customer,
                licenseId = payload.licenseId,
                expiresAt = payload.expiresAt,
                deviceShortId = fp.take(12).uppercase(Locale.US)
            )
        } catch (e: Exception) {
            LicenseVerificationStatus(
                valid = false,
                reason = e.message ?: "License activation failed.",
                deviceShortId = getDeviceShortId(context)
            )
        }
    }

    fun verifyActivation(context: Context): LicenseVerificationStatus {
        val shortId = getDeviceShortId(context)
        if (context.packageName != EXPECTED_PACKAGE) {
            return LicenseVerificationStatus(
                valid = false,
                deviceMismatch = true,
                reason = "Unauthorized repackaged APK (${context.packageName}).",
                deviceShortId = shortId
            )
        }

        val actFile = File(context.filesDir, ACTIVATION_FILE)
        if (!actFile.exists()) {
            return LicenseVerificationStatus(
                valid = false,
                reason = "App is not activated on this device. Please select or paste your MandiCRM license key (.lic).",
                deviceShortId = shortId
            )
        }

        return try {
            val obj = JSONObject(actFile.readText(Charsets.UTF_8))
            val licenseId = obj.optString("license_id", "")
            val customer = obj.optString("customer", "")
            val issuedAt = obj.optString("issued_at", "")
            val expiresAt = obj.optString("expires_at", "")
            val lastSeenDate = obj.optString("last_seen_date", "")
            val lockedExpired = obj.optBoolean("locked_expired", false)
            val savedFp = obj.optString("device_fp", "")
            val savedPkg = obj.optString("package_name", "")
            val savedHmac = obj.optString("hmac", "")

            val currentFp = getDeviceFingerprint(context)
            if (savedFp != currentFp || savedPkg != context.packageName) {
                return LicenseVerificationStatus(
                    valid = false,
                    deviceMismatch = true,
                    reason = "Unauthorized copy: This activation is bound to a different device.",
                    deviceShortId = shortId
                )
            }

            val expectedHmac = hmacSha256Hex(
                "$ACTIVATION_PEPPER:$currentFp:${context.packageName}",
                canonicalRecordString(licenseId, customer, issuedAt, expiresAt, lastSeenDate, lockedExpired, savedFp, savedPkg)
            )
            if (savedHmac != expectedHmac) {
                return LicenseVerificationStatus(
                    valid = false,
                    deviceMismatch = true,
                    reason = "Activation record tampered or corrupted. Please re-activate with a valid license key.",
                    deviceShortId = shortId
                )
            }

            if (lockedExpired) {
                return LicenseVerificationStatus(
                    valid = false,
                    expired = true,
                    customer = customer,
                    licenseId = licenseId,
                    expiresAt = expiresAt,
                    reason = "License ($licenseId) expired on $expiresAt. Please enter a new license key.",
                    deviceShortId = shortId
                )
            }

            val today = todayISODate()
            if (lastSeenDate.isNotEmpty() && today < lastSeenDate) {
                writeActivation(context, licenseId, customer, issuedAt, expiresAt, lastSeenDate, true, currentFp, context.packageName)
                return LicenseVerificationStatus(
                    valid = false,
                    expired = true,
                    clockTampered = true,
                    customer = customer,
                    licenseId = licenseId,
                    expiresAt = expiresAt,
                    reason = "Device clock was rolled back ($today < $lastSeenDate). App locked — please re-activate.",
                    deviceShortId = shortId
                )
            }

            if (expiresAt.isNotEmpty() && today > expiresAt) {
                writeActivation(context, licenseId, customer, issuedAt, expiresAt, today, true, currentFp, context.packageName)
                return LicenseVerificationStatus(
                    valid = false,
                    expired = true,
                    customer = customer,
                    licenseId = licenseId,
                    expiresAt = expiresAt,
                    reason = "License ($licenseId) expired on $expiresAt. Please enter a new license key.",
                    deviceShortId = shortId
                )
            }

            if (today > lastSeenDate) {
                writeActivation(context, licenseId, customer, issuedAt, expiresAt, today, false, currentFp, context.packageName)
            }

            LicenseVerificationStatus(
                valid = true,
                customer = customer,
                licenseId = licenseId,
                expiresAt = expiresAt,
                deviceShortId = shortId
            )
        } catch (e: Exception) {
            LicenseVerificationStatus(
                valid = false,
                reason = "Failed to verify license: ${e.message}",
                deviceShortId = shortId
            )
        }
    }
}
