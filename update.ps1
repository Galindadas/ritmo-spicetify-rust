$ErrorActionPreference = 'Stop'

$repo = 'Galindadas/ritmo-spicetify-rust'
$release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/latest" -Headers @{ 'User-Agent' = 'Ritmo-Updater' }
$asset = $release.assets | Where-Object { $_.name -like '*.zip' } | Select-Object -First 1
if (-not $asset) {
    throw "No se encontro un paquete .zip en la ultima release ($($release.tag_name))."
}

$tempDir = Join-Path $env:TEMP 'ritmo-spicetify-update'
if (Test-Path -LiteralPath $tempDir) {
    Remove-Item -LiteralPath $tempDir -Recurse -Force
}
New-Item -ItemType Directory -Path $tempDir -Force | Out-Null

try {
    $zipPath = Join-Path $tempDir $asset.name
    Write-Host "Descargando Ritmo $($release.tag_name)..."
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zipPath -UseBasicParsing
    Expand-Archive -LiteralPath $zipPath -DestinationPath $tempDir -Force

    $distDir = Join-Path $tempDir 'dist'
    if (-not (Test-Path -LiteralPath $distDir)) {
        throw 'El paquete descargado no contiene la carpeta dist.'
    }

    $appDir = Join-Path $env:APPDATA 'spicetify\CustomApps\ritmo-rust'
    $themeDir = Join-Path $env:APPDATA 'spicetify\Themes\Ritmo'
    New-Item -ItemType Directory -Path $appDir -Force | Out-Null
    New-Item -ItemType Directory -Path $themeDir -Force | Out-Null

    Get-ChildItem -LiteralPath $distDir -Exclude 'theme' | Copy-Item -Destination $appDir -Recurse -Force
    Copy-Item -Path (Join-Path $distDir 'theme\*') -Destination $themeDir -Force

    spicetify apply
    if ($LASTEXITCODE -ne 0) {
        throw "spicetify apply fallo con codigo $LASTEXITCODE"
    }

    Write-Host "Ritmo $($release.tag_name) actualizado correctamente."
} finally {
    if (Test-Path -LiteralPath $tempDir) {
        Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
