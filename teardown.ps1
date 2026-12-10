<#
.SYNOPSIS
  Deletes the Sleigh or Nay resource group (App Service plan + web app) to stop billing.

.EXAMPLE
  .\teardown.ps1

.EXAMPLE
  .\teardown.ps1 -Confirm:$false
#>
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
  [string]$SubscriptionId = 'fb4cf10f-ef32-4e61-a05b-18af86e71cd7',
  [string]$ResourceGroup = 'rg-sleigh-or-nay'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Invoke-Az {
  $output = & az @args
  if ($LASTEXITCODE -ne 0) { throw "az $($args[0..1] -join ' ') failed (exit code $LASTEXITCODE)." }
  return $output
}

if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
  throw 'The Azure CLI (az) is not installed.'
}

$previous = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try { $signedIn = & az account show --query id -o tsv 2>$null } finally { $ErrorActionPreference = $previous }
if (-not $signedIn) { Invoke-Az login --output none }
Invoke-Az account set --subscription $SubscriptionId

if ((Invoke-Az group exists --name $ResourceGroup) -ne 'true') {
  Write-Host "Resource group $ResourceGroup does not exist. Nothing to delete."
  return
}

if ($PSCmdlet.ShouldProcess($ResourceGroup, 'Delete resource group and everything in it')) {
  Write-Host "Deleting $ResourceGroup (this can take a few minutes)..."
  Invoke-Az group delete --name $ResourceGroup --yes --output none
  Write-Host "Deleted $ResourceGroup. Billing for Sleigh or Nay has stopped." -ForegroundColor Green
}
