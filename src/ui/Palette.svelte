<script lang="ts">
	/** Editing toolbar for Notate and Tab: everything here also has a key, shown in each tooltip. */
	import { app, editor, saveSettings, ZOOMS, isMac } from './state.svelte';
	import { frac, type Fraction } from '../engine/fraction';
	import { baseValue, isDotted } from '../engine/durations';

	const mod = isMac ? '⌘' : 'Ctrl+';
	// Bravura (SMuFL) code points; the font ships with alphaTab. `mid` is the height of the glyph's middle above
	// its baseline, in em, measured from the font: Bravura draws stems up from the baseline, so without it the
	// stemmed notes sit high and their tops are cut off.
	const VALUES: { d: number; glyph: string; mid: number; name: string }[] = [
		{ d: 1, glyph: '\uE1D2', mid: 0, name: 'Whole' },
		{ d: 2, glyph: '\uE1D3', mid: 0.365, name: 'Half' },
		{ d: 4, glyph: '\uE1D5', mid: 0.367, name: 'Quarter' },
		{ d: 8, glyph: '\uE1D7', mid: 0.368, name: '8th' },
		{ d: 16, glyph: '\uE1D9', mid: 0.368, name: '16th' },
		{ d: 32, glyph: '\uE1DB', mid: 0.443, name: '32nd' }
	];
	const DOT = { glyph: '\uE1E7', mid: 0 };
	const REST = { glyph: '\uE4E5', mid: 0 };
	let mode = $state<'shapes' | 'pitches'>('pitches');

	const s = $derived.by(() => {
		void app.rev;
		const ed = editor();
		const sel = ed.selectedLeaves();
		const notes = sel.filter((e) => e.kind === 'note');
		const dur: Fraction = ed.cursorEvent()?.dur ?? ed.entryDur;
		return {
			base: baseValue(dur).d,
			dotted: isDotted(dur),
			any: sel.length > 0,
			note: notes.length > 0,
			rest: sel.length > 0 && !notes.length,
			tie: notes.length > 0 && notes.every((n) => n.tie),
			accent: notes.length > 0 && notes.every((n) => n.accent),
			range: sel.length > 1,
			undo: ed.canUndo(),
			redo: ed.canRedo()
		};
	});

	function zoom(dir: 1 | -1) {
		const i = ZOOMS.indexOf(app.settings.zoom);
		app.settings.zoom = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 2 : i) + dir))];
		saveSettings();
	}
	const ed = () => editor();
	/** Keeps keyboard focus on the score when a toolbar button is clicked. */
	const keepFocus = (e: MouseEvent) => {
		if ((e.target as HTMLElement).closest('button')) e.preventDefault();
	};
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="palette" role="toolbar" aria-label="Editing" tabindex="-1" onmousedown={keepFocus}>
	<div class="group">
		{#each VALUES as v (v.d)}
			<button
				class="glyph"
				class:on={s.base === v.d}
				aria-label="{v.name} note"
				title="{v.name} (Shift+←/→ steps through values)"
				onclick={() => ed().setValue(frac(1, v.d))}
			>
				<span style:--mid="{v.mid}em">{v.glyph}</span>
			</button>
		{/each}
		<button
			class="glyph"
			class:on={s.dotted}
			aria-label="Dotted"
			title="Dotted (.)"
			onclick={() => ed().toggleDot()}
		>
			<span style:--mid="{DOT.mid}em">{DOT.glyph}</span>
		</button>
	</div>
	<div class="group">
		<button
			class="glyph"
			class:on={s.rest}
			disabled={!s.any}
			aria-label="Rest"
			title={s.rest ? 'Turn back into a note (N)' : 'Turn into a rest (R)'}
			onclick={() => (s.rest ? ed().toNote(app.tab === 'tab' ? 'tab' : 'notate') : ed().toRest())}
		>
			<span style:--mid="{REST.mid}em">{REST.glyph}</span>
		</button>
		<button
			class:on={s.tie}
			disabled={!s.note}
			title="Tie to the next note (L)"
			onclick={() => ed().toggleTie()}
		>
			Tie
		</button>
		<button
			class:on={s.accent}
			disabled={!s.note}
			title="Accent (V)"
			onclick={() => ed().toggleAccent()}
		>
			Accent
		</button>
		<button
			disabled={!s.note}
			title="Hammer-on or pull-off from the note before (H)"
			onclick={() => ed().join('legato')}
		>
			H/P
		</button>
		<button
			disabled={!s.note}
			title="Slide from the note before (S)"
			onclick={() => ed().join('slide')}
		>
			Slide
		</button>
		<button
			disabled={!s.any}
			title="Tuplet (select notes, then type a number)"
			onclick={() => (app.box = { kind: 'tuplet', initial: '' })}
		>
			Tuplet
		</button>
	</div>
	<div class="group">
		<button title="Key signature ({mod}K)" onclick={() => (app.box = { kind: 'key', initial: '' })}>
			Key
		</button>
		<button title="Add a measure after this one ({mod}B)" onclick={() => ed().insertMeasure()}>
			+ Measure
		</button>
		<button
			title="Delete the selected measures ({mod}Backspace)"
			onclick={() => ed().deleteMeasures()}
		>
			− Measure
		</button>
	</div>
	<div
		class="group"
		title="Transposes the selected range, or the whole score when one note or none is selected"
	>
		<span class="mute">Transpose {s.range ? 'selection' : 'all'}</span>
		<button aria-label="Transpose down a half step" onclick={() => ed().transpose(-1, mode)}>
			−
		</button>
		<button aria-label="Transpose up a half step" onclick={() => ed().transpose(1, mode)}>+</button>
		<select bind:value={mode} aria-label="Transpose mode" onchange={(e) => e.currentTarget.blur()}>
			<option value="pitches">re-finger</option>
			<option value="shapes">keep shapes</option>
		</select>
	</div>
	<div class="group end">
		<button disabled={!s.undo} title="Undo ({mod}Z)" onclick={() => ed().undo()}>Undo</button>
		<button
			disabled={!s.redo}
			title="Redo ({isMac ? '⇧⌘' : 'Ctrl+Shift+'}Z)"
			onclick={() => ed().redo()}
		>
			Redo
		</button>
		<button aria-label="Zoom out" onclick={() => zoom(-1)}>−</button>
		<span class="mute zoom">{Math.round(app.settings.zoom * 100)}%</span>
		<button aria-label="Zoom in" onclick={() => zoom(1)}>+</button>
		<button title="List of controls (F1)" onclick={() => (app.help = true)}>Keys</button>
	</div>
</div>

<style>
	.palette {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3xs) var(--space-2xs-xs);
		/* 2px more on top, clear of the top bar's rule. */
		padding: calc(var(--space-3xs) + 2px) var(--space-s-l) var(--space-3xs);
		background: var(--surface);
		border-bottom: var(--hair) solid var(--orn-line);
	}
	.group {
		display: flex;
		align-items: center;
		gap: var(--space-3xs);
	}
	/* A lozenge between groups instead of boxes (design/VISUAL.md §0). */
	.group + .group::before {
		content: '';
		width: 8px;
		height: 22px;
		margin-inline: 0.35em 0.15em;
		background: var(--orn);
		opacity: 0.8;
		mask: url('../assets/art/lozenge.svg') center / contain no-repeat;
	}
	.end {
		margin-left: auto;
	}
	button,
	select {
		border: var(--hair) solid var(--orn-line);
		border-radius: 4px;
		min-height: 2.2em;
		white-space: nowrap;
		padding-inline: 0.5em;
	}
	/* The chosen length, dot and so on: filled, with a thin inner frame. */
	button.on {
		border-color: var(--primary);
		box-shadow: inset 0 0 0 2px var(--surface);
	}
	.glyph {
		font-family: 'Bravura Toolbar';
		font-size: calc(var(--step-0) * var(--font-scale));
		line-height: 1;
		width: 1.6em;
		min-height: 0;
		height: calc(var(--step--2) * var(--font-scale) * 2.2);
		padding: 0;
		overflow: hidden;
		display: grid;
		place-items: center;
	}
	/* Bravura's line box is tall and its baseline sits in the middle of it, so with line-height 1 the baseline
	   lands on the button's centre; shifting down by the glyph's middle puts the glyph itself there. */
	.glyph span {
		display: block;
		line-height: 1;
		transform: translateY(var(--mid));
	}
	.zoom {
		min-width: 4ch;
		text-align: center;
	}
</style>
