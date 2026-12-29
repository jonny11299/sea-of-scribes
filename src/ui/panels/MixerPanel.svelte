<script lang="ts">
	/** The mixer: level, pan, mute and solo of each instrument. Part of the song, not of an instrument's sound. */
	import { app, editor } from '../state.svelte';
	import { INSTRUMENT_COLORS, MIX_MAX_DB, MIX_MIN_DB } from '../../engine/model';
	import Knob from '../synth/Knob.svelte';

	const rows = $derived.by(() => {
		void app.rev;
		const ed = editor();
		return ed.score.tracks.map((t, i) => ({
			name: t.name,
			color: t.color ?? i % INSTRUMENT_COLORS,
			volume: t.volume ?? 0,
			pan: t.pan ?? 0,
			mute: !!t.mute,
			solo: !!t.solo,
			active: i === ed.part
		}));
	});

	// Level: 0 dB at three quarters, +6 dB at the top; below 0 the steps grow toward off, as on a mixer fader.
	const CURVE = 1.5;
	const level = {
		toPos: (db: number) =>
			db <= MIX_MIN_DB ? 0 : db <= 0 ? 0.75 * (1 - Math.pow(db / MIX_MIN_DB, 1 / CURVE)) : 0.75 + (0.25 * db) / MIX_MAX_DB,
		fromPos: (p: number) => {
			const db = p <= 0.75 ? MIX_MIN_DB * Math.pow(1 - p / 0.75, CURVE) : ((p - 0.75) / 0.25) * MIX_MAX_DB;
			return db <= MIX_MIN_DB + 0.05 ? MIX_MIN_DB : Math.round(db * 10) / 10;
		},
		format: (db: number) => (db <= MIX_MIN_DB ? '−∞' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`)
	};
	// The name works as on the instrument tabs: click to edit that instrument, click the current one's to rename it.
	let editing = $state<number | null>(null);
	let nameText = $state('');
	function choose(i: number) {
		if (rows[i].active) {
			editing = i;
			nameText = rows[i].name;
		} else editor().setPart(i);
	}
	function commitName() {
		if (editing === null) return;
		editor().renamePart(editing, nameText);
		editing = null;
	}
	const focus = (el: HTMLInputElement) => {
		el.focus();
		el.select();
	};

	const pan = {
		toPos: (v: number) => (v + 1) / 2,
		fromPos: (p: number) => Math.round((p * 2 - 1) * 100) / 100,
		format: (v: number) => (Math.abs(v) < 0.005 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}`)
	};
</script>

<section class="mixer" aria-label="Mixer">
	<h2 class="styled">Mixer</h2>
	{#each rows as r, i (i)}
		<div class="row" class:active={r.active} style:--glow="var(--inst-{r.color + 1})">
			{#if editing === i}
				<input
					class="name styled"
					aria-label="Instrument name"
					bind:value={nameText}
					use:focus
					onblur={commitName}
					onkeydown={(e) => {
						e.stopPropagation();
						if (e.key === 'Enter') commitName();
						else if (e.key === 'Escape') editing = null;
					}}
				/>
			{:else}
				<button class="name styled" title={r.active ? 'Rename' : `Edit ${r.name}`} onclick={() => choose(i)}>
					<span class="dot"></span>{r.name}
				</button>
			{/if}
			<div class="controls">
				<Knob size="s" label="Level" value={r.volume} {...level} reset={0} onchange={(volume) => editor().setMix(i, { volume })} />
				<Knob size="s" label="Pan" value={r.pan} {...pan} bipolar reset={0} onchange={(p) => editor().setMix(i, { pan: p })} />
				<div class="ms">
					<button aria-pressed={r.mute} title="Mute" onclick={() => editor().setMix(i, { mute: !r.mute })}>M</button>
					<button aria-pressed={r.solo} title="Solo: only soloed instruments play" onclick={() => editor().setMix(i, { solo: !r.solo })}>S</button>
				</div>
			</div>
		</div>
	{/each}
</section>

<style>
	.mixer {
		display: grid;
		gap: var(--space-2xs);
	}
	.row {
		display: grid;
		gap: var(--space-3xs);
		padding: var(--space-2xs);
		border: var(--hair) solid var(--border);
		border-left: var(--space-3xs) solid var(--glow);
		background: var(--bg);
	}
	.row.active {
		background: color-mix(in srgb, var(--glow) 10%, var(--bg));
	}
	.name {
		justify-self: start;
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		border: 0;
		padding: 0;
		background: transparent;
		font-size: calc(var(--step--1) * var(--font-scale));
	}
	.name:hover {
		background: transparent;
		color: var(--heading);
	}
	.row.active button.name {
		cursor: text;
	}
	input.name {
		width: 14ch;
		padding: var(--space-3xs);
		/* Edited in place: an outline in the instrument's colour, not a sunk field. */
		outline: var(--hair) solid var(--glow);
		box-shadow: none;
	}
	.dot {
		width: 0.7em;
		height: 0.7em;
		border-radius: 50%;
		background: var(--glow);
	}
	.controls {
		display: flex;
		align-items: center;
		justify-content: space-around;
		gap: var(--space-2xs);
	}
	.ms {
		display: flex;
		gap: var(--space-3xs);
	}
	.ms button {
		width: 2.2em;
		padding-inline: 0;
		border-width: var(--hair);
	}
	.ms button[aria-pressed='true'] {
		background: var(--glow);
		border-color: var(--glow);
		color: var(--bg);
	}
</style>
