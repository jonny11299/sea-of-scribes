<script lang="ts">
	import { onMount } from 'svelte';
	import { app, editor } from './state.svelte';
	import { parseMeterEntry, groupingToString, timeToString } from '../engine/meter';
	import { parseTupletEntry } from '../engine/tuplets';
	import { parseKey, keyName, keyToString } from '../engine/pitch';

	let text = $state(app.box?.initial ?? '');
	let input: HTMLInputElement;
	let error = $state('');

	const kind = app.box!.kind;
	const r = (() => {
		const ed = editor();
		const [m] = ed.selectedMeasures();
		return ed.resolved()[Math.min(m, ed.track.measures.length - 1)];
	})();

	const title = { meter: 'Meter and grouping', tuplet: 'Tuplet', key: 'Key signature', bpm: 'Tempo' }[kind];
	const hint = {
		meter: `Now ${groupingToString(r.group)}/${r.time.den}.\nType 23/16, 8+7+8/16 or 8+7+8.\nEnter: selected measures.\nShift+Enter: until the next meter change, or end of song.`,
		tuplet: 'N or N:M, e.g. 3, 5, 7:8.\nEnter: the selection.',
		key: `Now ${keyToString(r.key)} (${keyName(r.key)}).\nType 2#, 3b, 0 or a major key like Bb.\nEnter: from the selected measure until the next key change.`,
		bpm: 'Enter: from the selected measure until the next tempo change.'
	}[kind];
	const placeholder = { meter: `${timeToString(r.time)}`, tuplet: '3', key: keyToString(r.key), bpm: String(r.bpm) }[kind];

	// Once on open; as an effect it would jump the caret to the end on every keystroke.
	onMount(() => {
		input.focus();
		input.setSelectionRange(text.length, text.length);
	});

	function validate(v: string): string {
		if (!v.trim()) return '';
		try {
			if (kind === 'meter') {
				const e = parseMeterEntry(v);
				if (e.kind === 'group') {
					const s = e.group.reduce((a, b) => a + b, 0);
					if (s !== r.time.num) return `The groups add up to ${s}, but the meter has ${r.time.num}`;
				}
			} else if (kind === 'tuplet') parseTupletEntry(v);
			else if (kind === 'key') parseKey(v);
			return '';
		} catch (e) {
			return (e as Error).message;
		}
	}

	$effect(() => {
		error = validate(text);
	});

	function close() {
		app.box = null;
	}

	function apply(shift: boolean) {
		const v = text.trim() || placeholder;
		const err = validate(v);
		if (err) {
			error = err;
			return;
		}
		const ed = editor();
		let ok = true;
		if (kind === 'meter') ok = ed.meter(v, shift);
		else if (kind === 'tuplet') ok = ed.tuplet(v);
		else if (kind === 'key') ok = ed.key(v);
		else ok = ed.tempo(Number(v));
		if (ok) close();
		else error = ed.message ?? 'Could not apply';
	}

	function onKey(e: KeyboardEvent) {
		if (e.key === 'Enter') {
			e.preventDefault();
			apply(e.shiftKey);
		} else if (e.key === 'Escape') {
			e.preventDefault();
			close();
		}
		e.stopPropagation();
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onclick={close}>
	<div class="box scroll-paper" role="dialog" tabindex="-1" aria-label={title} onclick={(e) => e.stopPropagation()}>
		<h3>{title}</h3>
		<input bind:this={input} bind:value={text} {placeholder} onkeydown={onKey} class:invalid={!!error} spellcheck="false" />
		<p class="mute hint">{hint}</p>
		{#if error}<p class="bad">{error}</p>{/if}
		<div class="buttons">
			<button onclick={close}>Cancel</button>
			{#if kind === 'meter'}
				<button class="on" title="Selected measures (Enter)" onclick={() => apply(false)}>Apply here</button>
				<button title="Until the next meter change, or end of song (Shift+Enter)" onclick={() => apply(true)}>Apply onwards</button>
			{:else}
				<button class="on" onclick={() => apply(false)}>Apply</button>
			{/if}
		</div>
	</div>
</div>

<style>
	.scrim {
		position: fixed;
		inset: 0;
		background: color-mix(in srgb, var(--bg) 50%, transparent);
		display: grid;
		place-items: start center;
		padding-top: var(--space-3xl);
		z-index: 10;
	}
	.box {
		padding: var(--space-s) var(--space-m);
		display: grid;
		gap: var(--space-2xs);
		width: min(90vw, 32em);
	}
	input {
		font-size: calc(var(--step-1) * var(--font-scale));
	}
	input.invalid {
		border-color: var(--bad);
	}
	p {
		margin: 0;
	}
	/* Hints put one idea per line. */
	.hint {
		white-space: pre-line;
	}
	.buttons {
		display: flex;
		gap: var(--space-2xs);
		justify-content: flex-end;
	}
</style>
