# aka-claude-tools:managed-hook — plugin guard client. Safe to delete.
# Sends one guard hook call to the resident guard server (guard-server.ts) and prints its
# answer, or runs `bun <guard>.ts` itself with the same input whenever it does not get a
# complete answer: no server yet (it starts one for the next call), a stale socket, a refused,
# late or cut-off answer, a payload over the size limit, or a call that needs a trufflehog run or
# check, which the server leaves to the guard. The guard then runs exactly as it did before the
# server existed. Nothing is written until a whole, length-checked answer is in.
#
# Called by bun-hook-launch.sh as: perl guard-client.pl <bun> <hooks dir>/<guard>.ts
# Plain perl with no modules on the fast path, so a call costs about one process start.
my ($bun, $guard) = @ARGV;
binmode STDIN; binmode STDOUT; binmode STDERR;
# Error numbers by value: %! would load the Errno module on every call.
my ($EINTR, $EAGAIN) = (4, $^O eq 'linux' ? 11 : 35);
my $q = '';
while (1) {
  my $n = sysread(STDIN, $q, 65536, length $q);
  if (!defined $n) {
    next if $! == $EINTR;
    if ($! == $EAGAIN) { vec(my $in = '', 0, 1) = 1; select $in, undef, undef, undef; next; }
    # Input that cannot be read is not an empty or a shorter input: the guard gets a stdin it cannot
    # read either (a directory), and gives its own answer to that.
    open STDIN, '<', '/';
    exec { $bun } $bun, $guard;
    exit_inactive();
  }
  last if $n == 0;
}

# Run the guard the old way, with the input on a fresh pipe; bun's exit status is the hook's.
sub fallback {
  alarm 0;   # a pending alarm would outlive exec and kill the guard
  pipe(my $r, my $w) or exit_inactive();
  my $pid = fork;
  exit_inactive() unless defined $pid;
  if (!$pid) {
    close $r; binmode $w;
    local $SIG{PIPE} = 'DEFAULT';
    print $w $q; close $w;
    exit 0;
  }
  close $w;
  open(STDIN, '<&', $r) or exit_inactive();
  close $r;
  exec { $bun } $bun, $guard;
  exit_inactive();
}
sub exit_inactive {
  print STDERR "[aka-claude-tools] guard INACTIVE: could not start bun for this call - allowing (fail-open).\n";
  exit 0;
}

my ($dir, $name) = $guard =~ m{^(/.*)/(command-guard|mcp-guard|post-guard)\.ts$} or fallback();
my $home = $ENV{HOME};
fallback() unless defined $home && $home =~ m{^/} && $home !~ /\n/ && $dir !~ /\n/;
fallback() if length($q) > 1024 * 1024;
# The server does not know this call's environment. CT_TEXT_COMMANDS counts only for a here-document.
fallback() if $name eq 'command-guard' && ($ENV{CT_TEXT_COMMANDS} // '') ne '' && $q =~ /<<|\\u003c/i;
my $run = "$home/.aka-claude-tools/run";

my $h = 0x811c9dc5;
for (unpack 'C*', $dir) { $h ^= $_; $h = ($h * 0x01000193) & 0xffffffff; }
my $key = sprintf 'g-%08x', $h;
my $sock = "$run/$key.sock";
fallback() if length($sock) > 100;   # the sockaddr_un path limit (104 on macOS)

# The run directory must be ours and closed to everyone else, or nothing here is trusted.
my @st = lstat $run;
if (!@st) { start_server(); fallback(); }
fallback() unless -d _ && $st[4] == $< && ($st[2] & 077) == 0;

my $addr;
if ($^O eq 'darwin' || $^O =~ /bsd$/) { $addr = pack('CCa104', 0, 1, $sock); }
elsif ($^O eq 'linux') { $addr = pack('Sa108', 1, $sock); }
else { require Socket; $addr = Socket::pack_sockaddr_un($sock); }

my $type = ($^O eq 'linux' || $^O eq 'darwin' || $^O =~ /bsd$/) ? 1 : do { require Socket; Socket::SOCK_STREAM() };
socket(my $s, 1, $type, 0) or fallback();
if (!connect($s, $addr)) { close $s; start_server(); fallback(); }

my $req = "CT-HOOK 1 $name\nD $dir\nH $home\n";
$req .= 'P ' . length($q) . "\n" . $q;
my $ans = '';
my $ok = eval {
  local $SIG{ALRM} = sub { die "timeout\n" };
  local $SIG{PIPE} = 'IGNORE';
  alarm 5;
  for (my $o = 0; $o < length $req;) {
    my $n = syswrite($s, $req, length($req) - $o, $o);
    die "write\n" unless defined $n;
    $o += $n;
  }
  shutdown($s, 1);
  while (1) {
    my $n = sysread($s, my $b, 65536);
    die "read\n" unless defined $n;
    last if $n == 0;
    $ans .= $b;
  }
  alarm 0;
  1;
};
close $s;
fallback() unless $ok;
my ($code, $elen, $olen, $rest) = $ans =~ /\AOK (\d{1,3}) (\d+) (\d+)\n(.*)\z/s or fallback();
fallback() unless length($rest) == $elen + $olen;
$SIG{PIPE} = 'IGNORE';   # a reader that is gone must not turn the exit code into a signal
syswrite_all(\*STDERR, substr($rest, 0, $elen));
syswrite_all(\*STDOUT, substr($rest, $elen));
exit $code;

sub syswrite_all {
  my ($fh, $data) = @_;
  for (my $o = 0; $o < length $data;) {
    my $n = syswrite($fh, $data, length($data) - $o, $o);
    if (!defined $n) {
      next if $! == $EINTR;
      last if $! != $EAGAIN;
      vec(my $out = '', fileno $fh, 1) = 1; select undef, $out, undef, undef;
      next;
    }
    $o += $n;
  }
}

# Start a server for the next call: once (an atomic mkdir lock), detached, its output on
# /dev/null so the hook's own output closes when this call ends. A lock left behind by a
# server that died while starting is cleared after a minute.
sub start_server {
  my $server = "$dir/guard-server.ts";
  return unless -f $server;
  my $old = umask 077;
  mkdir "$home/.aka-claude-tools"; mkdir $run;
  umask $old;
  my @rs = lstat $run;
  return unless @rs && -d _ && $rs[4] == $< && ($rs[2] & 077) == 0;
  my $lock = "$run/$key.starting";
  if (!mkdir $lock, 0700) {
    my @ls = lstat $lock;
    rmdir $lock if @ls && time - $ls[9] > 60;
    return;
  }
  my $pid = fork;
  if (!defined $pid) { rmdir $lock; return; }
  if (!$pid) {
    open STDIN, '<', '/dev/null'; open STDOUT, '>', '/dev/null'; open STDERR, '>', '/dev/null';
    exec { $bun } $bun, $server, '--daemonize', $sock;
    exit 0;
  }
}
