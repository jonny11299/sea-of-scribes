<script lang="ts">
	import { app, editor } from './state.svelte';
	import { valueName } from '../engine/durations';
	import { fillReport } from '../engine/layout';
	import { pitchOf } from '../engine/fingering';
	import { spell, spellingToString } from '../engine/pitch';
	import * as actions from './actions';

	const info = $derived.by(() => {
		void app.rev;
		const ed = editor();
		const cur = ed.cursorEvent();
		const res = ed.resolved();
		const m = ed.cursor.measure;
		const key = res[m]?.key ?? 0;
		let what = 'end of measure';
		if (cur?.kind === 'rest') what = `${valueName(cur.dur)} rest`;
		if (cur?.kind === 'note')
			what = `${valueName(cur.dur)} ${cur.pitches.map((p) => `${spellingToString(spell(pitchOf(ed.tuning, p), key, p.spell))} (${p.str}/${p.fret})`).join(' ')}${cur.take ? ' · from take' : ''}`;
		// The last measure is still being written, so it isn't reported as unfilled; nor is an empty one (a
		// whole-measure rest: an instrument not playing there).
		const lay = ed.layout();
		const fills = fillReport(lay).filter(
			(f) => !(f.index === ed.track.measures.length - 1 && f.fill === 'underfull') && lay.measures[f.index].beats.length > 0
		);
		return {
			where: `m${m + 1}`,
			what,
			range: ed.hasRange() ? `${ed.selectedIds().length} selected` : '',
			entry: valueName(ed.entryDur),
			string: ed.string,
			fills: fills.length,
			message: ed.message,
			takes: ed.selectedTakes().length > 0
		};
	});
</script>

<footer class="status">
	<span>{info.where}</span>
	<span>{info.what}</span>
	{#if info.range}<span>{info.range}</span>{/if}
	<span class="mute">new: {info.entry}</span>
	{#if app.tab === 'tab'}<span class="mute">string {info.string}</span>{/if}
	{#if info.fills}<span class="bad" title="Measures that are under- or overfull">{info.fills} unfilled measure{info.fills > 1 ? 's' : ''}</span>{/if}
	{#if info.takes}<button onclick={actions.reRender}>Re-render take</button>{/if}
	<span class="msg" class:bad={!!info.message}>{info.message ?? app.status}</span>
	{#each app.warnings as w, i (i)}<span class="mute" title={w}>⚠ {w}</span>{/each}
</footer>

<style>
	.status {
		display: flex;
		gap: var(--space-s);
		align-items: center;
		padding: var(--space-3xs) var(--space-s-l);
		background: var(--surface);
		border-top: var(--line) solid var(--border);
		white-space: nowrap;
		overflow: hidden;
	}
	.msg {
		margin-left: auto;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	button {
		padding: 0 var(--space-2xs);
	}
</style>
