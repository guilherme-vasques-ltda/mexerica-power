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
$document = [Windows.Automation.PropertyCondition]::new(
  [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Document
)
$sample = [Windows.Automation.OrCondition]::new([Windows.Automation.Condition[]]@($condition, $document))
$cache = [Windows.Automation.CacheRequest]::new()
$cache.TreeScope = [Windows.Automation.TreeScope]::Element
$cache.Add([Windows.Automation.AutomationElement]::ControlTypeProperty)
$cache.Add([Windows.Automation.AutomationElement]::RuntimeIdProperty)
$cache.Add([Windows.Automation.ValuePattern]::ValueProperty)
$context = $cache.Activate()
try { $sampled = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $sample) }
finally { $context.Dispose() }
$chosen = @($sampled | Where-Object { $_.Cached.ControlType -eq [Windows.Automation.ControlType]::TabItem })
$pages = @($sampled | Where-Object { $_.Cached.ControlType -eq [Windows.Automation.ControlType]::Document })
if ($chosen.Count -ne 1 -or $pages.Count -ne 1) { throw "selected tabs: $($chosen.Count); documents: $($pages.Count)" }
$cachedId = $chosen[0].GetCachedPropertyValue([Windows.Automation.AutomationElement]::RuntimeIdProperty)
$address = $pages[0].GetCachedPropertyValue([Windows.Automation.ValuePattern]::ValueProperty)
if (($cachedId -join '.') -ne ($chosen[0].GetRuntimeId() -join '.')) { throw 'cached RuntimeId differs from the active element' }
if ($address -isnot [string]) { throw 'document has no cached address' }
$all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $type)
@{ Id = ($cachedId -join '.'); Address = $address; Count = $all.Count; Ms = $watch.ElapsedMilliseconds } |
  ConvertTo-Json -Compress
