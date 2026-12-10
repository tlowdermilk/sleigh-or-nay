<#
.SYNOPSIS
  Creates (or updates) the Azure resources for Sleigh or Nay and deploys the app.

.DESCRIPTION
  Safe to re-run, for example after editing questions.json. Each deploy restarts the app, which
  resets all in-memory votes, so don't redeploy in the middle of the game.

  Prints the participant URL and the host URL (which contains the secret host key).

.EXAMPLE
  .\deploy.ps1

.EXAMPLE
  .\deploy.ps1 -Location eastus -NewHostKey
#>
[CmdletBinding()]
param(
  [string]$SubscriptionId = 'fb4cf10f-ef32-4e61-a05b-18af86e71cd7',
  [string]$ResourceGroup = 'rg-sleigh-or-nay',
  # Region for new resources. If the plan fails with a quota error, try another region (eastus2, centralus, ...).
  [string]$Location = 'westus3',
  [string]$PlanName = 'asp-sleigh-or-nay',
  [string]$AppName,
  [string]$Runtime = 'NODE:24-lts',
  # Generate a new host key instead of reusing the existing one.
  [switch]$NewHostKey
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$tags = 'app=sleigh-or-nay'

function Write-Step([string]$Message) {
  Write-Host "`n==> $Message" -ForegroundColor Cyan
}

# Runs az and throws on failure. Only the first two arguments are echoed so secrets never reach the console.
function Invoke-Az {
  $output = & az @args
  if ($LASTEXITCODE -ne 0) { throw "az $($args[0..1] -join ' ') failed (exit code $LASTEXITCODE)." }
  return $output
}

# Runs az and returns $null instead of failing (used for existence probes).
function Get-AzOutput {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $output = & az @args 2>$null } finally { $ErrorActionPreference = $previous }
  if ($LASTEXITCODE -ne 0) { return $null }
  return $output
}

function New-HostKey {
  $bytes = New-Object byte[] 12
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return -join ($bytes | ForEach-Object { $_.ToString('x2') })
}

function New-DeploymentZip([string]$Root, [string[]]$Items, [string]$DeployId) {
  # Stage the app with production dependencies installed so the zip runs as-is (no remote build).
  $stage = Join-Path ([IO.Path]::GetTempPath()) "sleigh-or-nay-stage-$([guid]::NewGuid().ToString('N'))"
  $stage = (New-Item -ItemType Directory -Path $stage).FullName
  try {
    foreach ($item in $Items) {
      $fullPath = Join-Path $Root $item
      if (-not (Test-Path $fullPath)) { throw "Missing required file or folder: $item" }
      Copy-Item -LiteralPath $fullPath -Destination $stage -Recurse
    }
    Set-Content -LiteralPath (Join-Path $stage 'deploy-id.txt') -Value $DeployId -NoNewline -Encoding ascii
    Push-Location $stage
    try {
      & npm ci --omit=dev --no-audit --no-fund --loglevel=error | Out-Host
      if ($LASTEXITCODE -ne 0) { throw "npm ci failed (exit code $LASTEXITCODE)." }
    } finally {
      Pop-Location
    }

    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $zipPath = Join-Path ([IO.Path]::GetTempPath()) "sleigh-or-nay-$([guid]::NewGuid().ToString('N')).zip"
    $zip = [IO.Compression.ZipFile]::Open($zipPath, [IO.Compression.ZipArchiveMode]::Create)
    try {
      foreach ($file in Get-ChildItem -LiteralPath $stage -Recurse -File -Force) {
        # Forward slashes are required for the zip to extract correctly on Linux.
        $entryName = $file.FullName.Substring($stage.Length).TrimStart('\', '/') -replace '\\', '/'
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $entryName)
      }
    } finally {
      $zip.Dispose()
    }
    return $zipPath
  } finally {
    Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
  }
}

$root = $PSScriptRoot

if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
  throw 'The Azure CLI (az) is not installed. Install it from https://aka.ms/installazurecliwindows and re-run.'
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  throw 'Node.js (with npm) is not installed. Install Node.js 20 or later from https://nodejs.org and re-run.'
}

Write-Step 'Validating questions.json'
& node -e "require(process.argv[1]).validateQuestions(require(process.argv[2])); console.log('questions.json looks good.')" `
  (Join-Path $root 'src/game.js') (Join-Path $root 'questions.json')
if ($LASTEXITCODE -ne 0) { throw 'questions.json is invalid. Fix the error above and re-run.' }

Write-Step 'Checking Azure sign-in'
if (-not (Get-AzOutput account show --query id -o tsv)) {
  Invoke-Az login --output none
}
Invoke-Az account set --subscription $SubscriptionId
$subscriptionName = Invoke-Az account show --query name -o tsv
Write-Host "Using subscription: $subscriptionName ($SubscriptionId)"

Write-Step "Ensuring resource group $ResourceGroup"
if (-not (Get-AzOutput group show --name $ResourceGroup --query id -o tsv)) {
  Invoke-Az group create --name $ResourceGroup --location $Location --tags $tags --output none
}

Write-Step "Ensuring App Service plan $PlanName (Linux, B1)"
if (-not (Invoke-Az appservice plan list --resource-group $ResourceGroup --query "[?name=='$PlanName'].id" -o tsv)) {
  Invoke-Az appservice plan create --name $PlanName --resource-group $ResourceGroup --location $Location `
    --is-linux --sku B1 --number-of-workers 1 --tags $tags --output none
}

if (-not $AppName) {
  $AppName = @(Invoke-Az webapp list --resource-group $ResourceGroup --query '[].name' -o tsv) | Select-Object -First 1
}
if (-not $AppName) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { $hash = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes("$SubscriptionId/$ResourceGroup")) } finally { $sha.Dispose() }
  $AppName = 'sleigh-or-nay-' + (-join ($hash[0..2] | ForEach-Object { $_.ToString('x2') }))
}

Write-Step "Ensuring web app $AppName ($Runtime)"
if (-not (Invoke-Az webapp list --resource-group $ResourceGroup --query "[?name=='$AppName'].name" -o tsv)) {
  Invoke-Az webapp create --name $AppName --resource-group $ResourceGroup --plan $PlanName `
    --runtime $Runtime --tags $tags --output none
}

Write-Step 'Configuring web app (WebSockets, Always On, HTTPS only)'
Invoke-Az webapp config set --name $AppName --resource-group $ResourceGroup `
  --web-sockets-enabled true --always-on true --min-tls-version 1.2 --ftps-state Disabled `
  --startup-file 'npm start' --output none
Invoke-Az webapp update --name $AppName --resource-group $ResourceGroup --https-only true --output none

$currentSettings = @{}
$settingsJson = Invoke-Az webapp config appsettings list --name $AppName --resource-group $ResourceGroup -o json
foreach ($setting in (($settingsJson -join "`n") | ConvertFrom-Json)) { $currentSettings[$setting.name] = $setting.value }

$hostKey = if ($NewHostKey) { $null } else { $currentSettings['HOST_KEY'] }
if (-not $hostKey) {
  Write-Host 'Generating a new host key.'
  $hostKey = New-HostKey
}
$desiredSettings = [ordered]@{
  HOST_KEY = $hostKey
  # node_modules ships in the zip, so skip the remote build.
  SCM_DO_BUILD_DURING_DEPLOYMENT = 'false'
  NODE_ENV = 'production'
}
# Only write settings when they change, because each write restarts the app and the deployment service.
if (@($desiredSettings.Keys | Where-Object { $currentSettings[$_] -cne $desiredSettings[$_] }).Count -gt 0) {
  Invoke-Az webapp config appsettings set --name $AppName --resource-group $ResourceGroup --output none `
    --settings @($desiredSettings.Keys | ForEach-Object { "$_=$($desiredSettings[$_])" })
}

Write-Step 'Packaging and deploying (this can take a few minutes)'
$deployId = [guid]::NewGuid().ToString('N')
$zipPath = New-DeploymentZip -Root $root -DeployId $deployId `
  -Items @('package.json', 'package-lock.json', 'server.js', 'questions.json', 'src', 'public')
try {
  $maxAttempts = 3
  for ($attempt = 1; ; $attempt++) {
    try {
      # --clean replaces everything in wwwroot. Startup is checked below with /healthz because
      # the CLI's own startup tracking can keep polling long after the site is up.
      Invoke-Az webapp deploy --name $AppName --resource-group $ResourceGroup --src-path $zipPath --type zip `
        --clean true --track-status false --output none
      break
    } catch {
      if ($attempt -ge $maxAttempts) { throw }
      Write-Warning "Deploy attempt $attempt failed (the deployment service may still be restarting). Retrying in 30 seconds..."
      Start-Sleep -Seconds 30
    }
  }
} finally {
  Remove-Item $zipPath -ErrorAction SilentlyContinue
}

$hostName = Invoke-Az webapp show --name $AppName --resource-group $ResourceGroup --query defaultHostName -o tsv
$baseUrl = "https://$hostName"

Write-Step 'Waiting for the new version to start'
$healthy = $false
for ($attempt = 1; $attempt -le 36; $attempt++) {
  try {
    $health = Invoke-RestMethod -Uri "$baseUrl/healthz" -TimeoutSec 20
    if ($health.status -eq 'ok' -and $health.deployId -eq $deployId) { $healthy = $true; break }
  } catch {
    # Still restarting, or the previous version (without deployId) is still serving.
  }
  Start-Sleep -Seconds 10
}
if ($healthy) {
  Write-Host "Healthy: $($health.questions) questions loaded." -ForegroundColor Green
} else {
  Write-Warning "The app did not report healthy yet. Check $baseUrl/healthz in a minute, or view logs with: az webapp log tail -n $AppName -g $ResourceGroup"
}

Write-Host ''
Write-Host 'Sleigh or Nay is deployed!' -ForegroundColor Green
Write-Host "  Participants (share in Teams chat): $baseUrl/"
Write-Host "  Host (keep private):                $baseUrl/host?key=$hostKey"
Write-Host ''
Write-Host 'When the event is over, run .\teardown.ps1 to delete everything and stop billing.'
