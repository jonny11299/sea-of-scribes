# Ideas

Features we might build later. Nothing here is decided or scheduled; when one is picked up, its spec moves to
[SPEC.md](SPEC.md) and its choices to [DECISIONS.md](DECISIONS.md). Written 2026-12-22 against the code as it was then.

| Idea                                                                                      | Difficulty                      | Main risk                                |
| ----------------------------------------------------------------------------------------- | ------------------------------- | ---------------------------------------- |
| [1. Mixer: play an audio file with the score](#1-mixer-play-an-audio-file-with-the-score) | 3/10                            | Real recordings drift from a fixed BPM   |
| [2. FM / AM modulator](#2-fm--am-modulator)                                               | Built                           |                                          |
| [3a. Built-in master effects](#3a-built-in-master-effects)                                | Partly built; the rest 3/10     | None big                                 |
| [3b. VST3 instrument and effects](#3b-vst3-instrument-and-effects)                        | 6–7/10 first version, 9/10 full | Keeping the sidecar in sync with the app |

Suggested order: 1, 3a, then a small VST3 prototype before committing to 3b.

## 1. Mixer: play an audio file with the score

**Goal:** write a part against an existing song, hearing the recording and our sheet music together.

**As asked**

- A **Mixer** side tab next to Recording and Tuning.
- **Upload audio file** button (.wav, .mp3).
- **Offset** knob, −1 to +1 measure at the current BPM, to line the file up with the score.
- Two volumes, 0–1: sheet music and audio file. Each multiplies that source's output.
- Play in Notate or Tab starts the file in sync; Stop stops it; starting mid-song starts the file at the matching place.

**How it fits**

- The tab is one more entry in `panelList` (`src/App.svelte`) and a `MixerPanel.svelte`. The Synth Engine's `Knob` can be reused.
- `decode()` in `src/audio/samples.ts` already reads AIFF, WAV, MP3 and more.
- `src/audio/playback.ts` already converts alphaTab's position to audio-clock time and detects seeks. The file player
  follows the same clock. That clock is off in General MIDI mode today, so it has to be split from the note scheduler.
- The file gets its own gain straight to the output, not through the synth's limiter, or loud audio would duck the notes.
  The sheet music volume must cover both the Synth Engine and alphaTab's General MIDI guitar. The click stays separate.
- Saved with the song: the file in an `audio/` folder, settings in `mixer.json`. Copy the file only when it changes, not
  on every save.

**Watch out for**

- **Drift:** offset only fixes the start. If the BPM is slightly wrong, or the band wasn't playing to a click, the two slide
  apart. Tempo changes in the score can follow the recording by hand; a tap-tempo or "this measure starts here" marker
  would be the real fix, as a follow-up.
- **Long intros:** ±1 measure can't skip a 20-second intro. A "file starts at" time field beside the knob would cover it.
- **Short scores:** playback ends where the score ends, so the rest of the song can't be heard until measures exist for it.

**To decide**

- Does the offset stay the same length of time when the BPM or meter changes? Default: yes, store it in ms and show it in
  measures of the first measure's length, so correcting the BPM doesn't move the start.
- Should the file also play while recording from the guitar? Default: not in the first version; the recorder has its own clock.

## 2. FM / AM modulator

Built 2026-12-22, on the waveform synth only and before its filter. See [SPEC.md](SPEC.md#synth-modulator).

## 3a. Built-in master effects

Partly built 2026-12-23: pedal, saturator and EQ, in a fixed order. See [SPEC.md](SPEC.md#effects).

Still open: chorus, delay and reverb, and adding, removing and reordering effects. That list could later be reused for VST3
effects.

## 3b. VST3 instrument and effects

**Goal:** play the score through real plugins.

**As asked**

- **Instrument:** one VST/VST3 instrument, playing alongside the synth and sampler (each can be turned off).
- **Effects:** instrument, synth and sampler sum into a master chain of zero or more VST/VST3 effects.
- **Sidecar:** a separate window we can bring up to enable this, fed by the Electron app, so the app isn't rewritten.

**Approach: an optional sidecar**

A small native C++ program, shipped in the same installer and started by the app only when VST playback is enabled.

- It has its own window: an instrument slot, an effects list, and buttons that open each plugin's own window.
- The app sends it timed notes plus play, stop and seek. `songNotes()` in `src/audio/song.ts` already builds the note list.
- It plays through the plugins straight to the speakers, using its own audio device connection.
- On save it returns each plugin's state, stored with the song.
- If it is off or crashes, the app, unsaved work and Synth Engine playback carry on.

**First version (6–7/10):** VST3 instrument → VST3 effects, all inside the sidecar. The synth and sampler can play
alongside, but don't go through the VST effects.

**Full version (9/10):** the synth and sampler go through the VST effects too, as asked. Their live audio has to stream from
the browser engine to the sidecar, which adds latency. Song playback can compensate because notes are known ahead; notes
sounded while editing would feel it.

**Watch out for**

- **Sync:** the sidecar has its own audio clock. It has to stay lined up with the cursor, click, synth and Mixer audio, and
  allow for each plugin's own latency. This is the main risk in the first version.
- A song must still open when a plugin is missing.
- Mac and Windows need separate builds and testing. On Mac, the signed sidecar needs the entitlement that allows loading
  other companies' code, and plugins must match its processor type (Apple silicon or Intel).
- General MIDI playback comes from alphaTab, outside our audio graph, so it wouldn't go through the effects even in the
  full version.

**Formats and licensing**

- **VST3 only.** Its SDK is [MIT licensed since 3.8](https://steinbergmedia.github.io/vst3_dev_portal/pages/VST+3+Licensing/VST3+License).
  Older VST2 plugins need a separate Steinberg agreement, and
  [that SDK is no longer offered](https://www.kvraudio.com/news/steinberg-software-development-kit-sdk-for-vst-2-no-longer-available-24335).
- C++ with JUCE is the suggested base: it covers plugin hosting, plugin windows and audio devices on both systems. Check its
  license terms against how the app will be distributed first.
- Existing Node addons such as [vst-js](https://github.com/ramirezd42/vst-js) are experimental: useful to read, not to depend on.

**Stages, stopping at any point**

1. **Prototype:** a Mac sidecar that loads one VST3 instrument, shows its window and plays the current song. Judge the sync by
   ear and decide whether to go on.
2. **First version:** the effects list, seek and stop, plugin state saved with the song, plugin scanning, missing plugins and
   crash recovery.
3. **Shipping:** Windows, signing and installers.
4. **Full version:** stream the synth and sampler into the sidecar's effects.
