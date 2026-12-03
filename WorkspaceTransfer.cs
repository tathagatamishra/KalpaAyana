using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace KalpaAyana;

internal sealed class WorkspaceTransfer(WallpaperImages images)
{
    private const string LegacyFormat = "kalpaayana-workspace";
    private const string BackgroundProperty = "backgroundImage";
    private const int MaximumFileBytes = 32 * 1024 * 1024;
    private static readonly JsonSerializerOptions ExportOptions = new() { WriteIndented = true };
    public const string Extension = "json";
    public const string ExportFilter = "JSON workspace (*.json)|*.json";
    public const string ImportFilter = "Workspace files (*.json;*.kalpaayana)|*.json;*.kalpaayana";
    public const string BackupName = "before-last-import.json";

    public readonly record struct Snapshot(JsonElement Workspace, string? Background);

    public void Export(string path, JsonElement workspace)
    {
        Require(workspace.ValueKind == JsonValueKind.Object);
        Array(workspace, "tasks");
        Array(workspace, "goals");
        var archive = JsonObject.Create(workspace)!;
        archive.Remove(BackgroundProperty);
        if (images.ExportSelected(workspace) is { } background)
            archive[BackgroundProperty] = background;
        var staging = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            using (var stream = File.Open(staging, FileMode.CreateNew, FileAccess.Write))
                JsonSerializer.Serialize(stream, archive, ExportOptions);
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
            Require(root.ValueKind == JsonValueKind.Object);
            var workspace = root;
            var background = String(root, BackgroundProperty);
            if (String(root, "format") == LegacyFormat)
            {
                var version = Property(root, "version");
                if (version.ValueKind != JsonValueKind.Number || !version.TryGetInt32(out var number) || number != 1)
                    throw new InvalidDataException("This workspace file uses a version that KalpaAyana does not support.");
                workspace = Property(root, "workspace");
                background = String(root, "background");
            }
            Require(workspace.ValueKind == JsonValueKind.Object);
            var plannerData = JsonObject.Create(workspace)!;
            plannerData.Remove(BackgroundProperty);
            workspace = JsonSerializer.SerializeToElement(plannerData);
            Validate(workspace);
            Require(string.IsNullOrEmpty(background) || WallpaperImages.SelectedImage(workspace).Length != 0);
            return new(workspace.Clone(), background);
        }
        catch (JsonException error)
        {
            throw new InvalidDataException("This is not a readable KalpaAyana workspace file.", error);
        }
    }

    public JsonElement RestoreBackground(Snapshot snapshot)
    {
        var name = WallpaperImages.SelectedImage(snapshot.Workspace);
        if (snapshot.Background is { Length: > 0 } image)
        {
            try { images.Import(image, name); }
            catch (FormatException error) { throw new InvalidDataException("The workspace background is damaged.", error); }
            return snapshot.Workspace;
        }
        if (name.Length == 0 || File.Exists(Path.Combine(images.DirectoryPath, name)))
            return snapshot.Workspace;

        // A raw workspace.json from another PC may reference a separate background file.
        var workspace = JsonObject.Create(snapshot.Workspace)!;
        var appearance = (JsonObject)workspace["settings"]!["appearance"]!;
        if (appearance["background"] is JsonValue mode && mode.TryGetValue<string>(out var background) && background == "image")
            appearance["background"] = "ambient";
        appearance["image"] = "";
        appearance["imageName"] = "";
        return JsonSerializer.SerializeToElement(workspace);
    }

    private static void Validate(JsonElement workspace)
    {
        Require(workspace.ValueKind == JsonValueKind.Object && workspace.GetRawText().Length <= 4_000_000);
        var tasks = Array(workspace, "tasks");
        var goals = Array(workspace, "goals");
        var settings = Property(workspace, "settings");
        var appearance = Property(settings, "appearance");
        Require(settings.ValueKind is JsonValueKind.Undefined or JsonValueKind.Object &&
            Property(settings, "hours").ValueKind is JsonValueKind.Undefined or JsonValueKind.Number);
        Require(appearance.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null or JsonValueKind.Object &&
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
                    var end = Property(row, "end");
                    Require(IsTime(String(row, "start")) && (end.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null ||
                        String(row, "end") is "" || IsTime(String(row, "end"))));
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
        (optional && value == "") || DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    private static bool IsTime(string? value) =>
        TimeOnly.TryParseExact(value, "HH':'mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    private static void Require(bool valid)
    {
        if (!valid)
            throw new InvalidDataException("This file does not contain a valid KalpaAyana workspace.");
    }
}
