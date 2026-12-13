# Run as Windows administrator. The bridge and Gaudo must already be running in WSL.
param(
    [Parameter(Mandatory=$true)][string]$LanAddress,
    [Parameter(Mandatory=$true)][string]$WslAddress,
    [int]$PublicPort = 8766,
    [int]$BridgePort = 8767
)
$ErrorActionPreference = 'Stop'
foreach ($Address in @($LanAddress, $WslAddress)) {
    $Parsed = [System.Net.IPAddress]::Parse($Address)
    if ($Parsed.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { throw 'IPv4 addresses required.' }
    $Bytes = $Parsed.GetAddressBytes()
    if (-not ($Bytes[0] -eq 10 -or ($Bytes[0] -eq 172 -and $Bytes[1] -ge 16 -and $Bytes[1] -le 31) -or ($Bytes[0] -eq 192 -and $Bytes[1] -eq 168))) { throw 'Private network addresses required.' }
}
if ($PublicPort -lt 1024 -or $PublicPort -gt 65535 -or $BridgePort -lt 1024 -or $BridgePort -gt 65535) { throw 'Invalid port.' }
$RuleName = 'Gaudo-Tablet-HTTPS'
Start-Service iphlpsvc
& netsh interface portproxy add v4tov4 listenaddress=$LanAddress listenport=$PublicPort connectaddress=$WslAddress connectport=$BridgePort
if ($LASTEXITCODE -ne 0) { throw 'Windows port forwarding failed.' }
if (Get-NetFirewallRule -Name $RuleName -ErrorAction SilentlyContinue) {
    Remove-NetFirewallRule -Name $RuleName
}
New-NetFirewallRule -Name $RuleName -DisplayName 'Gaudo tablet HTTPS (private home network)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $PublicPort -LocalAddress $LanAddress -RemoteAddress LocalSubnet -Profile Private | Out-Null
Write-Output 'Gaudo tablet access enabled for the private home network.'
