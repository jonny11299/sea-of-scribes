# Before a public release

Sea of Scribes lives on the owner's computer only for now. These are the things to check and do before it is released
or sold. Written 2026-12-29 from the owner's notes. Nothing here is built yet; tick items off as they are done.

## Product

- [ ] A **"Submit bug report"** page in the app.
- [ ] A **backend** that receives bug reports, and a way for the owner to see them.
- [ ] Maybe a **community library**: cloud saves, and sharing songs and presets online ([IDEAS.md](IDEAS.md), idea 11).

The owner's own checks (noted 2026-12-31):

- [ ] Go through the **glossary** (`src/ui/glossary.ts`, shown in Settings and the F1 list) in depth and edit it.
- [ ] **Drums:** the Drum Sampler is built (2026-12-29); load drum samples onto its pads and try drum parts in a song.
- [ ] Test **MIDI recording** (the Record tab) and **MIDI in** (the Mustang and a MIDI keyboard).

## Rights and licences

- [ ] **Samples:** list every sample the app ships with (`samples/audio/`, `samples/instruments/`, the sound font), and
      confirm the legal right to use each one in an app that is sold. Replace any that can't be cleared, or record new
      samples.
  - Plan for the built-in drums (2026-12-31): the owner records one-shots from their **Arturia DrumBrute Impact**,
    some through their own pedals. Probably fine (not legal advice; check with a lawyer before selling): the owner
    made the recordings, so they own them, and the DrumBrute Impact is analog, so there are no factory samples inside
    whose licence could forbid passing them on (the usual trap with sample-based gear and sample libraries). Selling
    drum-machine recordings is long-standing practice (808 and 909 packs). Pedals only add the owner's own choices.
    Don't use Arturia's name or logo in a way that suggests they made or endorse the kit; "recorded from a DrumBrute
    Impact" as a description is generally fine. Skim the DrumBrute's manual and warranty for terms about its output.
  - Before selling: one short consult with an IP lawyer covering every sample at once (say which country).
  - Ship the DrumBrute one-shots where both the Drum Sampler and the Sampler can load them (the owner: "in both the
    drum and instrument location"). The user library is already one `samples` folder for both; check that built-in
    samples show in both lists too.
- [ ] **alphaTab:** check its licence allows use in a paid app, and what it asks for (attribution, notices).

## Distribution and money

- [ ] Find a distribution channel, or open a Patreon (or similar).
- [ ] **Sell direct, not through app stores (the owner, 2026-12-31):** from our own website through Paddle or Lemon
      Squeezy (below), for Mac and Windows. Packaging is set up: `npm run dist:mac` makes a .dmg and `npm run dist:win`
      an installer (electron-builder). Still to do for selling:
  - [ ] A real `appId` in package.json (it is `app.placeholder.seaofscribes`), set once and never changed after release.
  - [ ] **Mac:** sign with a Developer ID certificate and notarize (the Apple Developer account, $99 a year), or macOS
        warns that the app is from an unidentified developer and blocks it by default. Build for both Apple silicon and
        Intel (universal).
  - [ ] **Windows:** a code-signing certificate (or Microsoft's Trusted Signing service), or SmartScreen warns on every
        install until the app has a download reputation.
  - [ ] **Updates:** electron-builder's auto-updater (electron-updater) with the builds hosted somewhere it can read (S3
        on the owner's AWS, or GitHub releases), so buyers get fixes without downloading again.
  - [ ] Licence keys: the app checks the key from the store once, and works offline after.
  - [ ] Test on Windows: MIDI in (the Mustang and keyboards), audio, file dialogs and the library folder
        (`Music/Sea of Scribes`).
  - [ ] Maybe Linux later: Electron builds for it too (AppImage), at little extra cost.
- [ ] **Pricing (the owner's plan, 2026-12-31):** buy the app once, about $20–25; cloud saves and the community library
      ([IDEAS.md](IDEAS.md), idea 11) as a monthly or yearly subscription. Staged so it's fair for what people get: the
      app is complete without the cloud, and the subscription pays for what costs money to run (storage, downloads,
      moderation). One way to stage it: browsing and downloading shared songs and presets free, publishing a few free,
      and cloud backup and unlimited publishing on the subscription.
- [ ] The store: one that handles sales tax and VAT as the seller ("merchant of record"), and sells both a one-time
      licence and subscriptions: Paddle and Lemon Squeezy do both, with licence keys; Gumroad is simpler; Steam's software section
      takes 30%. Mac: an Apple Developer account ($99 a year) to sign and notarize the app.

## Promotion

- [ ] Reach out to many guitar YouTubers to use and promote the app (paid or not), and make a video of our own about it.
      The strongest clip: playing a MIDI guitar and the notation and tab appearing.
- [ ] Blog about it.
