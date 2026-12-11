<script>
	// The lyrics as a sheet to read: who sings each line in colour (the narrator, a woman, a man, God's deep
	// voice, a choir), the section labels as small headings and the moods as badges. Only for the eye: what is
	// copied is the plain text. tags: the profile's voice tags ({narrator, female, male, …}, the song's data).
	let { text, tags = {}, dir = 'ltr' } = $props();

	// a voice tag -> its kind; any "… Lead Vocal" is the narrator (the lead chosen in the studio)
	const KINDS = { narrator: 'narrator', female: 'female', male: 'male', divine: 'divine', group: 'group', female_group: 'group', refrain: 'group' };
	const NAMES = { narrator: 'Narrator', female: 'A woman', male: 'A man', divine: 'Deep male voice', group: 'Choir' };

	const kindOf = $derived.by(() => {
		const m = new Map();
		for (const [k, t] of Object.entries(tags || {})) if (KINDS[k] && !m.has(t)) m.set(t, KINDS[k]);
		return (t) => m.get(t) || (/Lead Vocal\]$/.test(t) ? 'narrator' : null);
	});

	/** [{type: 'voice'|'mood'|'section'|'line'|'gap', text, kind}] */
	const rows = $derived.by(() => {
		let kind = 'narrator';
		return text.split('\n').map((ln) => {
			const t = ln.trim();
			if (!t) return { type: 'gap' };
			if (/^\[.*\]$/.test(t)) {
				const k = kindOf(t);
				if (k) {
					kind = k;
					return { type: 'voice', text: t.slice(1, -1), kind };
				}
				if (/^\[Mood:/i.test(t)) return { type: 'mood', text: t.slice(6, -1).trim() };
				return { type: 'section', text: t.slice(1, -1) };
			}
			return { type: 'line', text: ln, kind };
		});
	});
	const present = $derived([...new Set(rows.filter((r) => r.type === 'line').map((r) => r.kind))]);
</script>

{#if present.length > 1}
	<p class="legend">
		{#each present as k (k)}<span class="key {k}">{NAMES[k]}</span>{/each}
	</p>
{/if}
<div class="sheet" {dir}>
	{#each rows as r, i (i)}
		{#if r.type === 'gap'}<div class="gap"></div>
		{:else if r.type === 'section'}<div class="section">{r.text}</div>
		{:else if r.type === 'mood'}<div class="mood">{r.text}</div>
		{:else if r.type === 'voice'}<div class="voice {r.kind}">{r.text}</div>
		{:else}<div class="line {r.kind}">{r.text}</div>{/if}
	{/each}
</div>

<style>
	.sheet { margin-top: 0.5rem; line-height: 1.5; }
	.gap { height: 0.8rem; }
	.section { margin: 0.2rem 0 0.15rem; font-size: 0.72rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
	.mood { display: inline-block; margin: 0.1rem 0 0.25rem; padding: 0.05rem 0.55rem; font-size: 0.78rem; border-radius: 999px; background: var(--soft); color: var(--accent-text); }
	.mood::before { content: '♪ '; }
	.voice { margin: 0.35rem 0 0.1rem; font-size: 0.72rem; font-weight: 600; letter-spacing: 0.02em; }
	.line { padding-left: 0.7rem; border-left: 3px solid transparent; }
	[dir='rtl'] .line { padding-left: 0; padding-right: 0.7rem; border-left: 0; border-right: 3px solid transparent; }
	/* the voices: the narrator plain, the others in colour */
	.narrator.voice { color: var(--muted); }
	.female.line { border-color: var(--v-female); color: var(--v-female-ink); }
	.female.voice, .key.female { color: var(--v-female); }
	.male.line { border-color: var(--v-male); color: var(--v-male-ink); }
	.male.voice, .key.male { color: var(--v-male); }
	.divine.line { border-color: var(--v-divine); color: var(--v-divine-ink); }
	.divine.voice, .key.divine { color: var(--v-divine); }
	.group.line { border-color: var(--v-group); color: var(--v-group-ink); }
	.group.voice, .key.group { color: var(--v-group); }
	.legend { display: flex; flex-wrap: wrap; gap: 0.3rem 0.9rem; margin: 0.3rem 0 0; font-size: 0.8rem; }
	.key { display: inline-flex; align-items: center; gap: 0.3rem; color: var(--muted); }
	.key::before { content: ''; width: 0.6rem; height: 0.6rem; border-radius: 2px; background: currentColor; }
	.key.narrator::before { background: var(--line); }
</style>
