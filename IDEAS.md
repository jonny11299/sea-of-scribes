# Ideas

Features we might build later. Nothing here is decided or scheduled; when one is picked up, its spec moves to
[SPEC.md](SPEC.md) and its choices to [DECISIONS.md](DECISIONS.md). Written 2026-12-22 against the code as it was then.

| Idea                                                                                      | Difficulty                      | Main risk                                |
| ----------------------------------------------------------------------------------------- | ------------------------------- | ---------------------------------------- |
| [1. Mixer: play an audio file with the score](#1-mixer-play-an-audio-file-with-the-score) | 3/10                            | Real recordings drift from a fixed BPM   |
| [2. FM / AM modulator](#2-fm--am-modulator)                                               | Built                           |                                          |
| [3a. Built-in master effects](#3a-built-in-master-effects)                                | Partly built; the rest 3/10     | None big                                 |
| [3b. VST3 instrument and effects](#3b-vst3-instrument-and-effects)                        | 6–7/10 first version, 9/10 full | Keeping the sidecar in sync with the app |
| [4. Papyrus look: one font, softer page, pigment colours](#4-papyrus-look-one-font-softer-page-pigment-colours) | 4a built; rest 2/10 | Instrument colours that clash or vanish on one background |
| [5. Visual overhaul: art in the margins](#5-visual-overhaul-art-in-the-margins) | Ornaments built; scenes 6/10 | Art covering music or controls; licences for the art |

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

