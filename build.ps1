# Builds snapmural.exe and SnapmuralApp.exe (the window) and packs the Claude Desktop extension.
#
#   .\build.ps1             vet, test, build, pack Snapmural.mcpb and open it (Claude Desktop installs it)
#   .\build.ps1 -NoInstall  same, without opening the .mcpb
#   .\build.ps1 -NoTest     skip vet and tests
#
# The background app runs from bin\snapmural-daemon.exe and the extension from
# bin\snapmural-mcp.exe, so building bin\snapmural.exe never hits a locked file.
# After a rebuild, toggle the Snapmural extension off and on in Claude Desktop
# (Settings > Extensions) to load the new snapmural-mcp.exe.
param([switch]$NoInstall, [switch]$NoTest)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$bin = Join-Path $root "bin"
New-Item -ItemType Directory -Force $bin | Out-Null
Push-Location $root
try {
    if (-not $NoTest) {
        go vet ./...
        if ($LASTEXITCODE) { throw "go vet failed" }
        go test ./...
        if ($LASTEXITCODE) { throw "tests failed" }
    }
    # The window locks its own exe while it is open.
    Get-Process SnapmuralApp -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq "$bin\SnapmuralApp.exe" } |
        ForEach-Object { $_.CloseMainWindow() | Out-Null; if (-not $_.WaitForExit(5000)) { throw "close Snapmural's window first" } }
    go run ./tools/release -bin $bin
    if ($LASTEXITCODE) { throw "build failed" }
    $version = (& "$bin\snapmural.exe" version).Trim() -replace '-dev$', ''

    # Restart the background app on the new build if it was running.
    $wasRunning = $false
    try { Invoke-RestMethod http://127.0.0.1:47920/api/status -TimeoutSec 2 | Out-Null; $wasRunning = $true } catch {}
    if ($wasRunning) { & "$bin\snapmural.exe" stop }

    # A running extension locks snapmural-mcp.exe, and a failed copy used to
    # leave a stale MCP binary inside a fresh .mcpb. Windows still lets a
    # running exe be renamed, so move it aside and copy the new one in.
    $mcpExe = "$bin\snapmural-mcp.exe"
    Get-ChildItem "$bin\snapmural-mcp.exe.old-*" -ErrorAction SilentlyContinue |
        ForEach-Object { Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue }
    if (Test-Path $mcpExe) { Move-Item $mcpExe "$mcpExe.old-$(Get-Date -Format yyyyMMddHHmmss)" }
    Copy-Item "$bin\snapmural.exe" $mcpExe -Force

    # Extension bundle (manifest + the MCP binary). The manifest points at
    # bin\snapmural-mcp.exe in this repo, so a rebuild only needs a toggle.
    $mcpb = (& "$bin\snapmural.exe" pack-extension $bin "$bin\snapmural-mcp.exe").Trim()
    if ($LASTEXITCODE) { throw "packing the extension failed" }
    Write-Host "Built snapmural $version and $mcpb"

    if ($wasRunning) { & "$bin\snapmural.exe" start }
    if (-not $NoInstall) { Start-Process $mcpb }
} finally {
    Pop-Location
}
