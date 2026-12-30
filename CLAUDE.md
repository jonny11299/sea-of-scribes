# Sea of Scribes

Electron + Svelte 5 + TypeScript app that records a MIDI guitar into notation and tab. Setup, commands and code layout are
in [README.md](README.md).

## Docs

Read the ones that bear on your task before changing code.

- [SPEC.md](SPEC.md): what we're building, and the build phases.
- [DECISIONS.md](DECISIONS.md): choices the spec didn't make. Add an entry when you make one.
- [CONTROLS.md](CONTROLS.md): log of every key, click and gesture. When a control is added, changed or removed, add a new
  entry in the same change; don't edit old entries.
- [BUGS.md](BUGS.md): bugs and small fixes the owner noted while using the app, each in their words and interpreted,
  waiting to be picked up. When one is fixed, record its choices in DECISIONS.md and remove it.
- [release.md](release.md): what to check and do before a public release (bug reports, licences, distribution,
  promotion). A checklist, not approved work.
- [IDEAS.md](IDEAS.md): possible future features (audio file mixer, more master effects, VST3 sidecar), with
  difficulty and risks. Not approved work: don't build any of it unless asked. When one is picked up, move its spec to
  SPEC.md.
- [design/VISUAL.md](design/VISUAL.md): the visual overhaul. §0 (ornaments as SVG masks in `src/assets/art`, screens that
  follow the theme) is built. The rest (painted scenes, an Artwork setting, the loading screen) is a plan, not approved
  work; it's summarized as idea 5 in IDEAS.md. `design/prototype/` regenerates the ornaments (`make.py` also updates the
  app's copies). The mood board in `design/moodboard/` is git-ignored, and its art is reference only until licensed.
- [suggestions.md](suggestions.md): research notes on how other notation apps and DAWs solve the same problems,
  each with links to its sources. Part A is writing by hand for Guitar Pro 7 users (chords, mouse entry, length changes
  and insert, bar fill, repeats and sections, GP keys, new song). Part B is recording, audio timing, engraving, file safety
  and the Mustang's MIDI. Part C is aesthetics and UX (layout, visual design, calm feedback, learning, history). Written by a research agent. Not approved work, like IDEAS.md: don't build from it unless asked. When
  adding to it, cite a source for every claim.
