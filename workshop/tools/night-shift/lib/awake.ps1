# Started by night shift on Windows, and ends when Workshop does.
#
# It keeps the PC awake, and puts each run in a Windows "job object": a group whose programs all end
# together, including any that lost touch with the one that started them. If Workshop is closed, this
# script's input ends, the group closes and everything in it stops.
#
# It reads one command per line: "hold <process id>" or "end".
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class NightShift
{
    [StructLayout(LayoutKind.Sequential)]
    struct Basic
    {
        public long PerProcessUserTime;
        public long PerJobUserTime;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSet;
        public UIntPtr MaximumWorkingSet;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct Extended
    {
        public Basic Basic;
        public ulong ReadOperations;
        public ulong WriteOperations;
        public ulong OtherOperations;
        public ulong ReadBytes;
        public ulong WriteBytes;
        public ulong OtherBytes;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemory;
        public UIntPtr PeakJobMemory;
    }

    [DllImport("kernel32.dll")]
    static extern uint SetThreadExecutionState(uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateJobObjectW(IntPtr security, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int kind, ref Extended info, uint size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, uint id);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr handle);

    static IntPtr group = IntPtr.Zero;

    // Continuous, and the system is needed. The screen may still turn off.
    public static bool Awake()
    {
        return SetThreadExecutionState(0x80000001) != 0;
    }

    public static int Hold(uint id)
    {
        End();
        group = CreateJobObjectW(IntPtr.Zero, null);
        if (group == IntPtr.Zero) return Marshal.GetLastWin32Error();
        Extended info = new Extended();
        info.Basic.LimitFlags = 0x2000; // Everything in the group ends when it's closed.
        if (!SetInformationJobObject(group, 9, ref info, (uint)Marshal.SizeOf(typeof(Extended)))) return Marshal.GetLastWin32Error();
        IntPtr process = OpenProcess(0x0101, false, id); // May set its quota and end it.
        if (process == IntPtr.Zero) return Marshal.GetLastWin32Error();
        bool ok = AssignProcessToJobObject(group, process);
        int error = ok ? 0 : Marshal.GetLastWin32Error();
        CloseHandle(process);
        return error;
    }

    public static void End()
    {
        if (group == IntPtr.Zero) return;
        TerminateJobObject(group, 1);
        CloseHandle(group);
        group = IntPtr.Zero;
    }
}
'@

if ([NightShift]::Awake()) { [Console]::Out.WriteLine('awake') } else { [Console]::Out.WriteLine('no awake') }
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $parts = $line.Trim().Split(' ')
    if ($parts[0] -eq 'hold') {
        $code = [NightShift]::Hold([uint32]$parts[1])
        if ($code -eq 0) { [Console]::Out.WriteLine("held $($parts[1])") } else { [Console]::Out.WriteLine("no hold $code") }
    }
    elseif ($parts[0] -eq 'end') {
        [NightShift]::End()
        [Console]::Out.WriteLine('ended')
    }
}
[NightShift]::End()
