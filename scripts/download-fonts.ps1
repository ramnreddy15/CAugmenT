# PowerShell script to download Inter font family

$fontDir = "assets\fonts"
New-Item -ItemType Directory -Force -Path $fontDir | Out-Null

Write-Host "Downloading Inter font family..."

$baseUrl = "https://github.com/rsms/inter/raw/master/docs/font-files"

$fonts = @(
    "Inter-Regular.ttf",
    "Inter-Medium.ttf",
    "Inter-SemiBold.ttf",
    "Inter-Bold.ttf"
)

foreach ($font in $fonts) {
    $url = "$baseUrl/$font"
    $output = "$fontDir\$font"
    Write-Host "Downloading $font..."
    Invoke-WebRequest -Uri $url -OutFile $output
}

Write-Host "Fonts downloaded successfully to $fontDir\"
Write-Host "Note: If downloads fail, manually download from https://github.com/rsms/inter/releases"
