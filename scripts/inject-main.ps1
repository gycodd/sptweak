$ErrorActionPreference = "SilentlyContinue"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dll = Join-Path (Split-Path -Parent $root) "bin\sptweak.dll"
if (-not (Test-Path $dll)) { exit 1 }

$procs = Get-Process Spotify -ErrorAction SilentlyContinue
if (-not $procs) {
    $exe = "$env:APPDATA\Spotify\Spotify.exe"
    if (Test-Path $exe) { Start-Process $exe } else { Start-Process "spotify:" }
    Start-Sleep -Seconds 3
}

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class SptweakInjector {
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr VirtualAllocEx(IntPtr hProcess, IntPtr lpAddress, uint dwSize, uint flAllocationType, uint flProtect);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool WriteProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, byte[] lpBuffer, uint nSize, out UIntPtr lpNumberOfBytesWritten);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern IntPtr CreateRemoteThread(IntPtr hProcess, IntPtr lpThreadAttributes, uint dwStackSize, IntPtr lpStartAddress, IntPtr lpParameter, uint dwCreationFlags, IntPtr lpThreadId);
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    public static extern IntPtr GetModuleHandle(string lpModuleName);
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Ansi)]
    public static extern IntPtr GetProcAddress(IntPtr hModule, string procName);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool CloseHandle(IntPtr hObject);

    public static bool Inject(int pid, string dllPath) {
        IntPtr hProc = OpenProcess(0x001F0FFF, false, pid);
        if (hProc == IntPtr.Zero) return false;
        byte[] bytes = System.Text.Encoding.Unicode.GetBytes(dllPath + "\0");
        IntPtr alloc = VirtualAllocEx(hProc, IntPtr.Zero, (uint)bytes.Length, 0x3000, 0x04);
        if (alloc == IntPtr.Zero) { CloseHandle(hProc); return false; }
        UIntPtr written;
        WriteProcessMemory(hProc, alloc, bytes, (uint)bytes.Length, out written);
        IntPtr loadLib = GetProcAddress(GetModuleHandle("kernel32.dll"), "LoadLibraryW");
        IntPtr hThread = CreateRemoteThread(hProc, IntPtr.Zero, 0, loadLib, alloc, 0, IntPtr.Zero);
        if (hThread == IntPtr.Zero) { CloseHandle(hProc); return false; }
        WaitForSingleObject(hThread, 5000);
        CloseHandle(hThread);
        CloseHandle(hProc);
        return true;
    }
}
"@

$injected = @{}

# Ждём до 20 секунд, инжектим в основной и рендерер
for ($i = 0; $i -lt 40; $i++) {
    $cands = Get-CimInstance Win32_Process -Filter "Name='Spotify.exe'" | Where-Object {
        $_.CommandLine -notmatch "--type=crashpad" -and
        ($_.CommandLine -notmatch "--type=" -or $_.CommandLine -match "--type=renderer")
    }

    $newInjected = $false
    foreach ($p in $cands) {
        if ($injected.ContainsKey($p.ProcessId)) { continue }
        $ok = [SptweakInjector]::Inject($p.ProcessId, $dll)
        $injected[$p.ProcessId] = $ok
        $newInjected = $true
    }

    # Если нашли и основной, и рендерер — выходим
    $hasMain = $injected.Count -gt 0
    if ($hasMain -and $i -ge 10) { break }  # подождали минимум 5 секунд

    Start-Sleep -Milliseconds 500
}