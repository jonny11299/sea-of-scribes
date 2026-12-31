/**
 * Recording's clock and click (recording itself is on the Record tab, record.svelte.ts). One clock: the click and
 * count-in are scheduled on the Web Audio clock, and MIDI timestamps (performance.now() clock, taken from the events
 * themselves) are converted to it, so `beat` values match what the player heard.
 */
import type { ClickLevel } from '../engine/click';
import type { Take } from '../engine/take';
import { audio } from '../audio/context';

export { audio };

/** Context time (s) at which a MIDI event with a performance.now() timestamp was heard. */
export function ctxTimeFor(perfMs: number): number {
	const c = audio();
	const ts = c.getOutputTimestamp?.();
	if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0)
		return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
	return c.currentTime + (perfMs - performance.now()) / 1000;
}

export function clickAt(time: number, level: ClickLevel, volume: number) {
	const c = audio();
	const osc = c.createOscillator();
	const gain = c.createGain();
	osc.frequency.value = level === 'bar' ? 1760 : level === 'group' ? 1320 : 880;
	const peak = volume * (level === 'pulse' ? 0.35 : level === 'group' ? 0.6 : 0.9);
	gain.gain.setValueAtTime(0, time);
	gain.gain.linearRampToValueAtTime(peak, time + 0.002);
	gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
	osc.connect(gain).connect(c.destination);
	osc.start(time);
	osc.stop(time + 0.06);
}

/** Meters for rendering a take: from the take itself (so Re-render matches what was heard). */
export function takeMeters(take: Take) {
	if (!take.meters.length) return [{ time: { num: 4, den: 4 }, group: [1, 1, 1, 1] }];
	const out: { time: { num: number; den: number }; group: number[] }[] = [];
	let at = 0;
	const lastNoteQuarter = take.notes.reduce((m, n) => Math.max(m, n.beat + ((n.off - n.on) * take.bpm) / 60), 0);
	for (let i = 0; at <= lastNoteQuarter + 1e-6 || i === 0; i++) {
		const cur = [...take.meters].reverse().find((m) => m.at <= at + 1e-9) ?? take.meters[0];
		out.push({ time: cur.time, group: cur.group });
		at += (cur.time.num / cur.time.den) * 4;
		if (i > 2000) break;
	}
	return out;
}
