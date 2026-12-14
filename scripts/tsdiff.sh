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
#   scripts/tsdiff.sh [--skip-build] [--keep] [--ref <ref>] <branch|base|compare|all>
#
#   --skip-build   Reuse this checkout's existing build (skip `make build`).
#   --keep         Keep the baseline worktree/staged workspace for debugging.
#   --ref <ref>    Baseline ref to build (default: merge-base of HEAD and origin/main).
#
# Environment:
#   TSDIFF         tsdiff binary. Default: packages/dev/tsdiff/target/release/tsdiff
#   BRANCH_API_DIR Branch API output dir. Default: dist/branch-api
#   BASE_API_DIR   Baseline API output dir. Default: dist/base-api
#   BASE_REF       Baseline ref (overrides --ref and the merge-base default).
#
# Example:
#   scripts/tsdiff.sh all
#   scripts/tsdiff.sh --skip-build --ref main compare

set -euo pipefail

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"

TSDIFF=${TSDIFF:-$repo_root/packages/dev/tsdiff/target/release/tsdiff}
BRANCH_API_DIR=${BRANCH_API_DIR:-dist/branch-api}
BASE_API_DIR=${BASE_API_DIR:-dist/base-api}

usage() {
  cat <<'EOF'
usage: scripts/tsdiff.sh [--skip-build] [--keep] [--ref <ref>] <branch|base|compare|all>

Runs the tsdiff API comparison flow. See the script header for details.
EOF
}

cmd=all
skip_build=0
keep=0
ref=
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
  echo "error: tsdiff binary not found: $TSDIFF" >&2
  echo "Run \`cargo build --release\` in packages/dev/tsdiff, or set TSDIFF." >&2
  exit 1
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
  scripts/build-ref-api.sh --fetch "${keep_args[@]}" "$ref" "$BASE_API_DIR" -- --config tsdiff.json
  echo "==> Baseline API written to $BASE_API_DIR"
}

compare() {
  echo "==> Comparing $BASE_API_DIR against $BRANCH_API_DIR"
  "$TSDIFF" compare --base-api-dir "$BASE_API_DIR" --branch-api-dir "$BRANCH_API_DIR" --config tsdiff.json --ci
}

case "$cmd" in
  branch) branch ;;
  base) base ;;
  compare) compare ;;
  all)
    branch
    base
    compare
    ;;
  *)
    echo "error: unknown command: $cmd" >&2
    usage >&2
    exit 2
    ;;
esac
