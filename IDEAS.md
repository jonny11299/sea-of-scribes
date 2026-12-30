# Ideas

Features we might build later. Nothing here is decided or scheduled; when one is picked up, its spec moves to
[SPEC.md](SPEC.md) and its choices to [DECISIONS.md](DECISIONS.md). Written 2026-12-22 against the code as it was then.

| Idea                                                                                      | Difficulty                      | Main risk                                |
| ----------------------------------------------------------------------------------------- | ------------------------------- | ---------------------------------------- |
| [1. Mixer: play an audio file with the score](#1-mixer-play-an-audio-file-with-the-score) | Set aside; taken in by 6        | Real recordings drift from a fixed BPM   |
| [2. FM / AM modulator](#2-fm--am-modulator)                                               | Built                           |                                          |
| [3a. Built-in master effects](#3a-built-in-master-effects)                                | Built                           | None big                                 |
| [3b. VST3 instrument and effects](#3b-vst3-instrument-and-effects)                        | Set aside. 6–7/10 first version, 9/10 full | Keeping the sidecar in sync with the app |
| [4. Papyrus look: one font, softer page, pigment colours](#4-papyrus-look-one-font-softer-page-pigment-colours) | 4a and 4c built; 4b set aside | Instrument colours that clash or vanish on one background |
| [5. Visual overhaul: art in the margins](#5-visual-overhaul-art-in-the-margins) | Ornaments built; scenes set aside | Art covering music or controls; licences for the art |
| [6. Record tab, and MIDI keyboard recording](#6-record-tab-and-midi-keyboard-recording) | First version built 2026-12-29 (the Record tab); see SPEC.md | Keeping the tab's timeline and the score's measures in step |
| [7. Drums: a Drum Sampler with 64 pads](#7-drums-a-drum-sampler-with-64-pads) | Built 2026-12-29 | |

Suggested order: 1, 3a, then a small VST3 prototype before committing to 3b.

**The owner's plan, 2026-12-29:** build 4c, 3a and 7 now (all three built).  6 (the Record tab, which is the arrangement view described
under 6) comes later. Set aside: 1 (its audio lane lives in 6), 3b, 4b, and 5's painted scenes.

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

Chorus, delay and reverb, and adding, removing and reordering effects: **built 2026-12-29**; see SPEC.md (Effects).
That list could later be reused for VST3 effects.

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

## 4. Papyrus look: one font, softer page, pigment colours

Asked for 2026-12-28. Three changes, which can be done separately. Each one changes [SPEC.md](SPEC.md#themes) (the theme
table and Fonts) and needs a DECISIONS.md entry.

### 4a. MedievalSharp as the display font in every theme

Built 2026-12-28, with the visual overhaul (see SPEC.md § Fonts).

**As asked:** the Papyrus theme's font goes in every theme.

- Only `--font-display` changes: titles, window names, panel headings, `.styled` labels and the loading screen in
  `index.html`. Controls and numbers keep the mono `--font-ui`; a display font there would hurt reading and lining up
  numbers.
- Move `--font-display: 'MedievalSharp', serif;` to `:root` in `src/styles/global.css` and delete the Papyrus theme's
  override. `index.html` uses the same variable, so it follows.
- Bonus: MedievalSharp is already bundled and open-licensed. Today Light and Dark depend on Papyrus, a commercial font that
  is on macOS but not always on Windows (falls back to Metamorphous). After this change every machine looks the same.
- To decide: keep Metamorphous bundled as a fallback, or drop it. Default: keep it for one release, then drop it if nothing
  uses it.
- Check: MedievalSharp may set wider than Papyrus, so check that window names and panel headings don't wrap at 1100 px.

### 4b. A softer Papyrus palette

**As asked:** soften the hue a bit. Read here as "less saturated and less contrast between the browns and yellows".

In OKLCH, the Papyrus colours today are fairly saturated for parchment. The surface `#f9f4ce` is a lemon-cream (chroma
0.050, hue 101), next to a tan background `#d6c7a6` (hue 86). The border `#814718` and heading `#7a2e1c` are strong
red-browns (chroma 0.10–0.11).

A starting point: keep each colour's lightness and hue and multiply its chroma by about 0.7. Keeping lightness keeps text
contrast close to what it is now.

| Variable       | Now       | Softer (chroma × 0.7) |
| -------------- | --------- | --------------------- |
| `--bg`         | `#d6c7a6` | `#d2c7b1`             |
| `--surface`    | `#f9f4ce` | `#f7f4d9`             |
| `--sheet`      | `#f3e6bf` | `#efe6cb`             |
| `--sheet-edge` | `#c9a566` | `#c0a77d`             |
| `--border`     | `#814718` | `#764d31`             |
| `--rod`        | `#814718` | `#764d31`             |
| `--primary`    | `#995241` | `#8c5a4e`             |
| `--heading`    | `#7a2e1c` | `#6d392c`             |
| `--secondary`  | `#575b32` | `#575a3e`             |
| `--text`       | `#362e23` | `#342e27`             |

- Consider also moving the surface's hue from 101 (lemon) toward the background's 86 (straw), so the two read as one paper.
- Leave the Synth Engine's dark screens and `--fx-*` colours alone (see 4c and the note on the Synth Engine below).
- Judge it on screen: take before and after screenshots of Notate, Tab and Settings, and check that text on `--bg`,
  `--surface` and `--sheet` stays at least 4.5:1 ([WCAG 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)).

### 4c. Instrument colours per background ("analog" colours)

**Built 2026-12-29**, in a simpler form than proposed below (one value per slot per light theme, generated by
`scripts/inks.py`); see SPEC.md (Themes) and DECISIONS.md.

**As asked:** in Papyrus the instrument colours (cyan, green and so on) don't stand out. Map each one to a matching colour
that works on that background.

**The problem today.** One `--inst-N` per instrument is used on two very different backgrounds:

1. **On the page:** instrument tabs and the colour picker (`InstrumentTabs.svelte`), score marks (`ScoreView.svelte:562`),
   and Mixer rows (`MixerPanel.svelte`). These sit on the pale `--bg`, `--surface` or `--sheet`.
2. **On the dark screens:** the instrument becomes the Synth Engine's `--glow`. Envelope, routing and sample-slot traces are
   drawn on `--screen` (`#1c130a` in Papyrus).

Light and Papyrus share one formula: the neon mixed 28% toward black (`global.css`, DECISIONS.md "Instrument colours no
longer touch `--primary`"). That's too dark for a glow on a dark screen, and on the tan Papyrus page several colours nearly
vanish. Measured against Papyrus `--bg` / `--sheet`, where ≥ 3:1 is the
[WCAG 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) bar for UI graphics:

| Instrument | Colour now            | On `--bg` | On `--sheet` |
| ---------- | --------------------- | --------- | ------------ |
| 1          | `#f2b04b` (amber glow) | 1.13 : 1  | 1.52 : 1     |
| 3          | `#63a422` (green)      | 1.83 : 1  | 2.46 : 1     |
| 6          | `#a4912c` (yellow)     | 1.89 : 1  | 2.53 : 1     |
| 7          | `#24a470` (mint)       | 1.90 : 1  | 2.55 : 1     |
| 4          | `#a4580d` (orange)     | 3.16 : 1  | 4.24 : 1     |
| 2, 5, 8    | magenta, violet, red  | 4.0–4.3 : 1 | 5.4–5.8 : 1 |

Instrument 1, the first one in every song, is nearly invisible on the Papyrus page.

**Update 2026-12-28:** if the Synth Engine's screens follow the theme (light screens in Light and Papyrus; see
[design/VISUAL.md §0](design/VISUAL.md#0-start-here-the-ornament-prototype)), every instrument colour in those themes sits on
a light background. The page/screen split below is then needed only in Dark.

**Proposal: one identity, a variant per background.**

- An instrument keeps its **colour slot** (1–32), stored in the song as now. Each slot is a hue family (cyan, magenta,
  green…), so "the green guitar" stays green-ish in every theme.
- Each theme defines **two variants per slot**:
  - `--inst-N`: **ink**, for the page. It must be ≥ 3:1 against that theme's `--bg`, `--surface` and `--sheet`.
  - `--inst-N-glow`: **glow**, for the dark screens. It must be bright, ≥ 3:1 against `--screen`.
- `App.svelte` sets `--glow` from `--inst-N-glow`, not `--inst-N`. Page components keep using `--inst-N`.
- In **Dark**, both can stay the neon (the page is dark too). In **Light**, ink is the current darker mix, and glow is the
  neon. In **Papyrus**, ink is a set of hand-picked **pigment colours**, the inks a scribe would have had, and glow is a
  warm, slightly muted neon that suits the amber screen.

A first pass at Papyrus ink for slots 1–9, measured on `--bg` / `--sheet` / `--surface`:

| Slot | Hue family | Pigment         | Ink       | Contrast            |
| ---- | ---------- | --------------- | --------- | ------------------- |
| 1    | amber      | ochre           | `#a8650a` | 2.78 / 3.73 / 4.16 (darken a little) |
| 2    | magenta    | madder rose     | `#a3315f` | 3.98 / 5.34 / 5.96  |
| 3    | green      | verdigris       | `#3f7a2a` | 3.12 / 4.19 / 4.68  |
| 4    | orange     | vermilion       | `#b0441c` | 3.41 / 4.58 / 5.11  |
| 5    | violet     | Tyrian purple   | `#6b3f8f` | 4.60 / 6.18 / 6.90  |
| 6    | yellow     | gamboge         | `#8a6c00` | 2.98 / 4.00 / 4.46 (darken a little) |
| 7    | mint       | malachite       | `#1f7a5a` | 3.15 / 4.23 / 4.73  |
| 8    | red        | carmine         | `#a52a33` | 4.22 / 5.67 / 6.33  |
| 9    | blue       | ultramarine     | `#2f4f9e` | 4.60 / 6.18 / 6.90  |

These were picked by hand, and contrast was computed with the WCAG relative-luminance formula. Slots 10–32 follow the
same idea. The numbers above are against today's Papyrus; recheck them after 4b.

**Watch out for**

- **Neighbours look alike.** With 32 slots, several pigments land close together (carmine and vermilion; ochre and gamboge).
  The first instruments a song gets matter most: slots 1–8 should be easy to tell apart side by side, including for
  red–green colour blindness. Check with a simulator such as Chrome DevTools' "Emulate vision deficiencies".
- **The Synth Engine is off limits.** The user called everything below its Preset browser near perfect. Only the value fed
  into `--glow` changes, and in Dark it doesn't change at all. Compare before and after screenshots of the Synth Engine
  in Light and Papyrus.
- **Mixer row tint.** `MixerPanel.svelte` tints rows with `color-mix(var(--glow) 10%, var(--bg))`, from a variable it sets
  itself. It should use the ink variant so the tint suits the page.
- **Tests.** A small unit test can compute the contrast of every `--inst-N` against each theme's backgrounds, and of every
  `--inst-N-glow` against `--screen`. It fails if any pair drops below 3:1, so later palette tweaks can't make an
  instrument vanish again.

## 5. Visual overhaul: art in the margins

The ornaments and the screens that follow the theme were built 2026-12-28 (design/VISUAL.md §0). Still open: painted
scenes, the Artwork setting and the loading screen.

Asked for 2026-12-28. The full plan is in [design/VISUAL.md](design/VISUAL.md), and the mood board, crops, rough cutouts
and mockups are in [design/moodboard](design/moodboard).

- **Goal:** bring the feel of 13 paintings into the whole app, with the art kept in the margins: misty landscapes,
  wisteria and iris gardens, acanthus and ivy frames, ink-wash scrolls and a night garden. That covers window
  backgrounds, sheet corners, headpieces and tailpieces, the top bar and status bar rules, Settings cards and theme
  preview cards, panel tabs, the loading screen and the empty song. The music stays on plain paper.
- **One scene per theme:** Papyrus becomes an illuminated manuscript, Light becomes "Wisteria morning", and Dark becomes
  "Night garden" with a moon. An Ink wash theme is optional.
- **Technique:** ornaments are one-colour masks recoloured per theme with CSS `mask-image`. Scenes are pre-feathered
  WebP/AVIF images, one set per theme, set through `--art-*` variables in `global.css`. A new setting, Artwork: Full ·
  Margins · Off, controls it all.
- **Fixed:** the Synth Engine from the Preset card down doesn't change, except for idea 4c's glow colour.
- **Before shipping:** the mood board's images have unknown licences. Replace them with open-access, commissioned or own
  art (VISUAL.md §7.3).
- Builds on idea 4 and on [suggestions.md Part C](suggestions.md). Phases and open questions are in VISUAL.md §8–9.
- **Start from the ornament prototype** (VISUAL.md §0): ornamental menus and controls plus small vines in the true
  margins, made of hand-drawn SVG masks and static CSS. The first mockups, pasted crops of the paintings, were rejected.

## 6. Record tab, and MIDI keyboard recording

**First version built 2026-12-29** as the Record tab: see SPEC.md (The Record tab) and DECISIONS.md, which also lists
what is left for later (piano-roll editing, a grand staff, per-measure offsets, more than one audio file).

Asked 2026-12-28. **Goal:** record from a MIDI piano keyboard as well as the guitar, and give recording its own place
to work: hear a reference audio file, see what was played before it is quantized, and change the sound, then bring the
take over to Notate.

**As asked**

- MIDI keyboard input, so a piano keyboard can record as the Mustang does.
- Recording gets its own controls. Two shapes were raised:
  - **A. Rows on the Notate page:** under the staff, a row for a dropped-in audio file to play along with, and a row
    showing the MIDI being recorded, unquantized.
  - **B. Its own page:** recording, playback, quantizing and Synth Engine changes there; takes are brought to Notate
    when done.

**Recommendation: B, as a fourth window tab (Notate, Tab, Synth Engine, Record), not a second OS window.**

Why A is hard here:

- **The score isn't a timeline.** alphaTab spaces notes by how busy each bar is, not by time, and wraps the song into
  systems (lines). A waveform or piano roll is linear in time, so each lane would have to be cut per system and stretched
  bar by bar to line up, and redone on every resize, zoom and edit.
- **No room for our rows.** alphaTab can't leave blank space of our choosing between systems. We already draw on top of
  the score (cursor, barlines, fill marks, staff bars in `ScoreView.svelte`), but lanes need space the score doesn't
  give. The only trick is a fake empty staff to hold the space, which is brittle across alphaTab versions.
- Possible, but the hardest version and the most fragile to keep working.

Why B fits:

- **One linear time axis:** audio waveform, raw MIDI as a piano roll, the quantize grid and the playhead all line up, as
  in a DAW. Drawn on a canvas, it needs nothing from alphaTab.
- **Most parts exist:** `src/ui/recorder.ts` (takes), `RenderPanel.svelte` (quantize and commit a take),
  `src/audio/playback.ts` (the Synth Engine in step with the song), `peaks()` in `src/audio/aiff.ts` (waveforms),
  `decode()` in `src/audio/samples.ts` (audio files). Committing a take to Notate stays the step it is now.
- **It matches how other programs split it:** record and fix timing on a timeline; write notation in the score.
- **A tab, not a window:** a second Electron window is a second renderer process; the song, undo history and every
  instrument's Synth Engine would have to be kept in sync over IPC. A tab shares them for free. A pop-out could come later.
- It takes in [idea 1](#1-mixer-play-an-audio-file-with-the-score): the audio file becomes a lane on this tab, with its
  offset dragged on the timeline. The Mixer side tab (built) would gain its level.

**MIDI keyboard (needed by either shape, 4/10 alone)**

- The recorder keys open notes by string (`open: Map<number, …>`, one note per string, as the Mustang sends). A keyboard
  sends one channel; its notes must be keyed by note number, or a chord's notes cut each other off.
- Sustain pedal (CC 64): hold note-offs while it is down, or keep the pedal as its own lane and apply it on commit.
- Which instrument a keyboard records into: the current one, or a choice on the Record tab.
- Committing to a guitar part fingers the notes (`fingerChord`, as Notate does); a piano part needs no tab. A piano part
  should get a grand staff (treble and bass), which alphaTab supports as two staves of one track; our model has one staff
  per track today.
- Device choice: today one MIDI input. Keyboard and guitar plugged in together would need an input per instrument.

**Watch out for**

- **Drift and tempo:** the same as idea 1. A take played without a click won't sit on the bar lines; the tab is the place
  for a "this beat is here" marker or tap tempo.
- **Two clocks:** the recorder uses the audio clock and alphaTab its own; the Record tab should run from one, the
  recorder's, and only hand alphaTab the finished notes.
- **Bigger saved projects** once audio files are kept with the song (an `audio/` folder; copy only when changed).

**What other programs do (checked 2026-12-28)**

- **Guitar Pro 8:** MIDI Capture enters notes from a keyboard or MIDI guitar **beat by beat**, not in real time
  ([GP8 docs: MIDI Capture](https://www.guitar-pro.com/docs/gp8/tools/midi-capture),
  [GP8 support: connecting a MIDI device](https://support.guitar-pro.com/hc/en-us/articles/360000577869-GP8-Connect-a-MIDI-device-to-Guitar-Pro)).
  Line In plays a MIDI or audio instrument through its sounds live, but can't write notes
  ([GP8 docs: Line In](https://www.guitar-pro.com/docs/gp8/audio/line-in)).
- **MuseScore 4:** MIDI input for step entry, plus "real-time" modes that advance a beat at a time with a metronome or a
  foot pedal. Users point out it is not DAW-style recording: one voice on one staff, no free performance captured and
  quantized afterwards ([Handbook: alternative note input methods](https://musescore.org/en/handbook/4/alternative-note-input-methods),
  [forum: real-time input while playing](https://musescore.org/en/node/371208),
  [forum: real-time note input in MuseScore 4](https://musescore.org/en/node/349997)).
- So recording a real performance and quantizing it after, which Sea of Scribes already does for the guitar, is
  something neither offers.

**To decide**

- Does a take on the Record tab belong to one instrument, or can a keyboard split (left hand to bass, right to lead)?
- Is the piano roll editable (fix a wrong note before quantizing), or view-only in the first version?

### 6, as described again 2026-12-29: an arrangement view

The owner, 2026-12-29: the Record tab *is* this arrangement view; the two descriptions are one idea. Planned for
later, after drums.

**As written**

> Really dig into the recording view, which will be inspired by the ableton Arrangement view and let us select an audio
> file, zoom in and out left-to-right wise (for scaling, like in most daws), and add instruments for tracking there.
> We'll track as midi, and we'll also have play, record, stop, etc. A toggle for having the view follow the playback
> along it, or having the window stay static unless scaled by the user. The main thing we have to do here is record midi
> in, and play sound from the synth engine along with our midi, and then the midi notes will be dropped in on our custom
> xml for recordings which remembers their exact location. Then we'll have to have some workflow for assembling a sheet
> music xml file from those recording files. I think we'll need to have an offset knob and a quantize knob, so that we
> control how deeply (1/8th note vs 1/16th note vs 1/16th note + 1/16th T note) it gets quantized. The offset knob will
> help us nudge notes so that if there's latency that keeps placing notes to the right or left of where they should be,
> we can nudge the whole midi track so that it lines up. We might have to nudge each measure independently, idk. In
> general this note is mainly for playing recordings and recording midi input and playing back midi input with the
> synth engine, and adjusting it. We'll also need a mixer so we can change levels of the master track (the audio track
> serving as the backbone) compared to the midi audio. We'll also need to be able to change the BPM, and probably render
> vertical lines for each measure, and be able to change time signature and stuff. Maybe even lines for each measure and
> each beat. Actually shoot - the whole ableton "adaptive grid" vs "fixed grid" options are so cool, I like what they
> do, let's take inspo from that.

The owner attached a screenshot of Ableton Live's arrangement right-click menu. The grid part of it lists:
**Adaptive Grid:** Widest, Wide, Medium, Narrow (ticked), Narrowest. **Fixed Grid:** 8 Bars, 4 Bars, 2 Bars, 1 Bar,
1/2, 1/4, 1/8, 1/16, 1/32, Off. **Triplet Grid** (⌘3).

**Interpretation.** This settles the shape above: **B, a Record tab of its own**, laid out like a DAW's arrangement.

- **Lanes on one time axis, left to right:**
  - an **audio lane**: an audio file chosen by the user, the backbone the parts are played against (this takes in
    [idea 1](#1-mixer-play-an-audio-file-with-the-score));
  - one **MIDI lane per instrument** being tracked; instruments can be added here.
- **Zoom** horizontally, as in a DAW (the vertical size stays).
- **Transport:** Play, Record, Stop, as in the top bar.
- **Follow toggle:** on, the view scrolls with the playhead; off, it stays put unless the user scrolls or zooms.
- **Recording:** MIDI in from the guitar (or a keyboard), heard through the Synth Engine live while it's played. The
  notes are kept in the take file (`src/engine/take.ts`, our own XML) at their exact times, unquantized.
- **From takes to the score:** a workflow to turn the take files into the score's XML. That's today's render step
  (`RenderPanel.svelte`), with:
  - a **quantize** control picking how fine the grid is: 1/8, 1/16, or mixed grids like 1/16 plus 1/16 triplets (the
    render panel already allows more than one grid at once);
  - an **offset** control that nudges the whole MIDI lane earlier or later, to undo steady latency; maybe per
    measure too, if the timing drifts (open question).
- **Mixer:** levels of the audio lane against the MIDI parts (the Mixer side tab exists; it gains the audio lane).
- **Tempo and meter:** change the BPM and time signature here; the view draws a line per measure, and per beat.
- **Grid, after Ableton's:**
  - **Fixed grid:** lines every 8, 4, 2 or 1 bars, or every 1/2 … 1/32, or none (Off), whatever the zoom.
  - **Adaptive grid:** the grid gets finer as you zoom in and coarser as you zoom out, so lines stay a comfortable
    distance apart on screen. The five settings (Widest … Narrowest) pick how far apart.
  - **Triplet grid:** the same, divided in threes.
  - Snapping (when the offset or a marker is dragged) follows the grid.

**To decide** (adding to the list above)

- Is the offset per lane, per take, or per measure? Suggested: per lane first; per measure only if drift turns out to be
  a real problem (then a "this measure starts here" marker, as idea 1 suggests, may be the better tool).
- Is the quantize control the render panel's grid choice, or a strength (how far each note moves toward the grid), as
  in DAWs? The note reads as the grid choice ("how deeply … 1/8th vs 1/16th").
- Does the view show MIDI as a piano roll, as notes on strings (tab-like), or both?
- Which part follows the other when the BPM changes: the audio lane keeps its timing; the MIDI lanes keep their beats?

## 7. Drums: a Drum Sampler with 64 pads

**Built 2026-12-29**: see SPEC.md (Drums) and DECISIONS.md.

Asked 2026-12-29.

**As written**

> include drums, letting us change the current instrument type to "drums." When an instrument is of type "drums", it
> will replace the "waveform synth" and "sampler" tabs with one titled "Drum Sampler" which contains a 4x4 grid of sample
> squares, inspired by the MPC and the Ableton "drum rack." These pads will let you drag and drop samples onto them, and
> then when you click on a sample, you can modify each sample's start, end, ADSR, and filter controls (we can continue
> with the same filter, filter env, amp env setup that we currently have, though we may want to stack the filter on top
> of the filter envelope instead of to the left of it for space purposes). So the 16 MPC pads will be on the left,
> filter controls on the right. Selecting a sample by clicking on it will open that sample's filter and amp settings.
> Each pad should also have a "gain" control, as well as "select start" and "select end" that lets us control the
> playback of the sample. We should have a button "Assign current env to all pads" for both the filter and amp env. We
> should have the lowest pad start on C3 and rise chromatically. We should have 64 possible pads, and the MPC-style view
> shows these different "octaves" to the left of the 16 pads, so we have 4 little squares arranged in a vertical column
> that we can click on and it will highlight that bank with our instrument color and it brings up that group of 16 pads
> to edit. All pads are playable from the sheet music at all times, there are 64 pads. If this is confusing let me know,
> it's basically a drum sampler inspired by the MPC and the Ableton Drum Rack in which we can assign samples to pads and
> modify each sample's transport controls.

**Interpretation**

- **An instrument has a type:** today every instrument is melodic. A new type, **drums**, can be chosen for the current
  instrument.
- **A drums instrument's Synth Engine page:** the Waveform Synth and Sampler panels give way to one panel, **Drum
  Sampler**. The Preset card and the Effects stay (presumably).
- **Layout, left to right:**
  - a **bank column**: 4 small squares stacked vertically, one per bank of 16 pads. Clicking one highlights it in the
    instrument's colour and shows its 16 pads;
  - the **pads**: a 4 × 4 grid, as on an MPC;
  - the **selected pad's settings**: the filter with its filter envelope stacked under it (not beside it, to save
    width), and the amp envelope, the same controls the sampler has now.
- **64 pads in all** (4 banks × 16), each a key: the lowest pad is C3 and they rise a half step at a time. Every pad can
  be played from the score at any time, whichever bank is on screen.
- **Each pad:** drag and drop a sample onto it, or load one. Its controls:
  - **Gain**;
  - **Start** and **End** ("select start", "select end"): which part of the sample plays, probably dragged on its
    waveform as the slots' Start is now;
  - **Filter, filter envelope, amp envelope** (ADSR), its own.
- **Clicking a pad selects it** and shows its settings.
- **"Assign current env to all pads"**, once for the filter envelope and once for the amp envelope: copies the selected
  pad's envelope to all 64 pads.

**How it fits**

- `SampleSlots.svelte` already has a slot's waveform, Start, Tune and Vol; the engine (`src/audio/engine.ts`) already
  plays samples per voice through a filter, filter envelope and amp envelope. A pad is close to a slot with its own
  envelopes, and a drums instrument is a sampler with 64 of them, each keyed to one note.
- The sample library, drag and drop, and copying samples into a song's `sounds/` folder are built.
- Decoded samples are already shared and dropped when unused (`instruments.ts`), which keeps 64 pads' memory in check.

**Watch out for**

- **Notation:** this is the biggest open piece. Drums are usually written on a percussion staff, with each instrument
  on its own line and notehead (alphaTab can draw this, with a drum map). A plain staff of pitches C3 upward would be
  hard to read. And the Tab page means nothing for drums.
- **Entering drum notes:** today A–G type a pitch, which for drums means a pad. Fine for a few pads; with 64, a pad
  picker or recording from pads may be needed.
- **One-shot vs gate:** drum samples usually play to the end (or to End) whatever the note's length; melodic samples
  stop at the note's end. Pads probably need one-shot by default.
- **Choke groups** (an open hi-hat cut off by the closed one), a common drum-rack feature, not asked for.

**Decided (2026-12-29): the lowest pad is MIDI 36**, and the 64 pads run MIDI 36–99. The owner: "Not sure on drums
midi exactly, just make it good. want to be able to finger drum starting on some reasonable C key for the lowest kick
drum." MIDI 36 is a C. It is:

- the kick drum in General MIDI, so drum MIDI files and other software's kits line up;
- where Ableton's Drum Rack and most MPC-style pad controllers start, so a pad controller plays bank 1 out of the box.

Ableton names that key C1 (the app's sample file names use that naming, C3 = 60); the score's names (C4 = 60) call it
C2. The Drum Sampler should label pads by the Ableton name to match the file names, and say which naming it uses.
This replaces the "lowest pad start on C3" in the request.

**To decide**

- Does clicking a pad also play it?
- Does a drums instrument keep the Preset card (save a whole kit as a preset)?
- How are drum parts shown on Notate (see Notation above), and is the Tab page hidden for them?
- Per-pad tune, pan, or reverse: not asked for; add later if wanted.
