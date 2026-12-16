$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path $projectRoot 'dist'
$appName = 'ritmo-rust'
$themeName = 'Ritmo'
$customApps = Join-Path $env:APPDATA 'spicetify\CustomApps'
$installPath = Join-Path $customApps $appName
$themes = Join-Path $env:APPDATA 'spicetify\Themes'
$themePath = Join-Path $themes $themeName
$startupName = 'ritmo-startup.js'
$configPath = Join-Path $env:APPDATA 'spicetify\config-xpui.ini'
$customAppsRoot = [IO.Path]::GetFullPath($customApps).TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
$resolvedInstallPath = [IO.Path]::GetFullPath($installPath)
if (-not $resolvedInstallPath.StartsWith($customAppsRoot, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to install outside the Spicetify CustomApps directory: $resolvedInstallPath"
}
if (Test-Path -LiteralPath $installPath) {
    $existingInstall = Get-Item -LiteralPath $installPath -Force
    if (($existingInstall.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Refusing to replace a linked CustomApps target: $installPath"
    }
}

& (Join-Path $projectRoot 'build.ps1')
if (-not (Test-Path -LiteralPath $dist)) {
    throw 'Build output is missing.'
}

New-Item -ItemType Directory -Force -Path $customApps | Out-Null
if (Test-Path -LiteralPath $installPath) {
    Remove-Item -LiteralPath $installPath -Recurse -Force
}
Copy-Item -LiteralPath $dist -Destination $installPath -Recurse
New-Item -ItemType Directory -Force -Path $themePath | Out-Null
Copy-Item -Path (Join-Path $dist 'theme\*') -Destination $themePath -Force

if (Test-Path -LiteralPath $configPath) {
    $ini = Get-Content -LiteralPath $configPath -Raw
    $settingMatch = [regex]::Match($ini, '(?ms)^\[Setting\]\s*(.*?)(?=^\[|\z)')
    if (-not $settingMatch.Success) {
        throw "Spicetify config has no [Setting] section: $configPath"
    }
    $setting = $settingMatch.Groups[1].Value
    foreach ($option in @('current_theme', 'color_scheme')) {
        $keyMatch = [regex]::Match($setting, "(?m)^$option[ \t]*=[ \t]*(.*)$")
        if ($keyMatch.Success) {
            $setting = [regex]::Replace($setting, "(?m)^$option[ \t]*=[ \t]*.*$", "$option = $themeName", 1)
        } else {
            $setting = $setting.TrimEnd() + "`n$option = $themeName`n"
        }
    }
    $ini = $ini.Substring(0, $settingMatch.Groups[1].Index) + $setting + $ini.Substring($settingMatch.Groups[1].Index + $settingMatch.Groups[1].Length)
    $sectionMatch = [regex]::Match($ini, '(?ms)^\[AdditionalOptions\]\s*(.*?)(?=^\[|\z)')
    if (-not $sectionMatch.Success) {
        throw "Spicetify config has no [AdditionalOptions] section: $configPath"
    }
    $section = $sectionMatch.Groups[1].Value
    foreach ($option in @('custom_apps', 'extensions')) {
        $keyMatch = [regex]::Match($section, "(?m)^$option[ \t]*=[ \t]*(.*)$")
        $configured = if ($keyMatch.Success) { $keyMatch.Groups[1].Value.Trim() } else { '' }
        $entries = @($configured -split '\|' | Where-Object { $_ })
        if ($option -eq 'custom_apps' -and 'marketplace' -notin $entries) { $entries += 'marketplace' }
        $newValue = if ($option -eq 'custom_apps') { @($entries | Where-Object { $_ -ne $appName }) + $appName } else { @($entries | Where-Object { $_ -ne $startupName }) }
        if ($keyMatch.Success) {
            $section = [regex]::Replace($section, "(?m)^$option[ \t]*=[ \t]*.*$", "$option = $($newValue -join '|')", 1)
        } else {
            $section = $section.TrimEnd() + "`n$option = $($newValue -join '|')`n"
        }
    }
    $ini = $ini.Substring(0, $sectionMatch.Groups[1].Index) + $section + $ini.Substring($sectionMatch.Groups[1].Index + $sectionMatch.Groups[1].Length)
    [IO.File]::WriteAllText($configPath, $ini, [Text.UTF8Encoding]::new($false))
} else {
    throw "Spicetify configuration was not found: $configPath"
}

spicetify apply
if ($LASTEXITCODE -ne 0) { throw "Spicetify apply failed with exit code $LASTEXITCODE" }

Write-Host 'Ritmo Rust, its active theme, and its custom-app startup module are installed. Marketplace and configured extensions remain enabled.'
