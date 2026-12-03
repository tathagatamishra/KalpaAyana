using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace KalpaAyana;

internal sealed partial class WallpaperImages(string directory)
{
    private const int MaximumBytes = 8 * 1024 * 1024;
    public string DirectoryPath { get; } = directory;

    public string Import(string encoded, string? expectedName = null)
    {
        if (encoded.Length == 0 || encoded.Length > (MaximumBytes + 2) / 3 * 4)
            throw new InvalidDataException("The background image is too large.");

        var image = Convert.FromBase64String(encoded);
        if (image.Length < 16 || image.Length > MaximumBytes ||
            !image.AsSpan(0, 4).SequenceEqual("RIFF"u8) || !image.AsSpan(8, 4).SequenceEqual("WEBP"u8))
            throw new InvalidDataException("KalpaAyana could not read the background image.");

        var name = $"{Convert.ToHexStringLower(SHA256.HashData(image))}.webp";
        if (expectedName is not null && expectedName != name)
            throw new InvalidDataException("The background image does not match this workspace file.");

        var file = Path.Combine(DirectoryPath, name);
        if (!File.Exists(file))
        {
            var temporary = file + ".tmp";
            try
            {
                File.WriteAllBytes(temporary, image);
                File.Move(temporary, file, true);
            }
            finally
            {
                if (File.Exists(temporary))
                    File.Delete(temporary);
            }
        }
        return name;
    }

    public string? ExportSelected(JsonElement workspace)
    {
        var name = SelectedImage(workspace);
        if (name.Length == 0)
            return null;

        try
        {
            var file = new FileInfo(Path.Combine(DirectoryPath, name));
            return file.Exists && file.Length <= MaximumBytes ? Convert.ToBase64String(File.ReadAllBytes(file.FullName)) : null;
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
    }

    public static string SelectedImage(JsonElement? workspace)
    {
        if (workspace is { ValueKind: JsonValueKind.Object } state
            && state.TryGetProperty("settings", out var settings) && settings.ValueKind == JsonValueKind.Object
            && settings.TryGetProperty("appearance", out var appearance) && appearance.ValueKind == JsonValueKind.Object
            && appearance.TryGetProperty("image", out var image) && image.ValueKind == JsonValueKind.String)
        {
            var name = image.GetString() ?? "";
            if (GeneratedFileName().IsMatch(name) && name.EndsWith(".webp", StringComparison.Ordinal))
                return name;
        }
        return "";
    }

    public void Prepare(JsonElement? workspace)
    {
        Directory.CreateDirectory(DirectoryPath);
        var selected = SelectedImage(workspace);

        foreach (var file in Directory.EnumerateFiles(DirectoryPath))
        {
            var name = Path.GetFileName(file);
            if (name == selected || !GeneratedFileName().IsMatch(name))
                continue;
            try { File.Delete(file); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    [GeneratedRegex(@"\A[a-f0-9]{64}\.webp(?:\.tmp)?\z", RegexOptions.CultureInvariant)]
    private static partial Regex GeneratedFileName();
}
