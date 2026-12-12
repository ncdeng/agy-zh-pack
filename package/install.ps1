# agy-zh (Chinese plugin for Antigravity): one-line install for Windows. Run in PowerShell:
#   Install:   irm https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.ps1 | iex
#   Uninstall: $env:AGY_ZH_ACTION='uninstall'; irm https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.ps1 | iex
# It finds Antigravity.exe, downloads package/web-install.mjs and runs it with the Node built into Antigravity
# (ELECTRON_RUN_AS_NODE=1). web-install.mjs downloads the newest plugin files and setup.mjs; the result is the same as
# the install script in the zip.
# Rules for this file:
# - ASCII only. Windows PowerShell 5.1 decodes "irm | iex" text as Latin-1, so other characters would be garbled.
#   Messages are written as Msg 'English' 'Chinese': the Chinese text is kept as UTF-8 base64 and decoded when shown.
# - No "exit": under "iex" it would close the user's PowerShell window. Everything runs in one script block and uses "return".
# - Start-Process -NoNewWindow -Wait: Antigravity.exe is a GUI program, so PowerShell would not wait for it with "&".
#   With -NoNewWindow it shares this console, so the questions of the installer show here and read the answers here.
# Environment variables: AGY_ZH_REF (use this commit or branch and do not ask GitHub; for tests), AGY_ZH_APP (path of Antigravity.exe),
# AGY_ZH_LANG (zh or en: language of the messages; without it, Chinese is used if the display language, the region or the
# language list of Windows contains Chinese).
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $langs = @($PSUICulture, $PSCulture)
  try { $langs += @((Get-ItemProperty -Path 'HKCU:\Control Panel\International\User Profile' -ErrorAction Stop).Languages) } catch {}
  $lang = if ($env:AGY_ZH_LANG -match '^(zh|en)$') { $env:AGY_ZH_LANG.ToLower() } elseif ($langs -match '^zh\b') { 'zh' } else { 'en' }
  function Msg([string]$en, [string]$b64) { if ($lang -eq 'zh') { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) } else { $en } }

  $action = if ($env:AGY_ZH_ACTION) { $env:AGY_ZH_ACTION } else { 'install' }
  Remove-Item Env:AGY_ZH_ACTION -ErrorAction SilentlyContinue
  if ($action -ne 'install' -and $action -ne 'uninstall') { Write-Host '  AGY_ZH_ACTION must be install or uninstall.'; return }
  if ($env:OS -ne 'Windows_NT') {
    Write-Host (Msg '  This script is for Windows only. On macOS, run the line from the README in Terminal.' 'ICDov5nkuKrohJrmnKzlj6rnlKjkuo4gV2luZG93c+OAgm1hY09TIOivt+WcqOKAnOe7iOerr+KAnemHjOi/kOihjCBSRUFETUUg6YeM55qE6YKj5LiA6KGM5ZG95Luk44CC')
    return
  }
  $agy = if ($env:AGY_ZH_APP) { $env:AGY_ZH_APP } else { Join-Path $env:LOCALAPPDATA 'Programs\antigravity\Antigravity.exe' }
  if (-not (Test-Path -LiteralPath $agy)) {
    Write-Host ((Msg '  Antigravity was not found: ' 'ICDmsqHmib7liLAgQW50aWdyYXZpdHnvvJo=') + $agy)
    Write-Host (Msg '  Install Antigravity and sign in once, then run this line again.' 'ICDor7flhYjlronoo4UgQW50aWdyYXZpdHkg5bm255m75b2V5LiA5qyh77yM5YaN6L+Q6KGM6L+Z5LiA6KGM5ZG95Luk44CC')
    return
  }
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

  # Ask GitHub for the latest commit of main and download by commit: jsDelivr caches by branch (@main), and a node can serve
  # old files for hours (see lib/remote-source.mjs). If GitHub cannot be reached, download by branch; web-install.mjs then
  # finds the newest version by itself.
  $sha = $env:AGY_ZH_REF
  if (-not $sha) {
    try {
      $r = Invoke-RestMethod -Uri 'https://api.github.com/repos/ncdeng/agy-zh-pack/git/ref/heads/main' -TimeoutSec 10 -UseBasicParsing
      if ($r.object.sha -match '^[0-9a-f]{40}$') { $sha = $r.object.sha }
    } catch {}
  }
  $ref = if ($sha) { $sha } else { 'main' }
  $tmp =Join-Path ([IO.Path]::GetTempPath()) ('agy-zh-web-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $js = Join-Path $tmp 'web-install.mjs'
  $got = $null
  foreach ($h in 'cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'raw.githubusercontent.com') {
    $url = if ($h -eq 'raw.githubusercontent.com') { "https://raw.githubusercontent.com/ncdeng/agy-zh-pack/$ref/package/web-install.mjs" } else { "https://$h/gh/ncdeng/agy-zh-pack@$ref/package/web-install.mjs" }
    try {
      Invoke-WebRequest -Uri $url -OutFile $js -UseBasicParsing -TimeoutSec 60
      if ((Get-Item -LiteralPath $js).Length -gt 0) { $got = $h; break }
    } catch {}
  }
  if (-not $got) {
    Write-Host (Msg '  Download failed: jsDelivr and GitHub cannot be reached. Check the network and try again, or download the package from https://github.com/ncdeng/agy-zh-pack/releases/latest' 'ICDkuIvovb3lpLHotKXvvJrov57kuI3kuIoganNEZWxpdnIg5ZKMIEdpdEh1YuOAguivt+ajgOafpee9kee7nOWQjuWGjeivle+8m+S5n+WPr+S7peS7jiBodHRwczovL2dpdGh1Yi5jb20vbmNkZW5nL2FneS16aC1wYWNrL3JlbGVhc2VzL2xhdGVzdCDkuIvovb3lronoo4XljIXlronoo4XjgII=')
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    return
  }

  $saved = @{}
  foreach ($k in 'ELECTRON_RUN_AS_NODE', 'AGY_ZH_MIRROR', 'NODE_USE_ENV_PROXY', 'AGY_ZH_REF', 'AGY_ZH_LANG') { $saved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process') }
  try {
    [Environment]::SetEnvironmentVariable('ELECTRON_RUN_AS_NODE', '1', 'Process')
    [Environment]::SetEnvironmentVariable('AGY_ZH_MIRROR', $got, 'Process')
    if ($lang -eq 'zh') { [Environment]::SetEnvironmentVariable('AGY_ZH_LANG', 'zh', 'Process') }
    # the commit found above goes to web-install.mjs, so it uses the same commit for the version number and setup.mjs
    if ($sha) { [Environment]::SetEnvironmentVariable('AGY_ZH_REF', $sha, 'Process') }
    [Environment]::SetEnvironmentVariable('NODE_USE_ENV_PROXY', '1', 'Process')
    Start-Process -FilePath $agy -ArgumentList @(('"' + $js + '"'), $action) -NoNewWindow -Wait | Out-Null
  } catch {
    Write-Host ((Msg '  The Node built into Antigravity could not be started: ' 'ICDmsqHog73ov5DooYwgQW50aWdyYXZpdHkg6Ieq5bim55qEIE5vZGXvvJo=') + $_.Exception.Message)
  } finally {
    foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k], 'Process') }
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}
