#!/bin/sh
set -eu
set -o pipefail
for group in 0 1; do
 node build-film.js "$group" | ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 620x560 -r 30 -i - -an -c:v libx264 -threads 2 -g 60 -sc_threshold 0 -preset veryfast -pix_fmt yuv420p -crf 15 -movflags +faststart "reel-$group.mp4"
done
