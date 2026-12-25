#!/bin/bash
file=$(jq -r '.tool_input.file_path // empty')

# PHP以外は整形しない
[[ "$file" == *.php ]] || exit 0

cd "$CLAUDE_PROJECT_DIR" || exit 0

# コンテナの中では場所が違うので、相対パスで渡す
docker compose exec -T app vendor/bin/pint "${file#"$CLAUDE_PROJECT_DIR"/}"
