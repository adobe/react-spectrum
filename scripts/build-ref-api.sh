#!/usr/bin/env bash
# Build a git ref in a temporary worktree, then extract its public TypeScript
# API with `tsdiff get-local-api`.
#
# tsdiff never installs or builds a repo; it only reads declarations that were
# built ahead of time. This script does the building for a ref other than the
# current checkout, e.g. to produce a baseline for `tsdiff compare`:
#
#   scripts/build-ref-api.sh --fetch origin/main dist/base-api
#
# Usage:
#   scripts/build-ref-api.sh [--fetch] [--keep] <ref> [output-dir] [-- <get-local-api args>]
#
#   <ref>        Branch, tag or SHA in the git repo containing the current
#                directory.
#   output-dir   Where to write the api.json tree, relative to the current
#                directory. Default: dist/base-api
#   --fetch      Run `git fetch` first so e.g. origin/main is current. A failed
#                fetch only warns.
#   --keep       Keep the worktree afterwards (e.g. to debug a failed build) and
#                print its path.
#   -- <args>    Passed on to `tsdiff get-local-api`, e.g. `-- --allow-failures`.
#
# The ref is installed and built from its own lockfile and scripts, and then
# extracted with its own tsdiff.json and node_modules toolchain. To extract it
# with the current checkout's config instead, pass `-- --config tsdiff.json`;
# paths in the passed-on args are relative to the current directory.
#
# Environment:
#   TSDIFF              tsdiff binary.
#                       Default: <repo>/packages/dev/tsdiff/target/release/tsdiff
#   TSDIFF_REF_INSTALL  Install command, run in the worktree.
#                       Default: yarn install --no-immutable
#   TSDIFF_REF_BUILD    Build command, run in the worktree. Default: yarn build
#
# The install and build commands are split on whitespace and run without a
# shell, so they can't contain quotes, pipes or `&&`; point them at a script
# for anything more involved. Use `true` to skip a step.
set -euo pipefail

usage() {
  echo "usage: $0 [--fetch] [--keep] <ref> [output-dir] [-- <tsdiff get-local-api args>]"
}

fetch=0
keep=0
ref=
out=
extra=()
while [ $# -gt 0 ]; do
  case $1 in
    --fetch) fetch=1 ;;
    --keep) keep=1 ;;
    -h | --help)
      usage
      exit 0
      ;;
    --)
      shift
      extra=("$@")
      break
      ;;
    -*)
      echo "error: unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
    *)
      if [ -z "$ref" ]; then
        ref=$1
      elif [ -z "$out" ]; then
        out=$1
      else
        echo "error: unexpected argument: $1" >&2
        usage >&2
        exit 2
      fi
      ;;
  esac
  shift
done

if [ -z "$ref" ]; then
  usage >&2
  exit 2
fi

# tsdiff reads a different checkout, so pin the output to the caller's cwd.
out=${out:-dist/base-api}
case $out in
  /*) ;;
  *) out="$PWD/$out" ;;
esac

toplevel=$(git rev-parse --show-toplevel)
tsdiff=${TSDIFF:-$toplevel/packages/dev/tsdiff/target/release/tsdiff}
if ! command -v "$tsdiff" > /dev/null 2>&1; then
  echo "error: tsdiff binary not found: $tsdiff" >&2
  echo "Run \`cargo build --release\` in packages/dev/tsdiff, or set TSDIFF." >&2
  exit 1
fi

read -r -a install_cmd <<< "${TSDIFF_REF_INSTALL:-yarn install --no-immutable}"
read -r -a build_cmd <<< "${TSDIFF_REF_BUILD:-yarn build}"
if [ "${#install_cmd[@]}" -eq 0 ] || [ "${#build_cmd[@]}" -eq 0 ]; then
  echo "error: TSDIFF_REF_INSTALL and TSDIFF_REF_BUILD can't be blank; use \`true\` to skip a step" >&2
  exit 2
fi

if [ "$fetch" = 1 ]; then
  echo "build-ref-api: git fetch"
  # BatchMode makes ssh fail instead of waiting on a host-key or passphrase prompt.
  git -C "$toplevel" -c core.sshCommand="ssh -o BatchMode=yes" fetch --quiet ||
    echo "warning: git fetch failed; continuing with local refs" >&2
fi

if ! sha=$(git -C "$toplevel" rev-parse --verify --quiet "$ref^{commit}"); then
  echo "error: unknown git ref: $ref" >&2
  exit 1
fi
label=$ref
[ "$ref" = "$sha" ] || label="$ref ($sha)"

tmp=${TMPDIR:-/tmp}
wt=$(mktemp -d "${tmp%/}/build-ref-api.XXXXXX")
added=0

cleanup() {
  local status=$?
  if [ "$keep" = 1 ] && [ "$added" = 1 ]; then
    echo "build-ref-api: kept worktree at $wt"
    echo "build-ref-api: remove it with: git worktree remove --force $wt"
  else
    git -C "$toplevel" worktree remove --force "$wt" > /dev/null 2>&1 || true
    git -C "$toplevel" worktree prune || true
    rm -rf "$wt"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "build-ref-api: checking out $label in $wt"
git -C "$toplevel" worktree add --detach "$wt" "$sha"
added=1

echo "build-ref-api: ${install_cmd[*]}"
(cd "$wt" && "${install_cmd[@]}")

echo "build-ref-api: ${build_cmd[*]}"
(cd "$wt" && "${build_cmd[@]}")

"$tsdiff" get-local-api --repo-root "$wt" --output "$out" ${extra[@]+"${extra[@]}"}
echo "build-ref-api: $ref API written to $out"
