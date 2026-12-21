# 停止 Web 管理后台（Windows / PowerShell）。
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$ErrorActionPreference = 'SilentlyContinue'
$Root = Split-Path -Parent $PSScriptRoot
$PidFile = Join-Path $Root '.state\server.pid'
$StateDir = Join-Path $Root '.state'
if (-not (Test-Path $PidFile)) {
  Write-Host '未发现 .state/server.pid，服务可能未运行。'
  exit 0
}
$pidValue = Get-Content $PidFile | Select-Object -First 1
if ($pidValue -and ($pidValue -match '^\d+$')) {
  $targets = Get-CimInstance Win32_Process -Filter "ProcessId = $pidValue" -ErrorAction SilentlyContinue
  foreach ($t in $targets) {
    $isOurServer = $t.CommandLine -and ($t.CommandLine -match '(?i)(server[\\/]index\.ts|dist[\\/]server[\\/]index\.mjs)')
    if ($isOurServer) {
      Stop-Process -Id ([int]$pidValue) -Force -ErrorAction SilentlyContinue
      Write-Host "已停止服务进程 PID $pidValue"
    } else {
      Write-Host "PID $pidValue 不是本项目的服务进程，未停止（请检查 .state/server.pid）。"
    }
  }
  # 清理可能由 tsx 派生的同命令子进程（仅匹配本项目路径）
  Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
    Where-Object {
      $_.CommandLine -and
      ($_.CommandLine -match '(?i)(server[\\/]index\.ts|dist[\\/]server[\\/]index\.mjs)') -and
      ($_.CommandLine -like '*feishu-laibao*' -or $_.CommandLine -like '*feishu-laibao*')
    } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
Write-Host '服务已停止。'
