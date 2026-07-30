[CmdletBinding()]
param(
    [ValidateRange(1, 5)]
    [int]$MaxAttempts = 3
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$repoRoot = Split-Path -Parent $PSScriptRoot
$packageLock = Join-Path $repoRoot "package-lock.json"

if (-not (Test-Path -LiteralPath $packageLock)) {
    Write-Output "No package-lock.json found; dependency restoration is not required yet."
    exit 0
}

Push-Location $repoRoot
try {
    for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
        & npm ci --ignore-scripts --prefer-offline --no-audit --no-fund
        if ($LASTEXITCODE -eq 0) {
            Write-Output "Dependencies restored on attempt $attempt."
            exit 0
        }

        if ($attempt -lt $MaxAttempts) {
            $delay = [math]::Pow(2, $attempt)
            Write-Warning "Dependency restore attempt $attempt failed. Retrying in $delay seconds."
            Start-Sleep -Seconds $delay
        }
    }

    throw "Dependency restoration failed after $MaxAttempts attempts."
} finally {
    Pop-Location
}
