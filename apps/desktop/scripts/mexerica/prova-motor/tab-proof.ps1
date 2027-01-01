param([string]$Out, [string]$Uri)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$app = New-Object -ComObject WScript.Shell
$exe = Join-Path ${env:ProgramFiles(x86)} 'Microsoft/Edge/Application/msedge.exe'
$profile = Join-Path $env:RUNNER_TEMP 'edge-tab-proof-profile'
$edge = Start-Process -PassThru -FilePath $exe -ArgumentList "--user-data-dir=`"$profile`" --no-first-run --new-window $uri"
try {
  $root = $null
  for ($i = 0; !$root -and $i -lt 50; $i++) {
    $edge.Refresh()
    if ($edge.MainWindowHandle -ne 0) { $root = [Windows.Automation.AutomationElement]::FromHandle($edge.MainWindowHandle) }
    if (!$root) { Start-Sleep -Milliseconds 200 }
  }
  if (!$root) { throw 'Edge window not found' }
  if (!$app.AppActivate($edge.Id)) { throw 'Edge did not activate' }
  function Read-Tab {
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    $type = New-Object Windows.Automation.PropertyCondition `
      ([Windows.Automation.AutomationElement]::ControlTypeProperty), ([Windows.Automation.ControlType]::TabItem)
    $selection = New-Object Windows.Automation.PropertyCondition `
      ([Windows.Automation.SelectionItemPattern]::IsSelectedProperty), $true
    $condition = New-Object Windows.Automation.AndCondition ($type), ($selection)
    $chosen = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)
    if ($chosen.Count -ne 1) { throw "selected tabs: $($chosen.Count)" }
    return @{ Id = ($chosen.Item(0).GetRuntimeId() -join '.'); Ms = $watch.ElapsedMilliseconds }
  }
  function Toggle([string]$Keys) { $app.SendKeys($Keys); Start-Sleep -Milliseconds 600 }
  Toggle ('^t')
  Toggle ("$uri{ENTER}")
  Toggle ('^1')
  $first = Read-Tab
  $again = Read-Tab
  Toggle ('^2')
  $second = Read-Tab
  Toggle ('^1')
  $returned = Read-Tab
  Toggle ('^w')
  Toggle ('^t')
  Toggle ("$uri{ENTER}")
  $reopened = Read-Tab
  Toggle ('^l')
  Toggle ("${uri}?changed=1{ENTER}")
  $navigated = Read-Tab
  $report = @{
    Stable = $first.Id -eq $again.Id
    DistinguishesDuplicates = $first.Id -ne $second.Id
    SwitchesBack = $first.Id -eq $returned.Id
    DistinguishesReopened = $reopened.Id -ne $first.Id
    KeepsIdDuringNavigation = $navigated.Id -eq $reopened.Id
    ReadMs = @($first.Ms,$again.Ms,$second.Ms,$returned.Ms,$reopened.Ms,$navigated.Ms)
  }
  $report | ConvertTo-Json | Set-Content -Encoding UTF8 $Out
  $report | ConvertTo-Json -Compress
  if ($report.Values -contains $false) { exit 1 }
} finally {
  $edge | Stop-Process -ErrorAction SilentlyContinue
}
