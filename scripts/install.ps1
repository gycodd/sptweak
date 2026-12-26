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

# ---------- Patch hosts for adblock (ALWAYS replace block to pick up new domains) ----------
$hostsPath = "$env:WINDIR\System32\drivers\etc\hosts"
$start = "# sptweak adblock start"
$end   = "# sptweak adblock end"
$domains = @(
    'adeventtracker.spotify.com',
    'ads-fa.spotify.com',
    'ads-akp.spotify.com',
    'ads.spotify.com',
    'audio-ak-ad.spotify.com',
    'pixel.spotify.com',
    'analytics.spotify.com',
    'crashdump.spotify.com',
    'sentry.io',
    'pubads.g.doubleclick.net',
    'securepubads.g.doubleclick.net',
    'googleads.g.doubleclick.net',
    'adclick.g.doubleclick.net',
    'static.doubleclick.net',
    'adservice.google.com',
    'doubleclick.net',
    'pagead2.googlesyndication.com',
    'tpc.googlesyndication.com',
    'googlesyndication.com',
    'googletagservices.com',
    'pubmatic.com',
    'serving-sys.com',
    'moatads.com',
    'scorecardresearch.com',
    'adnxs.com',
    'ib.adnxs.com',
    'gae2.adnxs.com',
    'qualtrics.com'
)
$blockLines = @($start)
foreach ($d in $domains) { $blockLines += "0.0.0.0 $d" }
$blockLines += $end
$block = ($blockLines -join "`r`n")

try {
    $h = Get-Content $hostsPath -Raw -ErrorAction Stop
    # Remove old block if present
    $pattern = "(?s)" + [regex]::Escape($start) + ".*?" + [regex]::Escape($end) + "\r?\n?"
    $h = [regex]::Replace($h, $pattern, "")
    $h = $h.TrimEnd()
    if ($h) { $h = $h + "`r`n`r`n" + $block + "`r`n" } else { $h = $block + "`r`n" }
    [System.IO.File]::WriteAllText($hostsPath, $h, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "[+] hosts patched (block updated)"
    # Flush DNS cache so new rules take effect immediately
    try { & "$env:WINDIR\System32\ipconfig.exe" /flushdns | Out-Null } catch {}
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

Write-Host ""
$answer = Read-Host "Open Spotify now? [Y/n]"
# \u043d is the Russian letter for "no"
if ($answer -notmatch '^\s*[n\u043d]') {
    # explorer.exe starts Spotify without administrator rights
    # Call wscript.exe directly: .vbs files may be associated with an editor
    $lnk = Join-Path $env:TEMP "sptweak-start.lnk"
    $start = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
    $start.TargetPath = Join-Path $env:SystemRoot "System32\wscript.exe"
    $start.Arguments = "`"$vbs`""
    $start.Save()
    Start-Process explorer.exe -ArgumentList "`"$lnk`""
}
