# 查看 Web 管理后台状态（Windows / PowerShell）。
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$ErrorActionPreference = 'SilentlyContinue'
$Root = Split-Path -Parent $PSScriptRoot
$PidFile = Join-Path $Root '.state\server.pid'
$Port = 6099
if (Test-Path (Join-Path $Root '.env')) {
  $line = Get-Content (Join-Path $Root '.env') | Where-Object { $_ -match '^\s*PORT\s*=' } | Select-Object -First 1
  if ($line) { $Port = [int](($line -split '=', 2)[1].Trim()) }
}
if (Test-Path $PidFile) {
  $pidText = Get-Content $PidFile | Select-Object -First 1
  Write-Host "PID 文件：$pidText"
} else {
  Write-Host 'PID 文件：（无）'
}
$listen = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($listen) { Write-Host "端口 ${Port} 监听：是" } else { Write-Host "端口 ${Port} 监听：否" }
try {
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/healthz" -TimeoutSec 5
  Write-Host ("健康检查：ok={0}  EADAF={1}  version={2}  time={3}" -f $health.ok, $health.eadaf.reachable, $health.version, $health.time)
} catch {
  Write-Host '健康检查：无法连接'
}
