#!/usr/bin/env bash
# Fails when the repository already has a tag or a release for the version. Used by the Release workflow.
# Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/repo bash scripts/check-version-is-free.sh <version>
set -euo pipefail

version=${1:?Pass the version as the first argument}

tags=$(gh api "repos/$GITHUB_REPOSITORY/git/matching-refs/tags/$version" --jq '.[].ref')
# GitHub lists draft releases only to a token with write access
releases=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases" --jq '.[].tag_name')

fail() {
  echo "::error::$1 Raise the version in package.json through a pull request, or delete it if it is a leftover."
  exit 1
}

if grep -qxF "refs/tags/$version" <<<"$tags"; then fail "The tag $version already exists."; fi
if grep -qxF "$version" <<<"$releases"; then fail "A release $version (published or draft) already exists."; fi
echo "Version $version is free."
