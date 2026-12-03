using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

namespace KalpaAyana;

internal sealed class DesktopShell : NativeWindow, IDisposable
{
    private const int WindowStyle = -16;
    private const int ExtendedStyle = -20;
    private const long Child = 0x40000000;
    private const long Popup = 0x80000000;
    private const long NoRedirection = 0x00200000;
    private const long Layered = 0x00080000;
    private const uint KeepSize = 0x0001;
    private const uint KeepPosition = 0x0002;
    private const uint IgnoreActivation = 0x0010;
    private const uint FrameChanged = 0x0020;
    private const uint Show = 0x0040;
    private const int WmDesktopMouse = 0x8001;
    private readonly uint openMessage;
    private readonly Action open;
    private readonly Action showWallpaper;
    private readonly Action<DesktopMousePhase, Point> desktopMouse;
    private readonly DesktopMouse? mouse;

    public bool HasDesktopClick => mouse?.Available == true;

    public DesktopShell(string instanceKey, Action open, Action showWallpaper, Action<DesktopMousePhase, Point> desktopMouse, bool enableDesktopClick)
    {
        this.open = open;
        this.showWallpaper = showWallpaper;
        this.desktopMouse = desktopMouse;
        openMessage = RegisterWindowMessage($"KalpaAyana.Open.{instanceKey}");
        CreateHandle(new CreateParams { Caption = $"KalpaAyana desktop controls {instanceKey}" });
        if (enableDesktopClick)
            mouse = new DesktopMouse(Handle, WmDesktopMouse);
    }

    protected override void WndProc(ref Message message)
    {
        if (message.Msg == openMessage)
        {
            if (message.WParam != IntPtr.Zero)
                showWallpaper();
            else
                open();
        }
        else if (message.Msg is >= WmDesktopMouse and <= WmDesktopMouse + (int)DesktopMousePhase.ModifiedPress)
            desktopMouse((DesktopMousePhase)(message.Msg - WmDesktopMouse),
                new Point(message.WParam.ToInt32(), message.LParam.ToInt32()));
        base.WndProc(ref message);
    }

    public static void BroadcastOpen(string instanceKey, bool showWallpaper)
    {
        var recipient = FindWindow(null, $"KalpaAyana desktop controls {instanceKey}");
        if (recipient != IntPtr.Zero)
            PostMessage(recipient, RegisterWindowMessage($"KalpaAyana.Open.{instanceKey}"), showWallpaper ? (IntPtr)1 : IntPtr.Zero, IntPtr.Zero);
    }

    public static bool Attach(Form form, Rectangle monitor)
    {
        var progman = FindWindow("Progman", null);
        if (progman == IntPtr.Zero)
            return false;

        // Ask Explorer to separate its wallpaper and icon layers even when Progman already has the raised style.
        SendMessageTimeout(progman, 0x052C, (IntPtr)0xD, (IntPtr)1, 2, 1000, out _);
        var defView = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
        var raised = defView != IntPtr.Zero && HasStyle(progman, NoRedirection);
        var worker = raised ? FindWindowEx(progman, IntPtr.Zero, "WorkerW", null) : FindWallpaperWorker();
        if (worker == IntPtr.Zero)
        {
            SendMessageTimeout(progman, 0x052C, IntPtr.Zero, IntPtr.Zero, 2, 1000, out _);
            defView = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
            raised = defView != IntPtr.Zero && HasStyle(progman, NoRedirection);
            worker = raised ? FindWindowEx(progman, IntPtr.Zero, "WorkerW", null) : FindWallpaperWorker();
        }
        if (worker == IntPtr.Zero)
            return false;

        var parent = raised ? progman : worker;
        var handle = form.Handle;
        SetWindowLongPtr(handle, WindowStyle, (IntPtr)((GetWindowLongPtr(handle, WindowStyle).ToInt64() & ~Popup) | Child));
        if (raised)
        {
            SetWindowLongPtr(handle, ExtendedStyle, (IntPtr)(GetWindowLongPtr(handle, ExtendedStyle).ToInt64() | Layered));
            if (!SetLayeredWindowAttributes(handle, 0, 255, 2))
                return false;
        }

        if (GetParent(handle) != parent)
        {
            SetParent(handle, parent);
            if (GetParent(handle) != parent)
                return false;
        }

        var corner = new Point(monitor.Left, monitor.Top);
        if (!ScreenToClient(parent, ref corner))
            return false;

        // On the raised desktop, insert directly behind the icon view and above the wallpaper WorkerW.
        var after = raised ? defView : IntPtr.Zero;
        return SetWindowPos(handle, after, corner.X, corner.Y, monitor.Width, monitor.Height,
            IgnoreActivation | FrameChanged | Show);
    }

    private static bool HasStyle(IntPtr window, long style) =>
        (GetWindowLongPtr(window, ExtendedStyle).ToInt64() & style) == style;

    private static IntPtr FindWallpaperWorker()
    {
        var worker = IntPtr.Zero;
        EnumWindows((window, _) =>
        {
            if (FindWindowEx(window, IntPtr.Zero, "SHELLDLL_DefView", null) == IntPtr.Zero)
                return true;
            worker = FindWindowEx(IntPtr.Zero, window, "WorkerW", null);
            return worker == IntPtr.Zero;
        }, IntPtr.Zero);
        return worker;
    }

    public static bool MaintainAttachment(Form form)
    {
        if (!form.IsHandleCreated || !IsWindow(form.Handle))
            return false;
        var parent = GetParent(form.Handle);
        if (parent == IntPtr.Zero)
            return false;
        if (!HasStyle(parent, NoRedirection))
            return true;

        var icons = FindWindowEx(parent, IntPtr.Zero, "SHELLDLL_DefView", null);
        var worker = FindWindowEx(parent, IntPtr.Zero, "WorkerW", null);
        if (icons == IntPtr.Zero || worker == IntPtr.Zero)
            return false;
        return GetWindow(icons, 2) == form.Handle || SetWindowPos(form.Handle, icons, 0, 0, 0, 0,
            KeepSize | KeepPosition | IgnoreActivation | Show);
    }

    public static bool IsDesktopClick(Point location)
    {
        var window = WindowFromPoint(location);
        var target = GetAncestor(window, 2);
        var name = new StringBuilder(80);
        GetClassName(target, name, name.Capacity);
        var desktopClass = name.ToString();
        if (desktopClass != "Progman" &&
            (desktopClass != "WorkerW" || FindWindowEx(target, IntPtr.Zero, "SHELLDLL_DefView", null) == IntPtr.Zero))
            return false;

        // Respect Explorer icons underneath the wallpaper widgets.
        if (AccessibleObjectFromPoint(location, out var accessible, out var child) == 0 && accessible is not null)
        {
            try
            {
                if (accessible.get_accRole(child) is int role)
                    return role is 9 or 10 or 16 or 33;
            }
            catch (COMException) { }
        }
        return window == target;
    }

    public static void RaisePlanner(IntPtr handle)
    {
        SetWindowPos(handle, IntPtr.Zero, 0, 0, 0, 0, KeepSize | KeepPosition | Show);
        SetForegroundWindow(handle);
    }

    public static void StylePlannerWindow(IntPtr handle)
    {
        var round = 2;
        DwmSetWindowAttribute(handle, 33, ref round, sizeof(int));
    }

    public static void SetPlannerTheme(IntPtr handle, bool dark)
    {
        var enabled = dark ? 1 : 0;
        var caption = dark ? ColorTranslator.ToWin32(Color.FromArgb(29, 35, 34)) : -1;
        var text = dark ? ColorTranslator.ToWin32(Color.FromArgb(234, 240, 237)) : -1;
        DwmSetWindowAttribute(handle, 20, ref enabled, sizeof(int));
        DwmSetWindowAttribute(handle, 35, ref caption, sizeof(int));
        DwmSetWindowAttribute(handle, 36, ref text, sizeof(int));
    }

    public static void RevealDesktop()
    {
        var shellType = Type.GetTypeFromProgID("Shell.Application", throwOnError: true)!;
        var shell = Activator.CreateInstance(shellType)!;
        try
        {
            shellType.InvokeMember("MinimizeAll", BindingFlags.InvokeMethod, null, shell, null);
        }
        finally
        {
            Marshal.FinalReleaseComObject(shell);
        }
    }

    public void Dispose()
    {
        mouse?.Dispose();
        DestroyHandle();
    }

    private delegate bool EnumWindowCallback(IntPtr window, IntPtr parameter);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string? className, string? title);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string? className, string? title);
    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowCallback callback, IntPtr parameter);
    [DllImport("user32.dll")]
    private static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr window, uint command);
    [DllImport("user32.dll")]
    private static extern IntPtr SetParent(IntPtr window, IntPtr parent);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    private static extern IntPtr GetWindowLongPtr(IntPtr window, int index);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    private static extern IntPtr SetWindowLongPtr(IntPtr window, int index, IntPtr value);
    [DllImport("user32.dll")]
    private static extern bool ScreenToClient(IntPtr window, ref Point point);
    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")]
    private static extern bool SetLayeredWindowAttributes(IntPtr window, uint key, byte alpha, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern uint RegisterWindowMessage(string message);
    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")]
    private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")]
    private static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int maxCount);
    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
    [DllImport("oleacc.dll")]
    private static extern int AccessibleObjectFromPoint(Point point,
        [MarshalAs(UnmanagedType.Interface)] out Accessibility.IAccessible accessible,
        [MarshalAs(UnmanagedType.Struct)] out object child);
}
