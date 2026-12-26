using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
class Launcher {
    [STAThread]
    static void Main() {
        string dataDir = AppDomain.CurrentDomain.BaseDirectory;
        string workDir = Path.Combine(Path.GetTempPath(), "LeatherCad-" + Guid.NewGuid().ToString("N"));
        try {
            Directory.CreateDirectory(workDir);
            using (Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip")) {
                if (payload == null) throw new InvalidOperationException("Не найдены файлы приложения.");
                using (var zip = new ZipArchive(payload, ZipArchiveMode.Read)) {
                    foreach (var entry in zip.Entries) {
                        string destination = Path.GetFullPath(Path.Combine(workDir, entry.FullName));
                        if (!destination.StartsWith(workDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Некорректный архив приложения.");
                        Directory.CreateDirectory(Path.GetDirectoryName(destination));
                        entry.ExtractToFile(destination);
                    }
                }
            }
            var info = new ProcessStartInfo(Path.Combine(workDir, @"runtime\pythonw.exe"), "\"" + Path.Combine(workDir, "main.py") + "\"");
            info.WorkingDirectory = dataDir;
            info.UseShellExecute = false;
            info.EnvironmentVariables["PYTHONHOME"] = Path.Combine(workDir, "runtime");
            info.EnvironmentVariables["PYTHONNOUSERSITE"] = "1";
            info.EnvironmentVariables["PYTHONDONTWRITEBYTECODE"] = "1";
            info.EnvironmentVariables["LEATHERCAD_DATA_DIR"] = dataDir;
            info.EnvironmentVariables.Remove("PYTHONPATH");
            using (Process process = Process.Start(info)) { process.WaitForExit(); }
        } catch (Exception e) {
            MessageBox.Show("Не удалось запустить LeatherCad.\n\n" + e.Message, "LeatherCad", MessageBoxButtons.OK, MessageBoxIcon.Error);
        } finally {
            try { if (Directory.Exists(workDir)) Directory.Delete(workDir, true); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
    }
}
