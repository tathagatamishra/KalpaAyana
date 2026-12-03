using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace KalpaAyana;

internal sealed partial class WallpaperImages(string directory)
{
    private const int MaximumBytes = 8 * 1024 * 1024;
    public string DirectoryPath { get; } = directory;

    public string Import(string encoded)
    {
        if (encoded.Length == 0 || encoded.Length > (MaximumBytes + 2) / 3 * 4)
            throw new InvalidDataException("The background image is too large.");

        var image = Convert.FromBase64String(encoded);
        if (image.Length < 16 || image.Length > MaximumBytes ||
            !image.AsSpan(0, 4).SequenceEqual("RIFF"u8) || !image.AsSpan(8, 4).SequenceEqual("WEBP"u8))
            throw new InvalidDataException("KalpaAyana could not read the background image.");

        var name = $"{Convert.ToHexStringLower(SHA256.HashData(image))}.webp";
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

    public void Prepare(JsonElement? workspace)
    {
        Directory.CreateDirectory(DirectoryPath);
        var selected = "";
        if (workspace is { ValueKind: JsonValueKind.Object } state
            && state.TryGetProperty("settings", out var settings) && settings.ValueKind == JsonValueKind.Object
            && settings.TryGetProperty("appearance", out var appearance) && appearance.ValueKind == JsonValueKind.Object
            && appearance.TryGetProperty("image", out var image) && image.ValueKind == JsonValueKind.String)
            selected = image.GetString() ?? "";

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
