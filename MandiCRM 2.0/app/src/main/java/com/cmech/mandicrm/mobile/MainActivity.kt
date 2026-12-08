package com.cmech.mandicrm.mobile

import android.Manifest
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.*
import com.cmech.mandicrm.mobile.data.LoggedInUser
import com.cmech.mandicrm.mobile.data.MandiDatabase
import com.cmech.mandicrm.mobile.license.MobileLicenseManager
import com.cmech.mandicrm.mobile.ui.*

class MainActivity : ComponentActivity() {

    private val permLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ -> }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        super.onCreate(savedInstanceState)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            permLauncher.launch(
                arrayOf(
                    Manifest.permission.BLUETOOTH_CONNECT,
                    Manifest.permission.BLUETOOTH_SCAN
                )
            )
        }

        val db = MandiDatabase(applicationContext)
        val initialLicenseStatus = MobileLicenseManager.verifyActivation(applicationContext)

        setContent {
            MandiTheme {
                var licenseStatus by remember { mutableStateOf(initialLicenseStatus) }
                var loggedInUser by remember { mutableStateOf<LoggedInUser?>(db.getLoggedInUser()) }
                var screen by remember { mutableStateOf(AppScreen.DASHBOARD) }

                if (!licenseStatus.valid) {
                    LicenseActivationScreen(
                        initialStatus = licenseStatus,
                        onActivated = { licenseStatus = it }
                    )
                } else if (loggedInUser == null) {
                    StaffLoginScreen(
                        db = db,
                        onLoginSuccess = { user ->
                            loggedInUser = user
                            screen = AppScreen.DASHBOARD
                        }
                    )
                } else {
                    val activeUser = loggedInUser!!
                    val activeStaff = activeUser.displayName

                    if (screen == AppScreen.AAWAK_ENTRY ||
                        screen == AppScreen.SAVED_BILLS ||
                        screen == AppScreen.FARMER_REPORT ||
                        screen == AppScreen.LEDGER_SUMMARY ||
                        screen == AppScreen.DATA_EXPORT ||
                        screen == AppScreen.PRINTER_SETUP
                    ) {
                        BackHandler { screen = AppScreen.DASHBOARD }
                    }

                    when (screen) {
                        AppScreen.DASHBOARD -> DashboardScreen(
                            db = db,
                            activeUser = activeUser,
                            onNavigate = { screen = it },
                            onLogout = {
                                db.logoutUser()
                                loggedInUser = null
                                screen = AppScreen.DASHBOARD
                            }
                        )
                        AppScreen.BUYER_BILL -> BuyerBillScreen(
                            db = db,
                            activeStaff = activeStaff,
                            onBack = { screen = AppScreen.DASHBOARD },
                            onBillSaved = { screen = AppScreen.DASHBOARD }
                        )
                        AppScreen.AAWAK_ENTRY -> AawakEntryScreen(
                            db = db,
                            activeStaff = activeStaff,
                            onNavigateToExport = { screen = AppScreen.DATA_EXPORT },
                            onBack = { screen = AppScreen.DASHBOARD }
                        )
                        AppScreen.SAVED_BILLS -> SavedBillsScreen(
                            db = db,
                            activeStaff = activeStaff,
                            onNavigate = { screen = it },
                            onBack = { screen = AppScreen.DASHBOARD }
                        )
                        AppScreen.FARMER_REPORT -> FarmerReportScreen(
                            db = db,
                            onNavigate = { screen = it },
                            onBack = { screen = AppScreen.DASHBOARD }
                        )
                        AppScreen.LEDGER_SUMMARY -> LedgerSummaryScreen(
                            db = db,
                            onBack = { screen = AppScreen.DASHBOARD }
                        )
                        AppScreen.DATA_EXPORT -> DataExportScreen(
                            db = db,
                            activeStaff = activeStaff,
                            onNavigate = { screen = it },
                            onBack = { screen = AppScreen.DASHBOARD }
                        )
                        AppScreen.PRINTER_SETUP -> PrinterSetupScreen(
                            db = db,
                            onBack = { screen = AppScreen.DASHBOARD }
                        )
                    }
                }
            }
        }
    }
}
