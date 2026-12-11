<script>
	// A button that copies text to the clipboard, and says so. label: its text ("Copy Style"); primary: the
	// filled look, for the action bar's main button.
	let { text, label = 'Copy', primary = false } = $props();
	let done = $state(false);
	$effect(() => {
		text; // other text (another part): not copied yet
		done = false;
	});

	async function copy() {
		await navigator.clipboard.writeText(text);
		done = true;
		setTimeout(() => (done = false), 1500);
	}
</script>

<button class:primary class:done onclick={copy}>{done ? 'Copied ✓' : label}</button>

<style>
	button {
		font: inherit;
		font-size: 0.85rem;
		padding: 0.25rem 0.8rem;
		border: 1px solid var(--accent);
		border-radius: 6px;
		background: var(--card);
		color: var(--accent-text);
		cursor: pointer;
		white-space: nowrap;
	}
	button:hover { background: var(--soft); }
	button.primary { background: var(--accent); color: var(--on-accent); }
	button.primary:hover { background: var(--accent-hover); }
	button.done { background: #2f7a3e; border-color: #2f7a3e; color: var(--on-accent); }
</style>
