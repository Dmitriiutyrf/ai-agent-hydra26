Param()
Write-Output "Running lint-staged (PowerShell fallback)..."
npx lint-staged
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Output "Running npm run check..."
npm run check
exit $LASTEXITCODE
