#!/usr/bin/env bash
# Checks the two Linux packages on a throwaway Ubuntu machine: installs, starts
# and removes them. For CI only: it uses sudo, changes sysctls and /etc/hosts.
#
#   test-linux-packages.sh <folder with the packages> <folder for the logs>
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
packages=$(realpath "$1")
mkdir -p "$2"
logs=$(realpath "$2")
work=$(mktemp -d)
version=$(node -p "require('$root/package.json').version")
appimage="$packages/Orwell-$version-linux-x86_64.AppImage"
deb="$packages/Orwell-$version-linux-amd64.deb"
userns=/proc/sys/kernel/apparmor_restrict_unprivileged_userns

say() { printf '\n== %s\n' "$*"; }
fail() { printf 'FAILED: %s\n' "$*" >&2; exit 1; }

stop_app() {
  pkill -TERM -x orwell || true
  for _ in $(seq 20); do pgrep -x orwell >/dev/null || return 0; sleep 0.5; done
  pkill -KILL -x orwell || true
  sleep 1
}
xvfb=
trap 'stop_app; [ -z "$xvfb" ] || kill "$xvfb" || true' EXIT

# starts <name> <window class> <command>: starts it as a person would, and waits
# for the window. Then every
# renderer must be in a process namespace of its own (the sandbox, by user
# namespaces or by the setuid helper) and under a seccomp filter.
starts() {
  local name=$1 class=$2 log="$logs/$1.log" home window= pid renderers
  shift 2
  home=$(mktemp -d "$work/home.XXXX")
  env -u WAYLAND_DISPLAY -u XDG_CONFIG_HOME -u XDG_DATA_HOME HOME="$home" LANG=en_GB.UTF-8 \
    dbus-run-session -- "$@" >"$log" 2>&1 &
  for _ in $(seq 60); do
    window=$(xdotool search --onlyvisible --class "^${class//./\\.}\$" 2>/dev/null | head -1 || true)
    [ -z "$window" ] || break
    sleep 1
  done
  [ -n "$window" ] || { cat "$log"; fail "$name: no window in 60 s"; }
  sleep 10
  xprop -id "$window" WM_CLASS WM_NAME || true
  renderers=$(pgrep -x orwell -a | grep -e '--type=renderer' | cut -d' ' -f1 || true)
  [ -n "$renderers" ] || { cat "$log"; fail "$name: no renderer 10 s after the window"; }
  if pgrep -x orwell -a | grep -e '--no-sandbox'; then fail "$name: a process runs with the sandbox off"; fi
  for pid in $renderers; do
    [ "$(sudo readlink "/proc/$pid/ns/pid")" != "$(readlink /proc/self/ns/pid)" ] || fail "$name: renderer $pid is outside the sandbox"
    grep -qE '^Seccomp:\s+2$' <(sudo cat "/proc/$pid/status") || fail "$name: renderer $pid has no seccomp filter"
  done
  stop_app
  echo "ok: $name starts, sandbox on"
}

say "Names, and no network to the real server"
ls -l "$packages"
[ -f "$appimage" ] || fail "no $appimage"
[ -f "$deb" ] || fail "no $deb"
echo "127.0.0.1 orwell.pt" | sudo tee -a /etc/hosts >/dev/null
Xvfb :99 -screen 0 1440x900x24 >"$logs/xvfb.log" 2>&1 &
xvfb=$!
export DISPLAY=:99
sleep 2

say "The .deb: fields and files"
dpkg-deb --info "$deb"
[ "$(dpkg-deb -f "$deb" Package)" = orwell ] || fail "package name"
[ "$(dpkg-deb -f "$deb" Version)" = "$version" ] || fail "package version"
[ "$(dpkg-deb -f "$deb" Architecture)" = amd64 ] || fail "package architecture"
[ "$(dpkg-deb -f "$deb" Maintainer)" = "Duarte Bivar <orwell.eu@proton.me>" ] || fail "package maintainer"
dpkg-deb -f "$deb" Depends | grep -qF 'libasound2t64 | libasound2' || fail "the sound library alternative"

say "The .deb: install"
sudo apt-get install -y "$deb"
desktop=/usr/share/applications/pt.orwell.app.desktop
cat "$desktop"
desktop-file-validate "$desktop"
grep -qx 'StartupWMClass=pt.orwell.app' "$desktop" || fail "StartupWMClass"
grep -qx 'Exec=/opt/Orwell/orwell %U' "$desktop" || fail "Exec"
[ "$(xdg-mime query default x-scheme-handler/orwell)" = pt.orwell.app.desktop ] || fail "orwell:// does not open Orwell"
[ "$(readlink -f /usr/bin/orwell)" = /opt/Orwell/orwell ] || fail "the orwell command"
for size in 16 24 32 48 64 128 256 512; do
  [ -f "/usr/share/icons/hicolor/${size}x${size}/apps/orwell.png" ] || fail "icon $size"
done
for file in resources/LICENSE.txt resources/NOTICE.txt resources/THIRD-PARTY-NOTICES.txt LICENSE.electron.txt LICENSES.chromium.html; do
  [ -s "/opt/Orwell/$file" ] || fail "missing /opt/Orwell/$file"
done
[ -s /usr/share/doc/orwell/copyright ] || fail "missing copyright"
[ -z "$(find /opt/Orwell -not -user root -print -quit)" ] || fail "a file is not owned by root"
[ -z "$(find /opt/Orwell -perm -o+w -not -type l -print -quit)" ] || fail "a file is writable by everyone"
[ -z "$(find /opt/Orwell -name '*.node' -print -quit)" ] || fail "a native module: is it for Linux?"
node "$root/scripts/verificar-fusiveis.mjs" /opt/Orwell/orwell

say "The .deb: start"
if [ -e "$userns" ]; then
  # Ubuntu 22.04: a new kernel has the limit, off by default, and its AppArmor cannot read a
  # profile that lifts it. The install script then puts none, and the app needs none.
  if apparmor_parser --skip-kernel-load --debug /opt/Orwell/resources/apparmor-profile >/dev/null 2>&1; then
    [ -f /etc/apparmor.d/orwell ] || fail "no AppArmor profile"
    sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=1
  else
    [ "$(cat "$userns")" = 0 ] || fail "the limit is on and the profile cannot be installed"
    echo "this AppArmor does not read the profile, and the limit is off: started as the system is"
  fi
fi
starts deb pt.orwell.app /usr/bin/orwell

say "The .deb: remove"
sudo apt-get purge -y orwell
for path in /opt/Orwell/orwell /usr/bin/orwell /etc/apparmor.d/orwell "$desktop"; do
  [ ! -e "$path" ] || fail "$path stays after the removal"
done

say "The AppImage: contents"
chmod +x "$appimage"
if readelf -d "$appimage" 2>/dev/null | grep -q NEEDED; then fail "the runtime is not static: it needs libfuse2"; fi
(cd "$work" && "$appimage" --appimage-extract >/dev/null)
content="$work/squashfs-root"
cat "$content/pt.orwell.app.desktop"
grep -qx 'StartupWMClass=pt.orwell.app.appimage' "$content/pt.orwell.app.desktop" || fail "AppImage: StartupWMClass"
if grep -q -e '--no-sandbox' "$content/pt.orwell.app.desktop" "$content/AppRun"; then fail "the AppImage turns the sandbox off"; fi
cmp "$content/AppRun" "$root/apps/client/recursos/linux/AppRun" || fail "the AppImage has another AppRun"
for file in LICENSE.txt NOTICE.txt THIRD-PARTY-NOTICES.txt; do
  [ -s "$content/resources/$file" ] || fail "AppImage: missing $file"
done
node "$root/scripts/verificar-fusiveis.mjs" "$content/orwell"

if [ -e "$userns" ]; then
  say "The AppImage: refuses to start where the sandbox is blocked, and says why"
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=1
  code=0
  HOME=$(mktemp -d "$work/home.XXXX") LANG=en_GB.UTF-8 timeout 60 "$appimage" >"$logs/appimage-blocked.log" 2>&1 || code=$?
  cat "$logs/appimage-blocked.log"
  [ "$code" -ge 128 ] || fail "the AppImage ended with $code, not with the refusal of Chromium"
  grep -q 'Error 950' "$logs/appimage-blocked.log" || fail "the refusal is not explained"
  stop_app
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
fi

say "The AppImage: start"
starts appimage pt.orwell.app.appimage "$appimage"

say "All passed"
