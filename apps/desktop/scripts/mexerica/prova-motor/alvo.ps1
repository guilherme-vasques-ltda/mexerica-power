# A window that is never the destination: it writes down every key, text and click it receives.
param([string]$Registro)
Add-Type -AssemblyName System.Windows.Forms
$script:registro = $Registro
function Anotar([string]$linha) { [IO.File]::AppendAllText($script:registro, "$linha`n") }
$janela = New-Object Windows.Forms.Form
$janela.Text = 'ALVO'
$janela.StartPosition = 'Manual'
$janela.Location = New-Object Drawing.Point 620, 120
$janela.ClientSize = New-Object Drawing.Size 360, 260
$janela.KeyPreview = $true
$janela.TopMost = $true
$texto = New-Object Windows.Forms.TextBox
$texto.Multiline = $true
$texto.Dock = 'Fill'
$janela.Controls.Add($texto)
# NoName is the reserved, blank key the driver taps so Windows lets it change the front window.
$janela.Add_KeyDown({ if ($_.KeyCode -ne 'NoName') { Anotar "tecla $($_.KeyCode)" } })
$texto.Add_TextChanged({ Anotar "texto $($texto.Text)" })
$texto.Add_MouseDown({ Anotar "clique $($_.X),$($_.Y)" })
$janela.Add_MouseDown({ Anotar "clique $($_.X),$($_.Y)" })
$janela.Add_Shown({ $texto.Select(); Anotar 'pronta' })
[Windows.Forms.Application]::Run($janela)
