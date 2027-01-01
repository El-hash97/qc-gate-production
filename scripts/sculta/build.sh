#!/bin/sh
# Rebuilds public/models/<name>.glb from scripts/sculta/<name>.sculta.
# Needs Sculta (https://github.com/wrong-nebula/sculta): SCULTA=/path/to/sculta/bin/sculta.mjs
# Usage: SCULTA=... sh scripts/sculta/build.sh [name ...]
set -e
cd "$(dirname "$0")"
[ $# -gt 0 ] || set -- $(ls *.sculta | sed 's/\.sculta$//')
for n in "$@"; do
  # a reused part name silently replaces the earlier part
  dup=$(sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\) *=.*/\1/p' "$n.sculta" | sort | uniq -d)
  [ -z "$dup" ] || { echo "$n: duplicate part names:" $dup >&2; exit 1; }
  node "${SCULTA:?set SCULTA to bin/sculta.mjs}" eval --scene --out "../../public/models/$n.glb" "$n.sculta" | head -1
done
