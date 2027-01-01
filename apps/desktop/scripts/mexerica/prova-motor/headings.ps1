param([long]$WindowId)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$WindowId)
$heading = [Windows.Automation.AutomationElementIdentifiers]::HeadingLevelProperty
if (!$heading) { throw 'HeadingLevel is not registered' }
$name = [Windows.Automation.AutomationElement]::NameProperty
$queries = [Windows.Automation.Condition[]]@(
  [Windows.Automation.PropertyCondition]::new($name, 'Available inventory'),
  [Windows.Automation.PropertyCondition]::new($name, 'Contact proof'),
  [Windows.Automation.PropertyCondition]::new($name, 'Ordinary text probe')
)
$filter = [Windows.Automation.OrCondition]::new($queries)
$found = @($root.FindAll([Windows.Automation.TreeScope]::Descendants, $filter) | ForEach-Object {
  @{
    Name = $_.Current.Name
    Role = $_.Current.ControlType.ProgrammaticName
    Heading = [int]$_.GetCurrentPropertyValue($heading)
  }
})
ConvertTo-Json -InputObject $found -Compress
