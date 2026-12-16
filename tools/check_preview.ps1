param(
    [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot),
    [string]$PreviewHost = 'http://localhost:7456'
)

$ErrorActionPreference = 'Stop'

function Fail($msg) {
    Write-Host "RESULT: STALE" -ForegroundColor Red
    Write-Host $msg
    exit 1
}

$gameRoot = Join-Path $ProjectRoot 'assets\scripts\GameRoot.ts'
$chunkRoot = Join-Path $ProjectRoot 'temp\programming\packer-driver\targets\preview\chunks'

if (-not (Test-Path -LiteralPath $gameRoot)) { Fail "找不到源码：$gameRoot" }
if (-not (Test-Path -LiteralPath $chunkRoot)) { Fail "找不到预览 chunk 目录：$chunkRoot" }

$sourceText = Get-Content -LiteralPath $gameRoot -Raw -Encoding UTF8
$markerMatch = [regex]::Match($sourceText, 'v0\.2\.1-\d{8}(?:-[A-Za-z0-9]+)*')
if (-not $markerMatch.Success) { Fail "源码里找不到版本标记（v0.2.1-YYYYMMDD）" }
$sourceMarker = $markerMatch.Value
$sourceTime = (Get-Item -LiteralPath $gameRoot).LastWriteTime

Write-Host "Project       : $ProjectRoot"
Write-Host "Source marker : $sourceMarker"
Write-Host "Source mtime  : $($sourceTime.ToString('yyyy-MM-dd HH:mm:ss'))"

# 在预览编译产物中找到包含版本标记的 chunk（通常就是 GameRoot 所在 chunk）
$localChunk = $null
$localMarker = $false
Get-ChildItem -LiteralPath $chunkRoot -Recurse -Filter *.js |
    Sort-Object Length -Descending |
    ForEach-Object {
        if (-not $localChunk) {
            $text = Get-Content -LiteralPath $_.FullName -Raw -Encoding UTF8
            if ($text.Contains($sourceMarker)) {
                $localChunk = $_
                $localMarker = $true
            }
        }
    }

if (-not $localChunk) {
    $newest = Get-ChildItem -LiteralPath $chunkRoot -Recurse -Filter *.js |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($newest) {
        Write-Host "Newest chunk  : $($newest.FullName)"
        Write-Host "Newest mtime  : $($newest.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
    }
    Fail "预览产物里找不到版本标记 $sourceMarker。代码还没有编译进预览，请在 Creator 里按 Ctrl+P 运行预览，或等待自动编译。"
}

$relative = $localChunk.FullName.Substring($chunkRoot.Length).TrimStart('\','/') -replace '\\','/'
$urlPath = "$PreviewHost/scripting/x/chunks/$relative"
$localHash = (Get-FileHash -LiteralPath $localChunk.FullName -Algorithm SHA256).Hash
$localTime = $localChunk.LastWriteTime

Write-Host "Preview chunk : chunks/$relative"
Write-Host "Chunk mtime   : $($localTime.ToString('yyyy-MM-dd HH:mm:ss'))"
Write-Host "Local SHA256  : $localHash"

# 直接读 HTTP 返回的 chunk，绕过缓存
$cacheBust = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
try {
    $resp = Invoke-WebRequest -UseBasicParsing -Uri "$urlPath`?v=$cacheBust" -TimeoutSec 8
} catch {
    Fail "请求预览服务失败：$PreviewHost。请确认 Creator 的预览已启动、7456 端口在监听。`n$($_.Exception.Message)"
}

$httpText = [string]$resp.Content
$httpMarker = $httpText.Contains($sourceMarker)
$httpBytes = [System.Text.Encoding]::UTF8.GetBytes($httpText)
$sha = [System.Security.Cryptography.SHA256]::Create()
$httpHash = ([System.BitConverter]::ToString($sha.ComputeHash($httpBytes)) -replace '-','')
$sha.Dispose()

$hashMatch = ($httpHash -eq $localHash)
$sourceNewer = ($sourceTime -gt $localTime)

Write-Host "HTTP status   : $($resp.StatusCode)"
Write-Host "HTTP marker   : $httpMarker"
Write-Host "HTTP SHA256   : $httpHash"
Write-Host "Hash match    : $hashMatch"

if ($sourceNewer) {
    Write-Host "Source is newer than the compiled chunk by $([int]($sourceTime - $localTime).TotalSeconds)s." -ForegroundColor Yellow
}

if ($httpMarker -and $hashMatch -and -not $sourceNewer) {
    Write-Host "RESULT: UP-TO-DATE" -ForegroundColor Green
    exit 0
}

if ($sourceNewer) {
    Fail "源码比预览 chunk 新，预览可能还在编译或没有触发重编。请等待 10-30 秒重跑；仍不行则在 Creator 里按 Ctrl+P。"
}
Fail "7456 返回的 chunk 与本地编译产物不一致（可能还在写文件，或服务端读到了旧缓存）。请等待几秒重跑。"
