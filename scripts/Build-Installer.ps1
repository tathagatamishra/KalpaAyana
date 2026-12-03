param(
    [Parameter(Mandatory = $true)][string]$Archive,
    [string]$Compiler = 'ISCC.exe'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$zip = Get-Item -LiteralPath $Archive
if ($zip.Name -notmatch '\AKalpaAyana-v(\d+\.\d+\.\d+)-win-x64\.zip\z') {
    throw 'Use the Windows x64 ZIP created by Build-Release.ps1.'
}
$version = $Matches[1]
$hash = (Get-FileHash -LiteralPath $zip.FullName).Hash.ToLowerInvariant()
$checksum = (Get-Content -Raw -LiteralPath ($zip.FullName + '.sha256')).Trim()
if ($checksum -ne "$hash  $($zip.Name)") { throw 'The ZIP does not match its checksum.' }

$iscc = (Get-Command -Name $Compiler -CommandType Application).Path
$stagingRoot = Join-Path $root 'obj\installer'
$staging = Join-Path $stagingRoot ([Guid]::NewGuid().ToString('N'))
$payload = Join-Path $staging 'app'
$out = Join-Path $staging 'output'
$artifacts = Join-Path $root 'artifacts'
$name = "KalpaAyana-v$version-win-x64-setup.exe"
try {
    Expand-Archive -LiteralPath $zip.FullName -DestinationPath $payload
    $binary = Get-Item -LiteralPath (Join-Path $payload 'KalpaAyana.exe')
    if ("$($binary.VersionInfo.FileMajorPart).$($binary.VersionInfo.FileMinorPart).$($binary.VersionInfo.FileBuildPart)" -ne $version) {
        throw 'The executable version does not match the release ZIP name.'
    }
    & $iscc "/DAppVersion=$version" "/DPayload=$payload" "/DOutputDir=$out" (Join-Path $root 'installer\KalpaAyana.iss')
    if ($LASTEXITCODE -ne 0) { throw 'Inno Setup did not build the installer.' }
    $exe = Join-Path $out $name
    $hash = (Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()
    "$hash  $name" | Set-Content -LiteralPath "$exe.sha256" -Encoding ascii
    [IO.Directory]::CreateDirectory($artifacts) | Out-Null
    Move-Item -LiteralPath $exe, "$exe.sha256" -Destination $artifacts -Force
    Write-Output (Join-Path $artifacts $name)
} finally {
    if (Test-Path -LiteralPath $staging) {
        $resolved = (Resolve-Path -LiteralPath $staging).Path
        if ((Split-Path -Parent $resolved) -eq $stagingRoot) {
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
    }
}
