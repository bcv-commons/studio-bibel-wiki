import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { importTexts } from './scripts/import-texts.mjs';

export default defineConfig({
	plugins: [
		// texts entered by hand (import/, git-ignored), for the local dev server only
		importTexts(),
		sveltekit({
			compilerOptions: {
				// runes mode for the project, not for libraries
				runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
			},
			// Everything runs in the browser (the texts, alignments and plans are fetched just in
			// time), so the site is static: one page, no server functions.
			adapter: adapter(),
			// A tab left open keeps the code it was loaded with. SvelteKit asks /_app/version.json whether
			// a newer deploy is out when the tab comes back into view, and every 15 minutes; the page then
			// offers a reload (updated.current), so nobody has to clear a cache by hand.
			version: { pollInterval: 15 * 60 * 1000 }
		})
	]
});
