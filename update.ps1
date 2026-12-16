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

    $configPath = Join-Path $env:APPDATA 'spicetify\config-xpui.ini'
    if (Test-Path -LiteralPath $configPath) {
        $ini = Get-Content -LiteralPath $configPath -Raw
        $settingMatch = [regex]::Match($ini, '(?ms)^\[Setting\]\s*(.*?)(?=^\[|\z)')
        if ($settingMatch.Success) {
            $setting = $settingMatch.Groups[1].Value
            foreach ($option in @('current_theme', 'color_scheme')) {
                if ($setting -match "(?m)^$option[ \t]*=") {
                    $setting = [regex]::Replace($setting, "(?m)^$option[ \t]*=.*$", "$option = Ritmo", 1)
                } else {
                    $setting = $setting.TrimEnd() + "`n$option = Ritmo`n"
                }
            }
            $ini = $ini.Substring(0, $settingMatch.Groups[1].Index) + $setting + $ini.Substring($settingMatch.Groups[1].Index + $settingMatch.Groups[1].Length)
        }
        $sectionMatch = [regex]::Match($ini, '(?ms)^\[AdditionalOptions\]\s*(.*?)(?=^\[|\z)')
        if ($sectionMatch.Success) {
            $section = $sectionMatch.Groups[1].Value
            $keyMatch = [regex]::Match($section, '(?m)^custom_apps[ \t]*=[ \t]*(.*)$')
            $configured = if ($keyMatch.Success) { $keyMatch.Groups[1].Value.Trim() } else { '' }
            $entries = @($configured -split '\|' | Where-Object { $_ -and $_ -ne 'ritmo-rust' }) + 'ritmo-rust'
            if ($keyMatch.Success) {
                $section = [regex]::Replace($section, '(?m)^custom_apps[ \t]*=.*$', "custom_apps = $($entries -join '|')", 1)
            } else {
                $section = $section.TrimEnd() + "`ncustom_apps = $($entries -join '|')`n"
            }
            $ini = $ini.Substring(0, $sectionMatch.Groups[1].Index) + $section + $ini.Substring($sectionMatch.Groups[1].Index + $sectionMatch.Groups[1].Length)
        }
        [IO.File]::WriteAllText($configPath, $ini, [Text.UTF8Encoding]::new($false))
    }

    $installLyrics = Read-Host 'Instalar tambien Spicy Lyrics (letras sincronizadas en Ritmo)? [S/n]'
    if ([string]::IsNullOrWhiteSpace($installLyrics) -or $installLyrics -match '^(s|si|y|yes)$') {
        $extDir = Join-Path $env:APPDATA 'spicetify\Extensions'
        New-Item -ItemType Directory -Path $extDir -Force | Out-Null
        $lyricsUrl = 'https://raw.githubusercontent.com/Spikerko/spicy-lyrics/main/builds/spicy-lyrics.mjs'
        $lyricsPath = Join-Path $extDir 'spicy-lyrics.mjs'
        Write-Host 'Descargando Spicy Lyrics...'
        Invoke-WebRequest -Uri $lyricsUrl -OutFile $lyricsPath -UseBasicParsing
        if (Test-Path -LiteralPath $configPath) {
            $ini = Get-Content -LiteralPath $configPath -Raw
            $sectionMatch = [regex]::Match($ini, '(?ms)^\[AdditionalOptions\]\s*(.*?)(?=^\[|\z)')
            if ($sectionMatch.Success) {
                $section = $sectionMatch.Groups[1].Value
                $keyMatch = [regex]::Match($section, '(?m)^extensions[ \t]*=[ \t]*(.*)$')
                $configured = if ($keyMatch.Success) { $keyMatch.Groups[1].Value.Trim() } else { '' }
                $entries = @($configured -split '\|' | Where-Object { $_ -and $_ -ne 'spicy-lyrics.mjs' }) + 'spicy-lyrics.mjs'
                if ($keyMatch.Success) {
                    $section = [regex]::Replace($section, '(?m)^extensions[ \t]*=.*$', "extensions = $($entries -join '|')", 1)
                } else {
                    $section = $section.TrimEnd() + "`nextensions = $($entries -join '|')`n"
                }
                $ini = $ini.Substring(0, $sectionMatch.Groups[1].Index) + $section + $ini.Substring($sectionMatch.Groups[1].Index + $sectionMatch.Groups[1].Length)
                [IO.File]::WriteAllText($configPath, $ini, [Text.UTF8Encoding]::new($false))
            }
        }
    }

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
