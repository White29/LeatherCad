using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
[assembly: System.Reflection.AssemblyTitle("LeatherCAD")]
[assembly: System.Reflection.AssemblyProduct("LeatherCAD")]
[assembly: System.Reflection.AssemblyDescription("LeatherCAD pattern editor")]
class Launcher {
    [STAThread]
    static void Main() {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string python = Path.Combine(dir, @"runtime\pythonw.exe");
        string script = Path.Combine(dir, "main.py");
        try {
            var info = new ProcessStartInfo(python, "\"" + script + "\"");
            info.WorkingDirectory = dir;
            info.UseShellExecute = false;
            info.EnvironmentVariables["PYTHONHOME"] = Path.Combine(dir, "runtime");
            info.EnvironmentVariables["PYTHONNOUSERSITE"] = "1";
            info.EnvironmentVariables["PYTHONDONTWRITEBYTECODE"] = "1";
            info.EnvironmentVariables.Remove("PYTHONPATH");
            Process.Start(info);
        } catch (Exception e) {
            MessageBox.Show("Не удалось запустить LeatherCAD. Убедитесь, что все файлы приложения находятся в одной папке.\n\n" + e.Message, "LeatherCAD", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
