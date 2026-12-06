using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("MandiCRM Setup")]
[assembly: AssemblyDescription("MandiCRM Windows Installer")]
[assembly: AssemblyCompany("Cmech Droid Tech Solution")]
[assembly: AssemblyProduct("MandiCRM")]
[assembly: AssemblyCopyright("Copyright © Cmech Droid Tech Solution")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

namespace MandiCRMSetup {
    static class Program {
        const string APP_VERSION = "1.1.0";
        const string INSTALL_SECURITY_PWD = "Qwerty@1999";

        [STAThread]
        static void Main() {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string installDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs",
                "MandiCRM"
            );
            bool isUpdate = Directory.Exists(installDir);

            string welcomeMsg = isUpdate
                ? "An earlier version of MandiCRM was detected!\n\n" +
                  "This setup will UPDATE MandiCRM to v" + APP_VERSION + " while preserving your database and all records.\n\n" +
                  "Software Developed by Cmech Droid Tech Solution\nMob no: 9591157740\n\n" +
                  "Click OK to continue."
                : "Welcome to MandiCRM Setup (v" + APP_VERSION + ")\nWholesale Vegetable Commission & Billing Software\n\n" +
                  "Software Developed by Cmech Droid Tech Solution\nMob no: 9591157740\n\n" +
                  "Click OK to continue.";

            if (MessageBox.Show(welcomeMsg, "MandiCRM Installer", MessageBoxButtons.OKCancel, MessageBoxIcon.Information) != DialogResult.OK) {
                return;
            }

            // Step 1: One-Time Security Password
            if (!PromptSecurityPassword()) {
                return;
            }

            // Step 2: License Key (.lic) Selection
            string licenseText = "";
            using (var dlg = new OpenFileDialog()) {
                dlg.Title = "Select MandiCRM License Key (.lic) from Computer or USB";
                dlg.Filter = "License Files (*.lic)|*.lic|All Files (*.*)|*.*";
                if (dlg.ShowDialog() == DialogResult.OK) {
                    licenseText = File.ReadAllText(dlg.FileName).Trim();
                } else {
                    MessageBox.Show("Installation cancelled: A valid .lic license key file is required.", "MandiCRM Setup", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
            }

            if (string.IsNullOrWhiteSpace(licenseText)) {
                MessageBox.Show("License key file is empty. Installation aborted.", "MandiCRM Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            try {
                // Stop any running instance on port 5050 or inside installDir before updating/installing
                StopRunningService(installDir);

                if (Directory.Exists(installDir)) {
                    for (int attempt = 0; attempt < 5; attempt++) {
                        try {
                            Directory.Delete(installDir, true);
                            break;
                        } catch {
                            System.Threading.Thread.Sleep(500);
                        }
                    }
                }
                Directory.CreateDirectory(installDir);

                string tempZip = Path.Combine(Path.GetTempPath(), "mandicrm_payload_" + Guid.NewGuid().ToString("N") + ".zip");
                try {
                    var asm = Assembly.GetExecutingAssembly();
                    using (Stream resStream = asm.GetManifestResourceStream("payload.zip")) {
                        if (resStream == null) throw new Exception("Embedded payload.zip not found.");
                        using (FileStream fs = File.Create(tempZip)) {
                            resStream.CopyTo(fs);
                        }
                    }
                    using (ZipArchive archive = ZipFile.OpenRead(tempZip)) {
                        foreach (ZipArchiveEntry entry in archive.Entries) {
                            string destPath = Path.Combine(installDir, entry.FullName);
                            if (string.IsNullOrEmpty(entry.Name)) {
                                Directory.CreateDirectory(destPath);
                                continue;
                            }
                            Directory.CreateDirectory(Path.GetDirectoryName(destPath));
                            try {
                                entry.ExtractToFile(destPath, true);
                            } catch {
                                // If runtime\node.exe is briefly locked by AV, wait and retry once
                                System.Threading.Thread.Sleep(600);
                                try {
                                    entry.ExtractToFile(destPath, true);
                                } catch {
                                    if (!entry.FullName.EndsWith("node.exe", StringComparison.OrdinalIgnoreCase) || !File.Exists(destPath)) {
                                        throw;
                                    }
                                }
                            }
                        }
                    }
                } finally {
                    if (File.Exists(tempZip)) File.Delete(tempZip);
                }

                string bundledNode = Path.Combine(installDir, "runtime", "node.exe");
                string nodeExe = File.Exists(bundledNode) ? bundledNode : "node";

                var psi = new ProcessStartInfo {
                    FileName = nodeExe,
                    Arguments = "-e \"const lm = require('./license/licenseManager'); const rec = lm.createMachineActivation(process.env.MCRM_LIC, process.env.MCRM_DIR); console.log(rec.license_id);\"",
                    WorkingDirectory = installDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardError = true,
                    RedirectStandardOutput = true,
                };
                psi.EnvironmentVariables["STANDALONE_MODE"] = "1";
                psi.EnvironmentVariables["MCRM_LIC"] = licenseText;
                psi.EnvironmentVariables["MCRM_DIR"] = installDir;

                using (var proc = Process.Start(psi)) {
                    string errOut = proc.StandardError.ReadToEnd();
                    proc.WaitForExit();
                    if (proc.ExitCode != 0) {
                        try { Directory.Delete(installDir, true); } catch {}
                        MessageBox.Show(
                            "License verification failed!\n\n" + errOut + "\nInstallation has been rolled back.",
                            "Invalid License Key",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error
                        );
                        return;
                    }
                }

                // Configure Windows Defender Firewall for LAN Sync (port 5050 + bundled node.exe)
                bool firewallConfigured = ConfigureWindowsFirewall(installDir);

                // Create uninstall.bat & register in Windows Control Panel / Apps & Features
                string uninstallBat = WriteUninstaller(installDir);
                RegisterUninstallEntry(installDir, uninstallBat);

                // Create Desktop & Start Menu shortcuts
                string desktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string startMenuDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "MandiCRM");
                Directory.CreateDirectory(startMenuDir);

                string exePath = Path.Combine(installDir, "MandiCRM.exe");
                string stopPath = Path.Combine(installDir, "stop.bat");

                CreateShortcut(Path.Combine(desktopDir, "MandiCRM.lnk"), exePath, installDir, "MandiCRM - Wholesale Vegetable Commission & Billing", exePath);
                CreateShortcut(Path.Combine(startMenuDir, "MandiCRM.lnk"), exePath, installDir, "MandiCRM - Wholesale Vegetable Commission & Billing", exePath);
                CreateShortcut(Path.Combine(startMenuDir, "Stop MandiCRM.lnk"), stopPath, installDir, "Stop MandiCRM Background Server", exePath);
                CreateShortcut(Path.Combine(startMenuDir, "Uninstall MandiCRM.lnk"), uninstallBat, installDir, "Uninstall MandiCRM", exePath);

                string fwNote = firewallConfigured
                    ? "\nWindows Firewall: Allowed for Mobile LAN Sync (Port 5050, all networks)."
                    : "\nWindows Firewall: Permission was skipped/declined (Mobile LAN Sync may be blocked by Windows Firewall).";

                string doneTitle = isUpdate ? "Update Complete" : "Installation Complete";
                string doneMsg = (isUpdate ? "MandiCRM has been updated to v" + APP_VERSION + "!" : "MandiCRM has been installed and activated for this computer!") +
                    "\n\nInstall Location: " + installDir +
                    fwNote +
                    "\nControl Panel / Apps & Features uninstall entry registered.\n\nLaunch MandiCRM now?";

                if (MessageBox.Show(doneMsg, doneTitle, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes) {
                    Process.Start(new ProcessStartInfo { FileName = exePath, WorkingDirectory = installDir, UseShellExecute = true });
                }
            } catch (Exception ex) {
                MessageBox.Show("Installation error:\n" + ex.Message, "MandiCRM Setup Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        static bool PromptSecurityPassword() {
            while (true) {
                using (var form = new Form()) {
                    form.Text = "MandiCRM Security Verification";
                    form.Size = new Size(400, 175);
                    form.FormBorderStyle = FormBorderStyle.FixedDialog;
                    form.StartPosition = FormStartPosition.CenterScreen;
                    form.MaximizeBox = false;
                    form.MinimizeBox = false;

                    var lbl = new Label { Left = 18, Top = 16, Width = 350, Text = "Enter One-Time Security Password to continue:" };
                    var txt = new TextBox { Left = 18, Top = 42, Width = 345, PasswordChar = '*' };
                    var okBtn = new Button { Text = "Verify", Left = 195, Top = 84, Width = 80, DialogResult = DialogResult.OK };
                    var cancelBtn = new Button { Text = "Cancel", Left = 283, Top = 84, Width = 80, DialogResult = DialogResult.Cancel };

                    form.Controls.Add(lbl);
                    form.Controls.Add(txt);
                    form.Controls.Add(okBtn);
                    form.Controls.Add(cancelBtn);
                    form.AcceptButton = okBtn;
                    form.CancelButton = cancelBtn;

                    if (form.ShowDialog() != DialogResult.OK) {
                        return false;
                    }
                    if (txt.Text == INSTALL_SECURITY_PWD) {
                        return true;
                    }
                    MessageBox.Show("Incorrect security password. Please try again.", "Access Denied", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }

        static void StopRunningService(string installDir) {
            try {
                string ps =
                    "Get-Process -Name node,MandiCRM -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*MandiCRM*' } | Stop-Process -Force -ErrorAction SilentlyContinue; " +
                    "Get-NetTCPConnection -LocalPort 5050 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }";
                var psi = new ProcessStartInfo {
                    FileName = "powershell",
                    Arguments = "-NoProfile -ExecutionPolicy Bypass -Command \"" + ps + "\"",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                };
                using (var p = Process.Start(psi)) { p.WaitForExit(5000); }
                var psi2 = new ProcessStartInfo {
                    FileName = "cmd.exe",
                    Arguments = "/c for /f \"tokens=5\" %a in ('netstat -aon ^| findstr :5050 ^| findstr LISTENING') do taskkill /F /PID %a",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                };
                using (var p2 = Process.Start(psi2)) { p2.WaitForExit(3000); }
                System.Threading.Thread.Sleep(600);
            } catch {}
        }

        static bool ConfigureWindowsFirewall(string installDir) {
            try {
                string nodeExe = Path.Combine(installDir, "runtime", "node.exe");
                string launcherExe = Path.Combine(installDir, "MandiCRM.exe");
                string batPath = Path.Combine(Path.GetTempPath(), "mandicrm_fw_" + Guid.NewGuid().ToString("N") + ".bat");
                string batContent =
                    "@echo off\r\n" +
                    "netsh advfirewall firewall delete rule name=\"MandiCRM LAN Sync (Port 5050)\" >nul 2>&1\r\n" +
                    "netsh advfirewall firewall delete rule name=\"MandiCRM Server (Node.js)\" >nul 2>&1\r\n" +
                    "netsh advfirewall firewall delete rule name=\"MandiCRM Launcher\" >nul 2>&1\r\n" +
                    "netsh advfirewall firewall add rule name=\"MandiCRM LAN Sync (Port 5050)\" dir=in action=allow protocol=TCP localport=5050 profile=any enable=yes >nul\r\n" +
                    "netsh advfirewall firewall add rule name=\"MandiCRM Server (Node.js)\" dir=in action=allow program=\"" + nodeExe + "\" profile=any enable=yes >nul\r\n" +
                    "netsh advfirewall firewall add rule name=\"MandiCRM Launcher\" dir=in action=allow program=\"" + launcherExe + "\" profile=any enable=yes >nul\r\n";
                File.WriteAllText(batPath, batContent);
                try {
                    var psi = new ProcessStartInfo {
                        FileName = "cmd.exe",
                        Arguments = "/c \"" + batPath + "\"",
                        Verb = "runas",
                        UseShellExecute = true,
                        WindowStyle = ProcessWindowStyle.Hidden,
                    };
                    using (var proc = Process.Start(psi)) {
                        if (proc == null) return false;
                        proc.WaitForExit(15000);
                        return proc.ExitCode == 0;
                    }
                } finally {
                    try { if (File.Exists(batPath)) File.Delete(batPath); } catch {}
                }
            } catch {
                return false;
            }
        }

        static string WriteUninstaller(string installDir) {
            string uninstallBat = Path.Combine(installDir, "uninstall.bat");
            string content =
                "@echo off\r\n" +
                "echo Uninstalling MandiCRM...\r\n" +
                "for /f \"tokens=5\" %%a in ('netstat -aon ^| findstr :5050 ^| findstr LISTENING') do taskkill /F /PID %%a >nul 2>&1\r\n" +
                "netsh advfirewall firewall delete rule name=\"MandiCRM LAN Sync (Port 5050)\" >nul 2>&1\r\n" +
                "netsh advfirewall firewall delete rule name=\"MandiCRM Server (Node.js)\" >nul 2>&1\r\n" +
                "netsh advfirewall firewall delete rule name=\"MandiCRM Launcher\" >nul 2>&1\r\n" +
                "del /f /q \"%USERPROFILE%\\Desktop\\MandiCRM.lnk\" >nul 2>&1\r\n" +
                "rmdir /s /q \"%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\MandiCRM\" >nul 2>&1\r\n" +
                "reg delete \"HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\MandiCRM\" /f >nul 2>&1\r\n" +
                "del /f /q \"%LOCALAPPDATA%\\VegetableCommissionCRM\\activation.dat\" >nul 2>&1\r\n" +
                "echo MandiCRM has been uninstalled. Your database in %%LOCALAPPDATA%%\\VegetableCommissionCRM was preserved.\r\n" +
                "start \"\" /b cmd /c \"timeout /t 2 /nobreak >nul & rmdir /s /q \\\"" + installDir + "\\\"\"\r\n";
            File.WriteAllText(uninstallBat, content);
            return uninstallBat;
        }

        static void RegisterUninstallEntry(string installDir, string uninstallBat) {
            string exePath = Path.Combine(installDir, "MandiCRM.exe");
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\MandiCRM")) {
                key.SetValue("DisplayName", "MandiCRM - Wholesale Vegetable Commission & Billing");
                key.SetValue("DisplayVersion", APP_VERSION);
                key.SetValue("Publisher", "Cmech Droid Tech Solution");
                key.SetValue("HelpTelephone", "9591157740");
                key.SetValue("DisplayIcon", exePath);
                key.SetValue("InstallLocation", installDir);
                key.SetValue("UninstallString", "cmd.exe /c \"" + uninstallBat + "\"");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        static void CreateShortcut(string shortcutPath, string targetPath, string workingDir, string description, string iconPath) {
            string ps = "$ws = New-Object -ComObject WScript.Shell; " +
                        "$sc = $ws.CreateShortcut('" + shortcutPath.Replace("'", "''") + "'); " +
                        "$sc.TargetPath = '" + targetPath.Replace("'", "''") + "'; " +
                        "$sc.WorkingDirectory = '" + workingDir.Replace("'", "''") + "'; " +
                        "$sc.IconLocation = '" + iconPath.Replace("'", "''") + ",0'; " +
                        "$sc.Description = '" + description.Replace("'", "''") + "'; " +
                        "$sc.Save()";
            var psi = new ProcessStartInfo {
                FileName = "powershell",
                Arguments = "-NoProfile -ExecutionPolicy Bypass -Command \"" + ps.Replace("\"", "\\\"") + "\"",
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            using (var p = Process.Start(psi)) { p.WaitForExit(); }
        }
    }
}
