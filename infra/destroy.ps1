<#
.SYNOPSIS
  Deletes the AWS architecture, then checks that nothing billable is left.
.EXAMPLE
  .\infra\destroy.ps1         after each session (keeps the Docker images and the state: a few cents)
  .\infra\destroy.ps1 -All    end of the project: deletes everything
#>
param(
  [switch]$All, # also delete the images and the Terraform state
  [switch]$Yes  # do not ask for confirmation
)

. "$PSScriptRoot\common.ps1"

Step 'Checks'
$account = Get-LabAccount
$bucket = "cloudops-tfstate-$account"
if (-not (Test-Native { aws s3api head-bucket --bucket $bucket })) { Fail 'No Terraform state in this account: nothing to delete.' }
if (-not $Yes -and (Read-Host 'Delete the site and its database? (yes/no)') -ne 'yes') { Fail 'Cancelled, nothing was deleted.' }

Step 'Architecture (about 5 minutes)'
Initialize-Stack 'app' $bucket
# The values are not used to delete, but Terraform asks for them.
Invoke-Native { terraform "-chdir=$PSScriptRoot\app" destroy '-input=false' -auto-approve -var backend_tag=none -var frontend_tag=none -var 'allowed_cidrs=[]' }

Step 'What is left'
$left = @(
  Invoke-Native { aws ec2 describe-instances --filters 'Name=tag:Project,Values=cloudops' 'Name=instance-state-name,Values=pending,running,stopping,stopped' --query 'Reservations[].Instances[].InstanceId' --output text }
  Invoke-Native { aws ec2 describe-volumes --filters 'Name=tag:Project,Values=cloudops' --query 'Volumes[].VolumeId' --output text }
  Invoke-Native { aws ec2 describe-vpcs --filters 'Name=tag:Project,Values=cloudops' --query 'Vpcs[].VpcId' --output text }
  Invoke-Native { aws elbv2 describe-load-balancers --query "LoadBalancers[?LoadBalancerName=='cloudops-alb'].LoadBalancerName" --output text }
  Invoke-Native { aws rds describe-db-instances --query "DBInstances[?DBInstanceIdentifier=='cloudops-db'].DBInstanceIdentifier" --output text }
) | Where-Object { $_ }
if ($left) { Fail "still there, run destroy.ps1 again: $($left -join ', ')" }
Write-Host 'No server, disk, network, load balancer or database left.' -ForegroundColor Green

if (-not $All) {
  Write-Host 'Kept for the next deployment: the Docker images and the Terraform state (a few cents).'
  exit 0
}

Step 'Images and Terraform state'
Initialize-Stack 'registry' $bucket
Invoke-Native { terraform "-chdir=$PSScriptRoot\registry" destroy '-input=false' -auto-approve }
# A versioned bucket can only be deleted after all the versions of its files.
foreach ($kind in 'Versions', 'DeleteMarkers') {
  $rows = Invoke-Native { aws s3api list-object-versions --bucket $bucket --query "$kind[].[Key,VersionId]" --output text }
  foreach ($row in $rows) {
    if (-not $row -or $row -eq 'None') { continue }
    $key, $version = $row -split "`t"
    Invoke-Native { aws s3api delete-object --bucket $bucket --key $key --version-id $version } | Out-Null
  }
}
Invoke-Native { aws s3api delete-bucket --bucket $bucket }
Write-Host 'Everything is deleted.' -ForegroundColor Green
