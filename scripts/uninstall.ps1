$ErrorActionPreference = "Stop"

Write-Host "[*] Stopping Spotify..."
Get-Process Spotify -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

try { Unregister-ScheduledTask -TaskName "sptweak-companion" -Confirm:$false -ErrorAction Stop } catch {}
Get-CimInstance Win32_Process |
  Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*start.mjs*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

$spotifyDir = "$env:APPDATA\Spotify"
Remove-Item (Join-Path $spotifyDir "version.dll") -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $spotifyDir "sptweak.dll") -Force -ErrorAction SilentlyContinue

$xpuiPath = Join-Path $spotifyDir "Apps\xpui.spa"
if (-not (Test-Path $xpuiPath)) {
    foreach ($dir in @("$env:APPDATA\Spotify\Apps", "$env:LOCALAPPDATA\Spotify\Apps")) {
        $p = Join-Path $dir "xpui.spa"
        if (Test-Path $p) { $xpuiPath = $p; break }
    }
}
if ($xpuiPath -and (Test-Path "$xpuiPath.orig")) {
    # Do not overwrite a newer clean file with an old backup
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $z = [System.IO.Compression.ZipFile]::OpenRead($xpuiPath)
    $patched = $null -ne $z.GetEntry("sptweak.js")
    $z.Dispose()
    if ($patched) { Copy-Item "$xpuiPath.orig" $xpuiPath -Force }
    Remove-Item "$xpuiPath.orig" -Force
    Write-Host "[+] xpui.spa restored"
}

# ---------- Restore standard Spotify shortcuts ----------
$shortcutCandidates = @(
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Spotify.lnk"),
    (Join-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" "Spotify.lnk"),
    (Join-Path "$env:PUBLIC\Desktop" "Spotify.lnk"),
    (Join-Path "$env:ProgramData\Microsoft\Windows\Start Menu\Programs" "Spotify.lnk")
)

$restored = 0
foreach ($sc in $shortcutCandidates) {
    $bak = "$sc.sptweak_bak"
    if (Test-Path $bak) {
        try {
            Copy-Item $bak $sc -Force
            Remove-Item $bak -Force
            Write-Host "[+] Restored original shortcut: $sc"
            $restored++
        } catch {
            Write-Host "[!] Could not restore shortcut: $sc"
        }
    }
}
if ($restored -eq 0) {
    Write-Host "[*] No backed-up shortcuts found"
}

# Remove old separate shortcut if it exists
$desktop = [Environment]::GetFolderPath("Desktop")
$startMenu = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
foreach ($dir in @($desktop, $startMenu)) {
    $lnk = Join-Path $dir "Spotify (sptweak).lnk"
    if (Test-Path $lnk) {
        Remove-Item $lnk -Force
        Write-Host "[+] Removed separate shortcut: $lnk"
    }
}

# Clean hosts
$hostsPath = "$env:WINDIR\System32\drivers\etc\hosts"
try {
    $h = Get-Content $hostsPath -Raw -ErrorAction Stop
    if ($h -match [regex]::Escape("# sptweak adblock start")) {
        $h = $h -replace "(?s)# sptweak adblock start.*?# sptweak adblock end\r?\n?", ""
        Set-Content -Path $hostsPath -Value $h -Encoding UTF8
        Write-Host "[+] hosts cleaned"
    }
} catch { Write-Host "[!] hosts not modified (run as admin if needed)" }

Write-Host "=== DONE. Spotify returned to original state ==="