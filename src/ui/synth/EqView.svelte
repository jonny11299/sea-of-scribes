<script lang="ts">
	/**
	 * The EQ's response with a numbered point per band: drag for frequency and gain, scroll for a mid band's Q,
	 * double-click to flatten the band. The high- and low-pass points sit on the 0 dB line and move sideways only;
	 * dragging one switches it on, scrolling sets its resonance, double-clicking switches it on or off.
	 */
	import { EQ_RANGE, Q_MAX, Q_MIN, RES_MAX, RES_MIN, eqDb, isCut, type Eq, type EqBand } from '../../audio/fx';
	import { freqToKnob, knobToFreq, clamp } from '../../audio/patch';

	let { eq, onedit }: { eq: Eq; onedit: (band: number, change: Partial<EqBand>) => void } =
		$props();

	let w = $state(600);
	let h = $state(150);
	let svg: SVGSVGElement;
	let dragging = $state<number | null>(null);

	const PAD = 10;
	const SPAN = EQ_RANGE + 3; // dB from the middle to the edge
	const LINES = [
		[50, '50'],
		[100, '100'],
		[200, '200'],
		[500, '500'],
		[1000, '1k'],
		[2000, '2k'],
		[5000, '5k'],
		[10000, '10k']
	] as const;
	const x = (f: number) => PAD + freqToKnob(f) * (w - 2 * PAD);
	const y = (db: number) => h / 2 - (clamp(db, -SPAN, SPAN) / SPAN) * (h / 2);

	const curve = $derived.by(() => {
		const N = 200;
		return Array.from({ length: N + 1 }, (_, i) => {
			const f = knobToFreq(i / N);
			return `${i ? 'L' : 'M'} ${x(f).toFixed(1)} ${y(eqDb(eq, f)).toFixed(1)}`;
		}).join(' ');
	});
	const fill = $derived(`${curve} L ${w - PAD} ${h / 2} L ${PAD} ${h / 2} Z`);

	/** Where a band's point is drawn: its gain, or the 0 dB line for a cut filter. */
	const pointDb = (b: EqBand) => (isCut(b) ? 0 : b.gain);

	function at(e: MouseEvent) {
		const r = svg.getBoundingClientRect();
		return { x: e.clientX - r.left, y: e.clientY - r.top };
	}
	function nearest(e: MouseEvent): number | null {
		const p = at(e);
		let best: number | null = null;
		let bestD = 20;
		eq.bands.forEach((b, i) => {
			const d = Math.hypot(x(b.freq) - p.x, y(pointDb(b)) - p.y);
			if (d < bestD) {
				best = i;
				bestD = d;
			}
		});
		return best;
	}
	function down(e: PointerEvent) {
		if (e.button !== 0) return;
		dragging = nearest(e);
		if (dragging === null) return;
		svg.setPointerCapture(e.pointerId);
		e.preventDefault();
	}
	function move(e: PointerEvent) {
		if (dragging === null) return;
		const p = at(e);
		const db = ((h / 2 - p.y) / (h / 2)) * SPAN;
		const freq = Math.round(knobToFreq((p.x - PAD) / (w - 2 * PAD)));
		if (isCut(eq.bands[dragging])) onedit(dragging, { freq, on: true });
		else onedit(dragging, { freq, gain: Math.round(clamp(db, -EQ_RANGE, EQ_RANGE) * 10) / 10 });
	}
	function up() {
		dragging = null;
	}
	function wheel(e: WheelEvent) {
		const i = dragging ?? nearest(e);
		if (i === null || (eq.bands[i].type !== 'peaking' && !isCut(eq.bands[i]))) return; // let the page scroll
		e.preventDefault();
		const q = eq.bands[i].q * (e.deltaY < 0 ? 1.06 : 1 / 1.06);
		const [lo, hi] = isCut(eq.bands[i]) ? [RES_MIN, RES_MAX] : [Q_MIN, Q_MAX];
		onedit(i, { q: Math.round(clamp(q, lo, hi) * 100) / 100 });
	}
	function flatten(e: MouseEvent) {
		const i = nearest(e);
		if (i === null) return;
		if (isCut(eq.bands[i])) onedit(i, { on: !eq.bands[i].on });
		else onedit(i, { gain: 0 });
	}
</script>

<div class="screen" bind:clientWidth={w} bind:clientHeight={h}>
	<svg
		bind:this={svg}
		width={w}
		height={h}
		class:grab={dragging !== null}
		role="img"
		aria-label="EQ curve"
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		onwheel={wheel}
		ondblclick={flatten}
	>
		{#each LINES as [f, label] (f)}
			<line class="grid" x1={x(f)} x2={x(f)} y1="0" y2={h} />
			<text x={x(f) + 3} y={h - 4}>{label}</text>
		{/each}
		{#each [-12, -6, 0, 6, 12] as db (db)}
			<line class="grid" class:zero={db === 0} x1="0" x2={w} y1={y(db)} y2={y(db)} />
			<text x="3" y={y(db) - 3}>{db > 0 ? '+' : ''}{db}</text>
		{/each}
		<path class="fill" d={fill} />
		<path class="curve" d={curve} />
		{#each eq.bands as b, i (i)}
			<g class="point" class:active={dragging === i} class:off={isCut(b) && !b.on}>
				<circle cx={x(b.freq)} cy={y(pointDb(b))} r="8" />
				<text x={x(b.freq)} y={y(pointDb(b)) + 3.5}>{i + 1}</text>
			</g>
		{/each}
	</svg>
</div>

<style>
	.screen {
		height: 11em;
		background: var(--screen);
		border: var(--hair) solid var(--screen-edge);
		border-radius: 0.3em;
		overflow: hidden;
		box-shadow: inset 0 0 1.2em var(--screen-shadow);
	}
	svg {
		display: block;
		touch-action: none;
	}
	.grid {
		stroke: var(--screen-grid);
		stroke-width: 1;
		opacity: 0.6;
	}
	.grid.zero {
		opacity: 1;
		stroke-width: 1.5;
	}
	text {
		fill: var(--screen-text);
		font-size: 9px;
		opacity: 0.7;
		pointer-events: none;
	}
	.fill {
		fill: var(--glow);
		opacity: 0.16;
	}
	.curve {
		fill: none;
		stroke: var(--glow);
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.point {
		cursor: grab;
	}
	.grab .point {
		cursor: grabbing;
	}
	.point circle {
		fill: var(--screen);
		stroke: var(--glow);
		stroke-width: 2;
	}
	.point text {
		fill: var(--glow);
		font-size: 10px;
		text-anchor: middle;
		opacity: 1;
	}
	/* A high- or low-pass that is off: there to grab, but faint. */
	.point.off {
		opacity: 0.4;
	}
	.point.active circle,
	.point:hover circle {
		fill: var(--glow);
	}
	.point.active text,
	.point:hover text {
		fill: var(--screen);
	}
</style>
