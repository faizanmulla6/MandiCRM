using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("MandiCRM License Generator")]
[assembly: AssemblyDescription("Owner License Generator for MandiCRM")]
[assembly: AssemblyCompany("Cmech Droid Tech Solution")]
[assembly: AssemblyProduct("MandiCRM")]
[assembly: AssemblyCopyright("Copyright © Cmech Droid Tech Solution")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

namespace MandiCRMLicenseGen {
    static class Program {
        const string OWNER_PASSWORD = "Qwerty@1999";

        [STAThread]
        static void Main() {
            try {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                if (!PromptOwnerPassword()) return;

            var form = new Form {
                Text = "MandiCRM Owner License Generator — Cmech Droid Tech Solution",
                Size = new Size(540, 410),
                FormBorderStyle = FormBorderStyle.FixedDialog,
                StartPosition = FormStartPosition.CenterScreen,
                MaximizeBox = false,
            };

            var lblCust = new Label { Left = 20, Top = 20, Width = 140, Text = "Customer Name *" };
            var txtCust = new TextBox { Left = 170, Top = 17, Width = 330 };

            var lblLicId = new Label { Left = 20, Top = 58, Width = 140, Text = "License ID *" };
            var txtLicId = new TextBox { Left = 170, Top = 55, Width = 225, Text = "CMDT-MCRM-" + DateTime.Now.ToString("yyMMddHHmm") };
            var btnNewId = new Button { Left = 403, Top = 54, Width = 97, Height = 24, Text = "Auto ID" };
            btnNewId.Click += (s, e) => { txtLicId.Text = "CMDT-MCRM-" + DateTime.Now.ToString("yyMMddHHmmss"); };

            var lblExp = new Label { Left = 20, Top = 96, Width = 140, Text = "Expiry Date *" };
            var dtpExp = new DateTimePicker {
                Left = 170, Top = 93, Width = 200,
                Format = DateTimePickerFormat.Custom,
                CustomFormat = "yyyy-MM-dd",
                Value = DateTime.Now.AddYears(1),
            };

            var btnGen = new Button {
                Left = 170, Top = 134, Width = 210, Height = 34,
                Text = "Generate & Save .lic File",
                BackColor = Color.FromArgb(79, 70, 229),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
            };

            var lblOut = new Label { Left = 20, Top = 182, Width = 300, Text = "Generated License Key String:" };
            var txtOut = new TextBox {
                Left = 20, Top = 204, Width = 480, Height = 105,
                Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical,
            };

            var btnCopy = new Button { Left = 20, Top = 320, Width = 150, Height = 30, Text = "Copy Key String" };
            btnCopy.Click += (s, e) => {
                if (!string.IsNullOrEmpty(txtOut.Text)) {
                    Clipboard.SetText(txtOut.Text);
                    MessageBox.Show("License key copied to clipboard!", "Copied", MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
            };

            var lblBrand = new Label {
                Left = 185, Top = 327, Width = 320,
                ForeColor = Color.Gray,
                Text = "Cmech Droid Tech Solution | Mob: 9591157740",
            };

            btnGen.Click += (s, e) => {
                string cust = txtCust.Text.Trim();
                string licId = txtLicId.Text.Trim();
                string expDate = dtpExp.Value.ToString("yyyy-MM-dd");

                if (string.IsNullOrEmpty(cust) || string.IsNullOrEmpty(licId)) {
                    MessageBox.Show("Please enter both Customer Name and License ID.", "Validation", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }

                string savePath = "";
                using (var sfd = new SaveFileDialog()) {
                    sfd.Title = "Save License File (.lic) to Computer or USB";
                    sfd.Filter = "License File (*.lic)|*.lic";
                    sfd.FileName = licId + ".lic";
                    if (sfd.ShowDialog() != DialogResult.OK) return;
                    savePath = sfd.FileName;
                }

                try {
                    string keyStr = SignLicense(cust, licId, expDate, savePath);
                    txtOut.Text = keyStr;
                    MessageBox.Show("License generated & saved to:\n" + savePath + "\n\nExpires on: " + expDate, "Success", MessageBoxButtons.OK, MessageBoxIcon.Information);
                } catch (Exception ex) {
                    MessageBox.Show("Error generating license:\n" + ex.Message, "Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            };

            form.Controls.AddRange(new Control[] {
                lblCust, txtCust, lblLicId, txtLicId, btnNewId, lblExp, dtpExp,
                btnGen, lblOut, txtOut, btnCopy, lblBrand
            });

            Application.Run(form);
            } catch (Exception ex) {
                MessageBox.Show("MandiCRM License Generator error:\n" + ex.Message, "Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        static string ResolveNodeExe() {
            string localNode = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime", "node.exe");
            if (File.Exists(localNode)) return localNode;

            string installedNode = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs", "MandiCRM", "runtime", "node.exe"
            );
            if (File.Exists(installedNode)) return installedNode;

            // Extract bundled node.exe from embedded node_runtime.zip if present
            string cacheDir = Path.Combine(Path.GetTempPath(), "MandiCRM_LicGen_Runtime");
            string cachedNode = Path.Combine(cacheDir, "node.exe");
            if (File.Exists(cachedNode)) return cachedNode;

            var asm = Assembly.GetExecutingAssembly();
            using (Stream st = asm.GetManifestResourceStream("node_runtime.zip")) {
                if (st != null) {
                    Directory.CreateDirectory(cacheDir);
                    string tmpZip = Path.Combine(cacheDir, "node_runtime.zip");
                    using (FileStream fs = File.Create(tmpZip)) { st.CopyTo(fs); }
                    using (ZipArchive archive = ZipFile.OpenRead(tmpZip)) {
                        foreach (ZipArchiveEntry entry in archive.Entries) {
                            if (entry.Name.Equals("node.exe", StringComparison.OrdinalIgnoreCase)) {
                                entry.ExtractToFile(cachedNode, true);
                                break;
                            }
                        }
                    }
                    try { File.Delete(tmpZip); } catch {}
                    if (File.Exists(cachedNode)) return cachedNode;
                }
            }

            return "node";
        }

        static string SignLicense(string customer, string licenseId, string expiresAt, string savePath) {
            string privPem = "";
            var asm = Assembly.GetExecutingAssembly();
            using (Stream st = asm.GetManifestResourceStream("private_key.pem")) {
                if (st == null) throw new Exception("Embedded private_key.pem missing.");
                using (var sr = new StreamReader(st)) { privPem = sr.ReadToEnd(); }
            }

            string js =
                "const crypto = require('node:crypto');" +
                "const fs = require('node:fs');" +
                "const payload = { product: 'MandiCRM', license_id: process.env.L_ID, customer: process.env.L_CUST, issued_at: new Date().toISOString().slice(0,10), expires_at: process.env.L_EXP };" +
                "const sig = crypto.sign(null, Buffer.from(JSON.stringify(payload), 'utf8'), process.env.L_PEM).toString('base64url');" +
                "const key = 'CMDT-LIC-' + Buffer.from(JSON.stringify({ payload, signature: sig }), 'utf8').toString('base64url');" +
                "fs.writeFileSync(process.env.L_OUT, key, 'utf8');" +
                "process.stdout.write(key);";

            var psi = new ProcessStartInfo {
                FileName = ResolveNodeExe(),
                Arguments = "-e \"" + js + "\"",
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            psi.EnvironmentVariables["L_ID"] = licenseId;
            psi.EnvironmentVariables["L_CUST"] = customer;
            psi.EnvironmentVariables["L_EXP"] = expiresAt;
            psi.EnvironmentVariables["L_PEM"] = privPem;
            psi.EnvironmentVariables["L_OUT"] = savePath;

            using (var proc = Process.Start(psi)) {
                string outText = proc.StandardOutput.ReadToEnd();
                string errText = proc.StandardError.ReadToEnd();
                proc.WaitForExit();
                if (proc.ExitCode != 0) throw new Exception(errText);
                return outText.Trim();
            }
        }

        static bool PromptOwnerPassword() {
            while (true) {
                using (var f = new Form()) {
                    f.Text = "Owner Access — MandiCRM License Generator";
                    f.Size = new Size(380, 165);
                    f.FormBorderStyle = FormBorderStyle.FixedDialog;
                    f.StartPosition = FormStartPosition.CenterScreen;
                    f.MaximizeBox = false;
                    f.MinimizeBox = false;

                    var lbl = new Label { Left = 18, Top = 16, Width = 330, Text = "Enter Owner Password to open License Generator:" };
                    var txt = new TextBox { Left = 18, Top = 42, Width = 325, PasswordChar = '*' };
                    var ok = new Button { Text = "Unlock", Left = 175, Top = 82, Width = 80, DialogResult = DialogResult.OK };
                    var cancel = new Button { Text = "Cancel", Left = 263, Top = 82, Width = 80, DialogResult = DialogResult.Cancel };

                    f.Controls.AddRange(new Control[] { lbl, txt, ok, cancel });
                    f.AcceptButton = ok;
                    f.CancelButton = cancel;

                    if (f.ShowDialog() != DialogResult.OK) return false;
                    if (txt.Text == OWNER_PASSWORD) return true;
                    MessageBox.Show("Incorrect owner password.", "Access Denied", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }
    }
}
