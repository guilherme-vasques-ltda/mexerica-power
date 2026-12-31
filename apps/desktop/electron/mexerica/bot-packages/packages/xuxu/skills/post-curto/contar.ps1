# Counts a post the way X does (docs.x.com, "Counting Characters", read 2026-12-31).
# Use: powershell -ExecutionPolicy Bypass -File contar.ps1 post.txt
# A line with only --- separates the posts of a thread. Keep in step with contar.py.
param([Parameter(Mandatory = $true)][string]$Path)

$latin = '[!-~\u00c0-\u024f]'
$url = [regex]("(?i)(?:https?://$latin+" +
  '|(?<![@\w.-])(?:[A-Za-z0-9-]+\.)+' +
  '(?:com|net|org|br|pt|io|co|app|dev|ai|me|gov|edu|info|tv|xyz|shop|store|online|site|blog)' +
  "(?![A-Za-z0-9-])(?:/$latin*)?)" +
  '(?<![.,;:!?''")\]}])')

function Test-Emoji($c) { ($c -ge 0x1F000 -and $c -le 0x1FAFF) -or ($c -ge 0x2190 -and $c -le 0x2BFF) }
function Test-Light($c) {
  $c -le 4351 -or ($c -ge 8192 -and $c -le 8205) -or ($c -ge 8208 -and $c -le 8223) -or ($c -ge 8242 -and $c -le 8247)
}
function Test-Flag($c) { $c -ge 0x1F1E6 -and $c -le 0x1F1FF }

function Get-Weight([string]$text) {
  $codes = New-Object System.Collections.Generic.List[int]
  for ($i = 0; $i -lt $text.Length; $i++) {
    $codes.Add([char]::ConvertToUtf32($text, $i))
    if ([char]::IsHighSurrogate($text[$i])) { $i++ }
  }
  $count = $codes.Count
  $codes.Add(0); $codes.Add(0)
  $total = 0; $i = 0; $afterEmoji = $false
  while ($i -lt $count) {
    $c = $codes[$i]; $next = $codes[$i + 1]
    $keycap = ($c -eq 35 -or $c -eq 42 -or ($c -ge 48 -and $c -le 57)) -and
      ($next -eq 0x20E3 -or ($next -eq 0xFE0F -and $codes[$i + 2] -eq 0x20E3))
    if ($keycap -or ((Test-Flag $c) -and (Test-Flag $next)) -or
        (($c -eq 0xA9 -or $c -eq 0xAE) -and $next -eq 0xFE0F)) {
      $total += 2; $afterEmoji = $true
      if ($keycap -and $next -eq 0xFE0F) { $i += 3 } else { $i += 2 }
      continue
    }
    if ($c -eq 0xFE0F -or ($c -ge 0xE0020 -and $c -le 0xE007F) -or
        ($afterEmoji -and $c -ge 0x1F3FB -and $c -le 0x1F3FF)) { $i++; continue }
    if ($afterEmoji -and $c -eq 0x200D -and (Test-Emoji $next)) { $i += 2; continue }
    if (Test-Light $c) { $total += 1 } else { $total += 2 }
    $afterEmoji = Test-Emoji $c
    $i++
  }
  $total
}

$source = [IO.File]::ReadAllText((Resolve-Path -LiteralPath $Path).Path, [Text.Encoding]::UTF8)
$posts = [regex]::Split($source.Replace("`r`n", "`n"), '(?m)^---[ \t]*$')
$number = 0
foreach ($post in $posts) {
  $number++
  $text = $post.Normalize([Text.NormalizationForm]::FormC).Trim()
  $size = (Get-Weight $url.Replace($text, '')) + 23 * $url.Matches($text).Count
  $over = ''
  if ($size -gt 280) { $over = " (passa $($size - 280))" }
  "${number}: $size de 280$over"
}
