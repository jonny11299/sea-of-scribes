/** Small SVG path builders for the Synth Engine's drawings. */
import { timeToKnob, ENV_CURVE, type Env, type FilterType, type Wave } from '../../audio/patch';

/** One cycle of a waveform inside the box (x, y, w, h). */
export function wavePath(wave: Wave, x: number, y: number, w: number, h: number): string {
	const mid = y + h / 2;
	const top = y;
	const bot = y + h;
	switch (wave) {
		case 'sine': {
			const pts: string[] = [];
			for (let i = 0; i <= 24; i++) {
				const f = i / 24;
				pts.push(`${i ? 'L' : 'M'} ${x + f * w} ${mid - Math.sin(f * Math.PI * 2) * (h / 2)}`);
			}
			return pts.join(' ');
		}
		case 'triangle':
			return `M ${x} ${mid} L ${x + w / 4} ${top} L ${x + (3 * w) / 4} ${bot} L ${x + w} ${mid}`;
		case 'sawtooth':
			return `M ${x} ${mid} L ${x + w / 2} ${top} L ${x + w / 2} ${bot} L ${x + w} ${mid}`;
		case 'square':
			return `M ${x} ${mid} L ${x} ${top} L ${x + w / 2} ${top} L ${x + w / 2} ${bot} L ${x + w} ${bot} L ${x + w} ${mid}`;
	}
}

/** A small envelope outline (same proportions as the big display). */
export function envPath(env: Env, x: number, y: number, w: number, h: number): string {
	const seg = w * 0.29;
	const xA = x + timeToKnob(env.a) * seg;
	const xD = xA + timeToKnob(env.d) * seg;
	const xS = xD + w * 0.13;
	const xR = xS + timeToKnob(env.r) * seg;
	const ly = (l: number) => y + (1 - l) * h;
	const pts = [`M ${x} ${ly(0)}`, `L ${xA} ${ly(1)}`];
	for (let i = 1; i <= 12; i++)
		pts.push(
			`L ${xA + (i / 12) * (xD - xA)} ${ly(env.s + (1 - env.s) * Math.exp((-ENV_CURVE * i) / 12))}`
		);
	pts.push(`L ${xS} ${ly(env.s)}`);
	for (let i = 1; i <= 12; i++)
		pts.push(`L ${xS + (i / 12) * (xR - xS)} ${ly(env.s * Math.exp((-ENV_CURVE * i) / 12))}`);
	return pts.join(' ');
}

/** A filter's response shape: low-, high- or band-pass with a resonant bump. */
export function filterPath(
	type: FilterType,
	res: number,
	x: number,
	y: number,
	w: number,
	h: number
): string {
	const bump = res * h * 0.45;
	const flat = y + h * 0.4;
	const bot = y + h;
	if (type === 'lowpass')
		return `M ${x} ${flat} L ${x + w * 0.45} ${flat} Q ${x + w * 0.6} ${flat - bump * 2} ${x + w * 0.65} ${flat} T ${x + w * 0.9} ${bot}`;
	if (type === 'highpass')
		return `M ${x + w * 0.1} ${bot} Q ${x + w * 0.3} ${flat} ${x + w * 0.35} ${flat} Q ${x + w * 0.4} ${flat - bump * 2} ${x + w * 0.55} ${flat} L ${x + w} ${flat}`;
	return `M ${x + w * 0.05} ${bot} Q ${x + w * 0.35} ${bot} ${x + w * 0.45} ${flat - bump} Q ${x + w * 0.5} ${flat - bump * 2} ${x + w * 0.55} ${flat - bump} Q ${x + w * 0.65} ${bot} ${x + w * 0.95} ${bot}`;
}

/**
 * Waveform peaks drawn as a filled band, centred in the box. Square-root scaled, so a decaying tail (a piano)
 * stays visible next to its attack.
 */
export function peaksPath(
	peaks: { min: number; max: number }[],
	x: number,
	y: number,
	w: number,
	h: number
): string {
	if (!peaks.length) return '';
	const mid = y + h / 2;
	const n = peaks.length;
	let norm = 0;
	for (const p of peaks) norm = Math.max(norm, -p.min, p.max);
	const amp = (v: number) =>
		norm > 0 ? Math.sign(v) * Math.sqrt(Math.abs(v) / norm) * (h / 2) : 0;
	const top = peaks.map(
		(p, i) => `${i ? 'L' : 'M'} ${x + (i / (n - 1 || 1)) * w} ${mid - amp(p.max)}`
	);
	const bottom = peaks.map(
		(_, i) => `L ${x + ((n - 1 - i) / (n - 1 || 1)) * w} ${mid - amp(peaks[n - 1 - i].min)}`
	);
	return `${top.join(' ')} ${bottom.join(' ')} Z`;
}
