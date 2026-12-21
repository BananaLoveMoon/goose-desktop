# import-taskbar.ps1
# 将 Windows 任务栏的固定程序导入为 Goose Desktop 的 Dock 固定项。
# 只读取快捷方式，不修改系统任务栏，不依赖任何第三方专有代码。

$ErrorActionPreference = 'SilentlyContinue'

Write-Host "=== Goose Desktop - 导入 Windows 任务栏固定项 ==="

# Windows 任务栏固定项目录
$taskbarDir = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
$userData   = Join-Path $env:LOCALAPPDATA 'goose-desktop'
$outFile    = Join-Path $userData 'pins.json'

if (-not (Test-Path $taskbarDir)) {
    Write-Host "未找到任务栏固定项目录: $taskbarDir"
    exit 1
}

# 解析 .lnk 目标（用系统 Shell 的原生能力）
$shell = New-Object -ComObject WScript.Shell
$pins = @()

Get-ChildItem -LiteralPath $taskbarDir -Filter '*.lnk' -File | ForEach-Object {
    $lnk = $_
    try {
        $sc = $shell.CreateShortcut($lnk.FullName)
        $target = $sc.TargetPath
        $name = [System.IO.Path]::GetFileNameWithoutExtension($lnk.Name)
        $match = ''
        if ($target -and (Test-Path $target)) {
            $match = [System.IO.Path]::GetFileNameWithoutExtension($target).ToLower()
        }
        $pins += [ordered]@{
            name         = $name
            path         = $lnk.FullName
            matchProcess = $match
        }
        Write-Host ("  + {0} -> {1}" -f $name, $target)
    } catch {
        Write-Host ("  ! 跳过 {0}" -f $lnk.Name)
    }
}

if (-not (Test-Path $userData)) {
    New-Item -ItemType Directory -Path $userData -Force | Out-Null
}

# 合并已有固定项（按 path 去重）
$existing = @()
if (Test-Path $outFile) {
    $existing = Get-Content $outFile -Raw | ConvertFrom-Json
}
$all = @()
$seen = @{}
foreach ($p in ($existing + $pins)) {
    if (-not $seen.ContainsKey($p.path)) {
        $seen[$p.path] = $true
        $all += $p
    }
}

$all | ConvertTo-Json -Depth 4 | Set-Content $outFile -Encoding UTF8
Write-Host ""
Write-Host ("完成：共 {0} 个固定项已写入 {1}" -f $all.Count, $outFile)
Write-Host "重启 Goose Desktop 或点击托盘'重载 Dock'生效。"
