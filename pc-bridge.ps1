param([Parameter(Mandatory=$true)][string]$Payload)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public class NxUI {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr e);
  [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint code, uint mapType);
  [DllImport("user32.dll")] public static extern short VkKeyScan(char ch);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  public struct POINT { public int X; public int Y; }
  public struct RECT { public int L; public int T; public int R; public int B; }
  public const uint LD = 2, LU = 4, RD = 8, RU = 16, MD = 32, MU = 64, WH = 0x800, MOVE = 1, KEYUP = 2;
}
'@
[void][NxUI]::SetProcessDPIAware()
$p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Payload)) | ConvertFrom-Json
$mode = [string]$p.mode

function Get-Vk([string]$k){
  if(-not $k){ return 0 }
  $u = $k.Trim().ToUpper()
  $map = @{ 'ENTER'=0x0D; 'RETURN'=0x0D; 'TAB'=0x09; 'ESC'=0x1B; 'ESCAPE'=0x1B; 'SPACE'=0x20; 'BACKSPACE'=0x08; 'BKSP'=0x08; 'DELETE'=0x2E; 'DEL'=0x2E; 'INSERT'=0x2D; 'INS'=0x2D;
    'UP'=0x26; 'DOWN'=0x28; 'LEFT'=0x25; 'RIGHT'=0x27; 'HOME'=0x24; 'END'=0x23; 'PAGEUP'=0x21; 'PAGEDOWN'=0x22; 'PGUP'=0x21; 'PGDN'=0x22;
    'SHIFT'=0x10; 'CTRL'=0x11; 'CONTROL'=0x11; 'ALT'=0x12; 'WIN'=0x5B; 'WINDOWS'=0x5B; 'CAPSLOCK'=0x14; 'PRINTSCREEN'=0x2C; 'NUMLOCK'=0x90; 'SCROLLLOCK'=0x91;
    'PLUS'=0xBB; 'MINUS'=0xBD; 'COMMA'=0xBC; 'PERIOD'=0xBE; 'SLASH'=0xBF; 'SEMICOLON'=0xBA; 'QUOTE'=0xDE; 'BACKTICK'=0xC0; 'LBRACKET'=0xDB; 'RBRACKET'=0xDD; 'BACKSLASH'=0xDC;
    'NUMPLUS'=0x6B; 'NUMMINUS'=0x6D; 'NUMSTAR'=0x6A; 'NUMSLASH'=0x6F; 'NUMDOT'=0x6E; 'NUM0'=0x60; 'NUM1'=0x61; 'NUM2'=0x62; 'NUM3'=0x63; 'NUM4'=0x64; 'NUM5'=0x65; 'NUM6'=0x66; 'NUM7'=0x67; 'NUM8'=0x68; 'NUM9'=0x69 }
  if($map.ContainsKey($u)){ return [int]$map[$u] }
  if($u -match '^F([1-9]|1[0-2])$'){ return 0x70 + [int]$Matches[1] - 1 }
  if($u.Length -eq 1){
    $v = [NxUI]::VkKeyScan([char]$u[0])
    if($v -ne -1){ return ([int]$v -band 0xFF) }
    return [int][char]$u[0]
  }
  return 0
}
function KeyDown([string]$k){ $vk = [byte](Get-Vk $k); if($vk -eq 0){ return }; $sc = [byte][NxUI]::MapVirtualKey([uint32]$vk,0); [NxUI]::keybd_event($vk,$sc,0,[UIntPtr]::Zero) }
function KeyUp([string]$k){ $vk = [byte](Get-Vk $k); if($vk -eq 0){ return }; $sc = [byte][NxUI]::MapVirtualKey([uint32]$vk,0); [NxUI]::keybd_event($vk,$sc,2,[UIntPtr]::Zero) }
function BtnFlags([string]$b){
  $b = ([string]$b).ToLower()
  if($b -eq 'right'){ return @([NxUI]::RD,[NxUI]::RU) }
  if($b -eq 'middle'){ return @([NxUI]::MD,[NxUI]::MU) }
  return @([NxUI]::LD,[NxUI]::LU)
}
function Mv([int]$x,[int]$y,[int]$dur=0){
  if($dur -le 0){ [void][NxUI]::SetCursorPos($x,$y); return }
  $pt = New-Object NxUI+POINT; [void][NxUI]::GetCursorPos([ref]$pt)
  $sx = $pt.X; $sy = $pt.Y; $steps = [Math]::Max(1,[int]($dur/12)); if($steps -gt 80){ $steps = 80 }
  $gap = [Math]::Max(1,[int]($dur/$steps))
  for($i=1;$i -le $steps;$i++){
    $xx = [int]($sx + ($x-$sx)*$i/$steps); $yy = [int]($sy + ($y-$sy)*$i/$steps)
    [void][NxUI]::SetCursorPos($xx,$yy); Start-Sleep -Milliseconds $gap
  }
}
function ClickAt([int]$x,[int]$y,[string]$btn,[int]$count,[int]$hold,[int]$dur){
  if($count -lt 1){ $count = 1 }; if($hold -le 0){ $hold = 35 }
  Mv $x $y $dur
  $fl = BtnFlags $btn
  for($i=0;$i -lt $count;$i++){
    [NxUI]::mouse_event([uint32]$fl[0],0,0,0,[UIntPtr]::Zero)
    Start-Sleep -Milliseconds $hold
    [NxUI]::mouse_event([uint32]$fl[1],0,0,0,[UIntPtr]::Zero)
    if($i -lt ($count-1)){ Start-Sleep -Milliseconds 70 }
  }
}
function TypeText([string]$text,[string]$method,[int]$interval){
  if($interval -le 0){ $interval = 20 }
  if($method -eq 'keys'){
    foreach($ch in $text.ToCharArray()){
      if($ch -eq "`r"){ continue }
      if($ch -eq "`n"){ [System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep -Milliseconds $interval; continue }
      $s = [string]$ch
      if('+^%~(){}[]'.Contains($s)){ $s = '{' + $s + '}' }
      [System.Windows.Forms.SendKeys]::SendWait($s); Start-Sleep -Milliseconds $interval
    }
  } else {
    Set-Clipboard -Value $text; Start-Sleep -Milliseconds 90; [System.Windows.Forms.SendKeys]::SendWait('^v')
  }
}

if($mode -eq 'ui'){
  $steps = @()
  if($p.steps){ $steps = @($p.steps) } else { $steps = @($p) }
  $done = @()
  foreach($s in $steps){
    $act = [string]$s.action
    switch($act){
      'move' { Mv ([int]$s.x) ([int]$s.y) ([int]$s.duration) }
      'moveRel' { [NxUI]::mouse_event([NxUI]::MOVE, [int]$s.dx, [int]$s.dy, 0, [UIntPtr]::Zero) }
      'click' {
        $cnt = [int]$s.count; if($cnt -lt 1){ $cnt = 1 }
        $btn = [string]$s.button; if(-not $btn){ $btn = 'left' }
        $hld = [int]$s.hold; $dur = [int]$s.duration
        if($null -ne $s.x -and $null -ne $s.y -and ([string]$s.x) -ne ''){ ClickAt ([int]$s.x) ([int]$s.y) $btn $cnt $hld $dur }
        else { $pt = New-Object NxUI+POINT; [void][NxUI]::GetCursorPos([ref]$pt); ClickAt $pt.X $pt.Y $btn $cnt $hld 0 }
      }
      'double' { ClickAt ([int]$s.x) ([int]$s.y) ([string]$s.button) 2 ([int]$s.hold) ([int]$s.duration) }
      'right' { ClickAt ([int]$s.x) ([int]$s.y) 'right' ([int]$s.count) ([int]$s.hold) ([int]$s.duration) }
      'down' { $fl = BtnFlags ([string]$s.button); [NxUI]::mouse_event([uint32]$fl[0],0,0,0,[UIntPtr]::Zero) }
      'up' { $fl = BtnFlags ([string]$s.button); [NxUI]::mouse_event([uint32]$fl[1],0,0,0,[UIntPtr]::Zero) }
      'scroll' {
        if($null -ne $s.x -and $null -ne $s.y -and ([string]$s.x) -ne ''){ [void][NxUI]::SetCursorPos([int]$s.x,[int]$s.y); Start-Sleep -Milliseconds 25 }
        [NxUI]::mouse_event([NxUI]::WH,0,0,[int]$s.dy,[UIntPtr]::Zero)
      }
      'drag' {
        $sx = [int]$s.x; $sy = [int]$s.y; $ex = [int]$s.toX; $ey = [int]$s.toY
        $dur = [int]$s.duration; if($dur -le 0){ $dur = 280 }
        $fl = BtnFlags ([string]$s.button)
        Mv $sx $sy 0; Start-Sleep -Milliseconds 40
        [NxUI]::mouse_event([uint32]$fl[0],0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 50
        $steps = [Math]::Max(2,[int]($dur/14)); if($steps -gt 80){ $steps = 80 }
        $gap = [Math]::Max(1,[int]($dur/$steps))
        for($i=1;$i -le $steps;$i++){
          $xx = [int]($sx + ($ex-$sx)*$i/$steps); $yy = [int]($sy + ($ey-$sy)*$i/$steps)
          [void][NxUI]::SetCursorPos($xx,$yy); Start-Sleep -Milliseconds $gap
        }
        Start-Sleep -Milliseconds 40; [NxUI]::mouse_event([uint32]$fl[1],0,0,0,[UIntPtr]::Zero)
      }
      'type' { TypeText ([string]$s.text) ([string]$s.method) ([int]$s.interval) }
      'key' { [System.Windows.Forms.SendKeys]::SendWait([string]$s.keys) }
      'keydown' { KeyDown ([string]$s.key) }
      'keyup' { KeyUp ([string]$s.key) }
      'sleep' { Start-Sleep -Milliseconds ([int]$s.ms) }
      default { throw ('ui action غير مدعوم: ' + $act) }
    }
    $done += $act
    if($s.after){ Start-Sleep -Milliseconds ([int]$s.after) }
  }
  'OK:' + ($done -join ',')
  exit 0
}

if($mode -eq 'screen'){
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $all = @([System.Windows.Forms.Screen]::AllScreens | ForEach-Object { @{ x=$_.Bounds.X; y=$_.Bounds.Y; w=$_.Bounds.Width; h=$_.Bounds.Height; primary=$_.Primary } })
  $pt = New-Object NxUI+POINT; [void][NxUI]::GetCursorPos([ref]$pt)
  $h = [NxUI]::GetForegroundWindow(); $fpid = [uint32]0; [void][NxUI]::GetWindowThreadProcessId($h,[ref]$fpid)
  $sb = New-Object System.Text.StringBuilder 512; [void][NxUI]::GetWindowText($h,$sb,512)
  $r = New-Object NxUI+RECT; [void][NxUI]::GetWindowRect($h,[ref]$r)
  $pname = ''; try { $pname = (Get-Process -Id ([int]$fpid) -ErrorAction SilentlyContinue).ProcessName } catch {}
  @{ screen=@{x=$b.X;y=$b.Y;w=$b.Width;h=$b.Height}; work=@{x=$wa.X;y=$wa.Y;w=$wa.Width;h=$wa.Height}; monitors=$all; cursor=@{x=$pt.X;y=$pt.Y}; foreground=@{pid=[int]$fpid;process=$pname;title=$sb.ToString();rect=@{x=$r.L;y=$r.T;w=($r.R-$r.L);h=($r.B-$r.T)}} } | ConvertTo-Json -Compress -Depth 5
  exit 0
}

if($mode -eq 'capture'){
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $sx = [int]$p.x; $sy = [int]$p.y; $cw = [int]$p.w; $ch = [int]$p.h
  if($cw -le 0 -or $ch -le 0){ $sx = $b.X; $sy = $b.Y; $cw = $b.Width; $ch = $b.Height }
  if($sx -lt $b.X){ $sx = $b.X }; if($sy -lt $b.Y){ $sy = $b.Y }
  if(($sx+$cw) -gt ($b.X+$b.Width)){ $cw = $b.X+$b.Width-$sx }
  if(($sy+$ch) -gt ($b.Y+$b.Height)){ $ch = $b.Y+$b.Height-$sy }
  $bmp = New-Object System.Drawing.Bitmap $cw,$ch
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($sx,$sy,0,0,(New-Object System.Drawing.Size $cw,$ch))
  if($p.grid){
    $step = [int]$p.grid; if($step -lt 50){ $step = 100 }
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(115,255,50,50)),1
    $font = New-Object System.Drawing.Font('Segoe UI',10,[System.Drawing.FontStyle]::Bold)
    $br = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255,200,20,20))
    $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(175,255,255,255))
    $ax = [int]([Math]::Ceiling($sx/$step)*$step)
    while($ax -lt ($sx+$cw)){
      $lx = $ax-$sx; $g.DrawLine($pen,$lx,0,$lx,$ch)
      if($ax % ($step*2) -eq 0){ $g.FillRectangle($bg,$lx+2,2,42,17); $g.DrawString([string]$ax,$font,$br,$lx+3,1) }
      $ax += $step
    }
    $ay = [int]([Math]::Ceiling($sy/$step)*$step)
    while($ay -lt ($sy+$ch)){
      $ly = $ay-$sy; $g.DrawLine($pen,0,$ly,$cw,$ly)
      if($ay % ($step*2) -eq 0){ $g.FillRectangle($bg,2,$ly+2,42,17); $g.DrawString([string]$ay,$font,$br,3,$ly+1) }
      $ay += $step
    }
  }
  $pt = New-Object NxUI+POINT; [void][NxUI]::GetCursorPos([ref]$pt)
  if($p.grid -and $pt.X -ge $sx -and $pt.X -lt ($sx+$cw) -and $pt.Y -ge $sy -and $pt.Y -lt ($sy+$ch)){
    $cx = $pt.X-$sx; $cy = $pt.Y-$sy
    $pen2 = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(235,0,190,80)),2
    $g.DrawEllipse($pen2,($cx-12),($cy-12),24,24)
    $g.DrawLine($pen2,($cx-20),$cy,($cx+20),$cy); $g.DrawLine($pen2,$cx,($cy-20),$cx,($cy+20))
  }
  $g.Dispose()
  $bmp.Save([string]$p.out,[System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  'OK:' + $pt.X + ',' + $pt.Y + ',' + $cw + ',' + $ch + ',' + $sx + ',' + $sy
  exit 0
}

if($mode -eq 'focus'){
  $target = $null
  if($p.pid){ $target = Get-Process -Id ([int]$p.pid) -ErrorAction SilentlyContinue | Select-Object -First 1 }
  elseif($p.title){
    $pat = [string]$p.title
    $target = Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle -match $pat -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  }
  if(-not $target -or $target.MainWindowHandle -eq 0){ 'ERR:لم أجد نافذة مطابقة'; exit 0 }
  $h = $target.MainWindowHandle
  $sw = [int]$p.state
  if($sw -eq 3 -or $sw -eq 6){ [void][NxUI]::ShowWindow($h,$sw) } else { [void][NxUI]::ShowWindow($h,9) }
  [void][NxUI]::BringWindowToTop($h); [void][NxUI]::SetForegroundWindow($h)
  try { [void](New-Object -ComObject WScript.Shell).AppActivate([int]$target.Id) } catch {}
  'OK:' + $target.Id + '|' + $target.ProcessName + '|' + $target.MainWindowTitle
  exit 0
}

if($mode -eq 'waitwindow'){
  $pat = [string]$p.title
  $timeout = [int]$p.timeout; if($timeout -le 0 -or $timeout -gt 60000){ $timeout = 15000 }
  $end = (Get-Date).AddMilliseconds($timeout)
  while((Get-Date) -lt $end){
    $w = Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle -match $pat -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if($w){ 'OK:' + $w.Id + '|' + $w.ProcessName + '|' + $w.MainWindowTitle; exit 0 }
    Start-Sleep -Milliseconds 300
  }
  'TIMEOUT'; exit 0
}

if($mode -eq 'active'){
  $pt = New-Object NxUI+POINT; [void][NxUI]::GetCursorPos([ref]$pt)
  $h = [NxUI]::GetForegroundWindow(); $fpid = [uint32]0; [void][NxUI]::GetWindowThreadProcessId($h,[ref]$fpid)
  $sb = New-Object System.Text.StringBuilder 512; [void][NxUI]::GetWindowText($h,$sb,512)
  $pname = ''; try { $pname = (Get-Process -Id ([int]$fpid) -ErrorAction SilentlyContinue).ProcessName } catch {}
  'OK:' + $fpid + '|' + $pname + '|' + $sb.ToString() + '|' + $pt.X + ',' + $pt.Y
  exit 0
}

if($mode -eq 'uia'){
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  $AE = [System.Windows.Automation.AutomationElement]
  $TS = [System.Windows.Automation.TreeScope]
  $action = [string]$p.action; if(-not $action){ $action = 'tree' }
  function Get-RootEl{
    if($p.pid){
      try { $cond = New-Object System.Windows.Automation.PropertyCondition($AE::ProcessIdProperty, [int]$p.pid); $el = $AE::RootElement.FindFirst($TS::Children, $cond); if($el){ return $el } } catch {}
    }
    if($p.title){
      try { $cond = New-Object System.Windows.Automation.PropertyCondition($AE::NameProperty, [string]$p.title); $el = $AE::RootElement.FindFirst($TS::Children, $cond); if($el){ return $el } } catch {}
    }
    return $AE::FromHandle([NxUI]::GetForegroundWindow())
  }
  function ElInfo($el){
    $c = $el.Current; $r = $c.BoundingRectangle
    [PSCustomObject]@{
      name = ([string]$c.Name); type = ($c.ControlType.ProgrammaticName -replace 'ControlType\.','');
      id = ([string]$c.AutomationId); cls = ([string]$c.ClassName);
      x = [int]$r.X; y = [int]$r.Y; w = [int]$r.Width; h = [int]$r.Height;
      enabled = [bool]$c.IsEnabled; offscreen = [bool]$c.IsOffscreen
    }
  }
  function Walk($el, [int]$depth, [int]$max, $acc){
    if($acc.Count -ge $max){ return }
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $child = $walker.GetFirstChild($el)
    while($child){
      if($acc.Count -ge $max){ break }
      try {
        $info = ElInfo $child
        if(-not $info.offscreen -and $info.w -gt 1 -and $info.h -gt 1){ $acc.Add($info) | Out-Null }
        if($depth -gt 1){ Walk $child ($depth-1) $max $acc }
      } catch {}
      try { $child = $walker.GetNextSibling($child) } catch { $child = $null }
    }
  }
  function MatchEl($el){
    try {
      $c = $el.Current; $r = $c.BoundingRectangle
      if($r.Width -lt 2 -or $r.Height -lt 2){ return $false }
      if($c.IsOffscreen){ return $false }
      if($p.name -and ([string]$c.Name) -notmatch [string]$p.name){ return $false }
      if($p.id -and ([string]$c.AutomationId) -ne [string]$p.id){ return $false }
      if($p.type -and ($c.ControlType.ProgrammaticName -notmatch [string]$p.type)){ return $false }
      return $true
    } catch { return $false }
  }
  function Find-AllEls([int]$max){
    $root = Get-RootEl; if(-not $root){ return @() }
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $out = New-Object System.Collections.ArrayList
    $queue = New-Object System.Collections.Queue
    $queue.Enqueue(@($root, 1))
    while($queue.Count -gt 0 -and $out.Count -lt $max){
      $pair = $queue.Dequeue(); $el = $pair[0]; $d = [int]$pair[1]
      try { $child = $walker.GetFirstChild($el) } catch { $child = $null }
      while($child){
        try {
          $info = ElInfo $child
          if(-not $info.offscreen -and $info.w -gt 1 -and $info.h -gt 1){ $out.Add([PSCustomObject]@{ el = $child; info = $info }) | Out-Null }
          if($d -lt 30){ $queue.Enqueue(@($child, ($d+1))) }
        } catch {}
        try { $child = $walker.GetNextSibling($child) } catch { $child = $null }
      }
    }
    return $out
  }
  function Get-Pattern($el, $pat){
    try { if($el.TryGetCurrentPattern($pat, [ref]$null)){ return $el.GetCurrentPattern($pat) } } catch {}
    return $null
  }
  try {
    if($action -eq 'tree'){
      $max = [int]$p.max; if($max -le 0 -or $max -gt 600){ $max = 220 }
      $depth = [int]$p.depth; if($depth -le 0 -or $depth -gt 12){ $depth = 3 }
      $root = Get-RootEl; $acc = New-Object System.Collections.ArrayList
      Walk $root $depth $max $acc
      $rootInfo = $null; try { $rootInfo = ElInfo $root } catch {}
      @{ ok = $true; root = $rootInfo; count = $acc.Count; items = $acc } | ConvertTo-Json -Compress -Depth 5
      exit 0
    }
    if($action -eq 'find'){
      $max = [int]$p.max; if($max -le 0 -or $max -gt 80){ $max = 30 }
      $els = Find-AllEls 3000
      $matches = New-Object System.Collections.ArrayList
      foreach($x in $els){ if($matches.Count -ge $max){ break }; if(MatchEl $x.el){ $matches.Add($x.info) | Out-Null } }
      @{ ok = $true; count = $matches.Count; items = $matches } | ConvertTo-Json -Compress -Depth 5
      exit 0
    }
    if($action -eq 'wait'){
      $timeout = [int]$p.timeout; if($timeout -le 0 -or $timeout -gt 60000){ $timeout = 15000 }
      $end = (Get-Date).AddMilliseconds($timeout); $found = $null
      while((Get-Date) -lt $end -and -not $found){
        $els = Find-AllEls 3000
        foreach($x in $els){ if(MatchEl $x.el){ $found = $x.info; break } }
        if(-not $found){ Start-Sleep -Milliseconds 400 }
      }
      if($found){ @{ ok = $true; found = $true; item = $found } | ConvertTo-Json -Compress -Depth 5 } else { @{ ok = $true; found = $false } | ConvertTo-Json -Compress -Depth 5 }
      exit 0
    }
    # target element for click/type/keys/setvalue/read
    $target = $null
    $els = Find-AllEls 4000
    foreach($x in $els){ if(MatchEl $x.el){ $target = $x; break } }
    if(-not $target){ 'ERR:لم أجد عنصراً مطابقاً (حدد name أو id أو type)'; exit 0 }
    $info = $target.info; $el = $target.el
    if($action -eq 'read'){
      $val = ''
      $vp = Get-Pattern $el ([System.Windows.Automation.ValuePattern]::Pattern)
      if($vp){ try { $val = [string]$vp.Current.Value } catch {} }
      if(-not $val){ $tp = Get-Pattern $el ([System.Windows.Automation.TextPattern]::Pattern); if($tp){ try { $val = [string]$tp.DocumentRange.GetText(2000) } catch {} } }
      @{ ok = $true; item = $info; value = $val } | ConvertTo-Json -Compress -Depth 5
      exit 0
    }
    if($action -eq 'click'){
      $done = $false
      foreach($pat in @([System.Windows.Automation.InvokePattern]::Pattern, [System.Windows.Automation.TogglePattern]::Pattern, [System.Windows.Automation.SelectionItemPattern]::Pattern, [System.Windows.Automation.ExpandCollapsePattern]::Pattern, [System.Windows.Automation.LegacyIAccessiblePattern]::Pattern)){
        $pt = Get-Pattern $el $pat
        if($pt){
          try {
            if($pat -eq [System.Windows.Automation.InvokePattern]::Pattern){ $pt.Invoke() }
            elseif($pat -eq [System.Windows.Automation.TogglePattern]::Pattern){ $pt.Toggle() }
            elseif($pat -eq [System.Windows.Automation.SelectionItemPattern]::Pattern){ $pt.Select() }
            elseif($pat -eq [System.Windows.Automation.ExpandCollapsePattern]::Pattern){ $pt.Expand() }
            elseif($pat -eq [System.Windows.Automation.LegacyIAccessiblePattern]::Pattern){ $pt.DoDefaultAction() }
            $done = $true; break
          } catch {}
        }
      }
      if(-not $done){ try { $el.SetFocus(); [System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); $done = $true } catch {} }
      @{ ok = $done; item = $info; method = ($(if($done){'pattern/focus'}else{'none'})) } | ConvertTo-Json -Compress -Depth 5
      exit 0
    }
    if($action -eq 'setvalue' -or $action -eq 'type'){
      $txt = [string]$p.text
      $vp = Get-Pattern $el ([System.Windows.Automation.ValuePattern]::Pattern)
      $ok = $false
      if($vp -and -not $vp.Current.IsReadOnly){ try { $vp.SetValue($txt); $ok = $true } catch {} }
      if(-not $ok){
        try {
          $el.SetFocus(); Start-Sleep -Milliseconds 120
          if($action -eq 'type'){ Set-Clipboard -Value $txt; Start-Sleep -Milliseconds 80; [System.Windows.Forms.SendKeys]::SendWait('^v') }
          else { Set-Clipboard -Value $txt; Start-Sleep -Milliseconds 80; [System.Windows.Forms.SendKeys]::SendWait('^a'); [System.Windows.Forms.SendKeys]::SendWait('^v') }
          $ok = $true
        } catch {}
      }
      @{ ok = $ok; item = $info; via = ($(if($vp){'ValuePattern'}else{'focus+paste'})) } | ConvertTo-Json -Compress -Depth 5
      exit 0
    }
    if($action -eq 'keys'){
      $ok = $false
      try { $el.SetFocus(); Start-Sleep -Milliseconds 100; [System.Windows.Forms.SendKeys]::SendWait([string]$p.keys); $ok = $true } catch {}
      @{ ok = $ok; item = $info } | ConvertTo-Json -Compress -Depth 5
      exit 0
    }
    'ERR:action غير مدعوم (tree, find, wait, click, read, type, setvalue, keys)'
    exit 0
  } catch {
    @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress -Depth 4
    exit 0
  }
}

if($mode -eq 'ocr'){
  $img = [string]$p.path
  if(-not $img -or -not (Test-Path $img)){ 'ERR:الصورة غير موجودة'; exit 0 }
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1)
    function Await($WinRtTask, $ResultType){
      $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
      $netTask = $asTask.Invoke($null, @($WinRtTask))
      $netTask.Wait(-1) | Out-Null
      $netTask.Result
    }
    [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
    [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
    [Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($img)) ([Windows.Storage.StorageFile])
    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $eng = $null
    $lang = [string]$p.lang
    if($lang){
      $le = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Where-Object { $_.LanguageTag -like ($lang + '*') } | Select-Object -First 1
      if($le){ $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($le) }
    }
    if(-not $eng){ $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
    if(-not $eng){ 'ERR:لا يوجد محرك OCR متاح في النظام'; exit 0 }
    $result = Await ($eng.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $lines = @($result.Lines | ForEach-Object { $_.Text })
    @{ ok = $true; lang = $eng.RecognizerLanguage.LanguageTag; lines = $lines.Count; text = ($lines -join "`n") } | ConvertTo-Json -Compress -Depth 4
  } catch {
    @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress -Depth 4
  }
  exit 0
}

'ERR:mode غير معروف'
