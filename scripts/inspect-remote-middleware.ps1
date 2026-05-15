param(
  [string]$HostAddress = "localhost"
)

$ports = @(22, 5432, 55432, 6379, 56379)
foreach ($port in $ports) {
  Test-NetConnection $HostAddress -Port $port |
    Select-Object ComputerName, RemotePort, TcpTestSucceeded
}

