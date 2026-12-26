$root = $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$python = Join-Path $backend ".venv\Scripts\python.exe"

Start-Process powershell -ArgumentList "-NoExit", "-Command", "& { Set-Location -LiteralPath '$backend'; & '$python' -m uvicorn app.main:app --port 8000 }"

Set-Location -LiteralPath $frontend
npm run dev
