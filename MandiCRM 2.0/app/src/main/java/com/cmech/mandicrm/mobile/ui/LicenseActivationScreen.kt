package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.license.LicenseVerificationStatus
import com.cmech.mandicrm.mobile.license.MobileLicenseManager

@Composable
fun LicenseActivationScreen(
    initialStatus: LicenseVerificationStatus,
    onActivated: (LicenseVerificationStatus) -> Unit
) {
    val context = LocalContext.current
    var licenseInput by remember { mutableStateOf("") }
    var errorMsg by remember { mutableStateOf(initialStatus.reason) }

    fun tryActivate(raw: String) {
        val result = MobileLicenseManager.activateWithLicense(context, raw)
        if (result.valid) {
            Toast.makeText(
                context,
                "Activated for ${result.customer} (Valid till ${result.expiresAt.ifBlank { "Lifetime" }})",
                Toast.LENGTH_LONG
            ).show()
            onActivated(result)
        } else {
            errorMsg = result.reason
            Toast.makeText(context, result.reason, Toast.LENGTH_LONG).show()
        }
    }

    val licPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            try {
                val text = context.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                licenseInput = text.trim()
                tryActivate(text)
            } catch (e: Exception) {
                errorMsg = "Could not read license file: ${e.message}"
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MandiColors.Bg)
            .systemBarsPadding()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Spacer(Modifier.height(12.dp))
        MandiBrandLogo(size = 64.dp)
        Text(
            "MandiCRM 2.0 Activation",
            fontSize = 22.sp,
            fontWeight = FontWeight.ExtraBold,
            color = MandiColors.Text
        )
        Text(
            "Enter or load your official MandiCRM License Key (.lic) to activate this device.",
            fontSize = 13.5.sp,
            color = MandiColors.TextSub
        )

        Card(
            colors = CardDefaults.cardColors(containerColor = Color.White),
            border = BorderStroke(1.dp, MandiColors.Divider),
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Icon(Icons.Default.Lock, contentDescription = null, tint = MandiColors.Primary, modifier = Modifier.size(18.dp))
                        Text("Device ID", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = MandiColors.TextSub)
                    }
                    StatusBadge(
                        text = initialStatus.deviceShortId,
                        containerColor = MandiColors.PrimarySoft,
                        contentColor = MandiColors.Primary
                    )
                }

                if (errorMsg.isNotBlank()) {
                    Surface(
                        color = MandiColors.DangerSoft,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            errorMsg,
                            color = MandiColors.Danger,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }

                OutlinedButton(
                    onClick = { licPicker.launch(arrayOf("*/*")) },
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, MandiColors.Primary),
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) {
                    Icon(Icons.Default.FolderOpen, contentDescription = null, tint = MandiColors.Primary)
                    Spacer(Modifier.width(8.dp))
                    Text("SELECT .LIC LICENSE FILE", fontWeight = FontWeight.ExtraBold, color = MandiColors.Primary)
                }

                HorizontalDivider(color = MandiColors.Divider)

                OutlinedTextField(
                    value = licenseInput,
                    onValueChange = { licenseInput = it },
                    label = { Text("Or Paste License Key (CMDT-LIC-...)") },
                    textStyle = TextStyle(fontSize = 13.sp, color = MandiColors.Text),
                    minLines = 3,
                    maxLines = 5,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                Button(
                    onClick = { tryActivate(licenseInput) },
                    enabled = licenseInput.isNotBlank(),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald),
                    modifier = Modifier.fillMaxWidth().height(50.dp)
                ) {
                    Icon(Icons.Default.VerifiedUser, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("ACTIVATE & VERIFY", fontWeight = FontWeight.ExtraBold)
                }
            }
        }
    }
}
