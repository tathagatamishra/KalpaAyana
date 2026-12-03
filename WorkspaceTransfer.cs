using System.Text.Json;

namespace KalpaAyana;

internal sealed class WorkspaceTransfer(WallpaperImages images)
{
    private const string Format = "kalpaayana-workspace";
    private const int FormatVersion = 1;
    private const int MaximumFileBytes = 32 * 1024 * 1024;
    public const string Extension = "kalpaayana";
    public const string FileFilter = "KalpaAyana workspace (*.kalpaayana)|*.kalpaayana";
    public const string BackupName = "before-last-import.kalpaayana";

    public readonly record struct Snapshot(JsonElement Workspace, string? Background);

    public void Export(string path, JsonElement workspace)
    {
        Validate(workspace);
        var archive = new { format = Format, version = FormatVersion, workspace, background = images.ExportSelected(workspace) };
        var staging = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            using (var stream = File.Open(staging, FileMode.CreateNew, FileAccess.Write))
                JsonSerializer.Serialize(stream, archive);
            File.Move(staging, path, overwrite: true);
        }
        finally
        {
            if (File.Exists(staging))
                File.Delete(staging);
        }
    }

    public Snapshot Read(string path)
    {
        using var stream = File.OpenRead(path);
        if (stream.Length > MaximumFileBytes)
            throw new InvalidDataException("This workspace file is too large.");
        try
        {
            using var archive = JsonDocument.Parse(stream);
            var root = archive.RootElement;
            Require(root.ValueKind == JsonValueKind.Object && String(root, "format") == Format);
            var version = Property(root, "version");
            if (version.ValueKind != JsonValueKind.Number || !version.TryGetInt32(out var number) || number != FormatVersion)
                throw new InvalidDataException("This workspace file uses a version that KalpaAyana does not support.");
            var workspace = Property(root, "workspace");
            Validate(workspace);
            var background = String(root, "background");
            var expectsImage = WallpaperImages.SelectedImage(workspace).Length != 0;
            Require(expectsImage == !string.IsNullOrEmpty(background));
            return new(workspace.Clone(), background);
        }
        catch (JsonException error)
        {
            throw new InvalidDataException("This is not a readable KalpaAyana workspace file.", error);
        }
    }

    public void RestoreBackground(Snapshot snapshot)
    {
        if (snapshot.Background is { Length: > 0 } image)
        {
            try { images.Import(image, WallpaperImages.SelectedImage(snapshot.Workspace)); }
            catch (FormatException error) { throw new InvalidDataException("The workspace background is damaged.", error); }
        }
    }

    private static void Validate(JsonElement workspace)
    {
        Require(workspace.ValueKind == JsonValueKind.Object && workspace.GetRawText().Length <= 4_000_000);
        var tasks = Array(workspace, "tasks");
        var goals = Array(workspace, "goals");
        var settings = Property(workspace, "settings");
        var appearance = Property(settings, "appearance");
        Require(settings.ValueKind == JsonValueKind.Object && Property(settings, "hours").ValueKind == JsonValueKind.Number);
        Require(appearance.ValueKind == JsonValueKind.Object &&
            (string.IsNullOrEmpty(String(appearance, "image")) || WallpaperImages.SelectedImage(workspace).Length > 0));

        foreach (var task in tasks)
        {
            Require(String(task, "id") is { Length: > 0 } && String(task, "title") is not null &&
                String(task, "status") is "open" or "active" or "blocked" or "done" &&
                String(task, "active") is "A" or "B" && IsDate(String(task, "due"), optional: true));
            var plans = Property(task, "plans");
            ValidatePlan(Property(plans, "A"));
            ValidatePlan(Property(plans, "B"));
            if (task.TryGetProperty("missedDeadlines", out _))
                foreach (var missed in Array(task, "missedDeadlines"))
                    Require(IsDate(String(missed, "due"), optional: false));
        }
        foreach (var goal in goals)
            Require(String(goal, "id") is { Length: > 0 } && String(goal, "title") is not null &&
                IsDate(String(goal, "due"), optional: true));

        if (workspace.TryGetProperty("week", out var week) && week.ValueKind != JsonValueKind.Null)
        {
            Require(week.ValueKind == JsonValueKind.Object);
            foreach (var name in new[] { "current", "previous" })
            {
                if (!week.TryGetProperty(name, out _))
                    continue;
                foreach (var row in Array(week, name))
                {
                    Require(IsTime(String(row, "start")) &&
                        (String(row, "end") is "" || IsTime(String(row, "end"))));
                    foreach (var entry in Array(row, "entries"))
                        Require(entry.ValueKind == JsonValueKind.Null || String(entry, "title") is not null);
                }
            }
        }
    }

    private static void ValidatePlan(JsonElement plan)
    {
        Require(String(plan, "title") is not null);
        foreach (var step in Array(plan, "steps"))
            Require(String(step, "id") is { Length: > 0 } && String(step, "text") is not null &&
                Property(step, "minutes").ValueKind == JsonValueKind.Number);
    }

    private static JsonElement Property(JsonElement value, string name) =>
        value.ValueKind == JsonValueKind.Object && value.TryGetProperty(name, out var field) ? field : default;

    private static string? String(JsonElement value, string name) =>
        Property(value, name) is { ValueKind: JsonValueKind.String } field ? field.GetString() : null;

    private static JsonElement.ArrayEnumerator Array(JsonElement value, string name)
    {
        var field = Property(value, name);
        Require(field.ValueKind == JsonValueKind.Array);
        return field.EnumerateArray();
    }

    private static bool IsDate(string? value, bool optional) =>
        (optional && value == "") || DateOnly.TryParseExact(value, "yyyy-MM-dd", out _);

    private static bool IsTime(string? value) => TimeOnly.TryParseExact(value, "HH':'mm", out _);

    private static void Require(bool valid)
    {
        if (!valid)
            throw new InvalidDataException("This file does not contain a valid KalpaAyana workspace.");
    }
}
