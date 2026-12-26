# Shared by deploy.ps1 and destroy.ps1.
$ErrorActionPreference = 'Stop'
$OutputEncoding = New-Object Text.ASCIIEncoding # no BOM in front of the piped registry password
$Region = 'us-east-1'
$Root = Split-Path $PSScriptRoot
$env:AWS_DEFAULT_REGION = $Region
$env:AWS_PAGER = ''

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`nERROR: $text" -ForegroundColor Red; exit 1 }

# Runs a program and stops the script if it fails.
function Invoke-Native([scriptblock]$command) {
  & $command
  if ($LASTEXITCODE -ne 0) { Fail "command failed: $command" }
}

# Runs a program silently and says if it worked.
function Test-Native([scriptblock]$command) {
  $ErrorActionPreference = 'Continue'
  & $command 2>&1 | Out-Null
  return $LASTEXITCODE -eq 0
}

function Get-LabAccount {
  if (-not (Test-Native { aws sts get-caller-identity })) {
    Fail 'AWS refuses the credentials: start the lab and copy the new ones (AWS Details > AWS CLI) into ~/.aws/credentials.'
  }
  return aws sts get-caller-identity --query Account --output text
}

function Initialize-Stack($name, $bucket) {
  Invoke-Native { terraform "-chdir=$PSScriptRoot\$name" init '-input=false' -reconfigure "-backend-config=bucket=$bucket" } | Out-Null
}

# Hash of the files Git knows in a folder, including changes not committed yet.
function Get-SourceHash($folder) {
  $files = Invoke-Native { git -C $Root -c core.quotepath=off ls-files --cached --others --exclude-standard -- $folder } |
    Sort-Object -Unique | Where-Object { Test-Path -LiteralPath (Join-Path $Root $_) }
  $lines = $files | ForEach-Object { "$_ " + (Get-FileHash -LiteralPath (Join-Path $Root $_)).Hash }
  $stream = New-Object IO.MemoryStream (, [Text.Encoding]::UTF8.GetBytes($lines -join "`n"))
  return (Get-FileHash -InputStream $stream).Hash.Substring(0, 12).ToLower()
}

function Get-HealthyCount($targetGroup) {
  $states = Invoke-Native { aws elbv2 describe-target-health --target-group-arn $targetGroup --query 'TargetHealthDescriptions[].TargetHealth.State' --output text }
  return @("$states" -split '\s+' | Where-Object { $_ -eq 'healthy' }).Count
}
