package com.cmech.mandicrm.mobile.util

import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Pure-Kotlin RFC 7914 Scrypt verifier matching Node.js `crypto.scryptSync(password, salt, 64)`
 * (`N=16384, r=8, p=1, dkLen=64`) stored in Desktop MandiCRM as `<saltHex>:<derivedHex>`.
 */
object ScryptPasswordVerifier {

    private const val N = 16384
    private const val R = 8
    private const val P = 1
    private const val DK_LEN = 64

    fun verify(password: String, storedHash: String): Boolean {
        if (storedHash.isBlank() || !storedHash.contains(':')) return false
        val parts = storedHash.split(':', limit = 2)
        val salt = parts[0].trim()
        val expectedHex = parts[1].trim().lowercase()
        if (salt.isEmpty() || expectedHex.length != DK_LEN * 2) return false

        val derived = scrypt(
            password = password.toByteArray(Charsets.UTF_8),
            salt = salt.toByteArray(Charsets.UTF_8),
            n = N,
            r = R,
            p = P,
            dkLen = DK_LEN
        )
        val derivedHex = derived.joinToString("") { b -> "%02x".format(b) }
        return constantTimeEquals(derivedHex, expectedHex)
    }

    internal fun scrypt(
        password: ByteArray,
        salt: ByteArray,
        n: Int = N,
        r: Int = R,
        p: Int = P,
        dkLen: Int = DK_LEN
    ): ByteArray {
        val mflen = 128 * r
        val b = pbkdf2HmacSha256(password, salt, 1, p * mflen)

        val intCount = 32 * r
        val xy = IntArray(intCount * 2)
        val v = IntArray(n * intCount)
        val block16 = IntArray(16)
        val salsaTemp = IntArray(16)

        for (i in 0 until p) {
            val offset = i * mflen
            for (k in 0 until intCount) {
                val bOff = offset + k * 4
                xy[k] = (b[bOff].toInt() and 0xff) or
                    ((b[bOff + 1].toInt() and 0xff) shl 8) or
                    ((b[bOff + 2].toInt() and 0xff) shl 16) or
                    ((b[bOff + 3].toInt() and 0xff) shl 24)
            }
            roMix(xy, v, n, r, block16, salsaTemp)
            for (k in 0 until intCount) {
                val w = xy[k]
                val bOff = offset + k * 4
                b[bOff] = (w and 0xff).toByte()
                b[bOff + 1] = ((w ushr 8) and 0xff).toByte()
                b[bOff + 2] = ((w ushr 16) and 0xff).toByte()
                b[bOff + 3] = ((w ushr 24) and 0xff).toByte()
            }
        }

        return pbkdf2HmacSha256(password, b, 1, dkLen)
    }

    private fun roMix(
        xy: IntArray,
        v: IntArray,
        n: Int,
        r: Int,
        block16: IntArray,
        salsaTemp: IntArray
    ) {
        val intCount = 32 * r
        for (i in 0 until n) {
            System.arraycopy(xy, 0, v, i * intCount, intCount)
            blockMixSalsa8(xy, intCount, r, block16, salsaTemp)
        }
        val mask = n - 1
        val intIdx = (2 * r - 1) * 16
        for (i in 0 until n) {
            val j = xy[intIdx] and mask
            val vBase = j * intCount
            for (k in 0 until intCount) {
                xy[k] = xy[k] xor v[vBase + k]
            }
            blockMixSalsa8(xy, intCount, r, block16, salsaTemp)
        }
    }

    private fun blockMixSalsa8(
        xy: IntArray,
        intCount: Int,
        r: Int,
        xBlock: IntArray,
        salsaTemp: IntArray
    ) {
        System.arraycopy(xy, (2 * r - 1) * 16, xBlock, 0, 16)
        for (i in 0 until 2 * r) {
            val bOff = i * 16
            for (k in 0 until 16) {
                xBlock[k] = xBlock[k] xor xy[bOff + k]
            }
            salsa20_8(xBlock, salsaTemp)
            val destBlock = if ((i and 1) == 0) (i ushr 1) else (r + (i ushr 1))
            System.arraycopy(xBlock, 0, xy, intCount + destBlock * 16, 16)
        }
        System.arraycopy(xy, intCount, xy, 0, intCount)
    }

    private fun salsa20_8(b: IntArray, x: IntArray) {
        System.arraycopy(b, 0, x, 0, 16)
        for (round in 0 until 4) {
            x[4] = x[4] xor rotl(x[0] + x[12], 7)
            x[8] = x[8] xor rotl(x[4] + x[0], 9)
            x[12] = x[12] xor rotl(x[8] + x[4], 13)
            x[0] = x[0] xor rotl(x[12] + x[8], 18)

            x[9] = x[9] xor rotl(x[5] + x[1], 7)
            x[13] = x[13] xor rotl(x[9] + x[5], 9)
            x[1] = x[1] xor rotl(x[13] + x[9], 13)
            x[5] = x[5] xor rotl(x[1] + x[13], 18)

            x[14] = x[14] xor rotl(x[10] + x[6], 7)
            x[2] = x[2] xor rotl(x[14] + x[10], 9)
            x[6] = x[6] xor rotl(x[2] + x[14], 13)
            x[10] = x[10] xor rotl(x[6] + x[2], 18)

            x[3] = x[3] xor rotl(x[15] + x[11], 7)
            x[7] = x[7] xor rotl(x[3] + x[15], 9)
            x[11] = x[11] xor rotl(x[7] + x[3], 13)
            x[15] = x[15] xor rotl(x[11] + x[7], 18)

            x[1] = x[1] xor rotl(x[0] + x[3], 7)
            x[2] = x[2] xor rotl(x[1] + x[0], 9)
            x[3] = x[3] xor rotl(x[2] + x[1], 13)
            x[0] = x[0] xor rotl(x[3] + x[2], 18)

            x[6] = x[6] xor rotl(x[5] + x[4], 7)
            x[7] = x[7] xor rotl(x[6] + x[5], 9)
            x[4] = x[4] xor rotl(x[7] + x[6], 13)
            x[5] = x[5] xor rotl(x[4] + x[7], 18)

            x[11] = x[11] xor rotl(x[10] + x[9], 7)
            x[8] = x[8] xor rotl(x[11] + x[10], 9)
            x[9] = x[9] xor rotl(x[8] + x[11], 13)
            x[10] = x[10] xor rotl(x[9] + x[8], 18)

            x[12] = x[12] xor rotl(x[15] + x[14], 7)
            x[13] = x[13] xor rotl(x[12] + x[15], 9)
            x[14] = x[14] xor rotl(x[13] + x[12], 13)
            x[15] = x[15] xor rotl(x[14] + x[13], 18)
        }
        for (i in 0 until 16) {
            b[i] = b[i] + x[i]
        }
    }

    private fun rotl(value: Int, shift: Int): Int =
        (value shl shift) or (value ushr (32 - shift))

    private fun pbkdf2HmacSha256(
        password: ByteArray,
        salt: ByteArray,
        iterations: Int,
        dkLen: Int
    ): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        val keyBytes = if (password.isEmpty()) ByteArray(1) else password
        mac.init(SecretKeySpec(keyBytes, "HmacSHA256"))
        val hashLen = 32
        val blocks = (dkLen + hashLen - 1) / hashLen
        val out = ByteArray(blocks * hashLen)
        val blockIdx = ByteArray(4)

        for (i in 1..blocks) {
            blockIdx[0] = (i ushr 24).toByte()
            blockIdx[1] = (i ushr 16).toByte()
            blockIdx[2] = (i ushr 8).toByte()
            blockIdx[3] = i.toByte()

            mac.update(salt)
            mac.update(blockIdx)
            var u = mac.doFinal()
            val t = u.copyOf()

            for (c in 1 until iterations) {
                u = mac.doFinal(u)
                for (k in t.indices) {
                    t[k] = (t[k].toInt() xor u[k].toInt()).toByte()
                }
            }
            System.arraycopy(t, 0, out, (i - 1) * hashLen, hashLen)
        }
        return out.copyOf(dkLen)
    }

    private fun constantTimeEquals(a: String, b: String): Boolean {
        if (a.length != b.length) return false
        var diff = 0
        for (i in a.indices) {
            diff = diff or (a[i].code xor b[i].code)
        }
        return diff == 0
    }
}
