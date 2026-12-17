#!/usr/bin/env bash
set -euo pipefail
# set -x

THIS_FILE=$(readlink -f "${BASH_SOURCE[0]}")
THIS_DIR=$(dirname "$THIS_FILE")
ROOT_DIR=$(dirname "$THIS_DIR")
WORKSPACE_DIR="$(dirname "$ROOT_DIR")"

# Sub-package in the monorepo from which the app image is built.
# kash's init_lib_infos reads "$PKG_DIR/package.json" to derive name/version.
PKG_DIR="$ROOT_DIR/packages/krawler"

. "$THIS_DIR/kash/kash.sh"

slack_report() {
    slack_ci_report "$ROOT_DIR" "$CI_STEP_NAME" "$KASH_EXIT_CODE" "$SLACK_WEBHOOK_JOBS"
}

## Monorepo configuration
##

DEV_TAG="dev"
MAIN_BRANCH="master"

## Parse options
##

DEFAULT_NODE_VER=24
DEFAULT_DEBIAN_VER=bookworm
NODE_VER=$DEFAULT_NODE_VER
DEBIAN_VER=$DEFAULT_DEBIAN_VER
PUBLISH=false
CI_STEP_NAME="Build app"
while getopts "d:n:pr:" option; do
    case $option in
        d) # defines debian version
            DEBIAN_VER=$OPTARG
            ;;
        n) # defines node version
            NODE_VER=$OPTARG
             ;;
        p) # publish app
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

## Init package infos
##
# NOTE: passing PKG_DIR (not ROOT_DIR) so kash reads packages/krawler/package.json.
# get_git_tag / get_git_branch still operate on the git repo (they resolve upwards).
init_lib_infos "$PKG_DIR"

APP=$(get_lib_name)
# Remove @kalisio prefix in module name
MODULE=${APP//"@kalisio"/}
VERSION=$(get_lib_version)
GIT_TAG=$(get_lib_tag)

load_env_files "$WORKSPACE_DIR/development/common/kalisio_dockerhub.enc.env"


## Build container
##

# Remove trailing @ in module name
IMAGE_NAME="$KALISIO_DOCKERHUB_URL/${APP:1}"

# Resolve the short tag from the git context, same 4 cases as build_package.sh
# (get_git_* helpers rely on kash's $CI_ID, so this works on GitHub and GitLab):
#   tag           -> <version>
#   custom branch -> <dev>-<custom>
#   master/manual -> <dev>
if [ -n "$GIT_TAG" ]; then
    KRAWLER_TAG="$VERSION"
else
    KRAWLER_TAG="$DEV_TAG"
    GIT_BRANCH=$(get_git_branch "$ROOT_DIR")
    if [ -n "$GIT_BRANCH" ] && [ "$GIT_BRANCH" != "$MAIN_BRANCH" ]; then
        CUSTOM=$(get_custom_from_git_ref "$GIT_BRANCH")
        [ -z "$CUSTOM" ] && CUSTOM="${GIT_BRANCH//\//-}"
        KRAWLER_TAG="$DEV_TAG-$CUSTOM"
    fi
fi
IMAGE_TAG="$KRAWLER_TAG-node$NODE_VER-$DEBIAN_VER"

begin_group "Building container $IMAGE_NAME:$IMAGE_TAG ..."

decrypt_stdout "$WORKSPACE_DIR/development/common/KALISIO_DOCKERHUB_PASSWORD.enc.value" | docker login --username "$KALISIO_DOCKERHUB_USERNAME" --password-stdin "$KALISIO_DOCKERHUB_URL"
# DOCKER_BUILDKIT is here to be able to use Dockerfile specific dockerignore (app.Dockerfile.dockerignore)
# Build context is the monorepo root so the dockerfile can COPY
# pnpm-workspace.yaml / pnpm-lock.yaml and use a filtered install.
DOCKER_BUILDKIT=1 docker build -f "$PKG_DIR/dockerfile" \
    --build-arg NODE_VERSION="$NODE_VER" \
    --build-arg DEBIAN_VERSION="$DEBIAN_VER" \
    -t "$IMAGE_NAME:$IMAGE_TAG" \
    "$ROOT_DIR"

if [ "$PUBLISH" = true ]; then
    docker push "$IMAGE_NAME:$IMAGE_TAG"
    if [ "$NODE_VER" = "$DEFAULT_NODE_VER" ] && [ "$DEBIAN_VER" = "$DEFAULT_DEBIAN_VER" ]; then
        # Create alias as well for default versions
        docker tag "$IMAGE_NAME:$IMAGE_TAG" "$IMAGE_NAME:$KRAWLER_TAG"
        docker push "$IMAGE_NAME:$KRAWLER_TAG"
        # The highest stable release is also published as 'latest'
        if [ -n "$GIT_TAG" ] && is_latest_release "$ROOT_DIR" "$VERSION" "$APP@"; then
            docker tag "$IMAGE_NAME:$IMAGE_TAG" "$IMAGE_NAME:latest"
            docker push "$IMAGE_NAME:latest"
        fi
    fi
fi

docker logout "$KALISIO_DOCKERHUB_URL"

end_group "Building container $IMAGE_NAME:$IMAGE_TAG ..."
