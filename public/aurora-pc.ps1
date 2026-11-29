<#
  Aurora PC helper for Windows. Lets Aurora (in the Primegram app) operate this computer.
  Run:  & ([scriptblock]::Create((irm https://primegramx.co.ke/aurora-pc.ps1))) -Token YOUR_TOKEN
  Stop it any time with Ctrl+C or by closing the window. It only ever runs the small list of actions below.
#>
param([Parameter(Mandatory = $true)][string]$Token)

$Api = 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/aurora-pc'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$shell = New-Object -ComObject WScript.Shell

# friendly name -> program (only these, plus installed apps found in the Start menu)
$Apps = @{
  'chrome' = 'chrome'; 'google chrome' = 'chrome'; 'edge' = 'msedge'; 'microsoft edge' = 'msedge'; 'firefox' = 'firefox'; 'brave' = 'brave';
  'notepad' = 'notepad'; 'calculator' = 'calc'; 'calc' = 'calc'; 'paint' = 'mspaint'; 'explorer' = 'explorer'; 'file explorer' = 'explorer'; 'files' = 'explorer';
  'word' = 'winword'; 'excel' = 'excel'; 'powerpoint' = 'powerpnt'; 'outlook' = 'outlook'; 'spotify' = 'spotify'; 'vlc' = 'vlc'; 'vs code' = 'code'; 'code' = 'code';
  'settings' = 'ms-settings:'; 'task manager' = 'taskmgr'; 'camera' = 'microsoft.windows.camera:'; 'store' = 'ms-windows-store:'; 'snipping tool' = 'snippingtool'
}
$Closable = @{ 'chrome' = 'chrome'; 'google chrome' = 'chrome'; 'edge' = 'msedge'; 'microsoft edge' = 'msedge'; 'firefox' = 'firefox'; 'brave' = 'brave'; 'notepad' = 'notepad';
  'spotify' = 'spotify'; 'vlc' = 'vlc'; 'word' = 'winword'; 'excel' = 'excel'; 'powerpoint' = 'powerpnt'; 'calculator' = 'CalculatorApp'; 'paint' = 'mspaint' }
$Blocked = 'powershell|pwsh|cmd|command|terminal|regedit|wscript|cscript|mshta|installer|setup'

function Send($body) {
  Invoke-RestMethod -Method Post -Uri $Api -ContentType 'application/json' -Body ($body | ConvertTo-Json -Compress) -TimeoutSec 45
}

function Press([int]$code, [int]$times = 1) { for ($i = 0; $i -lt $times; $i++) { $shell.SendKeys([string][char]$code); Start-Sleep -Milliseconds 20 } }

function Run-Command($c) {
  switch ($c.type) {
    'open_url' {
      if ($c.url -notmatch '^https?://[^\s]+$') { throw 'Only web links can be opened.' }
      Start-Process $c.url; return 'Opened the link.'
    }
    'open_app' {
      $name = ([string]$c.name).ToLower().Trim()
      if ($name -notmatch '^[\w .\-]{1,40}$' -or $name -match $Blocked) { throw 'I will not open that.' }
      if ($Apps.ContainsKey($name)) { Start-Process $Apps[$name]; return "Opened $name." }
      $roots = @("$env:ProgramData\Microsoft\Windows\Start Menu\Programs", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs")
      $hit = Get-ChildItem -Path $roots -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -like "*$name*" -and $_.BaseName -notmatch $Blocked } | Select-Object -First 1
      if (-not $hit) { throw "I could not find an app called $name." }
      Start-Process $hit.FullName; return "Opened $($hit.BaseName)."
    }
    'close_app' {
      $name = ([string]$c.name).ToLower().Trim()
      if (-not $Closable.ContainsKey($name)) { throw "I only close common apps, not $name." }
      $p = Get-Process -Name $Closable[$name] -ErrorAction SilentlyContinue
      if (-not $p) { return "$name is not running." }
      $p | Stop-Process -Force; return "Closed $name."
    }
    'volume' {
      switch ($c.action) {
        'up' { Press 175 5 } 'down' { Press 174 5 } 'mute' { Press 173 }
        'set' { $l = [Math]::Max(0, [Math]::Min(100, [int]$c.level)); Press 174 50; Press 175 ([int]($l / 2)) }
        default { throw 'Unknown volume action.' }
      }
      return 'Volume changed.'
    }
    'media' {
      switch ($c.action) { 'play_pause' { Press 179 } 'next' { Press 176 } 'prev' { Press 177 } 'stop' { Press 178 } default { throw 'Unknown media action.' } }
      return 'Done.'
    }
    'lock' { rundll32.exe user32.dll, LockWorkStation; return 'Locked.' }
    'sleep' { Start-Process rundll32.exe -ArgumentList 'powrprof.dll,SetSuspendState 0,1,0'; return 'Going to sleep.' }
    'shutdown' { shutdown.exe /s /t 30; return 'Shutting down in 30 seconds. Say cancel shutdown to stop it.' }
    'restart' { shutdown.exe /r /t 30; return 'Restarting in 30 seconds. Say cancel shutdown to stop it.' }
    'cancel_shutdown' { shutdown.exe /a; return 'Shutdown cancelled.' }
    'desktop' { (New-Object -ComObject Shell.Application).ToggleDesktop(); return 'Done.' }
    'screenshot' {
      $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
      $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
      $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
      $dir = Join-Path ([Environment]::GetFolderPath('MyPictures')) 'Aurora'; New-Item -ItemType Directory -Force -Path $dir | Out-Null
      $file = Join-Path $dir ("screenshot-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.png'); $bmp.Save($file); $g.Dispose(); $bmp.Dispose()
      return 'Saved a screenshot in Pictures, Aurora folder.'
    }
    'type_text' {
      $t = [string]$c.text; if ($t.Length -eq 0 -or $t.Length -gt 500) { throw 'Nothing to type.' }
      Set-Clipboard -Value $t; Start-Sleep -Milliseconds 150; $shell.SendKeys('^v'); return 'Typed it.'
    }
    'key' {
      $map = @{ 'enter' = '{ENTER}'; 'escape' = '{ESC}'; 'tab' = '{TAB}'; 'space' = ' '; 'refresh' = '{F5}'; 'alt_tab' = '%{TAB}'; 'start' = '^{ESC}'; 'close_tab' = '^w'; 'new_tab' = '^t'; 'back' = '%{LEFT}' }
      if (-not $map.ContainsKey([string]$c.key)) { throw 'Unknown key.' }
      $shell.SendKeys($map[[string]$c.key]); return 'Done.'
    }
    default { throw 'Unknown command.' }
  }
}

Write-Host ''
Write-Host '  Aurora is connected to this PC. Leave this window open (you can minimize it).' -ForegroundColor Cyan
Write-Host '  Press Ctrl+C to disconnect.' -ForegroundColor DarkGray
$fails = 0
while ($true) {
  try {
    $r = Send @{ action = 'poll'; token = $Token }
    $fails = 0
    foreach ($cmd in $r.commands) {
      $ok = $true
      try { $msg = Run-Command $cmd.cmd } catch { $ok = $false; $msg = $_.Exception.Message }
      Write-Host ("  " + (Get-Date -Format 'HH:mm:ss') + "  " + $cmd.cmd.type + " -> " + $msg)
      try { Send @{ action = 'result'; token = $Token; id = $cmd.id; ok = $ok; result = $msg } | Out-Null } catch {}
    }
  } catch {
    $fails++
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { Write-Host '  This PC was disconnected or the token is wrong. Create a new one in Primegram Settings.' -ForegroundColor Yellow; break }
    Start-Sleep -Seconds ([Math]::Min(30, 2 * $fails))
  }
}
