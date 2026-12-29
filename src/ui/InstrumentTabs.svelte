<script lang="ts">
	/**
	 * The song's instruments (parts), one tab each: click one to edit it (its notes in Notate and Tab, its sound
	 * on the Synth Engine page). Click the current one's name to rename it; the swatch picks its colour, which
	 * colours the Synth Engine while it is current, its staff's bar in the score, and its mixer strip.
	 */
	import { app, editor, say, isMac } from './state.svelte';
	import { INSTRUMENT_COLORS, MAX_PARTS } from '../engine/model';

	const parts = $derived.by(() => {
		void app.rev;
		const ed = editor();
		return ed.score.tracks.map((t, i) => ({ name: t.name, color: t.color ?? i % INSTRUMENT_COLORS, active: i === ed.part }));
	});

	let editing = $state<number | null>(null);
	let nameText = $state('');
	let picking = $state<number | null>(null);

	function choose(i: number) {
		picking = null;
		if (parts[i].active) {
			editing = i;
			nameText = parts[i].name;
		} else editor().setPart(i);
	}

	function commitName() {
		if (editing === null) return;
		editor().renamePart(editing, nameText);
		editing = null;
	}

	function add() {
		const used = new Set(parts.map((p) => p.color));
		const free = Array.from({ length: INSTRUMENT_COLORS }, (_, c) => c).find((c) => !used.has(c));
		editor().addPart(free ?? parts.length % INSTRUMENT_COLORS);
	}

	function remove(i: number) {
		const name = parts[i].name;
		if (editor().removePart(i)) say(`Removed ${name}. ${isMac ? '⌘' : 'Ctrl+'}Z brings it back.`);
	}

	const focus = (el: HTMLInputElement) => {
		el.focus();
		el.select();
	};
</script>

<svelte:window
	onmousedown={(e) => {
		if (picking !== null && !(e.target as HTMLElement).closest('.inst.picking')) picking = null;
	}}
/>

<div class="instruments" role="tablist" aria-label="Instruments">
	{#each parts as p, i (i)}
		<div class="inst" class:active={p.active} class:picking={picking === i} style:--inst="var(--inst-{p.color + 1})">
			{#if editing === i}
				<input
					class="styled"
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
				<button
					class="name styled"
					role="tab"
					aria-selected={p.active}
					title={p.active ? 'Rename' : `Edit ${p.name}`}
					onclick={() => choose(i)}
				>
					{p.name}
				</button>
			{/if}
			<button class="swatch" aria-label="Colour of {p.name}" title="Colour" onclick={() => (picking = picking === i ? null : i)}></button>
			{#if p.active && parts.length > 1}
				<button class="remove" aria-label="Remove {p.name}" title="Remove this instrument and its notes" onclick={() => remove(i)}>×</button>
			{/if}
			{#if picking === i}
				<div class="colors" role="listbox" aria-label="Colours">
					{#each Array.from({ length: INSTRUMENT_COLORS }, (_, c) => c) as c (c)}
						<button
							class="color"
							class:on={c === p.color}
							role="option"
							aria-selected={c === p.color}
							aria-label="Colour {c + 1}"
							style:background="var(--inst-{c + 1})"
							onclick={() => {
								editor().setPartColor(i, c);
								picking = null;
							}}
						></button>
					{/each}
				</div>
			{/if}
		</div>
	{/each}
	<button
		class="add"
		disabled={parts.length >= MAX_PARTS}
		title={parts.length >= MAX_PARTS ? `Up to ${MAX_PARTS} instruments` : 'Add an instrument'}
		onclick={add}>+ Instrument</button
	>
</div>

<style>
	.instruments {
		display: flex;
		flex-wrap: wrap;
		align-items: stretch;
		gap: var(--space-3xs);
	}
	/* Bookmark ribbons with a notched tail (design/VISUAL.md §0). The colour picker hangs outside the ribbon, so the
	   notch is drawn by a pseudo-element, not by clipping the tab. */
	.inst {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
		padding: 0 var(--space-3xs) 0.45em 0;
		border: var(--hair) solid var(--orn-line);
		border-bottom: 0;
		background: var(--sheet);
	}
	.inst::after {
		content: '';
		position: absolute;
		left: -1px;
		right: -1px;
		bottom: 0;
		height: 0.45em;
		/* Whatever the tabs sit on: the bar in Notate (App.svelte sets it), the page on the Synth Engine. */
		background: var(--ribbon-under, var(--bg));
		clip-path: polygon(0 100%, 50% 0, 100% 100%);
		pointer-events: none;
	}
	.inst.active {
		border-color: var(--orn);
		background: color-mix(in srgb, var(--inst) 16%, var(--sheet));
	}
	.name,
	input {
		font-size: calc(var(--step--1) * var(--font-scale));
		border: 0;
		background: transparent;
		padding: var(--space-3xs) var(--space-2xs);
	}
	.name:hover {
		background: transparent;
		color: var(--heading);
	}
	.inst.active .name {
		cursor: text;
	}
	input {
		width: 12ch;
		/* Edited in place: an outline in the instrument's colour, not a sunk field. */
		outline: var(--hair) solid var(--inst);
		box-shadow: none;
	}
	/* The instrument's colour as an ivy leaf. The mask would hide a focus ring, so the ribbon shows it instead. */
	.swatch {
		width: 1.1em;
		height: 1.1em;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: var(--inst);
		mask: url('../assets/art/ivy.svg') center / contain no-repeat;
	}
	.swatch:hover {
		background: color-mix(in srgb, var(--inst) 75%, var(--text));
	}
	.inst:has(.swatch:focus-visible) {
		outline: var(--hair) solid var(--text);
	}
	.remove {
		border: 0;
		background: transparent;
		padding: 0 var(--space-3xs);
		color: var(--text-mute);
	}
	.add {
		border-style: dashed;
		border-width: var(--hair);
	}
	.colors {
		position: absolute;
		top: calc(100% + var(--space-3xs));
		left: 0;
		z-index: 20;
		display: grid;
		grid-template-columns: repeat(8, 1.6em);
		gap: var(--space-3xs);
		padding: var(--space-2xs);
		background: var(--surface);
		border: var(--hair) solid var(--border);
	}
	.color {
		width: 1.6em;
		height: 1.6em;
		padding: 0;
		border: var(--hair) solid transparent;
	}
	.color.on {
		outline: var(--line) solid var(--text);
	}
	.color:hover {
		border-color: var(--text);
	}
</style>
