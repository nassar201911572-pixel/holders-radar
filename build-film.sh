#!/bin/sh
set -eu
set -o pipefail
for track in 1 2 3 4 5 6; do
 node build-film.js "$track" | ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 620x560 -r 24 -i - -an -c:v libx264 -threads 2 -g 60 -sc_threshold 0 -preset veryfast -pix_fmt yuv420p -crf 15 -movflags +faststart "reel-$track.mp4"
done
