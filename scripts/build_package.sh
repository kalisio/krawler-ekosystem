#!/usr/bin/env bash
set -euo pipefail
# set -x

THIS_FILE=$(readlink -f "${BASH_SOURCE[0]}")
THIS_DIR=$(dirname "$THIS_FILE")
ROOT_DIR=$(dirname "$THIS_DIR")
WORKSPACE_DIR="$(dirname "$ROOT_DIR")"

. "$THIS_DIR/kash/kash.sh"

slack_report() {
    slack_ci_report "$ROOT_DIR" "$CI_STEP_NAME" "$KASH_EXIT_CODE" "$SLACK_WEBHOOK_JOBS"
}

## Monorepo configuration
##

PACKAGE_PREFIX="krawler-"
IMAGE_PREFIX="k-"
DOCKER_NAMESPACE="kalisio"
MAIN_BRANCH="master"
EXTRA_FULL_REBUILD_PATHS=()

## Parse options
##

NODE_VER=24
PUBLISH=false
CI_STEP_NAME="Build package"
while getopts "n:pr:" option; do
    case $option in
        n) # defines node version (pnpm runtime only; image base comes from KRAWLER_TAG)
            NODE_VER=$OPTARG
            ;;
        p) # publish images to the registry
            PUBLISH=true
            ;;
        r) # report outcome to slack
            CI_STEP_NAME=$OPTARG
            load_env_files "$WORKSPACE_DIR/development/common/SLACK_WEBHOOK_JOBS.enc.env"
            add_function_to_trap slack_report
            ;;
        *)
            ;;
    esac
done

## Determine what to build (pnpm filter) and how to tag it (short tag)
##

begin_group "Determining what to build ..."

GIT_TAG=$(get_git_tag "$ROOT_DIR")
FILTER_AND_TAG=$(resolve_build_filter_and_tag \
    "$ROOT_DIR" "$PACKAGE_PREFIX" "dev" "${INPUT_PACKAGES:-}" \
    "$GIT_TAG" "$(get_git_branch "$ROOT_DIR")" "$MAIN_BRANCH" \
    "${EXTRA_FULL_REBUILD_PATHS[@]}")
FILTER=${FILTER_AND_TAG%%$'\n'*}
SHORT_TAG=${FILTER_AND_TAG##*$'\n'}

echo "-> Filter: $FILTER"
echo "-> Image tag: $SHORT_TAG"

end_group "Determining what to build ..."

## Build the images
##

begin_group "Building images ..."

use_node "$NODE_VER"
ensure_pnpm

load_env_files "$WORKSPACE_DIR/development/common/kalisio_dockerhub.enc.env"

export KALISIO_DOCKERHUB_URL
export IMAGE_TAG="$SHORT_TAG"
# Non-release builds base the jobs on the freshly-built 'dev' krawler core; on a
# release tag KRAWLER_TAG is left unset so each job uses its own krawler.version.
if [ -z "$GIT_TAG" ]; then
    export KRAWLER_TAG="dev"
    export KAZARR_TAG="dev"
fi

pnpm $FILTER --workspace-concurrency=1 run "/^build/"

end_group "Building images ..."

## Publish the images that were actually built
##

[ "$PUBLISH" = true ] || exit 0

decrypt_stdout "$WORKSPACE_DIR/development/common/KALISIO_DOCKERHUB_PASSWORD.enc.value" | docker login --username "$KALISIO_DOCKERHUB_USERNAME" --password-stdin "$KALISIO_DOCKERHUB_URL"

# On a release tag (@<scope>/<package>@<version>), the highest stable release of
# the package is also published as 'latest' (or '<variant>-latest').
LATEST=false
if [ -n "$GIT_TAG" ] && is_latest_release "$ROOT_DIR" "${GIT_TAG##*@}" "${GIT_TAG%@*}@"; then
    LATEST=true
fi

publish_job_images \
    "$ROOT_DIR" "$PACKAGE_PREFIX" "$KALISIO_DOCKERHUB_URL" "$DOCKER_NAMESPACE" "$IMAGE_TAG" "$IMAGE_PREFIX" "$LATEST"

docker logout "$KALISIO_DOCKERHUB_URL"
