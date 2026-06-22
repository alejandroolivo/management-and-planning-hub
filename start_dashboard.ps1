$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppUrl = "http://127.0.0.1:8000"
$HealthUrl = "$AppUrl/api/health"

function Test-AppIsRunning {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $HealthUrl -TimeoutSec 1
        return $response.StatusCode -eq 200
    }
    catch {
        return $false
    }
}

Set-Location $ProjectRoot

if (-not (Test-AppIsRunning)) {
    Start-Process -FilePath "python" `
        -ArgumentList "-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", "8000" `
        -WorkingDirectory $ProjectRoot `
        -WindowStyle Minimized

    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        if (Test-AppIsRunning) {
            break
        }
        Start-Sleep -Milliseconds 500
    }
}

Start-Process $AppUrl
