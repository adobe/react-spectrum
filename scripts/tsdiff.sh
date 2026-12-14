#!/usr/bin/env bash
# Run the tsdiff API comparison flow for this checkout.
#
# This is the easy-to-run wrapper around the pieces of the flow that are easy
# to get wrong by hand:
#
#   scripts/tsdiff.sh branch    # build + stage + extract this branch's API
#   scripts/tsdiff.sh base      # build + stage + extract the baseline API
#   scripts/tsdiff.sh compare   # diff the two trees
#   scripts/tsdiff.sh all       # all three, in order (default)
#
# The branch side uses this checkout's build; the baseline side builds the
# fork point (merge-base of HEAD and origin/main by default) in a temporary
# worktree via scripts/build-ref-api.sh. Both sides are extracted with the
# same `tsdiff.json` config so config differences don't show up as added or
# removed packages.
#
# Usage:
#   scripts/tsdiff.sh [options] [branch|base|compare|all] [-- <compare args>]
#
#   --skip-build     Reuse this checkout's existing build (skip `make build`).
#   --skip-base      Skip building the baseline API (reuse existing dist/base-api).
#   --published      Use published npm packages as the baseline instead of a git ref.
#   --keep           Keep the baseline worktree/staged workspace for debugging.
#   --ref <ref>      Baseline ref to build (default: merge-base of HEAD and origin/main).
#   --package <pkg>  Filter `compare` to a specific package (substring match).
#   --interface <n>  Filter `compare` to a specific interface name.
#   --ci             Output GitHub-flavored markdown in `compare`.
#   --json           Output JSON in `compare`.
#   --verbose, -v    Print extra debug info in `compare`.
#
# Environment:
#   TSDIFF         tsdiff binary. Default: packages/dev/tsdiff/target/release/tsdiff
#   BRANCH_API_DIR Branch API output dir. Default: dist/branch-api
#   BASE_API_DIR   Baseline API output dir. Default: dist/base-api
#   BASE_REF       Baseline ref (overrides --ref and the merge-base default).
#   SKIP_BUILD     Set to 1 to skip `make build` for the branch side.
#   SKIP_BASE      Set to 1 to reuse existing BASE_API_DIR in `all`.
#   PUBLISHED      Set to 1 to use published npm packages as the baseline.
#   KEEP           Set to 1 to keep the baseline worktree/staged workspace.
#
# Examples:
#   yarn tsdiff                          # build branch + merge-base + compare
#   yarn tsdiff:skip-build               # reuse branch build + merge-base + compare
#   yarn tsdiff:published --skip-build   # reuse branch build + published npm + compare
#   yarn tsdiff:compare --package button # filter comparison output

set -euo pipefail

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"

default_tsdiff="$repo_root/packages/dev/tsdiff/target/release/tsdiff"
TSDIFF=${TSDIFF:-$default_tsdiff}
BRANCH_API_DIR=${BRANCH_API_DIR:-dist/branch-api}
BASE_API_DIR=${BASE_API_DIR:-dist/base-api}

usage() {
  cat <<'EOF'
usage: scripts/tsdiff.sh [options] [branch|base|compare|all] [-- <compare args>]

Commands:
  all       Extract branch API, build baseline API, and compare (default)
  branch    Stage and extract this branch's API (dist/branch-api)
  base      Build and extract the baseline API (dist/base-api)
  compare   Diff dist/base-api against dist/branch-api

Options:
  --skip-build       Reuse this checkout's existing build (skip `make build`)
  --skip-base        Reuse existing dist/base-api when running `all`
  --published        Use published npm packages for the baseline instead of a git ref
  --keep             Keep the baseline worktree/staged workspace for debugging
  --ref <ref>        Baseline git ref (default: merge-base of HEAD and origin/main)
  --package <pkg>    Filter `compare` output to a package (substring match)
  --interface <name> Filter `compare` output to an interface name
  --ci               Output GitHub-flavored markdown in `compare`
  --json             Output JSON in `compare`
  -v, --verbose      Print extra debug info in `compare`
EOF
}

cmd=all
skip_build=${SKIP_BUILD:-0}
skip_base=${SKIP_BASE:-0}
published=${PUBLISHED:-0}
keep=${KEEP:-0}
ref=
compare_args=()
while [ $# -gt 0 ]; do
  case "$1" in
    branch | base | compare | all)
      cmd=$1
      shift
      ;;
    --skip-build)
      skip_build=1
      shift
      ;;
    --skip-base)
      skip_base=1
      shift
      ;;
    --published)
      published=1
      shift
      ;;
    --keep)
      keep=1
      shift
      ;;
    --ref)
      ref=${2:?--ref requires a value}
      shift 2
      ;;
    --ref=*)
      ref=${1#--ref=}
      shift
      ;;
    --package | --interface)
      compare_args+=("$1" "${2:?$1 requires a value}")
      shift 2
      ;;
    --package=* | --interface=* | --ci | --json | --verbose | -v)
      compare_args+=("$1")
      shift
      ;;
    --)
      shift
      while [ $# -gt 0 ]; do
        compare_args+=("$1")
        shift
      done
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "error: unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if ! [ -x "$TSDIFF" ]; then
  if [ "$TSDIFF" = "$default_tsdiff" ] && command -v cargo > /dev/null 2>&1; then
    echo "==> Building tsdiff binary (packages/dev/tsdiff)"
    (cd "$repo_root/packages/dev/tsdiff" && cargo build --release)
  else
    echo "error: tsdiff binary not found: $TSDIFF" >&2
    echo "Run \`cargo build --release\` in packages/dev/tsdiff, or set TSDIFF." >&2
    exit 1
  fi
fi

branch() {
  echo "==> Extracting this branch's API ($BRANCH_API_DIR)"
  local staged
  if [ "$skip_build" -eq 1 ]; then
    staged=$(node scripts/stage-publish-workspace.mjs --skip-build)
  else
    staged=$(node scripts/stage-publish-workspace.mjs)
  fi
  # Remove the staged workspace on exit, including on failure.
  trap 'rm -rf "$staged"' EXIT
  "$TSDIFF" get-local-api --repo-root "$staged" --output "$BRANCH_API_DIR" --config tsdiff.json
  trap - EXIT
  rm -rf "$staged"
  echo "==> Branch API written to $BRANCH_API_DIR"
}

base() {
  if [ "$published" -eq 1 ]; then
    echo "==> Fetching published npm API ($BASE_API_DIR)"
    "$TSDIFF" get-published-api --repo-root "$repo_root" --output "$BASE_API_DIR" --config tsdiff.json
    echo "==> Baseline API written to $BASE_API_DIR"
    return
  fi

  local ref=${ref:-${BASE_REF:-}}
  if [ -z "$ref" ]; then
    ref=$(git merge-base HEAD origin/main 2>/dev/null) || {
      echo "error: could not resolve the merge-base of HEAD and origin/main." >&2
      echo "Pass --ref <ref> or set BASE_REF to the baseline to compare against." >&2
      exit 2
    }
  fi
  echo "==> Building the baseline API at $ref ($BASE_API_DIR)"
  echo "    (this builds the ref in a temporary worktree; it takes a while)"
  local keep_args=()
  if [ "$keep" -eq 1 ]; then
    keep_args=(--keep)
  fi
  scripts/build-ref-api.sh --fetch ${keep_args[@]+"${keep_args[@]}"} "$ref" "$BASE_API_DIR" -- --config tsdiff.json
  echo "==> Baseline API written to $BASE_API_DIR"
}

compare() {
  echo "==> Comparing $BASE_API_DIR against $BRANCH_API_DIR"
  "$TSDIFF" compare --base-api-dir "$BASE_API_DIR" --branch-api-dir "$BRANCH_API_DIR" --config tsdiff.json ${compare_args[@]+"${compare_args[@]}"}
}

case "$cmd" in
  branch) branch ;;
  base) base ;;
  compare) compare ;;
  all)
    branch
    if [ "$skip_base" -ne 1 ]; then
      base
    fi
    compare
    ;;
  *)
    echo "error: unknown command: $cmd" >&2
    usage >&2
    exit 2
    ;;
esac
