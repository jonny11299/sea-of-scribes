<script lang="ts">
	/** What a distortion does to the sound: input left to right, output bottom to top, and a sine put through it. */
	let { shape, drive, label }: { shape: (x: number) => number; drive: number; label: string } =
		$props();

	const N = 240;
	const S = 100;
	const clip = (v: number) => Math.max(-1.05, Math.min(1.05, v));
	const y = (v: number) => (S / 2 - clip(v) * S * 0.44).toFixed(2);
	const points = (input: (f: number) => number) =>
		Array.from({ length: N + 1 }, (_, i) => shape(input(i / N) * drive));
	const path = (out: number[]) =>
		out.map((v, i) => `${i ? 'L' : 'M'} ${((i / N) * S).toFixed(2)} ${y(v)}`).join(' ');
	const curve = $derived(path(points((f) => f * 2 - 1)));
	// Centred, as it is heard: the chain takes out any shift the curve adds.
	const wave = $derived.by(() => {
		const out = points((f) => 0.5 * Math.sin(f * Math.PI * 4));
		const mid = (Math.max(...out) + Math.min(...out)) / 2;
		return path(out.map((v) => v - mid));
	});
</script>

<div class="screens" role="img" aria-label={label}>
	{#each [curve, wave] as d, i (i)}
		<svg viewBox="0 0 {S} {S}" preserveAspectRatio="none">
			<line class="grid" x1="0" x2={S} y1={S / 2} y2={S / 2} />
			<line class="grid" x1={S / 2} x2={S / 2} y1="0" y2={S} />
			<path class="trace" {d} />
		</svg>
	{/each}
</div>

<style>
	.screens {
		display: grid;
		grid-template-columns: 1fr 1.4fr;
		gap: var(--space-3xs);
	}
	svg {
		display: block;
		width: 100%;
		height: 7em;
		background: var(--screen);
		border: var(--hair) solid var(--screen-edge);
		border-radius: 0.3em;
		box-shadow: inset 0 0 1.2em var(--screen-shadow);
	}
	.grid {
		stroke: var(--screen-grid);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
	}
	.trace {
		fill: none;
		stroke: var(--glow);
		stroke-width: 2;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
		filter: drop-shadow(
			0 0 2px color-mix(in srgb, var(--glow) calc(var(--halo) * 100%), transparent)
		);
	}
</style>
