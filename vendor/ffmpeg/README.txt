Put ffmpeg.exe (and its LICENSE.txt) here to bundle it with the app: electron-builder copies both into the app's
resources/ffmpeg folder, which the exporter checks before PATH. Both are ignored by git.
Tested: ffmpeg 9.1 "essentials" from https://www.gyan.dev/ffmpeg/builds/ (bin/ffmpeg.exe and LICENSE from the zip).
