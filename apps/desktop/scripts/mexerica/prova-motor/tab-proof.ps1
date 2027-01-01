param([int]$EdgePid)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$watch = [System.Diagnostics.Stopwatch]::StartNew()
$window = (Get-Process -Id $EdgePid).MainWindowHandle
if (!$window) { throw 'Edge window not found' }
$root = [Windows.Automation.AutomationElement]::FromHandle($window)
$type = [Windows.Automation.PropertyCondition]::new(
  [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::TabItem
)
$selection = [Windows.Automation.PropertyCondition]::new(
  [Windows.Automation.SelectionItemPattern]::IsSelectedProperty, $true
)
$condition = [Windows.Automation.AndCondition]::new([Windows.Automation.Condition[]]@($type, $selection))
$chosen = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)
if ($chosen.Count -ne 1) { throw "selected tabs: $($chosen.Count)" }
$all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $type)
@{ Id = ($chosen.Item(0).GetRuntimeId() -join '.'); Count = $all.Count; Ms = $watch.ElapsedMilliseconds } |
  ConvertTo-Json -Compress
