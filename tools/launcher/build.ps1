# Rebuilds AccountManageTool.exe from AccountManageToolLauncher.cs using the C# compiler bundled with .NET Framework 4.x
# (preinstalled on Windows 10/11, no Visual Studio required).
# Usage (from repo root):  powershell -ExecutionPolicy Bypass -File tools\launcher\build.ps1
$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$src  = Join-Path $PSScriptRoot "AccountManageToolLauncher.cs"
$icon = Join-Path $root "web\icon.ico"
$out  = Join-Path $root "AccountManageTool.exe"

$csc = @(
    "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
    "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $csc) { throw "csc.exe (.NET Framework 4.x) not found." }

if (-not (Test-Path $src)) { throw "Source file not found: $src" }

$iconArgs = @()
if (Test-Path $icon) {
    $iconArgs = @("/win32icon:`"$icon`"")
} else {
    Write-Warning "Icon not found at $icon, building without custom Win32 icon."
}

& $csc /nologo /utf8output /codepage:65001 /target:winexe /out:"$out" @iconArgs /r:System.Windows.Forms.dll "$src"
if ($LASTEXITCODE -ne 0) { throw "Build failed." }
Write-Host "Built $out"
