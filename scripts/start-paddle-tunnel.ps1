[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$SshTarget,

    [Parameter(Mandatory = $true)]
    [string]$IdentityFile,

    [ValidateRange(1024, 65535)]
    [int]$LocalPort = 18100,

    [ValidateRange(1024, 65535)]
    [int]$RemotePort = 18100,

    [ValidateRange(1, 300)]
    [int]$ReconnectDelaySeconds = 5,

    [Parameter(DontShow = $true)]
    [switch]$Monitor
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$resolvedIdentity = (Resolve-Path -LiteralPath $IdentityFile).Path
$ssh = Get-Command ssh -ErrorAction Stop
function Get-SshArguments {
    return @(
    "-N",
    "-L", "127.0.0.1:${LocalPort}:127.0.0.1:${RemotePort}",
    "-i", $resolvedIdentity,
    "-o", "BatchMode=yes",
    "-o", "StrictHostKeyChecking=yes",
    "-o", "ExitOnForwardFailure=yes",
    "-o", "ServerAliveInterval=30",
    "-o", "ServerAliveCountMax=3",
    $SshTarget
    )
}

if ($Monitor) {
    while ($true) {
        $sshArguments = Get-SshArguments
        & $ssh.Source @sshArguments
        Start-Sleep -Seconds $ReconnectDelaySeconds
    }
}

$occupied = Get-NetTCPConnection -LocalAddress 127.0.0.1 `
    -LocalPort $LocalPort -State Listen -ErrorAction SilentlyContinue
if ($occupied) {
    throw "Local port $LocalPort is already in use."
}

$monitorArguments = @(
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", $PSCommandPath,
    "-SshTarget", $SshTarget,
    "-IdentityFile", $resolvedIdentity,
    "-LocalPort", $LocalPort,
    "-RemotePort", $RemotePort,
    "-ReconnectDelaySeconds", $ReconnectDelaySeconds,
    "-Monitor"
)
$process = Start-Process -FilePath (Get-Command powershell -ErrorAction Stop).Source `
    -ArgumentList $monitorArguments `
    -WindowStyle Hidden `
    -PassThru

$listener = $null
foreach ($attempt in 1..40) {
    Start-Sleep -Milliseconds 250
    $process.Refresh()
    if ($process.HasExited) {
        throw "SSH tunnel monitor failed to start (exit code $($process.ExitCode))."
    }
    $listener = Get-NetTCPConnection -LocalAddress 127.0.0.1 `
        -LocalPort $LocalPort -State Listen -ErrorAction SilentlyContinue
    if ($listener) {
        break
    }
}
if (-not $listener) {
    Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
    throw "SSH tunnel did not start listening within 10 seconds."
}

[pscustomobject]@{
    Ok = $true
    MonitorProcessId = $process.Id
    SshProcessId = $listener.OwningProcess
    LocalUrl = "http://127.0.0.1:$LocalPort"
    ReconnectDelaySeconds = $ReconnectDelaySeconds
}
