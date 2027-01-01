# Disposable: answers a native window as a person does.
param([string]$Tipo, [string]$Valor)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices;
public class W {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
'@
$A = [System.Windows.Automation.AutomationElement]
function Achar($el, $id) {
  $todos = $el.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.PropertyCondition]::new($A::AutomationIdProperty, $id))
  foreach ($um in $todos) { Write-Host "$id $($um.Current.ClassName) $($um.Current.Name)"; if ($um.Current.ClassName -in 'Edit', 'Button') { return $um } }
}
$fim = (Get-Date).AddSeconds(40)
$h = [IntPtr]::Zero
while ($h -eq [IntPtr]::Zero -and (Get-Date) -lt $fim) {
  $h = if ($Tipo -eq 'pasta') { [W]::FindWindow('#32770', 'Select Folder') } else { [W]::FindWindow([NullString]::Value, $Valor) }
  Start-Sleep -Milliseconds 300
}
if ($h -eq [IntPtr]::Zero) { Write-Host "janela nao apareceu: $Tipo"; $A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { Write-Host "$($_.Current.ClassName) | $($_.Current.Name)"; $_.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { Write-Host "   $($_.Current.ClassName) | $($_.Current.Name)" } }; exit 1 }
[void][W]::SetForegroundWindow($h); Start-Sleep -Seconds 2
if ($Tipo -eq 'pasta') {
  $el = $A::FromHandle($h)
  $edit = Achar $el '1152'
  $ok = Achar $el '1'
  if ($edit) { [void][W]::SendMessage([IntPtr]$edit.Current.NativeWindowHandle, 0x000C, [IntPtr]::Zero, $Valor); Write-Host 'escrito' }
  else { [System.Windows.Forms.SendKeys]::SendWait($Valor); Write-Host 'teclado' }
  Start-Sleep -Seconds 1
  foreach ($vez in 1..3) {
    if ([W]::FindWindow('#32770', 'Select Folder') -eq [IntPtr]::Zero) { break }
    if ($ok) { [void][W]::PostMessage([IntPtr]$ok.Current.NativeWindowHandle, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) } else { [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
    Start-Sleep -Seconds 2
  }
  Write-Host "fechou: $([W]::FindWindow('#32770', 'Select Folder') -eq [IntPtr]::Zero)"
} else { [System.Windows.Forms.SendKeys]::SendWait('{TAB}{ENTER}'); Write-Host 'teclas' }
Start-Sleep -Seconds 1
