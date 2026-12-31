<script lang="ts">
	import { app, saveSettings } from '../state.svelte';
	import { mapVelocity, DEFAULT_VELOCITY } from '../../engine/velocity';

	const W = 200;
	const H = 140;
	const v = $derived(app.settings.velocity);

	const curve = $derived.by(() => {
		const pts: string[] = [];
		for (let i = 0; i <= 127; i += 3) pts.push(`${(i / 127) * W},${H - (mapVelocity(i, v) / 127) * H}`);
		pts.push(`${W},${H - (mapVelocity(127, v) / 127) * H}`);
		return pts.join(' ');
	});
	const thresholdY = $derived(H - (v.threshold / 127) * H);

	// Live meter: recent incoming hits, newest brightest.
	let now = $state(performance.now());
	$effect(() => {
		const id = setInterval(() => (now = performance.now()), 100);
		return () => clearInterval(id);
	});
	const dots = $derived(
		app.hits
			.filter((h) => now - h.t < 4000)
			.map((h) => ({ x: (h.vel / 127) * W, y: H - (mapVelocity(h.vel, v) / 127) * H, age: (now - h.t) / 4000, accent: mapVelocity(h.vel, v) >= v.threshold }))
	);

	function reset() {
		app.settings.velocity = { ...DEFAULT_VELOCITY };
		saveSettings();
	}
</script>

<!-- Part of the Render panel: where accents are decided, previewed live in the score. -->
<fieldset class="panel">
	<legend>Velocity</legend>
	<svg viewBox="0 0 {W} {H}" class="graph" role="img" aria-label="Velocity curve">
		<rect x="0" y="0" width={W} height={H} class="frame" />
		<line x1="0" x2={W} y1={thresholdY} y2={thresholdY} class="threshold" />
		<text x={W - 4} y={thresholdY - 4} text-anchor="end" class="label">accent ≥ {v.threshold}</text>
		<polyline points={curve} class="curve" />
		{#each dots as d, i (i)}
			<circle cx={d.x} cy={d.y} r="4" class:accent={d.accent} style:opacity={1 - d.age} />
		{/each}
	</svg>
	<p class="mute axis"><span>in →</span><span>↑ out</span></p>

	<label class="row"><span>Accent threshold {v.threshold}</span><input type="range" min="1" max="127" bind:value={app.settings.velocity.threshold} onchange={saveSettings} /></label>
	<label class="row"><span>In low {v.inLow}</span><input type="range" min="0" max="127" bind:value={app.settings.velocity.inLow} onchange={saveSettings} /></label>
	<label class="row"><span>In high {v.inHigh}</span><input type="range" min="0" max="127" bind:value={app.settings.velocity.inHigh} onchange={saveSettings} /></label>
	<label class="row"><span>Out low {v.outLow}</span><input type="range" min="0" max="127" bind:value={app.settings.velocity.outLow} onchange={saveSettings} /></label>
	<label class="row"><span>Out high {v.outHigh}</span><input type="range" min="0" max="127" bind:value={app.settings.velocity.outHigh} onchange={saveSettings} /></label>
	<label class="row"><span>Curve {v.curve.toFixed(2)}</span><input type="range" min="-1" max="1" step="0.05" bind:value={app.settings.velocity.curve} onchange={saveSettings} /></label>
	<button onclick={reset}>Reset</button>
	<p class="mute">Hammer-ons and pull-offs are never accented: in Synth Mode they reuse the last strum's velocity.</p>
</fieldset>

<style>
	.panel {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2xs);
		margin: 0;
		padding: var(--space-2xs);
		border: var(--hair) solid var(--border);
	}
	.graph {
		width: 100%;
		height: auto;
		background: var(--bg);
	}
	.frame {
		fill: none;
		stroke: var(--border);
	}
	.curve {
		fill: none;
		stroke: var(--primary);
		stroke-width: 2;
	}
	.threshold {
		stroke: var(--bad);
		stroke-dasharray: 4 3;
	}
	.label {
		fill: var(--text-mute);
		font-size: 9px;
		font-family: var(--font-ui);
	}
	circle {
		fill: var(--text);
	}
	circle.accent {
		fill: var(--bad);
	}
	.axis {
		display: flex;
		justify-content: space-between;
		margin: 0;
	}
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		align-items: center;
		gap: var(--space-2xs);
	}
	p {
		margin: 0;
	}
</style>
