<script lang="ts">
	import { GLOSSARY } from './glossary';
</script>

<div class="glossary">
	{#each GLOSSARY as s (s.title)}
		<section>
			<h3 class="styled">{s.title}</h3>
			{#if s.intro}<p class="mute">{s.intro}</p>{/if}
			<dl>
				{#each s.rows as r (r.keys)}
					<div class="row">
						<dt><kbd>{r.keys}</kbd></dt>
						<dd>
							{r.does}
							{#if r.tab}<span class="tab"><em>Tab:</em> {r.tab}</span>{/if}
						</dd>
					</div>
				{/each}
			</dl>
		</section>
	{/each}
</div>

<style>
	.glossary {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 30em), 1fr));
		gap: var(--space-m) var(--space-l);
		align-items: start;
	}
	section {
		display: grid;
		gap: var(--space-3xs);
	}
	h3 {
		margin: 0;
		color: var(--heading);
	}
	p {
		margin: 0;
	}
	dl {
		display: grid;
		grid-template-columns: minmax(7em, 12em) 1fr;
		margin: 0;
		border-top: var(--hair) solid color-mix(in srgb, var(--border) 45%, transparent);
	}
	/* One band per term: a divider under each, and every other one a shade off the page. */
	.row {
		display: grid;
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		gap: var(--space-xs);
		padding: var(--space-3xs) var(--space-2xs);
		border-bottom: var(--hair) solid color-mix(in srgb, var(--border) 45%, transparent);
	}
	.row:nth-child(even) {
		background: color-mix(in srgb, var(--text) 5%, transparent);
	}
	dt {
		line-height: 1.7;
	}
	dd {
		margin: 0;
	}
	kbd {
		display: inline-block;
		line-height: 1.4;
		font-family: var(--font-mono, monospace);
		padding: 0 var(--space-3xs);
		border: var(--hair) solid var(--border);
		border-radius: 3px;
	}
	.tab {
		display: block;
		color: var(--text-mute);
	}
</style>
