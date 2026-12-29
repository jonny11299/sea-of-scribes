<script lang="ts">
	/**
	 * An ADSR envelope: a drawing with draggable points, A/D/S/R knobs, a link button, and a moving dot per
	 * sounding note. Attack, decay and release each get a segment as wide as their knob is turned, so dragging a
	 * point and turning its knob feel the same.
	 */
	import Knob from './Knob.svelte';
	import {
		knobToTime,
		timeToKnob,
		formatTime,
		formatPercent,
		envHeldLevel,
		envReleaseLevel,
		ENV_CURVE,
		DEFAULT_RELEASE,
		type Env,
		type EnvKind,
		type SynthId
	} from '../../audio/patch';
	import { engine } from './synth.svelte';
	import { app } from '../state.svelte';

	let {
		env,
		synth: synthId,
		kind,
		linked = false,
		dim = false,
		onedit,
		onlink
	}: {
		env: Env;
		synth: SynthId;
		kind: EnvKind | 'mod';
		linked?: boolean;
		/** Drawn faded (its filter or modulator is off) but still editable. */
		dim?: boolean;
		onedit: (change: Partial<Env>) => void;
		/** Left out for an envelope with nothing to link to: no link button. */
		onlink?: () => void;
	} = $props();

	let w = $state(300);
	let h = $state(110);
	const PAD = 8;
	const TOP = 10;
	const BOTTOM = 8;

	const g = $derived.by(() => {
		const u = Math.max(40, w - 2 * PAD);
		const seg = u * 0.29;
		const plateau = u * 0.13;
		const xA = PAD + timeToKnob(env.a) * seg;
		const xD = xA + timeToKnob(env.d) * seg;
		const xS = xD + plateau;
		const xR = xS + timeToKnob(env.r) * seg;
		return { seg, xA, xD, xS, xR };
	});
	const y = (level: number) => TOP + (1 - level) * (h - TOP - BOTTOM);

	const curve = $derived.by(() => {
		const { xA, xD, xS, xR } = g;
		const pts: string[] = [`M ${PAD} ${y(0)}`, `L ${xA} ${y(1)}`];
		const N = 32;
		for (let i = 1; i <= N; i++) {
			const f = i / N;
			pts.push(`L ${xA + f * (xD - xA)} ${y(env.s + (1 - env.s) * Math.exp(-ENV_CURVE * f))}`);
		}
		pts.push(`L ${xS} ${y(env.s)}`);
		for (let i = 1; i <= N; i++) {
			const f = i / N;
			pts.push(`L ${xS + f * (xR - xS)} ${y(env.s * Math.exp(-ENV_CURVE * f))}`);
		}
		return pts.join(' ');
	});
	const fill = $derived(`${curve} L ${g.xR} ${y(0)} Z`);

	// ---- dragging the points ----
	let dragging = $state<'a' | 'd' | 'r' | null>(null);
	let svg: SVGSVGElement;

	function local(e: PointerEvent) {
		const r = svg.getBoundingClientRect();
		return { x: e.clientX - r.left, y: e.clientY - r.top };
	}
	function down(e: PointerEvent) {
		if (e.button !== 0) return;
		const p = local(e);
		const handles = [
			{ id: 'a' as const, x: g.xA, y: y(1) },
			{ id: 'd' as const, x: g.xD, y: y(env.s) },
			{ id: 'r' as const, x: g.xR, y: y(0) }
		];
		let best: (typeof handles)[0] | null = null;
		let bestD = 18;
		for (const hd of handles) {
			const d = Math.hypot(hd.x - p.x, hd.y - p.y);
			if (d < bestD) {
				best = hd;
				bestD = d;
			}
		}
		if (!best) return;
		dragging = best.id;
		svg.setPointerCapture(e.pointerId);
		e.preventDefault();
	}
	function move(e: PointerEvent) {
		if (!dragging) return;
		const p = local(e);
		const pos = (from: number) => Math.min(1, Math.max(0, (p.x - from) / g.seg));
		if (dragging === 'a') onedit({ a: round(knobToTime(pos(PAD))) });
		else if (dragging === 'd') {
			const s = Math.min(1, Math.max(0, 1 - (p.y - TOP) / (h - TOP - BOTTOM)));
			onedit({ d: round(knobToTime(pos(g.xA))), s: Math.round(s * 100) / 100 });
		} else onedit({ r: round(knobToTime(pos(g.xS))) });
	}
	function up() {
		dragging = null;
	}
	function round(ms: number) {
		return ms < 10 ? Math.round(ms * 10) / 10 : Math.round(ms);
	}

	// ---- live dots ----
	let dots = $state<{ x: number; y: number }[]>([]);
	// Only runs while Animations is on, and only changes state from inside the frame.
	$effect(() => {
		if (!app.settings.animations) return;
		let raf = 0;
		const frame = () => {
			raf = requestAnimationFrame(frame);
			const now = engine.now();
			const views = engine.views().filter((v) => v.synth === synthId);
			if (!views.length) {
				if (dots.length) dots = [];
				return;
			}
			const out: { x: number; y: number }[] = [];
			for (const v of views) {
				const e = v[kind];
				if (!e) continue;
				const { xA, xD, xS, xR } = g;
				const held = (Math.min(now, v.release ?? now) - v.start) * 1000;
				if (held < 0) continue;
				if (v.release === null || now < v.release) {
					let x: number;
					if (held < e.a) x = PAD + (held / Math.max(e.a, 0.001)) * (xA - PAD);
					else if (held < e.a + e.d) x = xA + ((held - e.a) / e.d) * (xD - xA);
					else x = xD + Math.min(1, (held - e.a - e.d) / 1000) * (xS - xD);
					out.push({ x, y: y(envHeldLevel(e, held)) });
				} else {
					const t = (now - v.release) * 1000;
					if (t > e.r) continue;
					const from = envHeldLevel(e, held);
					out.push({
						x: xS + (t / Math.max(e.r, 0.001)) * (xR - xS),
						y: y(envReleaseLevel(e, from, t))
					});
				}
			}
			dots = out;
		};
		raf = requestAnimationFrame(frame);
		return () => {
			cancelAnimationFrame(raf);
			dots = [];
		};
	});

	const TITLES = { amp: 'Amp envelope', filter: 'Filter envelope', mod: 'Mod envelope' };
	const title = $derived(TITLES[kind]);
	const linkWord = $derived(kind === 'amp' ? 'amp' : 'filter');
	const timeKnob = {
		toPos: timeToKnob,
		fromPos: (p: number) => round(knobToTime(p)),
		format: formatTime
	};
</script>

<div class="env" class:dim>
	<div class="head">
		<span class="title">{title}</span>
		{#if onlink}
			<button
				class="link"
				class:on={linked}
				onclick={onlink}
				title={linked
					? `Linked: edits here also change the other synth's ${linkWord} envelope`
					: `Link: the other synth's ${linkWord} envelope snaps to this one`}
			>
				<svg viewBox="0 0 16 10" aria-hidden="true">
					<path
						d={linked
							? 'M5 2 H3 a3 3 0 0 0 0 6 H5 M11 2 h2 a3 3 0 0 1 0 6 h-2 M5 5 h6'
							: 'M5 2 H3 a3 3 0 0 0 0 6 H5 M11 2 h2 a3 3 0 0 1 0 6 h-2'}
					/>
				</svg>
				{linked ? `Unlink ${linkWord}` : `Link ${linkWord}`}
			</button>
		{/if}
	</div>
	<div class="screen" bind:clientWidth={w} bind:clientHeight={h}>
		<svg
			bind:this={svg}
			width={w}
			height={h}
			onpointerdown={down}
			onpointermove={move}
			onpointerup={up}
			onpointercancel={up}
			class:grab={!!dragging}
			role="img"
			aria-label="{title}: attack {formatTime(env.a)}, decay {formatTime(
				env.d
			)}, sustain {formatPercent(env.s)}, release {formatTime(env.r)}"
		>
			<defs>
				<linearGradient id="fill-{synthId}-{kind}" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stop-color="var(--glow)" stop-opacity="0.45" />
					<stop offset="1" stop-color="var(--glow)" stop-opacity="0.03" />
				</linearGradient>
			</defs>
			{#each [0.25, 0.5, 0.75] as f (f)}
				<line class="grid" x1="0" x2={w} y1={y(f)} y2={y(f)} />
			{/each}
			{#each [g.xA, g.xD, g.xS] as x, i (i)}
				<line class="grid" x1={x} x2={x} y1="0" y2={h} />
			{/each}
			<path class="fill" d={fill} fill="url(#fill-{synthId}-{kind})" />
			<path class="curve" d={curve} />
			<circle class="handle" class:active={dragging === 'a'} cx={g.xA} cy={y(1)} r="4.5" />
			<circle class="handle" class:active={dragging === 'd'} cx={g.xD} cy={y(env.s)} r="4.5" />
			<circle class="handle" class:active={dragging === 'r'} cx={g.xR} cy={y(0)} r="4.5" />
			{#each dots as d, i (i)}
				<line class="playline" x1={d.x} x2={d.x} y1={d.y} y2={h} />
				<circle class="dot" cx={d.x} cy={d.y} r="3.5" />
			{/each}
		</svg>
	</div>
	<div class="knobs">
		<Knob
			size="s"
			label="Attack"
			value={env.a}
			{...timeKnob}
			reset={5}
			onchange={(v) => onedit({ a: v })}
		/>
		<Knob
			size="s"
			label="Decay"
			value={env.d}
			{...timeKnob}
			reset={300}
			onchange={(v) => onedit({ d: v })}
		/>
		<Knob
			size="s"
			label="Sustain"
			value={env.s}
			format={(v) => formatPercent(v)}
			fromPos={(p) => Math.round(p * 100) / 100}
			reset={0.8}
			onchange={(v) => onedit({ s: v })}
		/>
		<Knob
			size="s"
			label="Release"
			value={env.r}
			{...timeKnob}
			reset={DEFAULT_RELEASE}
			onchange={(v) => onedit({ r: v })}
		/>
	</div>
</div>

<style>
	.env {
		display: grid;
		gap: var(--space-3xs);
		min-width: 0;
	}
	.dim .screen {
		opacity: 0.45;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2xs);
	}
	.title {
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--text-mute);
	}
	.link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-3xs);
		padding: 0 var(--space-3xs);
		border-width: var(--hair);
		font-size: 0.9em;
	}
	.link svg {
		width: 1.3em;
		height: 0.9em;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
	}
	.link.on {
		background: transparent;
		color: var(--glow);
		border-color: var(--glow);
	}
	.screen {
		height: 7.5em;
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
	svg.grab {
		cursor: grabbing;
	}
	.grid {
		stroke: var(--screen-grid);
		stroke-width: 1;
	}
	.curve {
		fill: none;
		stroke: var(--glow);
		stroke-width: 2;
		stroke-linejoin: round;
		filter: drop-shadow(
			0 0 3px color-mix(in srgb, var(--glow) calc(var(--halo) * 100%), transparent)
		);
	}
	.handle {
		fill: var(--screen);
		stroke: var(--glow);
		stroke-width: 2;
		cursor: grab;
	}
	.handle.active,
	.handle:hover {
		fill: var(--glow);
	}
	.dot {
		fill: var(--dot);
		filter: drop-shadow(
				0 0 4px color-mix(in srgb, var(--glow) calc(var(--halo) * 100%), transparent)
			)
			drop-shadow(0 0 2px color-mix(in srgb, var(--dot) calc(var(--halo) * 100%), transparent));
	}
	.playline {
		stroke: var(--glow);
		stroke-opacity: 0.35;
		stroke-width: 1;
	}
	.knobs {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3xs);
	}
</style>
