#!/usr/bin/env bash
# Queue a sync run for every book in starter-books.txt that isn't in the catalog yet.
# Run it as the repository owner (owner runs skip the public request limits). Needs `gh` logged in.
# Each run publishes its own book to main when it finishes; runs past GitHub's concurrency cap wait in the queue.
set -euo pipefail
cd "$(dirname "$0")/.."
list=${1:-pipeline/starter-books.txt}
have=$(gh api "repos/{owner}/{repo}/contents/site/books?ref=main" --jq '.[].name')
grep -v '^\s*#' "$list" | while read -r lv gb; do
  [ -z "$lv" ] && continue
  if grep -qx "$lv" <<<"$have"; then echo "already in the catalog: $lv"; continue; fi
  gh workflow run sync.yml --ref main -f librivox="$lv" ${gb:+-f gutenberg="$gb"}
  echo "queued: $lv${gb:+ (Gutenberg #$gb)}"
  sleep 3
done
echo "Watch them with: gh run list --workflow sync.yml"
