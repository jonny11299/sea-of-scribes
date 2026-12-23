<script lang="ts">
	/** One effect in the stack: a coloured header with its power button, and its controls. Grey while off. */
	import type { Snippet } from 'svelte';

	let {
		title,
		color,
		on,
		light = false,
		ontoggle,
		children
	}: {
		title: string;
		/** A CSS variable name from global.css. */
		color: string;
		on: boolean;
		/** Uses the EQ's own screen colours (pale in light themes). */
		light?: boolean;
		ontoggle: () => void;
		children: Snippet;
	} = $props();
</script>

<section
	class="fx"
	class:off={!on}
	class:light
	style:--glow={on ? `var(${color})` : 'var(--fx-off)'}
	aria-label={title}
>
	<header>
		<button
			class="power"
			aria-pressed={on}
			aria-label="{title} on"
			title={on ? `Turn the ${title} off` : `Turn the ${title} on`}
			onclick={ontoggle}
		>
			⏻
		</button>
		<h3>{title}</h3>
	</header>
	<div class="controls" title={on ? '' : `${title} off: set it up here, then switch it on`}>
		{@render children()}
	</div>
</section>

<style>
	.fx {
		/* Worked out here again, so they follow this effect's colour rather than the page's. */
		--screen-grid: color-mix(in srgb, var(--glow) 22%, transparent);
		display: grid;
		grid-template-columns: 9em minmax(0, 1fr);
		border: var(--hair) solid var(--glow);
		border-radius: 0.4em;
		overflow: hidden;
		transition: border-color 0.15s;
	}
	.light {
		--screen: var(--fx-eq-screen);
		--screen-edge: var(--fx-eq-screen-edge);
		--screen-text: var(--fx-eq-screen-text);
		--screen-shadow: var(--fx-eq-screen-shadow);
	}
	header {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-2xs);
		padding: var(--space-xs) var(--space-3xs);
		background: color-mix(in srgb, var(--glow) 16%, var(--surface));
		border-left: var(--space-3xs) solid var(--glow);
		transition: background 0.15s;
	}
	h3 {
		color: var(--text);
	}
	.power {
		width: 2.2em;
		height: 2.2em;
		padding: 0;
		border-radius: 50%;
		border: var(--hair) solid var(--glow);
	}
	.power[aria-pressed='true'] {
		background: var(--glow);
		border-color: var(--glow);
		color: var(--bg);
		box-shadow: 0 0 0.6em var(--glow);
	}
	.controls {
		padding: var(--space-xs);
		min-width: 0;
		transition: opacity 0.15s;
	}
	.off .controls {
		opacity: 0.6;
	}
	.off .controls:hover,
	.off .controls:focus-within {
		opacity: 0.85;
	}
	@media (max-width: 50em) {
		.fx {
			grid-template-columns: minmax(0, 1fr);
		}
		header {
			flex-direction: row;
			justify-content: flex-start;
			padding: var(--space-3xs) var(--space-xs);
		}
	}
</style>
