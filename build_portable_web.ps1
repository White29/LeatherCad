param([switch]$Check)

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

Push-Location $frontend
try {
    & npm.cmd run package -- --dir
    if ($LASTEXITCODE -ne 0) { throw 'Electron build failed.' }
} finally {
    Pop-Location
}
Assert-PortableWebBundle $bundle 'LeatherCad.exe'

# Copy the complete Electron distribution. Leave the legacy Python files intact.
Get-ChildItem -LiteralPath $bundle -Force | ForEach-Object {
    if ($_.Name -ieq 'LeatherCad.exe') {
        Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $portable 'LeatherCAD.exe') -Force
    } else {
        Copy-Item -LiteralPath $_.FullName -Destination $portable -Recurse -Force
    }
}
Assert-PortableWebBundle $portable 'LeatherCAD.exe'
if ($env:OS -eq 'Windows_NT') {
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
