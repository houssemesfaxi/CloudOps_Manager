<#
.SYNOPSIS
  Deploys the whole CloudOps Manager architecture on AWS. Can be run again safely.
.EXAMPLE
  .\infra\deploy.ps1            only your IP address can open the site
  .\infra\deploy.ps1 -Public    everyone can open it (demo day)
.NOTES
  Needs: AWS CLI (Learner Lab credentials in the default profile), Terraform 1.11+,
  Docker Desktop started, Git.
#>
param(
  [switch]$Public, # open the site to everyone instead of your IP only
  [switch]$Yes,    # do not ask for confirmation
  [switch]$KeepBroken # keep a server whose app does not answer, to read its logs
)

. "$PSScriptRoot\common.ps1"
$timer = [Diagnostics.Stopwatch]::StartNew()

Step '1/6 Checks'
$account = Get-LabAccount
if (-not (Test-Native { docker info })) { Fail 'Docker is not running: start Docker Desktop.' }
$bucket = "cloudops-tfstate-$account"
$registry = "$account.dkr.ecr.$Region.amazonaws.com"
$cidr = '0.0.0.0/0'
if (-not $Public) { $cidr = (Invoke-RestMethod 'https://checkip.amazonaws.com').Trim() + '/32' }
Write-Host "Credentials OK. The site will be open to: $cidr"

Step '2/6 Terraform state bucket (S3)'
if (Test-Native { aws s3api head-bucket --bucket $bucket }) {
  Write-Host 'Already there.'
} else {
  Invoke-Native { aws s3api create-bucket --bucket $bucket } | Out-Null
  Write-Host 'Created.'
}
# Set every time, in case a previous run stopped just after the creation.
Invoke-Native { aws s3api put-public-access-block --bucket $bucket --public-access-block-configuration 'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true' }
Invoke-Native { aws s3api put-bucket-versioning --bucket $bucket --versioning-configuration 'Status=Enabled' }
Invoke-Native { aws s3api put-bucket-tagging --bucket $bucket --tagging 'TagSet=[{Key=Project,Value=cloudops}]' }

Step '3/6 Image registry (ECR)'
Initialize-Stack 'registry' $bucket
Invoke-Native { terraform "-chdir=$PSScriptRoot\registry" apply '-input=false' -auto-approve }

Step '4/6 Docker images'
Invoke-Native { aws ecr get-login-password | docker login --username AWS --password-stdin $registry } | Out-Null
$tags = @{}
foreach ($app in 'backend', 'frontend') {
  # The tag is a hash of the files: same code = same tag = nothing to build.
  $tags[$app] = Get-SourceHash $app
  $image = "$registry/cloudops-${app}:$($tags[$app])"
  if (Test-Native { aws ecr describe-images --repository-name "cloudops-$app" --image-ids "imageTag=$($tags[$app])" }) {
    Write-Host "$app $($tags[$app]): already in the registry."
    continue
  }
  Write-Host "$app $($tags[$app]): build and push..."
  $context = Join-Path $Root $app
  Invoke-Native { docker build --quiet --platform linux/amd64 --provenance=false --build-arg 'NEXT_PUBLIC_API_URL=/api/v1' -t $image $context } | Out-Null
  Invoke-Native { docker push --quiet $image } | Out-Null
}

Step '5/6 Architecture (about 10 minutes the first time)'
Initialize-Stack 'app' $bucket
$plan = "$PSScriptRoot\app\app.tfplan"
$healthCheck = if ($KeepBroken) { 'EC2' } else { 'ELB' }
try {
  terraform "-chdir=$PSScriptRoot\app" plan '-input=false' -detailed-exitcode "-out=$plan" `
    -var "backend_tag=$($tags.backend)" -var "frontend_tag=$($tags.frontend)" `
    -var "health_check_type=$healthCheck" -var "allowed_cidrs=[`\`"$cidr`\`"]"
  if ($LASTEXITCODE -eq 1) { Fail 'Terraform plan failed (see above).' }
  if ($LASTEXITCODE -eq 2) {
    if (-not $Yes -and (Read-Host 'Apply this plan? (yes/no)') -ne 'yes') { Fail 'Cancelled, nothing was changed.' }
    Invoke-Native { terraform "-chdir=$PSScriptRoot\app" apply '-input=false' $plan }
  }
} finally {
  Remove-Item $plan -ErrorAction SilentlyContinue # it contains the passwords
}

Step '6/6 Waiting for the 2 servers (Docker, database, demo data)'
$groups = Invoke-Native { terraform "-chdir=$PSScriptRoot\app" output -json target_groups } | ConvertFrom-Json
$deadline = (Get-Date).AddMinutes(20)
while ($true) {
  $api = Get-HealthyCount $groups.api
  $web = Get-HealthyCount $groups.web
  $refresh = Invoke-Native { aws autoscaling describe-instance-refreshes --auto-scaling-group-name cloudops-asg --max-records 1 --query 'InstanceRefreshes[0].Status' --output text }
  $updating = $refresh -in 'Pending', 'InProgress'
  Write-Host ("  {0:mm\:ss}  API {1}/2  web {2}/2{3}" -f $timer.Elapsed, $api, $web, $(if ($updating) { '  (replacing the servers one by one)' }))
  if ($api -ge 2 -and $web -ge 2 -and -not $updating) { break }
  if ((Get-Date) -gt $deadline) { Fail 'The servers are not healthy after 20 minutes. Log on the server: /var/log/cloudops-boot.log' }
  Start-Sleep -Seconds 15
}

$url = Invoke-Native { terraform "-chdir=$PSScriptRoot\app" output -raw url }
$password = Invoke-Native { terraform "-chdir=$PSScriptRoot\app" output -raw demo_password }
Write-Host ("`nReady in {0:mm\:ss}" -f $timer.Elapsed) -ForegroundColor Green
Write-Host @"

  Site      $url
  Swagger   $url/api/docs
  Accounts  admin@cloudops.local, devops@cloudops.local, viewer@cloudops.local
  Password  $password

  About 0.11 USD per hour. When you have finished:  .\infra\destroy.ps1
"@
