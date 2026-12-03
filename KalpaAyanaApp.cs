using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace KalpaAyana;

internal sealed class KalpaAyanaApp : ApplicationContext
{
    private const string Origin = "https://kalpaayana.local/";
    private const string BackgroundHost = "background.kalpaayana.example";
    private readonly string folder;
    private readonly WallpaperImages wallpaperImages;
    private readonly WorkspaceTransfer workspaceTransfer;
    private readonly bool editorOnly;
    private readonly bool startOnDesktop;
    private readonly bool revealOnStart;
    private string requestedModel;
    private readonly DesktopShell shell;
    private readonly NotifyIcon tray;
    private readonly Icon icon;
    private readonly Form editor;
    private readonly System.Windows.Forms.Timer timer = new() { Interval = 15000 };
    private readonly OllamaClient ai = new();
    private readonly HashSet<string> reminded = [];
    private CoreWebView2Environment? browser;
    private WebView2? editorView;
    private Form? wallpaper;
    private WebView2? wallpaperView;
    private JsonElement? state;
    private JsonElement? desktopPlacement;
    private (string Token, WorkspaceTransfer.Snapshot Snapshot)? pendingWorkspace;
    private string desktopStatus = "Starting wallpaper…";
    private bool attaching;
    private bool exiting;
    private Rectangle previousBounds;
    private readonly record struct DesktopArea(string Task, string View, int DayOffset, string Drag, bool Click, Rectangle Bounds);
    private List<DesktopArea> desktopAreas = [];
    private (DesktopArea Area, Point Start)? desktopPress;
    private bool desktopDragging;

    public KalpaAyanaApp(string folder, string instanceKey, bool editorOnly, bool startOnDesktop, bool revealOnStart, string requestedModel)
    {
        this.folder = folder;
        this.editorOnly = editorOnly;
        this.startOnDesktop = startOnDesktop;
        this.revealOnStart = revealOnStart;
        this.requestedModel = requestedModel.Length <= 200 ? requestedModel : "";
        using var iconStream = typeof(KalpaAyanaApp).Assembly.GetManifestResourceStream("KalpaAyana.ico")!;
        icon = new Icon(iconStream);
        LoadState();
        wallpaperImages = new WallpaperImages(Path.Combine(folder, "Backgrounds"));
        wallpaperImages.Prepare(state);
        workspaceTransfer = new WorkspaceTransfer(wallpaperImages);

        editor = new Form
        {
            Text = "KalpaAyana",
            Icon = icon,
            StartPosition = FormStartPosition.CenterScreen,
            MinimumSize = new Size(555, 460),
            Size = new Size(930, 735),
            BackColor = Color.FromArgb(228, 237, 233)
        };
        editor.HandleCreated += (_, _) => DesktopShell.StylePlannerWindow(editor.Handle);
        editor.FormClosing += (_, eventArgs) =>
        {
            if (exiting)
                return;
            eventArgs.Cancel = true;
            editor.Hide();
        };
        shell = new DesktopShell(instanceKey, OpenEditor, RequestWallpaper, HandleDesktopMouse, !editorOnly);
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open KalpaAyana", null, (_, _) => OpenEditor());
        menu.Items.Add("Show desktop wallpaper", null, (_, _) => RequestWallpaper());
        menu.Items.Add("Exit KalpaAyana", null, (_, _) => ExitThread());
        tray = new NotifyIcon
        {
            Icon = icon, Text = "KalpaAyana · Desktop planner",
            ContextMenuStrip = menu, Visible = true
        };
        tray.DoubleClick += (_, _) => OpenEditor();
        tray.BalloonTipClicked += (_, _) => OpenEditor();
        timer.Tick += async (_, _) =>
        {
            await EnsureWallpaperAsync();
            NotifyDeadlines();
        };
        Application.Idle += Initialize;
        if (!startOnDesktop || editorOnly)
            OpenEditor();
    }

    private async void Initialize(object? sender, EventArgs args)
    {
        Application.Idle -= Initialize;
        try
        {
            browser = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(folder, "WebView"));
            if (exiting)
                return;
            editorView = await CreateViewAsync(editor, false);
            await EnsureWallpaperAsync();
            if (!exiting)
            {
                timer.Start();
                if (revealOnStart)
                    RequestWallpaper();
            }
        }
        catch (Exception error) when (!exiting)
        {
            MessageBox.Show($"KalpaAyana could not initialize Microsoft Edge WebView2.\n\n{error.Message}",
                "KalpaAyana", MessageBoxButtons.OK, MessageBoxIcon.Error);
            ExitThread();
        }
    }

    private void OpenEditor()
    {
        if (exiting)
            return;
        editor.Show();
        if (editor.WindowState == FormWindowState.Minimized)
            editor.WindowState = FormWindowState.Normal;
        editor.BringToFront();
        editor.Activate();
        editorView?.Focus();
    }

    private async void RequestWallpaper()
    {
        try { await ShowWallpaperAsync(); }
        catch (Exception error) when (!exiting)
        {
            OpenEditor();
            Post(editorView, new { type = "reply", error = error.Message });
        }
    }

    private async Task ShowWallpaperAsync()
    {
        await EnsureWallpaperAsync();
        if (wallpaper is null || !DesktopShell.MaintainAttachment(wallpaper))
            throw new InvalidOperationException("Windows could not make the wallpaper layer available. See Settings for its status.");
        DesktopShell.RevealDesktop();
        editor.Hide();
    }

    private async Task<WebView2> CreateViewAsync(Form parent, bool desktop)
    {
        var view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(196, 215, 207) };
        parent.Controls.Add(view);
        await view.EnsureCoreWebView2Async(browser);
        var core = view.CoreWebView2;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.NavigationStarting += (_, args) => args.Cancel = !args.Uri.StartsWith(Origin, StringComparison.OrdinalIgnoreCase);
        core.NewWindowRequested += (_, args) => args.Handled = true;
        core.SetVirtualHostNameToFolderMapping("kalpaayana.local", Path.Combine(AppContext.BaseDirectory, "Web"), CoreWebView2HostResourceAccessKind.Deny);
        core.SetVirtualHostNameToFolderMapping(BackgroundHost, wallpaperImages.DirectoryPath, CoreWebView2HostResourceAccessKind.DenyCors);
        core.WebMessageReceived += async (_, args) => await OnMessageAsync(view, desktop, args);
        core.Navigate($"{Origin}index.html{(desktop ? "?wallpaper=1" : "")}");
        return view;
    }

    private async Task EnsureWallpaperAsync()
    {
        if (attaching || exiting || browser is null)
            return;
        if (editorOnly)
        {
            SetDesktopStatus("Wallpaper disabled for this launch");
            return;
        }
        var bounds = Screen.PrimaryScreen?.Bounds ?? SystemInformation.VirtualScreen;
        if (wallpaper is not null && bounds == previousBounds && DesktopShell.MaintainAttachment(wallpaper))
            return;

        attaching = true;
        try
        {
            wallpaper?.Dispose();
            wallpaperView = null;
            desktopAreas.Clear();
            desktopPress = null;
            wallpaper = new WallpaperForm { Bounds = bounds };
            if (!DesktopShell.Attach(wallpaper, bounds))
            {
                wallpaper.Dispose();
                wallpaper = null;
                SetDesktopStatus("Waiting for the Windows desktop");
                return;
            }
            previousBounds = bounds;
            wallpaper.Show();
            wallpaperView = await CreateViewAsync(wallpaper, true);
            SetDesktopStatus("Live wallpaper active");
        }
        catch (Exception error) when (!exiting)
        {
            wallpaper?.Dispose();
            wallpaper = null;
            SetDesktopStatus($"Wallpaper unavailable · {error.Message}");
        }
        finally
        {
            attaching = false;
        }
    }

    private async Task OnMessageAsync(WebView2 view, bool desktop, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (exiting || !args.Source.StartsWith(Origin, StringComparison.OrdinalIgnoreCase))
            return;
        var requestId = "";
        try
        {
            using var message = JsonDocument.Parse(args.WebMessageAsJson);
            var root = message.RootElement;
            requestId = root.TryGetProperty("id", out var id) ? id.GetString() ?? "" : "";
            var type = root.GetProperty("type").GetString();
            if (type == "ready")
            {
                Post(view, new { type = "state", data = state, model = desktop ? "" : requestedModel,
                    placement = desktop ? desktopPlacement : null });
                if (!desktop)
                    requestedModel = "";
                SendDesktopStatus(view);
                return;
            }
            if (desktop)
            {
                if (type == "areas")
                    ReadDesktopAreas(root.GetProperty("data"));
                else if (type == "assign-deadline")
                {
                    var task = root.GetProperty("task").GetString() ?? "";
                    var due = root.GetProperty("due").GetString();
                    var dueTime = root.GetProperty("dueTime").GetString();
                    if (task.Length is 0 or > 200 || !DateOnly.TryParseExact(due, "yyyy-MM-dd", out _) ||
                        !TimeOnly.TryParseExact(dueTime, "HH':'mm", out _) || editorView?.CoreWebView2 is null)
                        throw new InvalidOperationException("The deadline could not be assigned.");
                    Post(editorView, new { type = "desktop-deadline", id = requestId, task, due, dueTime });
                }
                else if (type == "desktop-placement" && args.WebMessageAsJson.Length <= 512 &&
                    root.TryGetProperty("data", out var placement) && placement.ValueKind == JsonValueKind.Object)
                {
                    desktopPlacement = placement.Clone();
                    WriteAtomic("desktop-layout.json", placement.GetRawText());
                }
                return;
            }
            switch (type)
            {
                case "deadline-result":
                    Post(wallpaperView, new { type = "reply", id = requestId, error = root.GetProperty("error").GetString() });
                    break;
                case "hide":
                    editor.Hide();
                    break;
                case "desktop":
                    await ShowWallpaperAsync();
                    break;
                case "import-background":
                    var background = wallpaperImages.Import(root.GetProperty("encoded").GetString() ?? "");
                    Post(view, new { type = "reply", id = requestId, data = background });
                    break;
                case "appearance-preview":
                    var appearance = root.GetProperty("appearance");
                    if (appearance.ValueKind == JsonValueKind.Object && args.WebMessageAsJson.Length <= 4096)
                        Post(wallpaperView, new { type = "appearance", data = appearance });
                    break;
                case "planner-theme":
                    DesktopShell.SetPlannerTheme(editor.Handle, root.GetProperty("dark").GetBoolean());
                    break;
                case "choose-workspace":
                    Post(view, new { type = "reply", id = requestId, data = ChooseWorkspace() });
                    break;
                case "export-workspace":
                case "import-workspace":
                    if (args.WebMessageAsJson.Length > 4_000_000)
                        throw new InvalidDataException("This workspace is too large to transfer.");
                    var current = root.GetProperty("data");
                    var transferred = type == "import-workspace"
                        ? ImportWorkspace(root.GetProperty("token").GetString(), current)
                        : ExportWorkspace(current);
                    Post(view, new { type = "reply", id = requestId, data = transferred });
                    break;
                case "save":
                    var data = root.GetProperty("data");
                    if (args.WebMessageAsJson.Length > 4_000_000 || !data.TryGetProperty("tasks", out _) ||
                        !data.TryGetProperty("goals", out _))
                        throw new InvalidDataException("The planner data could not be saved.");
                    WriteAtomic("workspace.json", data.GetRawText());
                    state = data.Clone();
                    Post(wallpaperView, new { type = "state", data = state });
                    Post(view, new { type = "reply", id = requestId, data = true });
                    break;
                case "models":
                    Post(view, new { type = "reply", id = requestId, data = await ai.ModelsAsync() });
                    break;
                case "analyze":
                    var model = root.GetProperty("model").GetString() ?? "";
                    if (model.Length is 0 or > 200)
                        throw new InvalidOperationException("Choose an Ollama model in Settings first.");
                    var analysis = await ai.AnalyzeAsync(model, root.GetProperty("context"));
                    Post(view, new { type = "reply", id = requestId, data = analysis });
                    break;
            }
        }
        catch (Exception error) when (!exiting)
        {
            var detail = error is HttpRequestException
                ? "Could not reach Ollama at 127.0.0.1:11434. Start the local Ollama app and try again."
                : error is TaskCanceledException ? "Ollama did not respond in time." : error.Message;
            Post(view, new { type = "reply", id = requestId, error = detail });
        }
    }

    private void SetDesktopStatus(string status)
    {
        if (desktopStatus == status)
            return;
        desktopStatus = status;
        SendDesktopStatus(editorView);
        SendDesktopStatus(wallpaperView);
    }

    private void SendDesktopStatus(WebView2? view) =>
        Post(view, new { type = "desktop", status = desktopStatus, click = shell.HasDesktopClick });

    private void ReadDesktopAreas(JsonElement areas)
    {
        if (!shell.HasDesktopClick || areas.ValueKind != JsonValueKind.Array || areas.GetArrayLength() > 128)
            return;
        desktopAreas = areas.EnumerateArray().Select(area =>
        {
            var x = Math.Clamp(area.GetProperty("x").GetDouble(), 0, 1);
            var y = Math.Clamp(area.GetProperty("y").GetDouble(), 0, 1);
            var w = Math.Clamp(area.GetProperty("w").GetDouble(), 0, 1 - x);
            var h = Math.Clamp(area.GetProperty("h").GetDouble(), 0, 1 - y);
            var dayOffset = area.TryGetProperty("dayOffset", out var offset) ? Math.Clamp(offset.GetInt32(), -2, 2) : 0;
            return new DesktopArea(area.GetProperty("task").GetString() ?? "", area.GetProperty("view").GetString() ?? "",
                dayOffset,
                area.GetProperty("drag").GetString() ?? "", area.GetProperty("click").GetBoolean(), new Rectangle(
                previousBounds.Left + (int)(x * previousBounds.Width), previousBounds.Top + (int)(y * previousBounds.Height),
                (int)(w * previousBounds.Width), (int)(h * previousBounds.Height)));
        }).OrderByDescending(area => area.Click).ThenBy(area => (long)area.Bounds.Width * area.Bounds.Height).ToList();
    }

    private void HandleDesktopMouse(DesktopMousePhase phase, Point location)
    {
        if (exiting) return;
        if (phase is DesktopMousePhase.Press or DesktopMousePhase.ModifiedPress)
        {
            var area = desktopAreas.Find(item => item.Bounds.Contains(location));
            if (phase == DesktopMousePhase.ModifiedPress && area.Drag is "deadline" or "scroll" or "timeline")
                area = area with { Drag = "scale-timeline", Click = false };
            desktopPress = !area.Bounds.IsEmpty && DesktopShell.IsDesktopClick(location) ? (area, location) : null;
            desktopDragging = false;
            return;
        }
        if (desktopPress is not { } press)
            return;
        if (phase == DesktopMousePhase.Drag)
        {
            if (press.Area.Drag.Length != 0)
                SendDesktopDrag(press.Area.Drag, desktopDragging ? "move" : "start", press.Start, location);
            desktopDragging = true;
            return;
        }
        desktopPress = null;
        if (desktopDragging && press.Area.Drag.Length != 0)
            SendDesktopDrag(press.Area.Drag, "end", press.Start, location);
        else if (!desktopDragging && press.Area.Click && press.Area.Bounds.Contains(location) && DesktopShell.IsDesktopClick(location))
            OpenDesktopArea(press.Area);
    }

    private void SendDesktopDrag(string target, string phase, Point start, Point position) =>
        Post(wallpaperView, new { type = "desktop-drag", target, phase,
            dx = (double)(position.X - start.X) / previousBounds.Width,
            dy = (double)(position.Y - start.Y) / previousBounds.Height,
            x = (double)(position.X - previousBounds.Left) / previousBounds.Width,
            y = (double)(position.Y - previousBounds.Top) / previousBounds.Height,
            overDesktop = phase == "end" && target == "deadline" && DesktopShell.IsDesktopClick(position) });

    private async void OpenDesktopArea(DesktopArea area)
    {
        if (area.View == "timeline-day")
        {
            Post(wallpaperView, new { type = "timeline-day", offset = area.DayOffset });
            return;
        }
        // Let Explorer finish handling the release before opening a window over the desktop.
        await Task.Delay(45);
        if (exiting)
            return;
        OpenEditor();
        DesktopShell.RaisePlanner(editor.Handle);
        if (area.View == "week")
            Post(editorView, new { type = "openWeek", dayOffset = area.DayOffset });
        else if (!string.IsNullOrEmpty(area.Task))
            Post(editorView, new { type = "openTask", id = area.Task });
    }

    private static void Post(WebView2? view, object message)
    {
        if (view is { IsDisposed: false, CoreWebView2: { } core })
            core.PostWebMessageAsJson(JsonSerializer.Serialize(message));
    }

    private void LoadState()
    {
        var file = Path.Combine(folder, "workspace.json");
        if (File.Exists(file))
        {
            using var document = JsonDocument.Parse(File.ReadAllText(file));
            state = document.RootElement.Clone();
        }
        var layoutFile = Path.Combine(folder, "desktop-layout.json");
        if (File.Exists(layoutFile))
        {
            try
            {
                using var document = JsonDocument.Parse(File.ReadAllText(layoutFile));
                desktopPlacement = document.RootElement.Clone();
            }
            catch (JsonException) { }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        var notificationFile = Path.Combine(folder, "reminders.json");
        if (File.Exists(notificationFile))
        {
            try { reminded.UnionWith(JsonSerializer.Deserialize<string[]>(File.ReadAllText(notificationFile)) ?? []); }
            catch (JsonException) { }
        }
    }

    private bool ExportWorkspace(JsonElement current)
    {
        using var save = new SaveFileDialog
        {
            Title = "Export workspace",
            Filter = WorkspaceTransfer.FileFilter,
            DefaultExt = WorkspaceTransfer.Extension,
            FileName = $"KalpaAyana-{DateTime.Today:yyyy-MM-dd}.{WorkspaceTransfer.Extension}"
        };
        if (save.ShowDialog(editor) != DialogResult.OK)
            return false;
        workspaceTransfer.Export(save.FileName, current);
        return true;
    }

    private string? ChooseWorkspace()
    {
        pendingWorkspace = null;
        using var open = new OpenFileDialog { Title = "Import workspace", Filter = WorkspaceTransfer.FileFilter };
        if (open.ShowDialog(editor) != DialogResult.OK)
            return null;
        var token = Guid.NewGuid().ToString("N");
        pendingWorkspace = (token, workspaceTransfer.Read(open.FileName));
        return token;
    }

    private bool ImportWorkspace(string? token, JsonElement current)
    {
        if (pendingWorkspace is not { } selected || selected.Token != token)
            throw new InvalidOperationException("Choose the workspace file again before importing.");
        var snapshot = selected.Snapshot;
        workspaceTransfer.RestoreBackground(snapshot);
        workspaceTransfer.Export(Path.Combine(folder, WorkspaceTransfer.BackupName), current);
        WriteAtomic("workspace.json", snapshot.Workspace.GetRawText());
        pendingWorkspace = null;
        state = snapshot.Workspace;
        Post(editorView, new { type = "state", data = state });
        Post(wallpaperView, new { type = "state", data = state });
        return true;
    }

    private void WriteAtomic(string name, string json)
    {
        var file = Path.Combine(folder, name);
        var temporary = file + ".tmp";
        File.WriteAllText(temporary, json);
        File.Move(temporary, file, true);
    }

    private void NotifyDeadlines()
    {
        if (state is not { } current || !current.TryGetProperty("settings", out var settings) ||
            !settings.TryGetProperty("notifications", out var notifications) || notifications.ValueKind != JsonValueKind.True)
            return;
        var now = DateTime.Now;
        var today = DateOnly.FromDateTime(now);
        var pending = new List<string>();
        foreach (var task in current.GetProperty("tasks").EnumerateArray())
        {
            if (task.GetProperty("status").GetString() == "done" ||
                (task.TryGetProperty("sample", out var sample) && sample.ValueKind == JsonValueKind.True) ||
                !DateOnly.TryParseExact(task.GetProperty("due").GetString(), "yyyy-MM-dd", out var due))
                continue;
            var days = due.DayNumber - today.DayNumber;
            if (days > 1)
                continue;
            var time = default(TimeOnly);
            var timed = task.TryGetProperty("dueTime", out var field) && TimeOnly.TryParseExact(field.GetString(), "HH':'mm", out time);
            var overdue = days < 0 || (days == 0 && timed && TimeOnly.FromDateTime(now) >= time);
            var period = overdue ? -1 : Math.Sign(days);
            var key = $"{task.GetProperty("id").GetString()}|{due:yyyy-MM-dd}|{period}{(timed ? $"|{time:HHmm}" : "")}";
            if (reminded.Add(key))
                pending.Add($"{task.GetProperty("title").GetString()} · {(overdue ? "overdue" : days == 0 ? "due today" : "due tomorrow")}{(timed ? $" · {time:t}" : "")}");
        }
        if (pending.Count == 0)
            return;
        var description = string.Join("\n", pending.Take(3));
        tray.ShowBalloonTip(6000, pending.Count == 1 ? "KalpaAyana deadline" : $"{pending.Count} KalpaAyana deadlines",
            description.Length > 250 ? description[..247] + "…" : description, ToolTipIcon.Info);
        try { WriteAtomic("reminders.json", JsonSerializer.Serialize(reminded)); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    protected override void ExitThreadCore()
    {
        exiting = true;
        timer.Dispose();
        tray.Visible = false;
        tray.ContextMenuStrip?.Dispose();
        tray.Dispose();
        shell.Dispose();
        wallpaper?.Dispose();
        editor.Dispose();
        icon.Dispose();
        ai.Dispose();
        base.ExitThreadCore();
    }

    private sealed class WallpaperForm : Form
    {
        public WallpaperForm()
        {
            Text = "KalpaAyana live wallpaper";
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(151, 175, 167);
        }

        protected override bool ShowWithoutActivation => true;
    }
}
