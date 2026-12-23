#!/bin/sh
# Installs Samebook. If Bun is missing, it asks before installing it.
#   curl -fsSL https://raw.githubusercontent.com/grtsnx/samebook/main/install.sh | sh
# Add "-s -- --yes" after "sh" to say yes ahead of time.
set -eu

SOURCE="${SAMEBOOK_SOURCE:-github:grtsnx/samebook}"
BUN_INSTALLER="${BUN_INSTALLER:-https://bun.sh/install}"
YES=no

say() { printf ' %s\n' "$1"; }
stop() { printf '\n ! %s\n\n' "$1" >&2; exit 1; }

# The script itself arrives on stdin, so questions go to the terminal directly.
has_terminal() { (exec </dev/tty) 2>/dev/null; }

ask() {
  [ "$YES" = yes ] && return 0
  has_terminal || return 1
  printf ' %s (y/n) ' "$1" >/dev/tty
  read -r answer </dev/tty || return 1
  case "$answer" in y | Y | yes | Yes | YES) return 0 ;; *) return 1 ;; esac
}

find_bun() {
  for bun in "$(command -v bun || true)" "${BUN_INSTALL:-$HOME/.bun}/bin/bun"; do
    if [ -n "$bun" ] && [ -x "$bun" ]; then BUN=$bun; return 0; fi
  done
  return 1
}

bun_is_new_enough() {
  version=$("$BUN" --version) || return 1
  major=${version%%.*}
  rest=${version#*.}
  minor=${rest%%.*}
  [ "$major" -gt 1 ] || { [ "$major" -eq 1 ] && [ "$minor" -ge 4 ]; }
}

install_bun() {
  command -v bash >/dev/null || stop "Bun's installer needs bash. Install bash, then run this again."
  command -v unzip >/dev/null || stop "Bun's installer needs unzip. Install unzip, then run this again."
  installer=$(mktemp)
  trap 'rm -f "$installer"' EXIT
  curl -fsSL "$BUN_INSTALLER" -o "$installer" || stop "Couldn't download Bun. Check your internet, then run this again."
  bash "$installer" </dev/null || stop "Bun didn't install. The reason is just above."
  find_bun || stop "Bun was installed, but I can't find it. Open a new terminal and run this again."
}

main() {
  for arg in "$@"; do
    case "$arg" in
      --yes | -y) YES=yes ;;
      *) stop "I don't know the option $arg. The only one is --yes." ;;
    esac
  done
  printf '\n Samebook\n The same book for every AI.\n\n'

  if ! find_bun; then
    say "Samebook runs on Bun, a free tool that isn't on this computer yet."
    say "It comes from bun.sh and goes in ${BUN_INSTALL:-$HOME/.bun}."
    ask 'Install Bun now?' || stop 'Nothing was installed. Get Bun from https://bun.sh, or run this again and answer y.'
    install_bun
  elif ! bun_is_new_enough; then
    say "Samebook needs Bun 1.4 or newer. You have $("$BUN" --version)."
    ask 'Update Bun now?' || stop 'Nothing was changed. Update Bun yourself, then run this again.'
    "$BUN" upgrade || stop "Bun didn't update. If you got it from Homebrew, run: brew upgrade bun"
  fi

  before=$PATH
  PATH="$(dirname "$BUN"):$PATH"
  export PATH
  "$BUN" install -g "$SOURCE" || stop "Samebook didn't install. The reason is just above."
  samebook="$("$BUN" pm bin -g)/samebook"
  [ -x "$samebook" ] || stop "Samebook was installed, but I can't find it. Open a new terminal and run: samebook setup"

  # Bun on a Mac can't read keys from /dev/tty, only from the terminal's own name, like /dev/ttys003.
  if terminal=$(tty <&2 2>/dev/null); then
    "$samebook" setup <"$terminal" || stop 'Samebook is installed, but setting it up stopped. To finish, run: samebook setup'
  elif [ "$YES" = yes ]; then
    "$samebook" setup || stop 'Samebook is installed, but setting it up stopped. To finish, run: samebook setup'
  else
    say 'Samebook is installed. To finish, run: samebook setup'
  fi
  if ! (PATH=$before; command -v samebook >/dev/null); then
    say "Open a new terminal before you use the samebook command."
    say "If it isn't found there, add this folder to your PATH: $(dirname "$samebook")"
  fi
}

main "$@"
