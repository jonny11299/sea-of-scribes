# Sea of Scribes (placeholder name)

Records a MIDI guitar (Rock Band 3 Fender Mustang Pro-Guitar) live into standard notation and tab, for odd meters and
tuplets, and exports Guitar Pro (.gp) files. Spec: [SPEC.md](SPEC.md). Controls: [CONTROLS.md](CONTROLS.md).
Choices the spec didn't make: [DECISIONS.md](DECISIONS.md). Future features:
[IDEAS.md](IDEAS.md).

## Run

```sh
npm install
npm run dev        # Vite + Electron with hot reload (port 5287, or the next free one)
npm run web        # renderer only, in Chrome/Edge (Web MIDI works there; Safari has none)
npm test           # engine tests (Vitest)
npm run check      # type check (svelte-check)
npm run build      # renderer to dist/, main process to dist-electron/
npm start          # run the built app
npm run dist:mac   # packaged installers (electron-builder); dist:win on Windows
```

`samples/audio/` holds the samples that ship with the app (any audio file put there ships). `samples/instruments/`
holds the multi-sample instruments, made from long recordings of held notes by `python3 scripts/instruments.py
[source folder]` (needs numpy and ffmpeg; the source WAVs go in the git-ignored `new-samples/multi-sample/`).

The light themes' instrument colours are generated: after changing a theme's page or screen colours, or the neon
palette, run `python3 scripts/inks.py` (no dependencies) to rewrite them in `src/styles/global.css`.

`samples/odd-meters/` is a project folder (23/16 with nested tuplets, 17/16 with a tempo change) to open with Mod+O.

## Layout

- `src/engine/` — the core engine, no UI. Fractions (`fraction.ts`), note values, pitch and keys, tunings, the data
  model, `score.xml` read/write, measure fill and tie splitting (`layout.ts`), tuplets, meters and grouping, fingering
  and transpose, the editor commands behind every hotkey (`editor.ts`), take files, the render step (`quantize.ts`),
  velocity mapping, the click pattern, and the alphaTab adapter + .gp export (`adapter/alphatab.ts`).
- `src/audio/` — the Synth Engine (no UI): patch and presets, the Web Audio engine (waveform synth + three-slot
  sampler, whose slots take samples or multi-sample instruments), the effects (pedal, saturator, EQ), AIFF reader, sample loading, and the scheduler that plays the score in step with alphaTab.
- `src/ui/` — Svelte 5 UI: transport bar, score view (alphaTab), panels, Settings with the MIDI logger, recorder.
- `electron/` — main process (MIDI permission, menus, project folders, dialogs) and preload bridge.
- `test/` — Vitest tests for every time-model rule, XML, editor commands, adapter/.gp round trip, quantizer.

## Library on disk

`Sea of Scribes/` in the user's Music folder: `presets/user/` (JSON) and `samples/user/` (audio files).

## Project on disk

A folder with `score.xml` (the source of truth) and `takes/` (one small XML file per recording).
