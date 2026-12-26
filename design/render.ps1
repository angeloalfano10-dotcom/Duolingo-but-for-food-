# Exports mockup.html to PNGs. Usage: render.ps1 [-Views brand,screens] [-Scale 2]
param([string[]]$Views=@('brand','screens','tonight','dish','cook','look','next','book','list','table'),[int]$Scale=2,[string]$Out=$PSScriptRoot,[int]$BrandHeight=4000)
$chrome='C:\Program Files\Google\Chrome\Application\chrome.exe'
$url=([Uri](Join-Path $PSScriptRoot 'mockup.html')).AbsoluteUri
New-Item -ItemType Directory -Force (Join-Path $Out 'screens') | Out-Null
for($i=0;$i -lt $Views.Count;$i+=4){
  $batch=foreach($v in $Views[$i..([Math]::Min($i+3,$Views.Count-1))]){
    $size=switch($v){'brand'{"2000,$BrandHeight"}'screens'{'1888,2100'}'fonts'{'1888,1080'}default{'470,924'}}
    $file=if($v -in 'brand','screens','fonts'){Join-Path $Out "$v.png"}else{Join-Path $Out "screens\$v.png"}
    $prof=Join-Path $env:TEMP "bt-render-$v"
    $p=Start-Process $chrome "--headless=new --disable-gpu --hide-scrollbars --no-first-run --force-device-scale-factor=$Scale --user-data-dir=`"$prof`" --virtual-time-budget=10000 --window-size=$size --screenshot=`"$file`" `"$url`?view=$v`"" -PassThru
    $null=$p.Handle; [pscustomobject]@{View=$v;P=$p;File=$file}
  }
  foreach($b in $batch){ if(-not $b.P.WaitForExit(60000)){$b.P.Kill()}; "$($b.View): exit $($b.P.ExitCode), $((Get-Item $b.File -ErrorAction SilentlyContinue).Length) bytes" }
}
