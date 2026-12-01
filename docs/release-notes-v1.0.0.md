Audio description for YouTube, written by Meta's Muse Ember and spoken only in the pauses between
lines of dialogue.

## Install (about 30 seconds)

1. Download **between-the-lines-extension-1.0.0.zip** below and unzip it.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json`).
4. Open a YouTube video with captions, for example
   [_Tears of Steel_](https://www.youtube.com/watch?v=R6MlUcmOul8), and click the **B** icon in the
   toolbar (pin it from the puzzle-piece menu) to open the side panel. Reload YouTube tabs that were
   open before installing.

Shortcuts: **Alt+Shift+D** turns descriptions on or off, **Alt+Shift+L** repeats the last one
(Chrome reserves Alt+Shift+R). Change them at `chrome://extensions/shortcuts`.

No install? Try the web demo: https://between-the-lines-ehy.pages.dev

## What's in 1.0.0

- Live descriptions on YouTube from the video's captions (or its transcript) and scene-change
  keyframes, fitted to each dialogue gap's word budget.
- Chrome's built-in voice with ducking, or output to your own screen reader (NVDA, JAWS,
  VoiceOver) through a live region.
- Smart pause for talk-heavy videos: the video stops briefly when something important appears and
  no gap can say it.
- Shared track cache: a video described once plays free for everyone after.
- Side panel with the cue list, settings, cost meter and WebVTT export; fully keyboard operable.

Permissions: YouTube and the Between the Lines API only. Requires Chrome (or Edge) and a video with
captions or a transcript.
