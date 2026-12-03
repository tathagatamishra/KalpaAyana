using System.Runtime.InteropServices;

namespace KalpaAyana;

internal enum DesktopMousePhase { Press, Drag, Release, ModifiedPress }

// Explorer receives input above the wallpaper. Observe middle-button gestures without consuming Explorer's messages.
internal sealed class DesktopMouse : IDisposable
{
    private const int MouseMove = 0x0200;
    private const int MiddleButtonDown = 0x0207;
    private const int MiddleButtonUp = 0x0208;
    private const int LowLevelMouseHook = 14;
    private const uint Quit = 0x0012;
    private readonly IntPtr recipient;
    private readonly uint firstMessage;
    private readonly MouseCallback callback;
    private readonly Thread thread;
    private readonly ManualResetEventSlim ready = new();
    private uint threadId;
    private Point? pressedAt;
    private bool dragging;
    private long lastDrag;
    private int dragWidth;
    private int dragHeight;

    public bool Available { get; private set; }

    public DesktopMouse(IntPtr recipient, uint firstMessage)
    {
        this.recipient = recipient;
        this.firstMessage = firstMessage;
        callback = Observe;
        thread = new Thread(Listen) { IsBackground = true, Name = "KalpaAyana desktop mouse" };
        thread.Start();
        ready.Wait();
    }

    private void Listen()
    {
        var hook = IntPtr.Zero;
        try
        {
            threadId = GetCurrentThreadId();
            PeekMessage(out _, IntPtr.Zero, 0, 0, 0);
            dragWidth = Math.Max(4, GetSystemMetrics(68));
            dragHeight = Math.Max(4, GetSystemMetrics(69));
            hook = SetWindowsHookEx(LowLevelMouseHook, callback, GetModuleHandle(null), 0);
            Available = hook != IntPtr.Zero;
        }
        finally { ready.Set(); }

        if (hook == IntPtr.Zero)
            return;
        try
        {
            // GetMessage dispatches the sent hook notifications while waiting for posted messages.
            while (GetMessage(out _, IntPtr.Zero, 0, 0) > 0) { }
        }
        finally { UnhookWindowsHookEx(hook); }
    }

    private IntPtr Observe(int code, IntPtr message, IntPtr data)
    {
        if (code == 0)
            switch (message.ToInt32())
            {
                case MiddleButtonDown:
                    var start = Marshal.PtrToStructure<Point>(data);
                    pressedAt = start;
                    dragging = false;
                    Send(GetAsyncKeyState(0x11) < 0 ? DesktopMousePhase.ModifiedPress : DesktopMousePhase.Press, start);
                    break;
                case MouseMove when pressedAt is { } origin:
                    var current = Marshal.PtrToStructure<Point>(data);
                    var tick = Environment.TickCount64;
                    if (dragging ? tick - lastDrag >= 8 : IsDrag(origin, current))
                    {
                        dragging = true;
                        lastDrag = tick;
                        Send(DesktopMousePhase.Drag, current);
                    }
                    break;
                case MiddleButtonUp when pressedAt is { } down:
                    var end = Marshal.PtrToStructure<Point>(data);
                    pressedAt = null;
                    if (!dragging && IsDrag(down, end))
                        Send(DesktopMousePhase.Drag, end);
                    Send(DesktopMousePhase.Release, end);
                    break;
            }
        return CallNextHookEx(IntPtr.Zero, code, message, data);
    }

    private bool IsDrag(Point start, Point end) =>
        Math.Abs(end.X - start.X) > dragWidth || Math.Abs(end.Y - start.Y) > dragHeight;

    private void Send(DesktopMousePhase phase, Point point) =>
        PostMessage(recipient, firstMessage + (uint)phase, (IntPtr)point.X, (IntPtr)point.Y);

    public void Dispose()
    {
        if (Available)
            PostThreadMessage(threadId, Quit, IntPtr.Zero, IntPtr.Zero);
        thread.Join();
        ready.Dispose();
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeMessage
    {
        public IntPtr Window;
        public uint Id;
        public IntPtr WParam, LParam;
        public uint Time;
        public Point Position;
        public uint Private;
    }

    private delegate IntPtr MouseCallback(int code, IntPtr message, IntPtr data);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetModuleHandle(string? name);
    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SetWindowsHookEx(int type, MouseCallback callback, IntPtr module, uint thread);
    [DllImport("user32.dll")]
    private static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool PeekMessage(out NativeMessage message, IntPtr window, uint first, uint last, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetMessage(out NativeMessage message, IntPtr window, uint first, uint last);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool PostThreadMessage(uint thread, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int key);
}
