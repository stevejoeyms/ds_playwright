# Point the connection component and the DSH plugin at an extracted browser payload.
param([Parameter(Mandatory)][string]$BrowserRoot)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$BrowserRoot = (Resolve-Path -LiteralPath $BrowserRoot).Path
$node = Join-Path $BrowserRoot 'node/node.exe'
$cli = Join-Path $BrowserRoot 'vendor/node_modules/@playwright/mcp/cli.js'
foreach ($f in $node, $cli) {
    if (!(Test-Path -LiteralPath $f -PathType Leaf)) { throw "Missing browser payload: $f" }
}

# 1) Launcher configuration (standalone mode, no plugin required).
$config = [ordered]@{ node = $node; cli = $cli }
[IO.File]::WriteAllText((Join-Path $root 'runtime.json'), ($config | ConvertTo-Json))

# 2) Plugin configuration: the plugin registers the MCP server by itself.
$home_ = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
if (!(Test-Path -LiteralPath $home_)) { throw "DSH home not found: $home_" }
[IO.File]::WriteAllText((Join-Path $home_ 'playwrightme.json'), ($config | ConvertTo-Json))
Write-Host "wrote runtime.json and $home_\playwrightme.json"
Write-Host "Next: install the plugin, then paste the token under the left sidebar '浏览器连接' panel."
