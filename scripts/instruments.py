"""Builds the multi-sample instruments in samples/instruments/ from long recordings of held notes.

Run: python3 scripts/instruments.py [source folder]   (default: new-samples/multi-sample; needs numpy and ffmpeg)

Each source file is a ladder of held notes, every half octave from C1 (MIDI 24) up: C1, F#1, C2, F#2, ...,
one every four bars at 120 bpm (8 s). For each recording this cuts out every note from its attack, trims the
silence after it, and packs them into one 16-bit FLAC with a 20 ms gap between notes. instruments.json says where
each note starts, how long it is, its MIDI root and a tuning correction in cents, and lists the instruments the
app offers (one recording, or two blended by the slot's Blend knob).

- Tuning: each note is measured and corrected to equal temperament, except on the pianos, whose stretch tuning
  (low notes flat, high notes sharp) is how real pianos are tuned and is kept.
- Pairs (two recordings of the same notes, blended in the app): the second layer of each note is moved by up to
  5 ms so its waveform lines up with the first, and both get the same length. Unaligned, they partly cancel when
  mixed and the blend sounds hollow.
"""
import json, os, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, sys.argv[1] if len(sys.argv) > 1 else 'new-samples/multi-sample')
OUT = os.path.join(ROOT, 'samples', 'instruments')

SR = 48000
NOTE_S = 8.0  # four bars at 120 bpm
FIRST_ROOT = 24  # C1
STEP = 6  # half an octave
PRE_S = 0.006  # kept before the attack
GAP_S = 0.02  # silence between notes in the packed file
FADE_S = 0.15  # fade at the end of a trimmed note
TAIL_DB = -60  # a note ends once it has fallen this far below its peak
MAX_LAG_S = 0.005

# id: (source file, seconds to skip at the start, retune)
RECORDINGS = {
    'bass': ('bass 120bpm.wav', 0, True),
    'e-piano': ('e piano 120bpm.wav', 0, True),
    'jazz-guitar': ('jazz guitar 120bpm.wav', 0, True),
    # The first 32 s of this export are a stray take, not part of the ladder.
    'nylon-bridge': ('nylon guitar bridge pickup 120bpm.wav', 32, True),
    'nylon-neck': ('nylon guitar neck pickup 120bpm.wav', 0, True),
    'piano-soft': ('piano soft 120bpm.wav', 0, False),
    'piano-hard': ('piano hard 120bpm.wav', 0, False),
}

# Shown in this order. `blend`: what the Blend knob's ends are called (0% = the first layer, 100% = the second).
INSTRUMENTS = [
    {'id': 'bass', 'name': 'Bass', 'layers': ['bass']},
    {'id': 'e-piano', 'name': 'E Piano', 'layers': ['e-piano']},
    {'id': 'jazz-guitar', 'name': 'Jazz Guitar', 'layers': ['jazz-guitar']},
    {'id': 'nylon-bridge', 'name': 'Nylon Bridge', 'layers': ['nylon-bridge']},
    {'id': 'nylon-neck', 'name': 'Nylon Neck', 'layers': ['nylon-neck']},
    {'id': 'nylon-multi', 'name': 'Nylon Multi', 'layers': ['nylon-bridge', 'nylon-neck'], 'blend': ['Bridge', 'Neck']},
    {'id': 'piano-soft', 'name': 'Piano Soft', 'layers': ['piano-soft']},
    {'id': 'piano-hard', 'name': 'Piano Hard', 'layers': ['piano-hard']},
    {'id': 'piano-multi', 'name': 'Piano Multi', 'layers': ['piano-soft', 'piano-hard'], 'blend': ['Soft', 'Hard']},
]


def load(name, skip):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, name), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
        capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)
    return x[int(round(skip * SR)):]


def notes(x):
    """The 8-second sections, one per note."""
    n = int(round(len(x) / SR / NOTE_S))
    seg = int(NOTE_S * SR)
    return [x[i * seg:min(len(x), (i + 1) * seg)] for i in range(n)]


def onset(seg):
    e = np.abs(seg).max(1)
    return int(np.argmax(e > e.max() * 0.1))


def tail_end(seg, start):
    """Where the note has died away: TAIL_DB below its peak, in 20 ms windows."""
    m = seg[start:].mean(1)
    w = int(0.02 * SR)
    rms = np.sqrt(np.convolve(m * m, np.ones(w) / w, mode='valid')[::w])
    if not len(rms):
        return len(seg)
    loud = np.nonzero(rms > rms.max() * 10 ** (TAIL_DB / 20))[0]
    end = start + (int(loud[-1]) + 1) * w + int(0.1 * SR)
    return min(len(seg), end)


def cents_off(seg, start, root):
    """How far the note is from equal temperament, from the lowest of its three strongest partials."""
    m = seg[start:].mean(1)
    f0 = 440 * 2 ** ((root - 69) / 12)
    a = int(0.15 * SR)
    length = int((1.5 if f0 > 500 else 3.0) * SR)
    w = m[a:a + length]
    w = w * np.hanning(len(w))
    n = 1 << 21
    spec = np.abs(np.fft.rfft(w, n))
    found = []
    for h in range(1, 9):
        fc = f0 * h
        if fc > 12000:
            break
        lo, hi = int(fc * 2 ** (-0.6 / 12) * n / SR), int(fc * 2 ** (0.6 / 12) * n / SR)
        k = lo + int(np.argmax(spec[lo:hi]))
        y0, y1, y2 = np.log(spec[k - 1:k + 2] + 1e-12)
        k += 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2)  # between bins
        found.append((spec[int(k)], 1200 * np.log2(k * SR / n / h / f0), h))
    strongest = sorted(found, reverse=True)[:3]
    return min(strongest, key=lambda p: p[2])[1]


def best_lag(a, b, start):
    """The shift of `b` (in samples, within MAX_LAG_S) that best lines its waveform up with `a` from `start`."""
    am, bm = a.mean(1), b.mean(1)
    n = int(0.5 * SR)
    lim = int(MAX_LAG_S * SR)
    x = am[start:start + n]

    def corr(lag):
        s = start + lag
        if s < 0 or s + n > len(bm):
            return -2
        y = bm[s:s + n]
        return float((x * y).sum() / (np.sqrt((x * x).sum() * (y * y).sum()) + 1e-12))

    return max(range(-lim, lim + 1), key=corr)


def faded(audio):
    out = audio.copy()
    f = min(len(out), int(FADE_S * SR))
    out[len(out) - f:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f)))[:, None]
    return out


def encode(audio, path):
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-',
         '-af', 'aresample=osf=s16:dither_method=triangular', '-c:a', 'flac', '-compression_level', '8', path],
        input=audio.astype(np.float32).tobytes(), check=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    sources = {rid: notes(load(name, skip)) for rid, (name, skip, _) in RECORDINGS.items()}
    # Second layer of a pair → the first one, which it is lined up with.
    pair_of = {i['layers'][1]: i['layers'][0] for i in INSTRUMENTS if len(i['layers']) == 2}
    firsts = set(pair_of.values())
    cuts = {}  # recording → [(start, end)] in samples within each note's section
    for rid, segs in sources.items():
        if rid in pair_of:
            continue
        partner = next((b for b, a in pair_of.items() if a == rid), None)
        cuts[rid] = []
        if partner:
            cuts[partner] = []
            assert len(sources[partner]) == len(segs), f'{rid} and {partner} have different note counts'
        for i, seg in enumerate(segs):
            if not partner:
                s = max(0, onset(seg) - int(PRE_S * SR))
                cuts[rid].append((s, tail_end(seg, s)))
                continue
            other = sources[partner][i]
            s = max(0, min(onset(seg), onset(other)) - int(PRE_S * SR))
            lag = best_lag(seg, other, s)
            s2 = max(0, s + lag)
            length = min(max(tail_end(seg, s) - s, tail_end(other, s2) - s2), len(seg) - s, len(other) - s2)
            cuts[rid].append((s, s + length))
            cuts[partner].append((s2, s2 + length))
    assert firsts <= set(cuts)

    recordings = {}
    for rid, (name, skip, retune) in RECORDINGS.items():
        segs = sources[rid]
        packed, zones = [], []
        pos = 0
        gap = np.zeros((int(GAP_S * SR), 2))
        for i, (seg, (s, e)) in enumerate(zip(segs, cuts[rid])):
            root = FIRST_ROOT + STEP * i
            fix = -cents_off(seg, s, root) if retune else 0.0
            audio = faded(seg[s:e])
            zones.append({'root': root, 'start': round(pos / SR, 5), 'length': round(len(audio) / SR, 5),
                          'cents': round(fix, 1)})
            packed += [audio, gap]
            pos += len(audio) + len(gap)
        file = f'{rid}.flac'
        encode(np.concatenate(packed), os.path.join(OUT, file))
        recordings[rid] = {'file': file, 'zones': zones}
        kept = sum(z['length'] for z in zones)
        fixes = ' '.join('%+.0f' % z['cents'] for z in zones)
        print(f'{rid:13} {len(zones):2} notes  {kept:6.1f} s of {len(segs) * NOTE_S:5.0f} s  cents {fixes}')

    with open(os.path.join(OUT, 'instruments.json'), 'w') as f:
        json.dump({'about': 'Made by scripts/instruments.py; run it again rather than editing this file.',
                   'recordings': recordings, 'instruments': INSTRUMENTS}, f, indent='\t')
        f.write('\n')


if __name__ == '__main__':
    main()
