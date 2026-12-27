#!/bin/bash
# 用法：human-all.sh <輸出資料夾> [手勢次數] [課程次數]
OUT=$1; NG=${2:-16}; NL=${3:-1}; mkdir -p "$OUT"
cd "$(dirname "$0")/.."
for who in novice average skilled; do
 ( node scripts/human.mjs $who gestures $NG > "$OUT/$who-gestures.json" 2>&1
   node scripts/human.mjs $who gyro $((NG*3/4)) > "$OUT/$who-gyro.json" 2>&1
   node scripts/human.mjs $who lessons $NL "${LESSONS:-slip:thumb,slip:gyro,duck:gyro,counter:thumb,counter:gyro,blockhit:thumb,walk:thumb,inner:thumb}" > "$OUT/$who-lessons.json" 2>&1
   node scripts/human.mjs $who match ${NM:-1} "${DIFFS:-easy}" > "$OUT/$who-match.json" 2>&1 ) &
done
wait; echo done > "$OUT/DONE"
