#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
renderer_manifest=engine/renderer/Cargo.toml
renderer_binary="$PWD/engine/renderer/target/release/renderer"
runtime_python="${HANDWRITING_RELEASE_PYTHON:-$PWD/services/font-generator/.venv/bin/python}"

usage() {
  printf 'Usage: bash scripts/check-release.sh core | fixtures NEW_OUTPUT_DIRECTORY\n' >&2
  exit 2
}

case "${1:-}" in
  core)
    [[ $# == 1 ]] || usage
    npm run format:check
    npm run lint
    npm run typecheck
    npm test
    npm run build
    cargo fmt --manifest-path "$renderer_manifest" --check
    cargo clippy --manifest-path "$renderer_manifest" --locked --all-targets -- -D warnings
    cargo test --manifest-path "$renderer_manifest" --locked
    "$runtime_python" -m ruff check services/font-generator
    "$runtime_python" -m ruff format --check services/font-generator
    HANDWRITING_RENDERER= "$runtime_python" -m pytest services/font-generator/tests -q
    ;;
  fixtures)
    [[ $# == 2 && -n $2 ]] || usage
    output=$2
    if [[ -e $output || -L $output ]]; then
      printf 'The fixture output directory must be new.\n' >&2
      exit 2
    fi
    for utility in qpdf pdfinfo pdffonts pdfimages pdftotext pdftoppm; do
      command -v "$utility" >/dev/null || { printf 'Required fixture tool missing: %s\n' "$utility" >&2; exit 2; }
    done
    mkdir -p -- "$(dirname -- "$output")"
    mkdir -- "$output"
    cargo build --manifest-path "$renderer_manifest" --locked --release
    HANDWRITING_RENDERER="$renderer_binary" "$runtime_python" -m pytest services/font-generator/tests -q --basetemp "$output/capture"
    capture_pdf=$(find "$output/capture" -type f -name alternate-True.pdf -print -quit)
    if [[ ! -f $capture_pdf ]]; then
      printf 'The generated-font integration did not produce its expected PDF.\n' >&2
      exit 1
    fi
    "$runtime_python" scripts/verify-renderer.py "$renderer_binary" "$output/m1"
    "$runtime_python" scripts/prepare-print-review.py "$renderer_binary" "$output/print" --capture-pdf "$capture_pdf"
    ;;
  *)
    usage
    ;;
esac
