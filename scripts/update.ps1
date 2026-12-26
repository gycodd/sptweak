# Downloads the latest sptweak release and reinstalls it
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$url = "https://github.com/gycodd/sptweak/releases/latest/download/sptweak-release.zip"
$tmp = Join-Path $env:TEMP ("sptweak_update_" + [guid]::NewGuid().ToString("N"))

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    New-Item -ItemType Directory -Path $tmp | Out-Null
    Write-Host "[*] Downloading update..."
    Invoke-WebRequest -Uri $url -OutFile "$tmp\update.zip" -UseBasicParsing
    Expand-Archive "$tmp\update.zip" -DestinationPath "$tmp\files"
    $bat = Get-ChildItem "$tmp\files" -Recurse -Filter install.bat | Select-Object -First 1
    if (-not $bat) { throw "install.bat not found in the release" }

    # Nothing is changed until the download is complete
    Get-Process -Name Spotify -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3
    Copy-Item (Join-Path $bat.Directory.FullName "*") $root -Recurse -Force
    Write-Host "[+] Files updated. Starting installer..."
    Start-Process (Join-Path $root "install.bat") -Verb RunAs
} catch {
    Write-Host "[!] Update failed: $($_.Exception.Message)"
    Read-Host "Press Enter to close"
} finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
