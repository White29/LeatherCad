param([switch]$Check, [switch]$Full)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$frontend = Join-Path $root 'frontend'
$portable = Join-Path $root 'LeatherCad-portable'
$bundle = Join-Path $frontend 'release\win-unpacked'

function Assert-PortableWebBundle([string]$Directory, [string]$Executable) {
    foreach ($relative in @($Executable, 'resources\app.asar', 'resources.pak', 'icudtl.dat')) {
        $file = Join-Path $Directory $relative
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
            throw "Bundle file missing: $file"
        }
    }
}

if ($Check) {
    Assert-PortableWebBundle $portable 'LeatherCAD.exe'
    Write-Output 'Portable Electron bundle verified.'
    exit 0
}

if (-not (Test-Path -LiteralPath (Join-Path $frontend 'node_modules\electron\dist\electron.exe'))) {
    throw 'Electron is missing. Install frontend dependencies before building.'
}

$runtimeCheck = 2
if (-not $Full) {
    & node (Join-Path $frontend 'portable-runtime.cjs') check
    $runtimeCheck = $LASTEXITCODE
    if ($runtimeCheck -notin @(0, 2)) { throw 'Portable runtime check failed.' }
}

Push-Location $frontend
try {
    & npm.cmd run package -- --dir
    if ($LASTEXITCODE -ne 0) { throw 'Electron build failed.' }
} finally {
    Pop-Location
}
Assert-PortableWebBundle $bundle 'LeatherCad.exe'

# Unpacked native modules require the complete distribution.
if (Test-Path -LiteralPath (Join-Path $bundle 'resources\app.asar.unpacked')) {
    $runtimeCheck = 2
}
if ($runtimeCheck -eq 0) {
    Copy-Item -LiteralPath (Join-Path $bundle 'resources\app.asar') -Destination (Join-Path $portable 'resources\app.asar') -Force
    Write-Output 'Updated app.asar. Existing portable EXE preserved.'
} else {
    # Copy the complete Electron distribution; keep user projects and settings intact.
    Get-ChildItem -LiteralPath $bundle -Force | ForEach-Object {
        if ($_.Name -ieq 'LeatherCad.exe') {
            Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $portable 'LeatherCAD.exe') -Force
        } else {
            Copy-Item -LiteralPath $_.FullName -Destination $portable -Recurse -Force
        }
    }
    Assert-PortableWebBundle $portable 'LeatherCAD.exe'
    & node (Join-Path $frontend 'portable-runtime.cjs') record
    if ($LASTEXITCODE -ne 0) { throw 'Unable to record portable runtime.' }
    Write-Output 'Updated complete portable runtime.'
}
Assert-PortableWebBundle $portable 'LeatherCAD.exe'
# The packaged app.asar is the entry point; the generic Electron welcome screen is redundant.
$defaultApp = Join-Path $portable 'resources\default_app.asar'
if (Test-Path -LiteralPath $defaultApp -PathType Leaf) {
    Remove-Item -LiteralPath $defaultApp -Force
}
if ($runtimeCheck -ne 0 -and $env:OS -eq 'Windows_NT') {
    try {
        if (-not ('LeatherCadShellNotify' -as [type])) {
            Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LeatherCadShellNotify {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern void SHChangeNotify(int eventId, uint flags, string item, IntPtr other);
}
'@
        }
        # Notify Explorer that the executable and its icon resources changed.
        [LeatherCadShellNotify]::SHChangeNotify(0x00002000, 0x0005,
            (Join-Path $portable 'LeatherCAD.exe'), [IntPtr]::Zero)
    } catch {
        Write-Warning "Не удалось обновить значок в Проводнике: $_"
    }
}
Write-Output "Portable application: $(Join-Path $portable 'LeatherCAD.exe')"
