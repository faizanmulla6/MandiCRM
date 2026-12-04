using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("MandiCRM")]
[assembly: AssemblyDescription("Wholesale Vegetable Commission & Billing CRM")]
[assembly: AssemblyCompany("Cmech Droid Tech Solution")]
[assembly: AssemblyProduct("MandiCRM")]
[assembly: AssemblyCopyright("Copyright © Cmech Droid Tech Solution")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

namespace MandiCRMLauncher {
    static class Program {
        [STAThread]
        static void Main() {
            string appDir = AppDomain.CurrentDomain.BaseDirectory;
            string bundledNode = Path.Combine(appDir, "runtime", "node.exe");
            string nodeExe = File.Exists(bundledNode) ? bundledNode : "node";
            string serverJs = Path.Combine(appDir, "server.js");

            if (!File.Exists(serverJs)) {
                MessageBox.Show("server.js not found in " + appDir, "MandiCRM Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            try {
                var psi = new ProcessStartInfo {
                    FileName = nodeExe,
                    Arguments = "\"" + serverJs + "\"",
                    WorkingDirectory = appDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                };
                psi.EnvironmentVariables["STANDALONE_MODE"] = "1";
                psi.EnvironmentVariables["REQUIRE_LICENSE_ACTIVATION"] = "1";
                psi.EnvironmentVariables["OPEN_BROWSER"] = "1";
                psi.EnvironmentVariables["PORT"] = "5050";

                Process.Start(psi);
            } catch (Exception ex) {
                MessageBox.Show("Failed to start MandiCRM:\n" + ex.Message, "MandiCRM Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}
