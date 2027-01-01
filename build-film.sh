#!/bin/sh
set -eu
set -o pipefail
tracks=$(node --input-type=module -e "import {rotation} from './closing-scenes.js'; console.log(rotation.join(' '))")
for track in $tracks; do
 node build-film.js "$track" | ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 620x560 -r 24 -i - -an -c:v libx264 -threads 2 -g 60 -sc_threshold 0 -preset veryfast -pix_fmt yuv420p -crf 15 -movflags +faststart "reel-$track.mp4"
done
