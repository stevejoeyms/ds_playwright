[CmdletBinding()]
param([switch]$VerifyOnly)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Assert-Hash($Path, $Expected) {
    if ($Expected -notmatch '^[0-9a-f]{64}$' -or (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Expected) {
        throw "Checksum mismatch: $Path"
    }
}
function Get-Desktop($ExpectedThumbprint) {
    $record = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\1bf39983-50d0-5fe0-9ef4-cece76f67c5e' -ErrorAction SilentlyContinue
    if (-not $record) { return }
    if ($record.Publisher -ne 'Hangzhou DeepSeek Artificial Intelligence Co., Ltd.') { throw 'Unexpected Desktop publisher.' }
    $exe = Join-Path $record.InstallLocation 'DeepSeek Harness.exe'
    $cli = Join-Path $record.InstallLocation 'resources/runtime/cli/bin/dsh.cmd'
    if (!(Test-Path -LiteralPath $exe -PathType Leaf) -or !(Test-Path -LiteralPath $cli -PathType Leaf)) { throw 'Desktop installation incomplete. Ask IT to repair it.' }
    $sig = Get-AuthenticodeSignature -LiteralPath $exe
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Thumbprint -ne $ExpectedThumbprint) { throw 'Installed Desktop signature could not be verified.' }
    return @{Exe=$exe; Cli=$cli; Version=(Get-Item -LiteralPath $exe).VersionInfo.FileVersion}
}
function Assert-DesktopClosed($App) {
    # Do not kill a process or interrupt active work.
    $running = @(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue | Where-Object { !$_.Path -or $_.Path -eq $App.Exe })
    if ($running.Count) { throw 'DeepSeek Harness is still running. Quit it from the Windows tray, then rerun Install-Team.cmd.' }
}
function Copy-Pinned($From, $To, $Hash) {
    if (!(Test-Path -LiteralPath $To)) { Copy-Item -LiteralPath $From -Destination $To }
    Assert-Hash $To $Hash
}
try {
    if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -or [Environment]::OSVersion.Platform -ne 'Win32NT') { throw 'Requires Windows x64.' }
    $m = Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $PSScriptRoot 'release.json') | ConvertFrom-Json
    $parts = @{}
    foreach ($c in $m.components) {
        if ($parts.ContainsKey($c.id) -or $c.file -notmatch '^[a-zA-Z0-9][a-zA-Z0-9._-]+$') { throw 'Invalid component record.' }
        $p = Join-Path $PSScriptRoot ('components/' + $c.file)
        Assert-Hash $p $c.sha256
        $parts[$c.id] = $c
    }
    $desktop = $parts.desktop; $browser = $parts.browser; $plugin = $parts.plugin
    if ($parts.Count -ne 4 -or !$desktop -or !$browser -or !$plugin -or !$parts.skill) { throw 'Unexpected component set.' }
    $skillRefs = @()
    if ($parts.skill.PSObject.Properties['references'] -and $parts.skill.references) {
        foreach ($ref in $parts.skill.references) {
            if ($ref.file -notmatch '^[a-zA-Z0-9][a-zA-Z0-9._-]+$' -or $ref.target -notmatch '^[a-zA-Z0-9][a-zA-Z0-9._-]+$') { throw 'Invalid skill reference record.' }
            $refSrc = Join-Path $PSScriptRoot ('components/' + $ref.file)
            Assert-Hash $refSrc $ref.sha256
            $skillRefs += @{ Src = $refSrc; Target = $ref.target }
        }
    }
    $installer = Join-Path $PSScriptRoot ('components/' + $desktop.file)
    $signature = Get-AuthenticodeSignature -LiteralPath $installer
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $desktop.signer_thumbprint) { throw 'Official installer signature could not be verified. Ask IT; do not bypass policy.' }
    if ((Get-Item -LiteralPath $installer).VersionInfo.ProductVersion -ne $m.target_dsh) { throw 'Installer version mismatch.' }
    Write-Host '制品哈希与官方安装器签名验证通过。'
    if ($VerifyOnly) { return }
    $app = Get-Desktop $desktop.signer_thumbprint
    if (!$app) {
        Write-Host '请按官方安装窗口提示完成安装。'
        $proc = Start-Process -FilePath $installer -PassThru
        $proc.WaitForExit()
        if ($proc.ExitCode -ne 0) { throw "Official installer returned $($proc.ExitCode)." }
        $app = Get-Desktop $desktop.signer_thumbprint
        if (!$app) { throw 'Desktop was not registered for this Windows user.' }
    }
    if ($app.Version -ne $m.target_dsh) { throw "Installed Desktop is $($app.Version), expected $($m.target_dsh). This package does not upgrade or downgrade Desktop automatically." }
    $dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
    if (![IO.Path]::IsPathRooted($dshHome)) { throw 'DSH_HOME must be an absolute path.' }
    $profilePkgPath = Join-Path $dshHome 'profiles/desktop/package.json'
    if (!(Test-Path -LiteralPath $profilePkgPath -PathType Leaf)) {
        if (!(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)) { Start-Process -FilePath $app.Exe }
        Write-Host '首次运行：等 DSH 窗口打开，可暂不配置模型。然后从右下角托盘退出 DSH，再回到这里。'
        [void](Read-Host '退出后按 Enter 继续')
        if (!(Test-Path -LiteralPath $profilePkgPath -PathType Leaf)) { throw 'Desktop profile not initialized. Confirm DSH_HOME and rerun.' }
    } elseif (Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue) {
        Write-Host '请先保存工作，并从右下角托盘退出 DSH（只关闭窗口不够）。'
        [void](Read-Host '退出后按 Enter 继续')
    }
    Assert-DesktopClosed $app
    $ver = (& $app.Cli --version | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $ver -ne $m.target_dsh) { throw 'Bundled DSH CLI version check failed.' }
    $state = Join-Path $env:LOCALAPPDATA 'DSH-Team-Edition'
    $payloads = Join-Path $state 'payloads'
    $runRoot = Join-Path $state ('browser/' + $browser.sha256)
    $runtimeConfig = Join-Path $dshHome 'playwrightme.json'
    $skillDir = Join-Path $dshHome 'skills/team-browser-workflow'
    $skillPath = Join-Path $skillDir 'SKILL.md'
    $skillStamp = Join-Path $state 'skill.sha256'
    if (Test-Path -LiteralPath $skillPath) {
        $existing = (Get-FileHash -LiteralPath $skillPath).Hash
        if ($existing -ne $parts.skill.sha256 -and (!(Test-Path -LiteralPath $skillStamp) -or ([IO.File]::ReadAllText($skillStamp)).Trim() -ne $existing)) { throw 'A user-owned Skill conflicts; no overwrite was made.' }
    }
    if (Test-Path -LiteralPath (Join-Path $dshHome 'skills/team-browser-workflow.md')) { throw 'A same-name flat Skill conflicts; no overwrite was made.' }
    $keepRuntime = Test-Path -LiteralPath $runtimeConfig
    if ($keepRuntime) {
        try {
            $old = Get-Content -Raw -LiteralPath $runtimeConfig | ConvertFrom-Json
        } catch {
            throw 'Existing playwrightme.json is invalid JSON; inspect or remove it before retrying.'
        }
        if (-not $old -or -not $old.PSObject.Properties['node'] -or -not $old.PSObject.Properties['cli'] -or -not ($old.node -is [string]) -or -not ($old.cli -is [string])) {
            throw 'Existing playwrightme.json is missing required node/cli fields; inspect or remove it before retrying.'
        }
        if ($old.node -ceq (Join-Path $runRoot 'node/node.exe') -and $old.cli -ceq (Join-Path $runRoot 'vendor/node_modules/@playwright/mcp/cli.js')) { $keepRuntime = $false }
        # A path issued by this installer may be upgraded, but not a personal setup.
        $browserBase = [regex]::Escape((Join-Path $state 'browser'))
        $nodeSuffix = [regex]::Escape((Join-Path 'node' 'node.exe'))
        $cliSuffix = [regex]::Escape((Join-Path 'vendor' 'node_modules/@playwright/mcp/cli.js').Replace('/','\'))
        $match = [regex]::Match([string]$old.node, '^'+$browserBase+'\\([a-f0-9]{64})\\'+$nodeSuffix+'$', 'IgnoreCase')
        if ($match.Success -and $old.cli -match ('^'+$browserBase+'\\'+$match.Groups[1].Value+'\\'+$cliSuffix+'$')) { $keepRuntime = $false }
    }
    New-Item -Force -ItemType Directory $payloads,(Split-Path -Parent $runRoot) | Out-Null
    $pluginPath = Join-Path $payloads $plugin.file
    Copy-Pinned (Join-Path $PSScriptRoot ('components/' + $plugin.file)) $pluginPath $plugin.sha256
    if (!(Test-Path -LiteralPath $runRoot)) {
        $staging = $runRoot + '.stage-' + [guid]::NewGuid().ToString('N')
        try {
            Expand-Archive -LiteralPath (Join-Path $PSScriptRoot ('components/' + $browser.file)) -DestinationPath $staging
            if ([IO.Path]::GetFullPath($staging) -ne (Resolve-Path -LiteralPath $staging).Path -or (Test-Path -LiteralPath $runRoot)) { throw 'Runtime staging path changed.' }
            Move-Item -LiteralPath $staging -Destination $runRoot
        } catch {
            if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue }
            throw
        }
    }
    $node = Join-Path $runRoot 'node/node.exe'
    $entry = Join-Path $runRoot 'vendor/node_modules/@playwright/mcp/cli.js'
    if (!(Test-Path -LiteralPath $node -PathType Leaf) -or !(Test-Path -LiteralPath $entry -PathType Leaf)) { throw 'Playwright runtime incomplete.' }
    $pkg = Get-Content -Raw -LiteralPath $profilePkgPath | ConvertFrom-Json
    $dep = $null
    if ($pkg -and $pkg.PSObject.Properties['dependencies'] -and $pkg.dependencies) { $dep = $pkg.dependencies.PSObject.Properties[$plugin.package] }
    $alreadyManaged = $false
    if ($dep -and ($dep.Value -is [string]) -and $dep.Value.StartsWith('file:')) {
        $ref = $dep.Value.Substring(5).Replace('/', '\')
        $refFull = [IO.Path]::GetFullPath([IO.Path]::Combine((Split-Path -Parent $profilePkgPath), $ref))
        $alreadyManaged = ($refFull -eq $pluginPath)
    }
    $installedManifest = Join-Path (Split-Path -Parent $profilePkgPath) ('node_modules/' + $plugin.package + '/package.json')
    if ($alreadyManaged) {
        $alreadyManaged = (Test-Path -LiteralPath $installedManifest -PathType Leaf) -and ((Get-Content -Encoding UTF8 -Raw -LiteralPath $installedManifest | ConvertFrom-Json).version -eq $plugin.version)
    }
    if (!$alreadyManaged) {
        Assert-DesktopClosed $app
        & $app.Cli plugin --profile desktop add $pluginPath --offline --ignore-scripts
        if ($LASTEXITCODE -ne 0) { throw 'DSH plugin installation failed. No online fallback was attempted.' }
    }
    if (!(Test-Path -LiteralPath $installedManifest -PathType Leaf) -or (Get-Content -Encoding UTF8 -Raw -LiteralPath $installedManifest | ConvertFrom-Json).version -ne $plugin.version) { throw 'The installed plugin is missing or has an unexpected version.' }
    $current = Get-Content -Encoding UTF8 -Raw -LiteralPath $profilePkgPath | ConvertFrom-Json
    $bundles = $null
    if ($current -and $current.PSObject.Properties['dsh'] -and $current.dsh -and $current.dsh.PSObject.Properties['profile'] -and $current.dsh.profile -and $current.dsh.profile.PSObject.Properties['bundles']) {
        $bundles = $current.dsh.profile.bundles
    }
    $selected = @($bundles) -contains $plugin.package
    if (!$keepRuntime) {
        [IO.File]::WriteAllText($runtimeConfig, (@{node=$node;cli=$entry} | ConvertTo-Json))
    } else { Write-Host '已保留你原有的 Playwright 运行时配置。' }
    New-Item -Force -ItemType Directory $skillDir | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot ('components/' + $parts.skill.file)) -Destination $skillPath -Force
    if ($skillRefs.Count -gt 0) {
        $refsDir = Join-Path $skillDir 'references'
        New-Item -Force -ItemType Directory $refsDir | Out-Null
        foreach ($ref in $skillRefs) {
            Copy-Item -LiteralPath $ref.Src -Destination (Join-Path $refsDir $ref.Target) -Force
        }
    }
    [IO.File]::WriteAllText($skillStamp, $parts.skill.sha256)
    Write-Host '部署完毕。打开 DSH → 设置 → 浏览器连接。' -ForegroundColor Green
    if (!$selected) { Write-Host '插件当前未启用；保留了原状态，请在 DSH「插件」中启用。' -ForegroundColor Yellow }
    Start-Process -FilePath $app.Exe
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
