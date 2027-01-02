// Windows OpenSSH can pass the same ASCII command through CMD or PowerShell.
// -EncodedCommand expects UTF-16LE, not the protocol's UTF-8 encoding.
function powershell(script) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  // A PowerShell login can treat a direct nested powershell.exe as a mini-shell
  // and wait on the protocol pipe. Keep the outer invocation a native command.
  const command = `cmd.exe /d /c powershell.exe -NoLogo -NoProfile -NonInteractive -OutputFormat Text -EncodedCommand ${encoded}`
  if (command.length > 8100) throw new RangeError('PowerShell bootstrap exceeds CMD limit')
  return command
}

export function probe(marker) {
  return powershell(`if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or $PSVersionTable.PSVersion -lt [version]'5.1') { exit 1 }
[Console]::WriteLine('${marker}' + $PSVersionTable.PSVersion.ToString())`)
}

// Never use ReadLine/StreamReader here: they can read ahead into the first
// protocol frame. Only the fixed-length UTF-8 JSON header belongs to us.
function request(marker, data, script) {
  const input = Buffer.from(JSON.stringify(data))
  const command = powershell(`$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$tag='${marker}'
$n=${input.length}
$b=[byte[]]::new($n)
$s=[Console]::OpenStandardInput()
for($i=0;$i -lt $n;$i+=$r){
  $r=$s.Read($b,$i,$n-$i)
  if(!$r){exit 1}
}
$d=[Text.Encoding]::UTF8.GetString($b) | ConvertFrom-Json
function mark($state){[Console]::Write($tag+$state+[char]10)}
${script}`)
  return { command, input }
}

// DirectoryInfo.FullName and Resolve-Path both leave junctions unresolved
// on Windows PowerShell 5.1. Ask the kernel for the final DOS drive path.
const enter = String.raw`
try {
  $p=$d.path
  if($p -notmatch '^[a-z]:[\\/]'){
    if($HOME -notmatch '^[a-z]:[\\/]'){throw 1}
    $p=[IO.Path]::Combine($HOME,$p)
  }
  [Environment]::CurrentDirectory=$p
  Add-Type -Name Dir -Namespace Nexus -MemberDefinition @'
[DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)]
public static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string p,uint a,uint s,IntPtr sa,uint c,uint f,IntPtr h);
[DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)]
public static extern uint GetFinalPathNameByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle h,System.Text.StringBuilder b,uint n,uint f);
'@
  $h=[Nexus.Dir]::CreateFile([Environment]::CurrentDirectory,0,7,[IntPtr]::Zero,3,0x2000000,[IntPtr]::Zero)
  try {
    $buf=[Text.StringBuilder]::new(32768)
    $len=[Nexus.Dir]::GetFinalPathNameByHandle($h,$buf,32768,0)
    $p=$buf.ToString()
    if(!$len -or $len -ge 32768 -or !$p.StartsWith('\\?\')){throw 1}
    $p=$p.Substring(4)
    if($p -notmatch '^[a-z]:\\'){throw 1}
    [Environment]::CurrentDirectory=$p
  } finally { $h.Dispose() }
} catch { mark path; exit 72 }
`

export const absolute = path => /^[a-z]:[\\/]/i.test(path)

export function directory(marker, path, list) {
  return request(marker, { path: path.replace(/^~(?:[\\/]|$)/, '.\\') }, enter + `
try {
  $out=${list ? '[IO.Directory]::GetDirectories($p) | ForEach-Object { $_+[char]0 }' : '$p'}
  $bytes=[Text.Encoding]::UTF8.GetBytes(($out -join ''))
  mark ok
  [Console]::OpenStandardOutput().Write($bytes,0,$bytes.Length)
} catch { mark path; exit 72 }`)
}

// ProcessStartInfo on .NET Framework has no ArgumentList. Escape quotes and
// trailing backslashes according to the Windows argv parsing rules.
function quote(arg) {
  return '"' + arg.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, '$&$&') + '"'
}

export function assistant(marker, file, args, path, claude = false) {
  const data = { file, path, args: args.map(quote).join(' '), batchSafe: args.every(arg => !/["%!^&|<>]/.test(arg)) }
  if (file.length + data.args.length > 32760 || (/\.(cmd|bat)$/i.test(file) &&
      (!data.batchSafe || /["%!]/.test(file) || file.length + data.args.length > 8000))) {
    throw Object.assign(new Error('SSH: invalid'), { code: 'invalid' })
  }
  const verify = path ? enter + 'if($p -cne $d.path){mark path; exit 72}\n' : ''
  const env = claude ? "$env:CLAUDE_CODE_DISABLE_DEFERRED_TOOL_RESUME='1'\n" : ''
  // Hold even an immediate first frame until Start succeeds. Only stdout is
  // redirected; stdin and stderr stay inherited, and no text decoder runs.
  return request(marker, data, verify + env + String.raw`
$f=$d.file
if($f -notmatch '^[a-z]:[\\/]'){
  $f=Get-Command -All -Name $f -CommandType Application -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -match '\.(exe|cmd|bat)$' } | Select-Object -First 1 -ExpandProperty Path
}
if(!$f -or ![IO.File]::Exists($f)){mark missing; exit 127}
$info=[Diagnostics.ProcessStartInfo]::new()
$info.UseShellExecute=$false
$info.RedirectStandardOutput=$true
$info.WorkingDirectory=[Environment]::CurrentDirectory
$info.FileName=$f
$info.Arguments=$d.args
if($f -match '\.(cmd|bat)$'){
  if(!$d.batchSafe -or $f -match '["%!]'){mark invalid; exit 1}
  $info.FileName=[Environment]::SystemDirectory+'\cmd.exe'
  $info.Arguments='/d /v:off /s /c ""'+$f+'" '+$d.args+'"'
  if($info.Arguments.Length -gt 8100){mark invalid; exit 1}
} elseif($f -notmatch '\.exe$'){mark missing; exit 127}
try {
  $child=[Diagnostics.Process]::Start($info)
  if(!$child){throw 1}
} catch { mark launch; exit 1 }
try {
  mark ok
  $child.StandardOutput.BaseStream.CopyTo([Console]::OpenStandardOutput())
  if(!$child.WaitForExit(5000)){exit 1}
  exit $child.ExitCode
} finally {
  if(!$child.HasExited){$child.Kill(); $child.WaitForExit()}
  $child.Dispose()
}`)
}
