<script lang="ts">
	/**
	 * A small screen for an effect: traces drawn in a 100 × 100 box, stretched to fit, in the effect's colour (its
	 * --glow), with faint grid lines. Chorus, Delay and Reverb draw what they do over time on it.
	 */
	let {
		label,
		traces,
		grid = [],
		hgrid = []
	}: {
		label: string;
		/** SVG path data in 0–100 both ways (y down). A faint trace is the second side or a quieter part. */
		traces: { d: string; faint?: boolean }[];
		/** Vertical grid lines at these x (0–100). */
		grid?: number[];
		/** Horizontal grid lines at these y (0–100). */
		hgrid?: number[];
	} = $props();
</script>

<svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={label}>
	{#each grid as x (x)}
		<line class="grid" x1={x} x2={x} y1="0" y2="100" />
	{/each}
	{#each hgrid as y (y)}
		<line class="grid" x1="0" x2="100" y1={y} y2={y} />
	{/each}
	{#each traces as t, i (i)}
		<path class="trace" class:faint={t.faint} d={t.d} />
	{/each}
</svg>

<style>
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
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
		filter: drop-shadow(0 0 2px color-mix(in srgb, var(--glow) calc(var(--halo) * 100%), transparent));
	}
	.faint {
		opacity: 0.5;
		stroke-dasharray: 4 3;
	}
</style>
