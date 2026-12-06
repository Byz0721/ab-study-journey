param(
    [ValidateSet("antigravity", "codex", "dsh", "claude", "cursor", "all", "web", "")]
    [string]$Client = "",
    [string]$Dir = ""
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Py = (Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $Py) { $Py = (Get-Command python3 -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
if (-not $Py) {
    Write-Error "Python 3.10+ not found on PATH. Please install Python 3.10+ or uv first."
    exit 1
}

$ArgsList = @("$Root\install.py")
if ($Client) { $ArgsList += @("--client", $Client) }
if ($Dir) { $ArgsList += @("--dir", $Dir) }

& $Py @ArgsList
