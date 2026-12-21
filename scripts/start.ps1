# 启动 Web 管理后台（Windows / PowerShell 5.1+）。
# 用法：.\start.cmd [-SkipBuild] 或 powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start.ps1 [-SkipBuild]
param(
  [switch]$SkipBuild
)

try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$StateDir = Join-Path $Root '.state'
$LogDir = Join-Path $Root 'logs'
$PidFile = Join-Path $StateDir 'server.pid'
New-Item -ItemType Directory -Force -Path $StateDir, $LogDir | Out-Null

if (-not (Test-Path (Join-Path $Root '.env'))) {
  throw '未找到 .env。请先复制 .env.example 为 .env，并运行 pnpm setup:eadaf 完成 EADAF 初始化。'
}

$Port = 6099
$portLine = Get-Content (Join-Path $Root '.env') | Where-Object { $_ -match '^\s*PORT\s*=' } | Select-Object -First 1
if ($portLine) {
  $parsedPort = 0
  if ([int]::TryParse(($portLine -split '=', 2)[1].Trim(), [ref]$parsedPort) -and $parsedPort -gt 0) { $Port = $parsedPort }
}
$BaseUrl = "http://127.0.0.1:$Port"

# 已有实例：不重复启动，仅确认健康状态。
if (Test-Path $PidFile) {
  $existingPid = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  if ($existingPid) {
    $proc = Get-Process -Id ([int]$existingPid) -ErrorAction SilentlyContinue
    if ($proc) {
      try {
        $health = Invoke-RestMethod -Uri "$BaseUrl/healthz" -TimeoutSec 5
        if ($health.ok) {
          Write-Host "服务已在运行（PID $existingPid）：$BaseUrl"
          exit 0
        }
      } catch { }
      Write-Host "发现旧服务进程 PID $existingPid，但健康检查未通过，正在重启…"
      & (Join-Path $PSScriptRoot 'stop.ps1') | Out-Null
    }
  }
}

# 启动前若端口仍被其它进程占用，明确报错，避免随后健康检查误把旧进程当成本次启动成功。
$listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
  throw "端口 $Port 已被 PID $($listener.OwningProcess) 占用。请先运行 .\stop.cmd，或检查是否有其它实例/程序在使用该端口。"
}

if (-not $SkipBuild -and -not (Test-Path (Join-Path $Root 'dist\web\index.html'))) {
  Write-Host '未找到前端构建产物，正在构建（pnpm build）…'
  & pnpm build
  if ($LASTEXITCODE -ne 0) { throw '前端构建失败，请先修复后重试。' }
}

$stdout = Join-Path $LogDir 'server.out.log'
$stderr = Join-Path $LogDir 'server.err.log'
$entry = Join-Path $Root 'server\index.ts'
$proc = Start-Process -FilePath 'node' `
  -ArgumentList '--import', 'tsx', $entry `
  -WorkingDirectory $Root `
  -RedirectStandardOutput $stdout -RedirectStandardError $stderr `
  -WindowStyle Hidden -PassThru
$proc.Id | Set-Content -Path $PidFile -Encoding ascii

$ok = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Milliseconds 500
  if ($proc.HasExited) { break }
  try {
    $health = Invoke-RestMethod -Uri "$BaseUrl/healthz" -TimeoutSec 3
    if ($health.ok) { $ok = $true; break }
  } catch { }
}
if (-not $ok) {
  Write-Host '服务启动后健康检查未通过，最近日志：'
  if (Test-Path $stdout) { Get-Content $stdout -Encoding UTF8 -Tail 20 }
  if (Test-Path $stderr) { Get-Content $stderr -Encoding UTF8 -Tail 20 }
  throw '启动失败，请检查 logs/server.out.log 与 logs/server.err.log。'
}

Write-Host "✅ Web 管理后台已启动：$BaseUrl"
Write-Host '   登录方式：EADAF 单点登录（浏览器打开后点击“使用 EADAF 账号登录”；本机调试可用 /auth/dev-login，需 ALLOW_DEV_LOGIN=1）。'
Write-Host '   日志：logs/server.out.log；停止：.\stop.cmd'
