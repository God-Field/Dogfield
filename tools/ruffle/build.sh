#!/usr/bin/env bash
set -euo pipefail

tools_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo_dir=$(cd -- "$tools_dir/../.." && pwd)
source_dir=${1:-"$repo_dir/.local-flash/ruffle-source"}
revision=89a7049965f3090e706265670df309a5128233ac
version=0.7.1-dogfield.3

if [[ ! -e "$source_dir" ]]; then
    mkdir -p -- "$(dirname -- "$source_dir")"
    git clone --depth 1 --branch v0.7.1 https://github.com/ruffle-rs/ruffle.git "$source_dir"
fi
if [[ $(git -C "$source_dir" rev-parse HEAD) != "$revision" ]]; then
    echo "Expected Ruffle source at $revision." >&2
    exit 1
fi
for patch_name in weak-dictionary-keys canvas-shape-allocations bitmap-pixel-copy-on-write; do
    patch="$tools_dir/$patch_name.patch"
    if ! git -C "$source_dir" apply --reverse --check "$patch" 2>/dev/null; then
        git -C "$source_dir" apply --check "$patch"
        git -C "$source_dir" apply "$patch"
    fi
done

cd -- "$source_dir/web"
npm ci --ignore-scripts --no-audit --no-fund
BUILD_WASM_MVP=true CFG_RELEASE_CHANNEL=dogfield npm run build --workspace=ruffle-core
npm run build --workspace=ruffle-selfhosted

cd -- packages/selfhosted/dist
npm pkg set "version=$version"
npm pack --ignore-scripts --pack-destination "$tools_dir"
