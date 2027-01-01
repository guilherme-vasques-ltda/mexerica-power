# Responde a janela de pasta com a pasta escrita em $Arquivo, enquanto a prova roda.
param([string]$Arquivo)
while ($true) {
  Add-Type -Name F -Namespace P -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern System.IntPtr FindWindow(string c, string t);' -ErrorAction SilentlyContinue
  if ([P.F]::FindWindow('#32770', 'Select Folder') -ne [IntPtr]::Zero) { Write-Host "$(Get-Date -Format T) janela de pasta"; & "$PSScriptRoot\dialogo.ps1" -Tipo pasta -Valor (Get-Content $Arquivo -Raw).Trim() }
  Start-Sleep -Milliseconds 500
}
