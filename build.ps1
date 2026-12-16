$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$rustTarget = Join-Path $projectRoot 'target\wasm32-unknown-unknown\release\ritmo_rust.wasm'
$appSource = Join-Path $projectRoot 'app'
$dist = Join-Path $projectRoot 'dist'
$templatePath = Join-Path $appSource 'index.js'
$manifestPath = Join-Path $appSource 'manifest.json'
$stylePath = Join-Path $appSource 'style.css'
$startupPath = Join-Path $appSource 'ritmo-startup.js'
$globalThemePath = Join-Path $appSource 'ritmo-theme.css'
$themeColorsPath = Join-Path $projectRoot 'theme\color.ini'

rustup target add wasm32-unknown-unknown
cargo build --manifest-path (Join-Path $projectRoot 'Cargo.toml') --release --target wasm32-unknown-unknown

if (-not (Test-Path -LiteralPath $rustTarget)) {
    throw "Rust did not produce the expected WebAssembly file: $rustTarget"
}

if (Test-Path -LiteralPath $dist) {
    Remove-Item -LiteralPath $dist -Recurse -Force
}
New-Item -ItemType Directory -Path $dist | Out-Null

$wasmBase64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($rustTarget))
$template = Get-Content -LiteralPath $templatePath -Raw
$generated = $template.Replace('__RITMO_WASM_BASE64__', $wasmBase64)
Set-Content -LiteralPath (Join-Path $dist 'index.js') -Value $generated -Encoding utf8
Copy-Item -LiteralPath $manifestPath -Destination (Join-Path $dist 'manifest.json')
Copy-Item -LiteralPath $stylePath -Destination (Join-Path $dist 'style.css')
$startupTemplate = Get-Content -LiteralPath $startupPath -Raw
Set-Content -LiteralPath (Join-Path $dist 'ritmo-startup.js') -Value $startupTemplate -Encoding utf8
$themeDist = Join-Path $dist 'theme'
New-Item -ItemType Directory -Path $themeDist | Out-Null
Copy-Item -LiteralPath $globalThemePath -Destination (Join-Path $themeDist 'user.css')
Copy-Item -LiteralPath $themeColorsPath -Destination (Join-Path $themeDist 'color.ini')

Write-Host "Built Spicetify app in $dist"
Write-Host "Rust WebAssembly size: $([math]::Round((Get-Item $rustTarget).Length / 1KB, 1)) KB"
