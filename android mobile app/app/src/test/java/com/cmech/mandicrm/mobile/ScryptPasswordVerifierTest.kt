package com.cmech.mandicrm.mobile

import com.cmech.mandicrm.mobile.util.ScryptPasswordVerifier
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScryptPasswordVerifierTest {

    @Test
    fun verifiesNodeJsScryptPasswordHash() {
        val nodeGeneratedHash =
            "7053762ffaf7367abe425e30d5760392:506f047cc9f98ad2b050edb62cff4814f764f58f5a98157f7d86349acbdd21757fd8a499b54a30b15a5d7321a3c25f1893d63e7e96b10f52c2fd984006f4c0bd"

        assertTrue(ScryptPasswordVerifier.verify("Pass@123", nodeGeneratedHash))
        assertFalse(ScryptPasswordVerifier.verify("WrongPass", nodeGeneratedHash))
        assertFalse(ScryptPasswordVerifier.verify("", nodeGeneratedHash))
        assertFalse(ScryptPasswordVerifier.verify("Pass@123", "invalid"))
    }
}
