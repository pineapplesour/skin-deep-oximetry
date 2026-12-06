#!/bin/sh
# Assemble the static site: site/ + src/ -> dist/
set -e
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist && cp -r site/* dist/ && cp -r src dist/src
echo "dist/ ready ($(du -sh dist | cut -f1))"
