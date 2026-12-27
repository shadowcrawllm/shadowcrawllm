#!/bin/sh
# ShadowCrawLLM installer: sh install.sh [--with-browser] [--with-semantic] [--allow-direct] [--bin-dir DIR]
exec sh "$(dirname "$0")/core/standalone/install.sh" "$@"
