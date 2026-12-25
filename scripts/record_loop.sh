#!/usr/bin/env bash
# Records scooters every 5 minutes for almost 6 hours, pushing each snapshot to the "recordings" branch.
# Run by .github/workflows/record.yml, which starts the next one when this ends.
#   scripts/record_loop.sh <git url>      RUN_FOR and EVERY are in seconds
set -euo pipefail
url=$1 main=$(cd "$(dirname "$0")/.." && pwd)
run_for=${RUN_FOR:-20400} every=${EVERY:-300} saved=0 missed=0
rec=$(mktemp -d)/rec

# only the newest commit, and only the files being touched, so this stays fast as the history grows
if git ls-remote --exit-code --heads "$url" recordings >/dev/null; then
  git clone -q --depth 1 --branch recordings --filter=blob:none --no-checkout "$url" "$rec"
else
  git init -q -b recordings "$rec"; git -C "$rec" remote add origin "$url"
fi
cd "$rec"
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'

snapshot() (   # a subshell run on its own below, so one failure never ends the loop
  set -euo pipefail
  day=$(TZ=America/Los_Angeles date +%F)
  for try in 1 2 3; do
    # start from what's published, in case someone else pushed or the last push failed
    git ls-remote --exit-code --heads origin recordings >/dev/null && there=0 || there=$?
    if [ $there != 0 ] && [ $there != 2 ]; then sleep 3; continue; fi   # 2: no such branch yet. Anything else: can't reach GitHub
    if [ $there = 0 ]; then
      git fetch -q --depth 1 origin recordings
      git sparse-checkout set --no-cone /README.md /vercel.json /scooters/index.json "/scooters/$day.json"
      git checkout -q -f -B recordings FETCH_HEAD
    fi
    cp "$main"/recordings-branch/* .
    node "$main/scripts/record.mjs" . scooters
    git add --sparse -A
    git diff --cached --quiet || git commit -qm "Scooters $day $(TZ=America/Los_Angeles date +%H:%M)"
    git push -q origin recordings && exit 0
    sleep 3
  done
  exit 1
)

end=$(( $(date +%s) + run_for ))
while :; do
  set +e; snapshot; code=$?; set -e
  if [ $code = 0 ]; then saved=$((saved + 1)); else missed=$((missed + 1)); echo "$(date -u +%H:%M) snapshot missed"; fi
  wait=$(( every - $(date +%s) % every ))
  [ $(( $(date +%s) + wait )) -lt "$end" ] || break
  sleep "$wait"
done
echo "Saved $saved snapshots, missed $missed"
[ "$saved" -gt 0 ]   # if nothing worked, fail here: the schedule tries again later
