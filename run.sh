#!/bin/sh
cd -P "$(dirname "$0")" && exec node --preserve-symlinks --preserve-symlinks-main tools/serve_site.mjs . --port "${PORT:-8080}"
