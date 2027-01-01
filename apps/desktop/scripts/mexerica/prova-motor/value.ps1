param([long]$WindowId, [string]$ControlId, [string]$Kind, [string]$Desired, [switch]$WriteValue)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$WindowId)
$id = [Windows.Automation.AutomationElement]::AutomationIdProperty
$type = [Windows.Automation.AutomationElement]::ControlTypeProperty
$role = if ($Kind -eq 'Edit') { [Windows.Automation.ControlType]::Edit } else { [Windows.Automation.ControlType]::ComboBox }
$condition = [Windows.Automation.AndCondition]::new(
  [Windows.Automation.PropertyCondition]::new($id, $ControlId),
  [Windows.Automation.PropertyCondition]::new($type, $role)
)
$nodes = @($root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition))
$answer = @{ count = $nodes.Count; nonPassword = $false; writable = $false; exact = $false; editExact = $false }
if ($nodes.Count -eq 1 -and $nodes[0].Current.IsPassword -eq $false) {
  $answer.nonPassword = $true
  $pattern = $null
  if ($nodes[0].TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
    $answer.writable = !$pattern.Current.IsReadOnly
    if ($WriteValue -and $answer.writable) { $pattern.SetValue($Desired) }
    $answer.exact = $pattern.Current.Value -ceq $Desired
    if ($Kind -eq 'ComboBox') {
      $child = $nodes[0].FindFirst([Windows.Automation.TreeScope]::Children, [Windows.Automation.PropertyCondition]::new($type, [Windows.Automation.ControlType]::Edit))
      $childPattern = $null
      if ($child -and !$child.Current.IsPassword -and $child.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$childPattern)) {
        $answer.editExact = $childPattern.Current.Value -ceq $Desired
      }
    }
  }
}
ConvertTo-Json -InputObject $answer -Compress
