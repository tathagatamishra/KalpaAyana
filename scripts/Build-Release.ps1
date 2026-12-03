$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root 'KalpaAyana.csproj'
$version = ([xml](Get-Content -Raw -LiteralPath $project)).Project.PropertyGroup.Version
$runtime = 'win-x64'
$name = "KalpaAyana-v$version-$runtime"
$output = Join-Path $root 'artifacts'
$stagingRoot = Join-Path $root 'obj\release'
$staging = Join-Path $stagingRoot ([Guid]::NewGuid().ToString('N'))
$publish = Join-Path $staging 'publish'

function Copy-PackageNotices($Package, $Version, $Files) {
    $relativePath = Join-Path ($Package.ToLowerInvariant()) $Version
    $source = $assets.packageFolders.PSObject.Properties.Name |
        ForEach-Object { Join-Path $_ $relativePath } |
        Where-Object { Test-Path -LiteralPath $_ -PathType Container } |
        Select-Object -First 1
    if (!$source) { throw "Could not find the restored package $Package $Version." }

    $target = Join-Path $publish "licenses\$Package"
    [IO.Directory]::CreateDirectory($target) | Out-Null
    foreach ($file in $Files) {
        Copy-Item -LiteralPath (Join-Path $source $file) -Destination $target
    }
}

try {
    dotnet publish $project -c Release -r $runtime --self-contained true -o $publish --nologo -p:DebugType=None -p:DebugSymbols=false
    if ($LASTEXITCODE -ne 0) { throw 'KalpaAyana could not publish.' }

    $assets = Get-Content -Raw -LiteralPath (Join-Path $root 'obj\project.assets.json') | ConvertFrom-Json
    $frameworks = $assets.project.frameworks.PSObject.Properties.Value
    $webView = $assets.libraries.PSObject.Properties.Name | Where-Object { $_ -like 'Microsoft.Web.WebView2/*' }
    if (!$webView) { throw 'Build the release with the official Microsoft.Web.WebView2 package from NuGet.' }
    Copy-PackageNotices 'Microsoft.Web.WebView2' ($webView.Split('/')[1]) @('LICENSE.txt', 'NOTICE.txt')

    foreach ($pack in @('Microsoft.NETCore.App.Runtime', 'Microsoft.WindowsDesktop.App.Runtime')) {
        $package = "$pack.$runtime"
        $dependency = $frameworks.downloadDependencies | Where-Object { $_.name -eq $package }
        if (!$dependency) { throw "Could not find the version of $package in the restored dependency list." }
        $runtimeVersion = ($dependency.version -split '[,\[\]]+')[1].Trim()
        $files = if ($pack -like '*WindowsDesktop*') { @('LICENSE') } else { @('LICENSE.TXT', 'THIRD-PARTY-NOTICES.TXT') }
        Copy-PackageNotices $package $runtimeVersion $files
    }
    Copy-Item -LiteralPath (Join-Path $root 'LICENSE'), (Join-Path $root 'README.md') -Destination $publish

    [IO.Directory]::CreateDirectory($output) | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = Join-Path $staging "$name.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($publish, $zip, 'Optimal', $false)
    $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $checksum = Join-Path $staging "$name.zip.sha256"
    "$hash  $name.zip" | Set-Content -LiteralPath $checksum -Encoding ascii
    Move-Item -LiteralPath $zip, $checksum -Destination $output -Force
    Write-Output (Join-Path $output "$name.zip")
    Write-Output (Join-Path $output "$name.zip.sha256")
} finally {
    if (Test-Path -LiteralPath $staging) {
        $resolved = (Resolve-Path -LiteralPath $staging).Path
        if ((Split-Path -Parent $resolved) -eq $stagingRoot) {
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
    }
}
