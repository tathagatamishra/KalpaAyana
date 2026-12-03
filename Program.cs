namespace KalpaAyana;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        var dataIndex = Array.IndexOf(args, "--data");
        var customData = dataIndex >= 0 && dataIndex + 1 < args.Length;
        var localData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var data = customData
            ? Path.GetFullPath(args[dataIndex + 1])
            : Path.Combine(localData, "KalpaAyana");
        var modelIndex = Array.IndexOf(args, "--model");
        var model = modelIndex >= 0 && modelIndex + 1 < args.Length ? args[modelIndex + 1].Trim() : "";
        var showWallpaper = args.Contains("--show-wallpaper");
        var instanceKey = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
            System.Text.Encoding.UTF8.GetBytes(data.ToUpperInvariant())))[..20];
        using var instance = new Mutex(true, $@"Local\KalpaAyana-{instanceKey}", out var first);
        if (!first)
        {
            DesktopShell.BroadcastOpen(instanceKey, showWallpaper);
            return;
        }

        try
        {
            if (!customData)
                ImportLegacyWorkspace(Path.Combine(localData, "Dayfield"), data);
            Directory.CreateDirectory(data);
            using var app = new KalpaAyanaApp(data, instanceKey, args.Contains("--editor-only"), !args.Contains("--planner"), showWallpaper, model);
            Application.Run(app);
        }
        catch (Exception exception)
        {
            MessageBox.Show(exception.Message, "KalpaAyana could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static void ImportLegacyWorkspace(string source, string destination)
    {
        if (Directory.Exists(destination) || !Directory.Exists(source))
            return;

        var staging = destination + ".import-" + Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(staging);
        try
        {
            foreach (var name in new[] { "workspace.json", "desktop-layout.json", "reminders.json" })
            {
                var file = Path.Combine(source, name);
                if (File.Exists(file))
                    File.Copy(file, Path.Combine(staging, name));
            }

            var backgrounds = Path.Combine(source, "Backgrounds");
            if (Directory.Exists(backgrounds))
            {
                var target = Directory.CreateDirectory(Path.Combine(staging, "Backgrounds")).FullName;
                foreach (var file in Directory.EnumerateFiles(backgrounds, "*.webp"))
                    File.Copy(file, Path.Combine(target, Path.GetFileName(file)));
            }

            Directory.Move(staging, destination);
        }
        finally
        {
            if (Directory.Exists(staging))
                Directory.Delete(staging, recursive: true);
        }
    }
}
