import { describe, it, expect, vi, afterEach } from 'vitest';

const ctx = { currentTime: 10 };
vi.mock('../src/audio/context', () => ({ audio: () => ctx }));

const { Playback } = await import('../src/audio/playback');
import type { Engine } from '../src/audio/engine';
import type { SongNote } from '../src/audio/song';

function setup() {
	const ons: { key: number; t: number }[] = [];
	const engine = { noteOn: (key: number, _v: number, t: number) => ons.push({ key, t }), noteOff: () => {}, releaseAll: () => {} } as unknown as Engine;
	const pb = new Playback(() => engine, () => [engine]);
	const notes: SongNote[] = [60, 62, 64, 65].map((key, i) => ({ key, vel: 100, on: i * 500, off: (i + 1) * 500, part: 0 }) as SongNote);
	pb.setSong(notes);
	return { pb, ons };
}

describe('Synth Engine playback start', () => {
	afterEach(() => vi.useRealTimers());

	it('plays the note at the start point when alphaTab reports a start a hair after it', () => {
		vi.useFakeTimers();
		const { pb, ons } = setup();
		pb.start(500.00000000000006);
		pb.position(510.7, false);
		expect(ons[0]?.key).toBe(62);
		pb.stop();
	});

	it('plays the start note even when the first position report comes late', () => {
		vi.useFakeTimers();
		const { pb, ons } = setup();
		pb.start(1000);
		pb.position(1090, false);
		expect(ons.map((o) => o.key)).toEqual([64]);
		pb.stop();
	});

	it('still skips a note that was due well before a late tick, past the start point', () => {
		vi.useFakeTimers();
		const { pb, ons } = setup();
		pb.start(0);
		pb.position(5, false);
		ons.length = 0;
		// The page stalled: a jump far ahead of what was scheduled.
		ctx.currentTime += 0.7;
		pb.position(705, false);
		expect(ons.some((o) => o.key === 62 && o.t < ctx.currentTime - 0.05)).toBe(false);
		pb.stop();
	});
});
