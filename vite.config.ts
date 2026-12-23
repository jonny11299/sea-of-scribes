import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { alphaTab } from '@coderline/alphatab-vite';

export default defineConfig({
	// Relative asset paths so the built app loads from file:// inside Electron.
	base: './',
	plugins: [
		svelte({
			compilerOptions: { runes: true }
		}),
		alphaTab()
	],
	server: { port: 5287, strictPort: true },
	build: { outDir: 'dist', target: 'chrome130' },
	test: {
		include: ['test/**/*.test.ts'],
		environment: 'node'
	}
} as any);
