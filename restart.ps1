<#
.SYNOPSIS
  Safely restarts the Sleigh or Nay game on Azure, back to an empty lobby.

.DESCRIPTION
  By default this restarts the App Service, retrying the restart call if Azure returns a transient error.
  It then waits until the new app process (not the old one) answers /healthz from the lobby several
  times in a row, so the game is ready when the script finishes. Restarting clears all votes, reveals,
  and players; participants must enter a nickname again to join the new game.

  Use -Soft to reset the game inside the running app instead, without a restart. That takes about a
  second and also sends participants back to the join screen.

.EXAMPLE
  .\restart.ps1

.EXAMPLE
  .\restart.ps1 -Soft -Confirm:$false
#>
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
  [string]$SubscriptionId = 'fb4cf10f-ef32-4e61-a05b-18af86e71cd7',
  [string]$ResourceGroup = 'rg-sleigh-or-nay',
  [string]$AppName,
  # Reset the game in place instead of restarting the App Service.
  [switch]$Soft,
  # How long to wait for the restarted app to be healthy.
  [int]$TimeoutSeconds = 240
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Invoke-Az {
  $output = & az @args
  if ($LASTEXITCODE -ne 0) { throw "az $($args[0..1] -join ' ') failed (exit code $LASTEXITCODE)." }
  return $output
}

function Get-Health([string]$BaseUrl) {
  try {
    $health = Invoke-RestMethod -Uri "$BaseUrl/healthz" -TimeoutSec 10 -Headers @{ 'Cache-Control' = 'no-cache' }
    if ($health -and $health.status -eq 'ok') { return $health }
  } catch {}
  return $null
}

function Get-BootId($Health) {
  if ($Health -and $Health.PSObject.Properties['bootId']) { return $Health.bootId }
  return $null
}

if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
  throw 'The Azure CLI (az) is not installed.'
}

$previous = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try { $signedIn = & az account show --query id -o tsv 2>$null } finally { $ErrorActionPreference = $previous }
if (-not $signedIn) { Invoke-Az login --output none }
Invoke-Az account set --subscription $SubscriptionId

if (-not $AppName) {
  $AppName = @(Invoke-Az webapp list --resource-group $ResourceGroup --query '[].name' -o tsv) | Select-Object -First 1
  if (-not $AppName) { throw "No web app found in $ResourceGroup. Run .\deploy.ps1 first." }
}
$hostName = Invoke-Az webapp show --name $AppName --resource-group $ResourceGroup --query defaultHostName -o tsv
$baseUrl = "https://$hostName"

$before = Get-Health $baseUrl
$current = if ($before) { "currently in phase '$($before.phase)'" } else { 'currently not responding' }
$action = if ($Soft) { 'Reset the game to an empty lobby (no restart)' } else { 'Restart the App Service (all votes and players are cleared)' }
if (-not $PSCmdlet.ShouldProcess("$AppName ($current)", $action)) { return }

if ($Soft) {
  $hostKey = Invoke-Az webapp config appsettings list --name $AppName --resource-group $ResourceGroup `
    --query "[?name=='HOST_KEY'].value | [0]" -o tsv
  if (-not $hostKey) { throw 'HOST_KEY app setting is missing. Run .\deploy.ps1 first.' }
  try {
    $result = Invoke-RestMethod -Method Post -Uri "$baseUrl/admin/reset" -Headers @{ 'X-Host-Key' = $hostKey } -TimeoutSec 30
  } catch {
    throw "Reset failed: $($_.Exception.Message). Run .\restart.ps1 without -Soft to restart the app instead."
  }
  if (-not $result.ok) { throw 'The app did not confirm the reset. Run .\restart.ps1 without -Soft instead.' }
  Write-Host "Game reset. $AppName is back in the lobby." -ForegroundColor Green
  Write-Host 'Participants were sent back to the join screen.'
  return
}

$oldBootId = Get-BootId $before
$restarted = $false
for ($attempt = 1; $attempt -le 3 -and -not $restarted; $attempt += 1) {
  Write-Host "Restarting $AppName (attempt $attempt of 3)..."
  try {
    Invoke-Az webapp restart --name $AppName --resource-group $ResourceGroup --output none
    $restarted = $true
  } catch {
    if ($attempt -eq 3) { throw "Azure would not restart $AppName. Wait a minute and run .\restart.ps1 again." }
    Write-Warning "Restart request failed ($($_.Exception.Message)). Retrying in 15 seconds..."
    Start-Sleep -Seconds 15
  }
}

Write-Host 'Waiting for the app to come back online...'
# Require a few consecutive healthy answers from the new process, since the first answers after a
# restart can still come from the old container or fail while the new one warms up.
$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
$healthyInARow = 0
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 5
  $health = Get-Health $baseUrl
  $bootId = Get-BootId $health
  $isNewProcess = if ($oldBootId) { $bootId -and $bootId -ne $oldBootId } else { $true }
  if ($health -and $health.phase -eq 'lobby' -and $isNewProcess) { $healthyInARow += 1 } else { $healthyInARow = 0 }
  if ($healthyInARow -ge 3) {
    Write-Host "Restarted. $AppName is healthy and in the lobby." -ForegroundColor Green
    Write-Host 'Refresh the host page. Participants must enter a nickname again to join the new game.'
    return
  }
}

Write-Warning "$AppName did not report a healthy lobby within $TimeoutSeconds seconds. Check $baseUrl/healthz shortly, or view logs with: az webapp log tail -n $AppName -g $ResourceGroup"
exit 1
