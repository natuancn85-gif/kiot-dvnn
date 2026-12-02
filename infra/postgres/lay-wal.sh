#!/usr/bin/env bash
# restore_command khi khôi phục: lay-wal %f %p
set -euo pipefail
f=/sao-luu/wal/$1.gz
[ -f "$f" ] || exit 1
gzip -dc "$f" > "$2"
