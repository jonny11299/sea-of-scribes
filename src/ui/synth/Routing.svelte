<script lang="ts">
	/**
	 * The signal path at the top of a synth: sources → filter (with its envelope) → amp envelope → out.
	 * The waveform synth has its modulator between the oscillator and the filter.
	 * For the sampler, the three slots merge into one line first. Lines flow while notes sound.
	 */
	import { synth, engine } from './synth.svelte';
	import { app } from '../state.svelte';
	import { wavePath, envPath, filterPath, peaksPath } from './shapes';
	import type { SynthId } from '../../audio/patch';

	let { id }: { id: SynthId } = $props();

	let w = $state(600);
	let h = $state(80);
	let live = $state(false);

	// Only runs while Animations is on, and only changes state from inside the frame.
	$effect(() => {
		if (!app.settings.animations) return;
		let raf = 0;
		const frame = () => {
			raf = requestAnimationFrame(frame);
			const v = engine.views().some((x) => x.synth === id);
			if (v !== live) live = v;
		};
		raf = requestAnimationFrame(frame);
		return () => {
			cancelAnimationFrame(raf);
			live = false;
		};
	});

	const p = $derived(synth.patch[id]);
	const f = $derived(synth.patch[id].filter);
	const m = $derived(synth.patch.wave.mod);
	const on = $derived(synth.patch[id].on);

	// Layout, in px from the measured size.
	const L = $derived.by(() => {
		const pad = 6;
		const boxH = h - 2 * pad - 14; // room for labels underneath
		const boxes = id === 'wave' ? 4 : 3; // the waveform synth also has the modulator
		const boxW = Math.min(150, (w - 2 * pad) * (id === 'wave' ? 0.17 : 0.2));
		const cy = pad + boxH / 2;
		const srcW = id === 'sampler' ? Math.min(140, w * 0.2) : boxW;
		const x0 = pad;
		const xJoin = x0 + srcW + (id === 'sampler' ? Math.min(40, w * 0.05) : 0);
		const gap = (w - pad - xJoin - (boxes - 1) * boxW - 30) / boxes;
		const xM = xJoin + gap;
		const xF = id === 'wave' ? xM + boxW + gap : xM;
		const xA = xF + boxW + gap;
		const xO = xA + boxW + gap;
		return { pad, boxH, boxW, cy, srcW, x0, xJoin, xM, xF, xA, xO };
	});

	const slotRows = $derived.by(() => {
		const rowH = (L.boxH - 2 * 3) / 3;
		return synth.patch.sampler.slots.map((s, i) => ({
			y: L.pad + i * (rowH + 3),
			h: rowH,
			filled: !!s.src && synth.slots[i].peaks.length > 0,
			level: s.level,
			peaks: synth.slots[i].peaks
		}));
	});
</script>

<div
	class="routing"
	class:off={!on}
	class:live
	bind:clientWidth={w}
	bind:clientHeight={h}
	aria-hidden="true"
>
	<svg width={w} height={h}>
		{#if id === 'wave'}
			<rect class="box" x={L.x0} y={L.pad} width={L.srcW} height={L.boxH} rx="4" />
			<path
				class="sig"
				d={wavePath(
					synth.patch.wave.wave,
					L.x0 + 10,
					L.pad + L.boxH * 0.2,
					L.srcW - 20,
					L.boxH * 0.6
				)}
			/>
			<text x={L.x0 + L.srcW / 2} y={h - 3}>
				OSC · {synth.patch.wave.wave.replace('sawtooth', 'saw').replace('triangle', 'tri')}
			</text>
			<line class="flow" x1={L.x0 + L.srcW} y1={L.cy} x2={L.xM} y2={L.cy} />

			<!-- Modulator + its envelope -->
			<rect
				class="box"
				class:bypass={!m.on}
				x={L.xM}
				y={L.pad}
				width={L.boxW}
				height={L.boxH}
				rx="4"
			/>
			<g class:dim={!m.on}>
				<path class="sig" d={wavePath(m.wave, L.xM + 10, L.pad + 5, L.boxW - 20, L.boxH * 0.4)} />
				<path
					class="envmini"
					d={envPath(m.env, L.xM + 8, L.pad + L.boxH * 0.6, L.boxW - 16, L.boxH * 0.32)}
				/>
			</g>
			<text x={L.xM + L.boxW / 2} y={h - 3}>{`${m.type} MOD${m.on ? '' : ' · off'}`}</text>
			<line class="flow" x1={L.xM + L.boxW} y1={L.cy} x2={L.xF} y2={L.cy} />
		{:else}
			{#each slotRows as r, i (i)}
				<rect
					class="box slot"
					class:empty={!r.filled}
					x={L.x0}
					y={r.y}
					width={L.srcW}
					height={r.h}
					rx="3"
				/>
				{#if r.filled}
					<path
						class="peaks"
						d={peaksPath(
							r.peaks.filter((_, j) => j % 2 === 0),
							L.x0 + 4,
							r.y + 2,
							L.srcW - 8,
							r.h - 4
						)}
					/>
				{:else}
					<text class="empty-label" x={L.x0 + L.srcW / 2} y={r.y + r.h / 2 + 3}>
						{i + 1} · empty
					</text>
				{/if}
				<path
					class="flow"
					class:dim={!r.filled}
					style:stroke-width={r.filled ? 1 + r.level * 1.5 : 1}
					d="M {L.x0 + L.srcW} {r.y + r.h / 2} C {L.xJoin - 10} {r.y + r.h / 2} {L.xJoin -
						20} {L.cy} {L.xJoin} {L.cy}"
				/>
			{/each}
			<circle class="join" cx={L.xJoin} cy={L.cy} r="5" />
			<text x={L.x0 + L.srcW / 2} y={h - 3}>3 SLOTS → MIX</text>
			<line class="flow" x1={L.xJoin + 5} y1={L.cy} x2={L.xF} y2={L.cy} />
		{/if}

		<!-- Filter + its envelope -->
		<rect
			class="box"
			class:bypass={!f.on}
			x={L.xF}
			y={L.pad}
			width={L.boxW}
			height={L.boxH}
			rx="4"
		/>
		<!-- Drawn faded while off: the settings are kept and can be changed, ready to switch on. -->
		<g class:dim={!f.on}>
			<path
				class="sig"
				d={filterPath(f.type, f.res, L.xF + 8, L.pad + 4, L.boxW - 16, L.boxH * 0.45)}
			/>
			<path
				class="envmini"
				d={envPath(f.env, L.xF + 8, L.pad + L.boxH * 0.6, L.boxW - 16, L.boxH * 0.32)}
			/>
		</g>
		<text x={L.xF + L.boxW / 2} y={h - 3}>
			{`FILTER ENV · ${f.type.replace('pass', '')}${f.on ? '' : ' · off'}`}
		</text>
		<line class="flow" x1={L.xF + L.boxW} y1={L.cy} x2={L.xA} y2={L.cy} />

		<!-- Amp envelope -->
		<rect class="box" x={L.xA} y={L.pad} width={L.boxW} height={L.boxH} rx="4" />
		<path class="sig" d={envPath(p.amp, L.xA + 8, L.pad + 6, L.boxW - 16, L.boxH - 12)} />
		<text x={L.xA + L.boxW / 2} y={h - 3}>AMP ENV</text>
		<line class="flow" x1={L.xA + L.boxW} y1={L.cy} x2={L.xO} y2={L.cy} />

		<!-- Out -->
		<path class="out" d="M {L.xO} {L.cy - 10} L {L.xO + 16} {L.cy} L {L.xO} {L.cy + 10} Z" />
		<text x={L.xO + 8} y={h - 3}>OUT</text>
	</svg>
</div>

<style>
	.routing {
		height: 5rem;
		background: var(--screen);
		border: var(--hair) solid var(--screen-edge);
		border-radius: 0.3em;
		overflow: hidden;
		box-shadow: inset 0 0 1.2em var(--screen-shadow);
	}
	.off {
		opacity: 0.45;
	}
	svg {
		display: block;
	}
	text {
		fill: var(--screen-text);
		font-size: 9px;
		letter-spacing: 0.08em;
		text-anchor: middle;
		text-transform: uppercase;
	}
	.box {
		fill: color-mix(in srgb, var(--glow) 6%, transparent);
		stroke: var(--screen-grid);
		stroke-width: 1;
	}
	.box.empty,
	.box.bypass {
		stroke-dasharray: 3 3;
	}
	.empty-label {
		font-size: 8px;
	}
	.sig,
	.envmini {
		fill: none;
		stroke: var(--glow);
		stroke-width: 1.6;
		stroke-linejoin: round;
		filter: drop-shadow(
			0 0 2px color-mix(in srgb, var(--glow) calc(var(--halo) * 100%), transparent)
		);
	}
	.envmini {
		stroke-width: 1.2;
		opacity: 0.8;
	}
	.peaks {
		fill: var(--glow);
		opacity: 0.75;
	}
	.dim {
		opacity: 0.3;
	}
	.flow {
		fill: none;
		stroke: var(--glow);
		stroke-width: 1.5;
		opacity: 0.55;
		stroke-dasharray: 4 4;
	}
	.flow.dim {
		opacity: 0.15;
	}
	.live .flow:not(.dim) {
		opacity: 1;
		animation: flow 0.5s linear infinite;
	}
	.live .box:not(.empty):not(.bypass) {
		stroke: var(--glow);
	}
	.join,
	.out {
		fill: var(--glow);
	}
	@keyframes flow {
		to {
			stroke-dashoffset: -8;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.live .flow:not(.dim) {
			animation: none;
		}
	}
</style>
