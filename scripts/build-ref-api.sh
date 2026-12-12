#!/usr/bin/env bash
# Build a git ref in a temporary worktree, then extract its public TypeScript
# API with `tsdiff get-local-api`.
#
# tsdiff never installs or builds a repo; it only reads declarations that were
# built ahead of time. This script does the building for a ref other than the
# current checkout, e.g. to produce a baseline for `tsdiff compare`:
#
#   scripts/build-ref-api.sh --fetch origin/main dist/base-api -- --config tsdiff.json
#
# Usage:
#   scripts/build-ref-api.sh [--fetch] [--keep] <ref> [output-dir] [-- <get-local-api args>]
#
#   <ref>        Branch, tag or SHA in the git repo containing the current
#                directory.
#   output-dir   Where to write the api.json tree, relative to the current
#                directory. Default: dist/base-api. It's removed once the ref
#                resolves, so a failed install or build can't leave a stale API
#                behind; for safety it can't be $HOME, the repo or a parent of
#                the repo.
#   --fetch      Run `git fetch` first so e.g. origin/main is current. A failed
#                fetch only warns.
#   --keep       Keep the worktree afterwards (e.g. to debug a failed build) and
#                print its path.
#   -- <args>    Passed on to `tsdiff get-local-api`, e.g. `-- --allow-failures`.
#
# The ref is installed and built from its own lockfile and scripts, then
# extracted by this checkout's tsdiff (see TSDIFF), so both sides of a
# comparison use the same extractor. When comparing it against the current
# checkout, pass `-- --config tsdiff.json` so both sides are extracted with the
# same config. Otherwise tsdiff uses the ref's tsdiff.json, if it has one, and
# config differences show up as added or removed packages. Paths in the
# passed-on args are relative to the current directory.
#
# Environment:
#   TSDIFF              tsdiff binary.
#                       Default: <repo>/packages/dev/tsdiff/target/release/tsdiff
#   TSDIFF_REF_INSTALL  Install command, run in the worktree.
#                       Default: yarn install --no-immutable
#   TSDIFF_REF_BUILD    Build command, run in the worktree. Default: yarn build
#   TSDIFF_REF_STAGE    Staging command, run with `--repo-root <worktree>` and
#                       expected to print the staged Yarn workspace path to
#                       stdout. Default:
#                       node <repo>/scripts/stage-publish-workspace.mjs --skip-build
#
# The install, build, and stage commands are split on whitespace and run without
# a shell, so they can't contain quotes, pipes or `&&`; point them at a script
# for anything more involved. Use `true` to skip install or build.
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

# The output dir gets removed below, so refuse one whose removal would take
# $HOME or the repo with it. `-ef` compares inodes, so it matches any spelling
# of a dir; comparing `pwd -P` strings misses e.g. a leading // or, on macOS, a
# different letter case.
refuse_output() {
  echo "error: refusing to remove $out: the output dir can't be \$HOME, the repo or a parent of the repo" >&2
  exit 2
}
if [ -n "${HOME:-}" ] && [ "$out" -ef "$HOME" ]; then
  refuse_output
fi
dir=$toplevel
while :; do
  if [ "$out" -ef "$dir" ]; then
    refuse_output
  fi
  parent=$(dirname "$dir")
  [ "$parent" != "$dir" ] || break
  dir=$parent
done

tsdiff=${TSDIFF:-$toplevel/packages/dev/tsdiff/target/release/tsdiff}
if ! command -v "$tsdiff" > /dev/null 2>&1; then
  echo "error: tsdiff binary not found: $tsdiff" >&2
  echo "Run \`cargo build --release\` in packages/dev/tsdiff, or set TSDIFF." >&2
  exit 1
fi

read -r -a install_cmd <<< "${TSDIFF_REF_INSTALL:-yarn install --no-immutable}"
read -r -a build_cmd <<< "${TSDIFF_REF_BUILD:-yarn build}"
if [ -n "${TSDIFF_REF_STAGE+x}" ]; then
  read -r -a stage_cmd <<< "$TSDIFF_REF_STAGE"
else
  stage_cmd=(node "$toplevel/scripts/stage-publish-workspace.mjs" --skip-build)
fi
if [ "${#install_cmd[@]}" -eq 0 ] || [ "${#build_cmd[@]}" -eq 0 ] || [ "${#stage_cmd[@]}" -eq 0 ]; then
  echo "error: TSDIFF_REF_INSTALL, TSDIFF_REF_BUILD, and TSDIFF_REF_STAGE can't be blank" >&2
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

# Clear the previous output before the checkout, so a failed install or build
# can't leave a stale API behind for a later `tsdiff compare` to pick up.
rm -rf "$out"

tmp=${TMPDIR:-/tmp}
wt=$(mktemp -d "${tmp%/}/build-ref-api.XXXXXX")
staged=
added=0

cleanup() {
  local status=$?
  if [ "$keep" = 1 ]; then
    if [ "$added" = 1 ]; then
      echo "build-ref-api: kept worktree at $wt"
      echo "build-ref-api: remove it with: git worktree remove --force $wt"
    fi
    if [ -n "$staged" ] && [ "$staged" != "$wt" ] && [ -e "$staged" ]; then
      echo "build-ref-api: kept staged workspace at $staged"
      echo "build-ref-api: remove it with: rm -rf $staged"
    fi
  else
    if [ -n "$staged" ] && [ "$staged" != "$wt" ]; then
      rm -rf "$staged"
    fi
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

echo "build-ref-api: ${stage_cmd[*]} --repo-root $wt"
staged=$("${stage_cmd[@]}" --repo-root "$wt")
if [ -z "$staged" ] || [ ! -d "$staged" ]; then
  echo "error: staging command did not print a valid workspace directory: $staged" >&2
  exit 1
fi

"$tsdiff" get-local-api --repo-root "$staged" --output "$out" ${extra[@]+"${extra[@]}"}
echo "build-ref-api: $ref API written to $out"
