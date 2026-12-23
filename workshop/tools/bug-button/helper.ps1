# The part of the bug button that lives in Windows: one shortcut, and a picture of one screen.
#
# Workshop starts this and talks to it in single lines. It ends when Workshop ends, because it stops
# as soon as its input closes or Workshop's process is gone. Only the one shortcut it was given is
# ever heard. It can't see any other key, and it writes nothing about keys anywhere.
#
#   In:   snap | shortcut <mods> <key> | off | quit
#   Out:  one JSON object on each line, plain ASCII
#
# To check it on a PC:  powershell -ExecutionPolicy Bypass -File helper.ps1 -SelfTest
#
# Windows PowerShell 5.1 comes with Windows, so nothing has to be installed. It only knows C# 5.
param(
  [int]$Mods = 3,
  [int]$Key = 66,
  [string]$Folder = '',
  [int]$ParentPid = 0,
  [switch]$SelfTest
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$code = @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class WorkshopBugButton
{
    [StructLayout(LayoutKind.Sequential)]
    struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    struct MONITORINFO { public int Size; public RECT Monitor; public RECT Work; public uint Flags; }
    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr Window; public uint Message; public UIntPtr W; public IntPtr L; public uint Time; public POINT At; public uint Private; }
    delegate bool EachMonitor(IntPtr monitor, IntPtr dc, IntPtr rect, IntPtr data);

    [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterHotKey(IntPtr window, int id, uint mods, uint key);
    [DllImport("user32.dll", SetLastError = true)] static extern bool UnregisterHotKey(IntPtr window, int id);
    [DllImport("user32.dll", EntryPoint = "GetMessageW")] static extern int GetMessage(out MSG m, IntPtr window, uint from, uint to);
    [DllImport("user32.dll", EntryPoint = "PeekMessageW")] static extern bool PeekMessage(out MSG m, IntPtr window, uint from, uint to, uint remove);
    [DllImport("user32.dll", EntryPoint = "PostThreadMessageW")] static extern bool PostThreadMessage(uint thread, uint message, UIntPtr w, IntPtr l);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll", SetLastError = true)] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(POINT p, uint otherwise);
    [DllImport("user32.dll", EntryPoint = "GetMonitorInfoW")] static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, EachMonitor each, IntPtr data);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

    const uint WM_QUIT = 0x0012, WM_HOTKEY = 0x0312, WM_WORK = 0x8001;
    const uint NO_REPEAT = 0x4000;
    const int TAKEN = 1409;

    static readonly object speaking = new object();
    static readonly Queue<string> work = new Queue<string>();
    static Stream mouth;
    static uint loop;
    static string folder;
    static int current; // The id the shortcut is registered under now. 0 when there is none.

    static string Quote(string s)
    {
        StringBuilder b = new StringBuilder("\"");
        foreach (char c in s ?? "")
        {
            if (c == '"' || c == '\\') b.Append('\\').Append(c);
            else if (c < 32 || c > 126) b.Append("\\u").Append(((int)c).ToString("x4"));
            else b.Append(c);
        }
        return b.Append('"').ToString();
    }
    static string Bool(bool b) { return b ? "true" : "false"; }

    static void Say(string json)
    {
        lock (speaking)
        {
            try
            {
                byte[] line = Encoding.ASCII.GetBytes(json + "\n");
                mouth.Write(line, 0, line.Length);
                mouth.Flush();
            }
            catch (IOException) { Leave(); } // Nobody is listening any more.
        }
    }

    // Without this, Windows gives scaled-down sizes on a screen set to 125% or 150%, and the picture is cut off.
    static void UseRealPixels()
    {
        IntPtr perScreen = new IntPtr(-4);
        try { SetProcessDpiAwarenessContext(perScreen); } catch (EntryPointNotFoundException) { }
        try { if (SetThreadDpiAwarenessContext(perScreen) != IntPtr.Zero) return; } catch (EntryPointNotFoundException) { }
        try { SetProcessDPIAware(); } catch (EntryPointNotFoundException) { }
    }

    static int ScaleOf(IntPtr monitor)
    {
        try
        {
            uint x, y;
            if (GetDpiForMonitor(monitor, 0, out x, out y) == 0) return (int)Math.Round(x * 100 / 96.0);
        }
        catch (DllNotFoundException) { }
        catch (EntryPointNotFoundException) { }
        return 100;
    }

    static MONITORINFO InfoOf(IntPtr monitor)
    {
        MONITORINFO info = new MONITORINFO();
        info.Size = Marshal.SizeOf(typeof(MONITORINFO));
        if (!GetMonitorInfo(monitor, ref info)) throw new InvalidOperationException("Windows did not describe the screen.");
        return info;
    }

    // A picture of the screen the mouse is on. Screens to the left or above have positions below zero.
    static string Snap(string why)
    {
        POINT p;
        if (!GetCursorPos(out p)) throw new Win32Exception(Marshal.GetLastWin32Error());
        IntPtr monitor = MonitorFromPoint(p, 2);
        RECT r = InfoOf(monitor).Monitor;
        int w = r.Right - r.Left, h = r.Bottom - r.Top;
        string name = "shot-" + DateTime.UtcNow.Ticks.ToString() + ".png";
        string file = Path.Combine(folder, name);
        using (Bitmap picture = new Bitmap(w, h, PixelFormat.Format24bppRgb))
        {
            using (Graphics g = Graphics.FromImage(picture))
                g.CopyFromScreen(r.Left, r.Top, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
            picture.Save(file + ".part", ImageFormat.Png);
        }
        File.Move(file + ".part", file);
        return "{\"event\":\"picture\",\"why\":" + Quote(why) + ",\"file\":" + Quote(name) + ",\"width\":" + w + ",\"height\":" + h
            + ",\"left\":" + r.Left + ",\"top\":" + r.Top + ",\"scale\":" + ScaleOf(monitor) + "}";
    }

    static void TrySnap(string why)
    {
        try { Say(Snap(why)); }
        catch (Exception e) { Say("{\"event\":\"failed\",\"why\":" + Quote(why) + ",\"text\":" + Quote(e.Message) + "}"); }
    }

    // Takes the new shortcut before letting go of the old one, so a taken one changes nothing.
    static void Shortcut(uint mods, uint key)
    {
        int next = current == 1 ? 2 : 1;
        if (RegisterHotKey(IntPtr.Zero, next, mods | NO_REPEAT, key))
        {
            if (current != 0) UnregisterHotKey(IntPtr.Zero, current);
            current = next;
            Say("{\"event\":\"shortcut\",\"ok\":true,\"mods\":" + mods + ",\"key\":" + key + "}");
            return;
        }
        int error = Marshal.GetLastWin32Error();
        Say("{\"event\":\"shortcut\",\"ok\":false,\"mods\":" + mods + ",\"key\":" + key + ",\"taken\":" + Bool(error == TAKEN) + ",\"code\":" + error + "}");
    }
    static void Off()
    {
        if (current != 0) UnregisterHotKey(IntPtr.Zero, current);
        current = 0;
    }

    static void Obey(string line)
    {
        string[] words = line.Trim().Split(' ');
        uint mods, key;
        if (words[0] == "snap") TrySnap("asked");
        else if (words[0] == "off") Off();
        else if (words[0] == "quit") Leave();
        else if (words[0] == "shortcut" && words.Length == 3 && uint.TryParse(words[1], out mods) && uint.TryParse(words[2], out key)) Shortcut(mods, key);
    }

    static void Leave()
    {
        PostThreadMessage(loop, WM_QUIT, UIntPtr.Zero, IntPtr.Zero);
        // In case the loop is stuck in the middle of something.
        Thread last = new Thread(delegate() { Thread.Sleep(3000); Environment.Exit(0); });
        last.IsBackground = true;
        last.Start();
    }
    static void Background(ThreadStart run)
    {
        Thread t = new Thread(run);
        t.IsBackground = true;
        t.Start();
    }

    static void Listen()
    {
        try
        {
            using (StreamReader ear = new StreamReader(Console.OpenStandardInput(), Encoding.ASCII))
            {
                string line;
                while ((line = ear.ReadLine()) != null)
                {
                    lock (work) work.Enqueue(line);
                    PostThreadMessage(loop, WM_WORK, UIntPtr.Zero, IntPtr.Zero);
                }
            }
        }
        catch (IOException) { }
        Leave();
    }

    static void Watch(int parent)
    {
        try { Process.GetProcessById(parent).WaitForExit(); }
        catch (ArgumentException) { }          // Already gone.
        catch (Win32Exception) { return; }     // Not allowed to look. The closed input still tells us.
        catch (InvalidOperationException) { }
        Leave();
    }

    static void Begin()
    {
        UseRealPixels();
        mouth = Console.OpenStandardOutput();
        MSG m;
        PeekMessage(out m, IntPtr.Zero, 0, 0, 0); // Makes this thread's list of messages.
        loop = GetCurrentThreadId();
    }

    public static void Run(int mods, int key, string where, int parent)
    {
        folder = where;
        Begin();
        Say("{\"event\":\"ready\"}");
        if (key > 0) Shortcut((uint)mods, (uint)key);
        Background(Listen);
        if (parent > 0) Background(delegate() { Watch(parent); });
        MSG m;
        while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0)
        {
            if (m.Message == WM_HOTKEY) TrySnap("shortcut");
            else if (m.Message == WM_WORK)
            {
                string line = null;
                lock (work) if (work.Count > 0) line = work.Dequeue();
                if (line != null) Obey(line);
            }
        }
        Off();
    }

    static bool Pressed(int mods, int key, int wait)
    {
        byte[] keys = { 0x12, 0x11, 0x10, 0x5B }; // Alt, Ctrl, Shift, Windows, in the order of their bits.
        for (int i = 0; i < 4; i++) if ((mods & (1 << i)) != 0) keybd_event(keys[i], 0, 0, UIntPtr.Zero);
        keybd_event((byte)key, 0, 0, UIntPtr.Zero);
        keybd_event((byte)key, 0, 2, UIntPtr.Zero);
        for (int i = 3; i >= 0; i--) if ((mods & (1 << i)) != 0) keybd_event(keys[i], 0, 2, UIntPtr.Zero);
        for (int waited = 0; waited < wait; waited += 20)
        {
            MSG m;
            while (PeekMessage(out m, IntPtr.Zero, 0, 0, 1)) if (m.Message == WM_HOTKEY) return true;
            Thread.Sleep(20);
        }
        return false;
    }

    // Takes a picture, takes and lets go of the shortcut, says how it went and ends. Leaves nothing behind.
    public static int SelfTest(int mods, int key)
    {
        Begin();
        Stopwatch time = Stopwatch.StartNew();
        folder = Path.Combine(Path.GetTempPath(), "workshop-bug-button-" + Process.GetCurrentProcess().Id);
        Directory.CreateDirectory(folder);
        string picture = "null", problem = "", file = null;
        bool good = false;
        try
        {
            string said = Snap("test");
            long took = time.ElapsedMilliseconds;
            file = Directory.GetFiles(folder, "*.png")[0];
            HashSet<int> colours = new HashSet<int>();
            using (Bitmap b = new Bitmap(file))
                for (int y = 0; y < b.Height; y += 23)
                    for (int x = 0; x < b.Width; x += 23) colours.Add(b.GetPixel(x, y).ToArgb());
            picture = "{\"said\":" + said + ",\"bytes\":" + new FileInfo(file).Length + ",\"colours\":" + colours.Count + ",\"ms\":" + took + "}";
            good = true;
        }
        catch (Exception e) { problem = e.GetType().Name + ": " + e.Message; }
        finally { try { Directory.Delete(folder, true); } catch (IOException) { } }

        bool took1 = RegisterHotKey(IntPtr.Zero, 1, (uint)mods | NO_REPEAT, (uint)key);
        int code = took1 ? 0 : Marshal.GetLastWin32Error();
        bool heard = took1 && Pressed(mods, key, 1000);
        // The same shortcut a second time has to be turned down, or "already taken" would never show.
        bool again = took1 && RegisterHotKey(IntPtr.Zero, 2, (uint)mods | NO_REPEAT, (uint)key);
        int second = again ? 0 : Marshal.GetLastWin32Error();
        if (again) UnregisterHotKey(IntPtr.Zero, 2);
        bool freed = took1 && UnregisterHotKey(IntPtr.Zero, 1);

        List<string> screens = new List<string>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr monitor, IntPtr dc, IntPtr rect, IntPtr data)
        {
            MONITORINFO i = InfoOf(monitor);
            screens.Add("{\"left\":" + i.Monitor.Left + ",\"top\":" + i.Monitor.Top + ",\"width\":" + (i.Monitor.Right - i.Monitor.Left)
                + ",\"height\":" + (i.Monitor.Bottom - i.Monitor.Top) + ",\"scale\":" + ScaleOf(monitor) + ",\"main\":" + Bool((i.Flags & 1) != 0) + "}");
            return true;
        }, IntPtr.Zero);

        bool ok = good && took1 && freed && !again && second == TAKEN;
        Say("{\"ok\":" + Bool(ok) + ",\"picture\":" + picture + ",\"problem\":" + Quote(problem)
            + ",\"shortcut\":{\"taken\":" + Bool(took1) + ",\"code\":" + code + ",\"heard\":" + Bool(heard) + ",\"secondTurnedDown\":" + Bool(!again && second == TAKEN) + ",\"released\":" + Bool(freed) + "}"
            + ",\"screens\":[" + String.Join(",", screens.ToArray()) + "],\"powershell\":" + Quote(Environment.Version.ToString()) + ",\"ms\":" + time.ElapsedMilliseconds + "}");
        return ok ? 0 : 1;
    }
}
'@

try {
  Add-Type -TypeDefinition $code -ReferencedAssemblies 'System.Drawing' -IgnoreWarnings
} catch {
  # Some PCs, mostly at work or school, only let approved programs do this.
  Write-Output '{"event":"blocked"}'
  exit 3
}

if ($SelfTest) {
  # Not the everyday shortcut, so a running Workshop doesn't get in the way.
  if (-not $PSBoundParameters.ContainsKey('Key')) { $Mods = 7; $Key = 122 }
  exit [WorkshopBugButton]::SelfTest($Mods, $Key)
}
[WorkshopBugButton]::Run($Mods, $Key, $Folder, $ParentPid)
