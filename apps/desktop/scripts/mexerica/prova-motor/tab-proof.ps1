param([int]$EdgePid)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class RenderWidget {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  static extern IntPtr FindWindowEx(IntPtr parent, IntPtr previous, string name, string title);
  public static IntPtr Find(IntPtr parent) {
    var widget = FindWindowEx(parent, IntPtr.Zero, "Chrome_RenderWidgetHostHWND", null);
    if (widget != IntPtr.Zero) return widget;
    for (var p = FindWindowEx(parent,IntPtr.Zero,null,null); p != IntPtr.Zero; p = FindWindowEx(parent,p,null,null)) {
      widget = Find(p);
      if (widget != IntPtr.Zero) return widget;
    }
    return IntPtr.Zero;
  }
}
'@
$watch = [System.Diagnostics.Stopwatch]::StartNew()
$window = (Get-Process -Id $EdgePid).MainWindowHandle
if (!$window) { throw 'Edge window not found' }
$root = [Windows.Automation.AutomationElement]::FromHandle($window)
$widget = [RenderWidget]::Find($window)
if ($widget -ne [IntPtr]::Zero) {
  $nativeDocument = [Windows.Automation.AutomationElement]::FromHandle($widget)
  $null = $nativeDocument.Current.ControlType
}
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
$cache.TreeFilter = [Windows.Automation.Automation]::RawViewCondition
$cache.Add([Windows.Automation.AutomationElement]::ControlTypeProperty)
$cache.Add([Windows.Automation.AutomationElement]::AutomationIdProperty)
$cache.Add([Windows.Automation.AutomationElement]::IsOffscreenProperty)
$cache.Add([Windows.Automation.AutomationElement]::BoundingRectangleProperty)
$cache.Add([Windows.Automation.AutomationElement]::RuntimeIdProperty)
$cache.Add([Windows.Automation.ValuePattern]::ValueProperty)
$bounds = $root.Current.BoundingRectangle
$context = $cache.Activate()
try { $sampled = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $sample) }
finally { $context.Dispose() }
$chosen = @($sampled | Where-Object { $_.Cached.ControlType -eq [Windows.Automation.ControlType]::TabItem })
$pages = @($sampled | Where-Object {
  $cached = $_.Cached
  $frame = $cached.BoundingRectangle
  return $cached.ControlType -eq [Windows.Automation.ControlType]::Document -and
    $cached.AutomationId -eq 'RootWebArea' -and !$cached.IsOffscreen -and
    $frame.Width * $frame.Height -gt $bounds.Width * $bounds.Height / 2
})
if ($chosen.Count -ne 1 -or $pages.Count -ne 1) { throw "selected tabs: $($chosen.Count); documents: $($pages.Count)" }
$cachedId = $chosen[0].GetCachedPropertyValue([Windows.Automation.AutomationElement]::RuntimeIdProperty)
$address = $pages[0].GetCachedPropertyValue([Windows.Automation.ValuePattern]::ValueProperty)
if (($cachedId -join '.') -ne ($chosen[0].GetRuntimeId() -join '.')) { throw 'cached RuntimeId differs from the active element' }
if ($address -isnot [string]) { throw 'document has no cached address' }
$all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $type)
@{ Id = ($cachedId -join '.'); Address = $address; Count = $all.Count; Ms = $watch.ElapsedMilliseconds } |
  ConvertTo-Json -Compress
