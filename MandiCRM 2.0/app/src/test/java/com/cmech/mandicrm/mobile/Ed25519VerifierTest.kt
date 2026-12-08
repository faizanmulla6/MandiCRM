package com.cmech.mandicrm.mobile

import com.cmech.mandicrm.mobile.license.Ed25519Verifier
import com.cmech.mandicrm.mobile.license.MobileLicenseManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Ed25519VerifierTest {

    private val publicKeySpki = "MCowBQYDK2VwAyEA0Vvr02QaEcvTXL1irDDHYkmhR/LLDUE2xIsOzgWtUmc="
    private val sampleLic =
        "CMDT-LIC-eyJwYXlsb2FkIjp7InByb2R1Y3QiOiJNYW5kaUNSTSIsImxpY2Vuc2VfaWQiOiJDTURULU1DUk0tMDAxIiwiY3VzdG9tZXIiOiJDbWVjaCBEcm9pZCBUZWNoIFNvbHV0aW9uIC0gQ2xpZW50IDAwMSIsImlzc3VlZF9hdCI6IjIwMjYtMTEtMjkiLCJleHBpcmVzX2F0IjoiMjAyNy0xMS0yOSJ9LCJzaWduYXR1cmUiOiJLS19yTHlZWFk5RVd3U1ZXNmFzSFBKNEdwMGZRMDY5SW5YTTF3ek40Yld5bXpNd0FsU2xHaXVUVV9nVWVzUHlFVFJfVWhoRGRYOHl2YlJTNzVkcFdEdyJ9"

    @Test
    fun realDesktopLicense_verifiesSuccessfully() {
        val pub32 = Ed25519Verifier.decodeSpkiPublicKey(publicKeySpki)
        val jsonStr = String(Ed25519Verifier.decodeBase64(sampleLic.removePrefix("CMDT-LIC-")), Charsets.UTF_8)
        val rawPayload = MobileLicenseManager.extractRawPayloadJson(jsonStr)
        assertNotNull(rawPayload)

        val sigStart = jsonStr.indexOf("\"signature\":\"") + "\"signature\":\"".length
        val sigEnd = jsonStr.indexOf("\"", sigStart)
        val sigB64 = jsonStr.substring(sigStart, sigEnd)
        val sigBytes = Ed25519Verifier.decodeBase64(sigB64)

        assertEquals(32, pub32.size)
        assertEquals(64, sigBytes.size)
        assertTrue(Ed25519Verifier.verify(pub32, rawPayload!!.toByteArray(Charsets.UTF_8), sigBytes))
    }

    @Test
    fun tamperedPayloadOrSignature_isRejected() {
        val pub32 = Ed25519Verifier.decodeSpkiPublicKey(publicKeySpki)
        val jsonStr = String(Ed25519Verifier.decodeBase64(sampleLic.removePrefix("CMDT-LIC-")), Charsets.UTF_8)
        val rawPayload = MobileLicenseManager.extractRawPayloadJson(jsonStr)!!

        val sigStart = jsonStr.indexOf("\"signature\":\"") + "\"signature\":\"".length
        val sigEnd = jsonStr.indexOf("\"", sigStart)
        val sigB64 = jsonStr.substring(sigStart, sigEnd)
        val sigBytes = Ed25519Verifier.decodeBase64(sigB64)

        val tamperedPayload = rawPayload.replace("2027-11-29", "2099-11-29")
        assertFalse(Ed25519Verifier.verify(pub32, tamperedPayload.toByteArray(Charsets.UTF_8), sigBytes))

        val tamperedSig = sigBytes.clone().apply { this[0] = (this[0].toInt() xor 0x01).toByte() }
        assertFalse(Ed25519Verifier.verify(pub32, rawPayload.toByteArray(Charsets.UTF_8), tamperedSig))
    }
}
