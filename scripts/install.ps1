$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

Write-Host "[*] Stopping Spotify..."
Get-Process Spotify -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

# Remove old Node companion and scheduled task
try { Unregister-ScheduledTask -TaskName "sptweak-companion" -Confirm:$false -ErrorAction Stop } catch {}
Get-CimInstance Win32_Process |
  Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*start.mjs*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

$spotifyDir = "$env:APPDATA\Spotify"
if (-not (Test-Path $spotifyDir)) {
    Write-Host "[!] Spotify directory not found: $spotifyDir"
    exit 1
}

# Remove previous DLLs from Spotify folder (version.dll proxy is no longer used)
Remove-Item (Join-Path $spotifyDir "version.dll") -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $spotifyDir "sptweak.dll") -Force -ErrorAction SilentlyContinue

# Restore original chrome_elf.dll if proxy was used earlier
$elfReq = Join-Path $spotifyDir "chrome_elf_required.dll"
$elfOrig = Join-Path $spotifyDir "chrome_elf.dll"
if (Test-Path $elfReq) {
    Write-Host "[*] Restoring original chrome_elf.dll..."
    if (Test-Path $elfOrig) {
        Move-Item $elfOrig "$elfOrig.sptweak_bak" -Force -ErrorAction SilentlyContinue
    }
    Move-Item $elfReq $elfOrig -Force
}

if (-not (Test-Path (Join-Path $root "bin\sptweak.dll"))) {
    Write-Host "[!] sptweak.dll not found. Unpack the whole archive. If antivirus removed the file, check its log."
    exit 1
}

# Locate xpui.spa
$xpuiPath = Join-Path $spotifyDir "Apps\xpui.spa"
if (-not (Test-Path $xpuiPath)) {
    foreach ($dir in @("$env:APPDATA\Spotify\Apps", "$env:LOCALAPPDATA\Spotify\Apps")) {
        $p = Join-Path $dir "xpui.spa"
        if (Test-Path $p) { $xpuiPath = $p; break }
    }
}
if (-not $xpuiPath -or -not (Test-Path $xpuiPath)) {
    Write-Host "[!] xpui.spa not found"
    exit 1
}
Write-Host "[*] xpui.spa: $xpuiPath"

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Test-Patched($path) {
    $z = [System.IO.Compression.ZipFile]::OpenRead($path)
    try { return $null -ne $z.GetEntry("sptweak.js") } finally { $z.Dispose() }
}

# A clean xpui.spa (first run or after a Spotify update) replaces the backup
$origBackup = "$xpuiPath.orig"
if (-not (Test-Patched $xpuiPath)) {
    Copy-Item $xpuiPath $origBackup -Force
    Write-Host "[*] Created xpui.spa backup: $origBackup"
} elseif (-not (Test-Path $origBackup)) {
    Write-Host "[!] xpui.spa is already patched and there is no backup. Reinstall Spotify."
    exit 1
}

$modPath = Join-Path $root "src\mod.js"
if (-not (Test-Path $modPath)) {
    Write-Host "[!] mod.js not found in $root"
    exit 1
}
$modContent = [System.IO.File]::ReadAllText($modPath, [System.Text.Encoding]::UTF8)

$iconPath = Join-Path $root "icon.png"
$iconPrefix = ""
if (Test-Path $iconPath) {
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($iconPath))
    $iconPrefix = "window.__sptweakIcon = 'data:image/png;base64,$b64';`n"
}
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-Entry($zip, $name, $text) {
    $old = $zip.GetEntry($name)
    if ($old) { $old.Delete() }
    $w = New-Object System.IO.StreamWriter($zip.CreateEntry($name).Open(), $utf8NoBom)
    try { $w.Write($text) } finally { $w.Dispose() }
}

# Edit a copy of the clean archive in place, without unpacking it
$newSpa = Join-Path $env:TEMP ("sptweak_" + [guid]::NewGuid().ToString("N") + ".spa")
Copy-Item $origBackup $newSpa -Force
$zip = [System.IO.Compression.ZipFile]::Open($newSpa, [System.IO.Compression.ZipArchiveMode]::Update)
try {
    $index = $zip.GetEntry("index.html")
    if (-not $index) { throw "index.html not found inside xpui.spa" }
    $reader = New-Object System.IO.StreamReader($index.Open(), $utf8NoBom)
    try { $html = $reader.ReadToEnd() } finally { $reader.Dispose() }
    $tag = '<script defer="defer" src="/sptweak.js"></script>'
    if ($html -match "</body>") { $html = $html -replace "</body>", "$tag</body>" } else { $html += $tag }
    Write-Entry $zip "index.html" $html
    Write-Entry $zip "sptweak.js" ($iconPrefix + $modContent)
} finally {
    $zip.Dispose()
}

Copy-Item $newSpa $xpuiPath -Force
Remove-Item $newSpa -Force -ErrorAction SilentlyContinue
Write-Host "[+] xpui.spa patched"

# Patch hosts for adblock
$hostsPath = "$env:WINDIR\System32\drivers\etc\hosts"
$start = "# sptweak adblock start"
$end   = "# sptweak adblock end"
try {
    $h = Get-Content $hostsPath -Raw -ErrorAction Stop
    if ($h -notmatch [regex]::Escape($start)) {
        $block = @"

$start
0.0.0.0 adeventtracker.spotify.com
0.0.0.0 ads-fa.spotify.com
0.0.0.0 pixel.spotify.com
0.0.0.0 analytics.spotify.com
0.0.0.0 crashdump.spotify.com
0.0.0.0 sentry.io
0.0.0.0 pubads.g.doubleclick.net
0.0.0.0 securepubads.g.doubleclick.net
0.0.0.0 adservice.google.com
0.0.0.0 doubleclick.net
$end
"@
        Add-Content -Path $hostsPath -Value $block -Encoding UTF8
        Write-Host "[+] hosts patched"
    } else {
        Write-Host "[*] hosts already patched"
    }
} catch {
    Write-Host "[!] hosts not modified (run as administrator if needed): $($_.Exception.Message)"
}

# Create launcher VBS (hidden PowerShell injector + start Spotify)
$vbs = Join-Path $root "sptweak-launch.vbs"
$vbsContent = @'
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
sh.Run "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & base & "\scripts\inject-main.ps1""", 0, False
'@
[System.IO.File]::WriteAllText($vbs, $vbsContent, [System.Text.Encoding]::ASCII)
Write-Host "[+] Launcher VBS written: $vbs"

# ---------- Replace standard Spotify shortcuts ----------
$shell = New-Object -ComObject WScript.Shell
$spotifyExe = Join-Path $spotifyDir "Spotify.exe"

$shortcutCandidates = @(
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Spotify.lnk"),
    (Join-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" "Spotify.lnk"),
    (Join-Path "$env:PUBLIC\Desktop" "Spotify.lnk"),
    (Join-Path "$env:ProgramData\Microsoft\Windows\Start Menu\Programs" "Spotify.lnk")
)

$updated = 0
foreach ($sc in $shortcutCandidates) {
    if (-not (Test-Path $sc)) { continue }

    # Back up the original shortcut once, then point it at this folder
    $existing = $shell.CreateShortcut($sc)
    $bak = "$sc.sptweak_bak"
    if ($existing.Arguments -notlike "*sptweak-launch.vbs*" -and -not (Test-Path $bak)) {
        try {
            Copy-Item $sc $bak -Force
            Write-Host "[*] Backed up original shortcut: $bak"
        } catch {
            Write-Host "[!] Could not backup shortcut: $sc"
            continue
        }
    }

    try {
        $sh = $shell.CreateShortcut($sc)
        $sh.TargetPath = "wscript.exe"
        $sh.Arguments = "`"$vbs`""
        $sh.IconLocation = "$spotifyExe,0"
        $sh.WorkingDirectory = $root
        $sh.Description = "Spotify (sptweak)"
        $sh.Save()
        Write-Host "[+] Replaced shortcut: $sc"
        $updated++
    } catch {
        Write-Host "[!] Could not update shortcut: $sc"
    }
}

if ($updated -eq 0) {
    Write-Host "[!] No standard Spotify shortcuts found to replace."
    Write-Host "    Create a shortcut manually: target = wscript.exe `"$vbs`""
}

# Remove old separate shortcut if it exists
$old = Join-Path ([Environment]::GetFolderPath("Desktop")) "Spotify (sptweak).lnk"
if (Test-Path $old) {
    Remove-Item $old -Force -ErrorAction SilentlyContinue
    Write-Host "[*] Removed old separate shortcut"
}

Write-Host ""
Write-Host "=== DONE. Standard Spotify shortcuts now launch through sptweak ==="
Write-Host "    Start Spotify from the Desktop or Start Menu as usual."