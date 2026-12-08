package com.cmech.mandicrm.mobile.ui

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Login
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cmech.mandicrm.mobile.data.LoggedInUser
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.export.LanSyncClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StaffLoginScreen(
    db: MandiDatabase,
    onLoginSuccess: (LoggedInUser) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var staffUsers by remember { mutableStateOf(db.getStaffUsers()) }
    var settingsState by remember { mutableStateOf(db.getSettings()) }
    var username by remember { mutableStateOf(staffUsers.firstOrNull()?.username ?: "") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var userPickerOpen by remember { mutableStateOf(false) }
    var isVerifying by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf("") }

    var showSyncDialog by remember { mutableStateOf(false) }
    var syncStatus by remember { mutableStateOf("") }
    var isSyncing by remember { mutableStateOf(false) }

    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            try {
                val text = context.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                val summary = db.importMasterBundleJson(text)
                staffUsers = db.getStaffUsers()
                settingsState = db.getSettings()
                if (staffUsers.isNotEmpty() && staffUsers.none { it.username.equals(username.trim(), ignoreCase = true) }) {
                    username = staffUsers.first().username
                }
                val msg = "Loaded: ${summary.staffCount} users, ${summary.farmerCount} farmers, ${summary.buyerCount} buyers, ${summary.vegetableCount} vegs"
                syncStatus = msg
                errorMsg = ""
                Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
                showSyncDialog = false
            } catch (e: Exception) {
                syncStatus = "Import failed: ${e.message}"
            }
        }
    }

    Scaffold(
        containerColor = MandiColors.Primary
    ) { pad ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        listOf(MandiColors.Primary, MandiColors.PrimaryMid, MandiColors.Emerald)
                    )
                )
                .padding(pad)
                .consumeWindowInsets(pad)
                .imePadding(),
            contentAlignment = Alignment.Center
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Card(
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, MandiColors.Divider),
                    elevation = CardDefaults.cardElevation(defaultElevation = 10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(22.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            MandiBrandLogo(size = 54.dp)
                            Column {
                                Text(
                                    text = "MandiCRM Mobile",
                                    fontSize = 22.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    color = MandiColors.Primary
                                )
                                Text(
                                    text = settingsState.shopName,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    color = MandiColors.Emerald
                                )
                            }
                        }

                        Text(
                            text = "Login with your Desktop MandiCRM Username & Password. Your session stays active until manual Logout.",
                            fontSize = 13.sp,
                            color = MandiColors.TextSub
                        )

                        if (staffUsers.isEmpty()) {
                            Surface(
                                color = MandiColors.AmberSoft,
                                border = BorderStroke(1.dp, MandiColors.Amber.copy(alpha = 0.4f)),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "No system users imported yet. Tap \"Load Desktop Masters (File / LAN)\" below first.",
                                    color = MandiColors.Amber,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.5.sp,
                                    modifier = Modifier.padding(10.dp)
                                )
                            }
                        }

                        ExposedDropdownMenuBox(
                            expanded = userPickerOpen && staffUsers.isNotEmpty(),
                            onExpandedChange = {
                                if (staffUsers.isNotEmpty()) userPickerOpen = !userPickerOpen
                            }
                        ) {
                            OutlinedTextField(
                                value = username,
                                onValueChange = {
                                    username = it
                                    errorMsg = ""
                                },
                                label = { Text("Username", fontWeight = FontWeight.SemiBold) },
                                placeholder = { Text("Enter Desktop username") },
                                leadingIcon = { Icon(Icons.Default.Person, contentDescription = null) },
                                trailingIcon = {
                                    if (staffUsers.isNotEmpty()) {
                                        ExposedDropdownMenuDefaults.TrailingIcon(expanded = userPickerOpen)
                                    }
                                },
                                textStyle = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = MandiColors.Primary,
                                    unfocusedBorderColor = MandiColors.Border
                                ),
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Text,
                                    imeAction = ImeAction.Next
                                ),
                                modifier = Modifier
                                    .menuAnchor(ExposedDropdownMenuAnchorType.PrimaryEditable)
                                    .fillMaxWidth()
                            )
                            ExposedDropdownMenu(
                                expanded = userPickerOpen && staffUsers.isNotEmpty(),
                                onDismissRequest = { userPickerOpen = false }
                            ) {
                                staffUsers.forEach { u ->
                                    DropdownMenuItem(
                                        text = {
                                            Column {
                                                Text(u.fullName, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                                                Text("@${u.username} • ${u.role}", fontSize = 12.sp, color = MandiColors.TextSub)
                                            }
                                        },
                                        onClick = {
                                            username = u.username
                                            userPickerOpen = false
                                            errorMsg = ""
                                        }
                                    )
                                }
                            }
                        }

                        OutlinedTextField(
                            value = password,
                            onValueChange = {
                                password = it
                                errorMsg = ""
                            },
                            label = { Text("Password", fontWeight = FontWeight.SemiBold) },
                            placeholder = { Text("Enter Desktop password") },
                            leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null) },
                            trailingIcon = {
                                IconButton(onClick = { passwordVisible = !passwordVisible }) {
                                    Icon(
                                        imageVector = if (passwordVisible) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                        contentDescription = if (passwordVisible) "Hide password" else "Show password"
                                    )
                                }
                            },
                            textStyle = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Bold, color = MandiColors.Text),
                            visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = MandiColors.Primary,
                                unfocusedBorderColor = MandiColors.Border
                            ),
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Password,
                                imeAction = ImeAction.Done
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )

                        if (errorMsg.isNotEmpty()) {
                            Surface(
                                color = MandiColors.DangerSoft,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    errorMsg,
                                    color = MandiColors.Danger,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp,
                                    modifier = Modifier.padding(10.dp)
                                )
                            }
                        }

                        Button(
                            onClick = {
                                if (isVerifying) return@Button
                                isVerifying = true
                                errorMsg = ""
                                scope.launch {
                                    val res = withContext(Dispatchers.Default) {
                                        db.authenticateUser(username, password)
                                    }
                                    isVerifying = false
                                    res.onSuccess { session ->
                                        Toast.makeText(context, "Welcome, ${session.displayName}!", Toast.LENGTH_SHORT).show()
                                        onLoginSuccess(session)
                                    }.onFailure { err ->
                                        errorMsg = err.message ?: "Login failed."
                                    }
                                }
                            },
                            enabled = !isVerifying,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(54.dp),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Emerald)
                        ) {
                            Icon(Icons.AutoMirrored.Filled.Login, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text(if (isVerifying) "VERIFYING..." else "LOGIN", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
                        }

                        OutlinedButton(
                            onClick = { showSyncDialog = true; syncStatus = "" },
                            border = BorderStroke(1.dp, MandiColors.Border),
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Icon(Icons.Default.CloudDownload, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text("LOAD DESKTOP MASTERS (FILE / LAN)", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                        }

                        Text(
                            text = "Offline-first • Bluetooth Thermal Ready • Cmech Droid Tech Solution",
                            fontSize = 11.5.sp,
                            color = MandiColors.TextSub
                        )
                    }
                }
            }
        }
    }

    if (showSyncDialog) {
        var settings by remember { mutableStateOf(db.getSettings()) }
        var lanUrl by remember { mutableStateOf(settings.lanServerUrl) }
        var lanPin by remember { mutableStateOf(settings.lanSyncPin) }

        AlertDialog(
            onDismissRequest = { if (!isSyncing) showSyncDialog = false },
            title = { Text("Import Masters from Desktop PC", fontWeight = FontWeight.ExtraBold) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Text(
                        "Import Users, Farmers, Buyers, Vegetables & Shop Details from Desktop MandiCRM.",
                        fontSize = 13.sp,
                        color = MandiColors.TextSub
                    )
                    OutlinedButton(
                        onClick = { filePicker.launch(arrayOf("application/json", "*/*")) },
                        enabled = !isSyncing,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth().height(46.dp)
                    ) {
                        Icon(Icons.Default.FolderOpen, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text("Load Setup File (.json)", fontWeight = FontWeight.Bold)
                    }

                    HorizontalDivider(color = MandiColors.Divider)
                    Text("Or Pull via Same Wi-Fi / LAN:", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = MandiColors.Primary)
                    OutlinedTextField(
                        value = lanUrl,
                        onValueChange = { lanUrl = it },
                        label = { Text("Desktop PC URL (e.g. http://192.168.1.5:5050)") },
                        singleLine = true,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = lanPin,
                        onValueChange = { lanPin = it },
                        label = { Text("LAN Sync PIN") },
                        singleLine = true,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            isSyncing = true
                            syncStatus = "Connecting to $lanUrl..."
                            val updated = settings.copy(lanServerUrl = lanUrl.trim(), lanSyncPin = lanPin.trim())
                            db.saveSettings(updated)
                            settings = updated
                            scope.launch {
                                val res = LanSyncClient.pullMastersOverLan(lanUrl, lanPin)
                                isSyncing = false
                                res.onSuccess { body ->
                                    try {
                                        val summary = db.importMasterBundleJson(body)
                                        staffUsers = db.getStaffUsers()
                                        settingsState = db.getSettings()
                                        if (staffUsers.isNotEmpty() && staffUsers.none { it.username.equals(username.trim(), ignoreCase = true) }) {
                                            username = staffUsers.first().username
                                        }
                                        val msg = "Synced over LAN: ${summary.staffCount} users, ${summary.farmerCount} farmers, ${summary.buyerCount} buyers, ${summary.vegetableCount} vegs"
                                        errorMsg = ""
                                        Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
                                        showSyncDialog = false
                                    } catch (e: Exception) {
                                        syncStatus = "Parse error: ${e.message}"
                                    }
                                }.onFailure { err ->
                                    syncStatus = err.message ?: "Connection failed"
                                }
                            }
                        },
                        enabled = !isSyncing,
                        colors = ButtonDefaults.buttonColors(containerColor = MandiColors.Primary),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth().height(48.dp)
                    ) {
                        Icon(Icons.Default.Wifi, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text(if (isSyncing) "Syncing..." else "Pull Masters Over Wi-Fi LAN", fontWeight = FontWeight.ExtraBold)
                    }

                    if (syncStatus.isNotEmpty()) {
                        Text(syncStatus, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = if (syncStatus.startsWith("Synced") || syncStatus.startsWith("Loaded")) MandiColors.Emerald else MandiColors.Danger)
                    }
                }
            },
            confirmButton = {},
            dismissButton = {
                TextButton(onClick = { if (!isSyncing) showSyncDialog = false }) { Text("Close") }
            }
        )
    }
}
