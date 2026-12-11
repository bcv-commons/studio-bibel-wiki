<script>
	// studio.bibel.wiki: pick a language, an edition, a book and a chapter; get the song's lyrics,
	// Style and notes to paste into Suno (or another music service). Everything is fetched and
	// built here in the browser, just in time. The choice is kept in the address (?lang=&ed=&book=&ch=).
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { updated } from '$app/state'; // true once a newer deploy of the site is out
	import { editions as loadEditions, languages as loadLanguages, offline } from '#lib/catalog.js';
	import { prepare, song, withGenre } from '#lib/song.js';
	import { GENRES, LOCAL, VOICES, lastPlace, ownGenres, saveGenre, saveLead, savedGenre, savedLead, savePlace } from '#lib/styles.js';
	import { drafts as loadDrafts, edition as importedEdition, projects as loadProjects } from '#lib/imported.js';
	import Copy from '#lib/Copy.svelte';
	import Lyrics from '#lib/Lyrics.svelte';
	import LanguagePicker from '#lib/LanguagePicker.svelte';
	import BookPicker from '#lib/BookPicker.svelte';
	import EditionPicker from '#lib/EditionPicker.svelte';

	let langs = $state([]);
	let imps = $state([]); // texts entered by hand (import/, local dev server only)
	let imp = $state('');
	let picking = $state(false); // the language dialog is open
	let bp = $state(null); // the book/chapter panel: {tab, anchor}
	let ep = $state(null); // the Bible panel: its anchor
	let bookLoading = $state(false); // learning a book's chapters (CDN editions)
	let iso = $state('');
	let eds = $state([]);
	let edId = $state('');
	let bookCode = $state('');
	let chapter = $state(0);
	let chapters = $state([]);
	let alignment = $state(null);
	let result = $state(null);
	let part = $state(0); // which part of a chapter cut into parts (bible-song-builder 0.4.8+), one song each
	let status = $state('');
	let error = $state('');
	let lost = $state(false); // the error is a lost connection: offer to try again

	const edition = $derived(eds.find((e) => e.id === edId) || null);
	const parts = $derived(result?.parts?.length ? result.parts : null);
	const shown = $derived(parts ? parts[Math.min(part, parts.length - 1)] : result); // {lyrics, notes, chars}
	const current = $derived(langs.find((l) => l.iso === iso) || null);
	const book = $derived(edition?.books.find((b) => b.code === bookCode) || null);
	const maxChars = 5000;
	let genre = $state(savedGenre()); // the Style's genre chosen here ('' = the book's own), kept in the browser
	let own = $state(ownGenres());
	let lead = $state(savedLead()); // the narrator's voice in the lyrics ('' = as the book has it), kept in the browser
	const styled = $derived(result ? withGenre(result, genre) : null); // {style, fix(notes)}

	// a new narrator's voice: the same chapter again (the book is ready, so only the song is made)
	async function setLead(value) {
		lead = value;
		saveLead(value);
		const keep = part;
		if (chapter) await chooseChapter(chapter);
		part = keep;
	}

	// the Advanced fold, closed: what is chosen in it ("Reggae · female narrator"), or nothing
	const chosen = $derived.by(() => {
		const g = genre ? [...(LOCAL[iso] || []), ...GENRES].find(([, t]) => t === genre)?.[0] || 'your own genre' : '';
		const v = lead ? `${lead} narrator` : '';
		return [g, v].filter(Boolean).join(' · ');
	});

	let advanced = $state(false); // the Advanced fold stays open while the song is made again (a new narrator)

	// the genre dropdown: "Type your own …" opens a text box for it
	const OWN = '\u0000own';
	let typing = $state(false);
	function pickGenre(value) {
		if (value === OWN) typing = true;
		else {
			typing = false;
			setGenre(value);
		}
	}

	function setGenre(text) {
		own = saveGenre(text, iso);
		genre = text.trim();
	}

	function remember() {
		const q = new URLSearchParams();
		if (imp) q.set('imp', imp);
		if (iso) q.set('lang', iso);
		if (edId) q.set('ed', edId.replace(/^([a-z]):/, '$1-')); // d:FIN38CB as d-FIN38CB: no %3A in the link
		if (bookCode) q.set('book', bookCode);
		if (chapter) q.set('ch', String(chapter));
		if (iso) savePlace(q.toString()); // opened again with no address: back here
		goto(`?${q}`, { replace: true, reset: false });
	}

	async function run(label, fn) {
		error = '';
		lost = false;
		status = label;
		try {
			return await fn();
		} catch (e) {
			console.error(e);
			lost = offline(e);
			error = lost
				? 'The connection to the internet was lost, so the studio could not load what it needs. Check the connection, then try again.'
				: String(e?.message || e);
			return null;
		} finally {
			status = '';
		}
	}

	async function chooseLanguage(code, want = {}) {
		imp = '';
		iso = code;
		eds = [];
		edId = bookCode = '';
		chapter = 0;
		chapters = [];
		result = null;
		remember();
		if (!code) return;
		const list = await run('Reading the catalog …', async () => {
			const draftOnly = langs.find((l) => l.iso === code)?.draftOnly; // the catalog has nothing for it
			const [published, drafts] = await Promise.all([draftOnly ? [] : loadEditions(code), loadDrafts(code)]);
			return [...published, ...drafts];
		});
		if (!list || iso !== code) return;
		eds = list;
		const ed = list.find((e) => e.id === want.ed) || (list.length === 1 ? list[0] : null);
		if (ed) await chooseEdition(ed.id, want);
	}

	// a text entered by hand: shown as its own edition, instead of the catalog's
	async function chooseImport(id, want = {}) {
		imp = id;
		iso = '';
		eds = [];
		edId = bookCode = '';
		chapter = 0;
		chapters = [];
		result = null;
		remember();
		const p = imps.find((x) => x.id === id);
		if (!p) return;
		const ed = await run('Reading the text entered by hand …', () => importedEdition(p));
		if (!ed || imp !== id) return;
		eds = [ed];
		await chooseEdition(ed.id, { ...want, book: want.book || (ed.books.length === 1 ? ed.books[0].code : null) });
	}

	async function chooseEdition(id, want = {}) {
		edId = id;
		bookCode = '';
		chapter = 0;
		chapters = [];
		result = null;
		remember();
		const b = edition?.books.find((x) => x.code === want.book);
		if (b) await chooseBook(b.code, want);
	}

	async function chooseBook(code, want = {}) {
		bookCode = code;
		chapter = 0;
		result = null;
		const b = book;
		chapters = b?.chapterList ? [...b.chapterList] : b?.chapters ? Array.from({ length: b.chapters }, (_, i) => i + 1) : [];
		remember();
		if (want.ch) await chooseChapter(want.ch);
	}

	async function chooseChapter(c) {
		chapter = c;
		remember();
		const ed = edition, b = book;
		const prep = await run('Preparing the text …', () => prepare(ed, b, c, (s) => (status = s)));
		if (!prep || edId !== ed.id || bookCode !== b.code) return;
		chapters = prep.chapters;
		alignment = prep.alignment;
		if (!prep.chapters.includes(c)) {
			error = `${b.name} has no chapter ${c} in this edition.`;
			return;
		}
		const res = await run('Writing the song …', () => song(prep, b, c, (s) => (status = s), { lead }));
		if (res && chapter === c && bookCode === b.code) {
			part = 0;
			result = res;
		}
	}

	// a book with an unknown chapter count (CDN editions): load it to learn its chapters
	async function openBook(code) {
		await chooseBook(code);
		if (!chapters.length && book) {
			const ed = edition, b = book;
			bookLoading = true;
			const prep = await run('Preparing the book …', () => prepare(ed, b, 0, (s) => (status = s)));
			bookLoading = false;
			if (prep && bookCode === b.code) chapters = prep.chapters;
		}
	}

	const openPicker = (tab, e) => (bp = { tab, anchor: e.currentTarget.getBoundingClientRect() });
	const at = $derived(chapters.indexOf(chapter));

	// the catalog's languages (once), then the choice in `want`: {imp, lang, ed, book, ch}
	async function restore(want) {
		if (!langs.length) {
			const [list, own] = await Promise.all([run('Reading the catalog …', () => loadLanguages()), loadProjects()]);
			imps = own;
			if (!list) return;
			langs = list;
		}
		if (want.imp && imps.some((p) => p.id === want.imp)) await chooseImport(want.imp, want);
		else if (want.lang && langs.some((l) => l.iso === want.lang)) await chooseLanguage(want.lang, want);
	}

	onMount(() => {
		// a link's own address wins; the bare studio opens at the last place
		const q = new URLSearchParams(location.search.length > 1 ? location.search : lastPlace());
		restore({ imp: q.get('imp'), lang: q.get('lang'), ed: q.get('ed')?.replace(/^([a-z])-/, '$1:'), book: q.get('book'), ch: Number(q.get('ch')) || 0 });
	});

	// after a lost connection: the same choice again, from the start
	const tryAgain = () => restore({ imp, lang: iso, ed: edId, book: bookCode, ch: chapter });

	const off = $derived(alignment && chapter && alignment.off.includes(chapter));
</script>

<svelte:head>
	<title>{book && chapter ? `${book.name} ${chapter} · ${edition.short} · ` : ''}studio.bibel.wiki</title>
</svelte:head>

<header class:compact={chapter}>
	<h1>studio<span>.bibel.wiki</span></h1>
	{#if !chapter}
		<p>Make songs from the Bible in your language. Pick a chapter, copy its lyrics and Style into
			<a href="https://suno.com" rel="noopener">Suno</a>, and make the song. Listen to songs at
			<a href="https://music.bibel.wiki">music.bibel.wiki</a>.</p>
	{/if}
</header>

{#if updated.current}
	<p class="update" role="status">A new version of the studio is out.
		<button onclick={() => location.reload()}>Reload</button> to use it: your choice stays.</p>
{/if}

<main>
	{#if imps.length}
		<nav class="byhand" aria-label="Texts entered by hand">
			{#each imps as p (p.id)}
				<button class:on={imp === p.id} onclick={() => chooseImport(p.id)}
					title="A text entered by hand in import/{p.id}/, with its own alignment">✎ Entered by hand: {p.id}</button>
			{/each}
		</nav>
	{/if}

	{#if imp && edition}
		<section class="imported">
			<p><strong>{edition.name}</strong>{edition.meta?.Status ? ` · ${edition.meta.Status}` : ''}{edition.meta?.Date ? ` · ${edition.meta.Date}` : ''}</p>
			{#if edition.meta?.Translation}<p class="small">{edition.meta.Translation}</p>{/if}
			<p class="small">From <code>import/{imp}/</code> on this computer: only the local dev server shows it, the site does not.</p>
			<button onclick={() => chooseLanguage('')}>Back to the catalog</button>
		</section>
	{/if}

	{#if chapter}
		<!-- the passage, in one bar that stays on top: tap a part of it to change it -->
		<nav class="passage" aria-label="Passage">
			<div class="ref">
				<button class="step" aria-label="Previous chapter" disabled={at <= 0} onclick={() => chooseChapter(chapters[at - 1])}>‹</button>
				<button class="book" aria-haspopup="dialog" disabled={!edition} onclick={(e) => openPicker('book', e)}>{book?.name || 'Book'}</button>
				<button class="ch" aria-haspopup="dialog" aria-label="Chapter {chapter}" disabled={!book || (!chapters.length && !bookLoading)}
					onclick={(e) => openPicker('chapter', e)}>{chapter}</button>
				<button class="step" aria-label="Next chapter" disabled={at < 0 || at >= chapters.length - 1} onclick={() => chooseChapter(chapters[at + 1])}>›</button>
			</div>
			{#if !imp}
				<div class="src">
					<button aria-haspopup="dialog" aria-label="Language: {current?.name || ''}" disabled={!langs.length} onclick={() => (picking = true)}>{current?.name || 'Language'}</button>
					<button aria-haspopup="dialog" aria-label="Bible: {edition?.name || ''}" title={edition?.name} disabled={!eds.length}
						onclick={(e) => (ep = e.currentTarget.getBoundingClientRect())}>{edition?.short || 'Bible'}</button>
				</div>
			{/if}
		</nav>
	{:else}
	<section class="pick">
		{#if !imp}
		<div class="field">
			<span id="lang-label">Language</span>
			<button class="lang" aria-labelledby="lang-label" aria-haspopup="dialog" disabled={!langs.length} onclick={() => (picking = true)}>
				{#if current}{current.name}{#if current.own}<span class="own">&nbsp;· {current.own}</span>{/if}{:else}Choose a language …{/if}
			</button>
		</div>
		<div class="field">
			<span id="bible-label">Bible</span>
			<button class="lang" aria-labelledby="bible-label" aria-haspopup="dialog" disabled={!eds.length}
				onclick={(e) => (ep = e.currentTarget.getBoundingClientRect())}>
				{#if edition}{edition.name}{#if !edition.alignment}<span class="own">&nbsp;· no alignment</span>{/if}
				{:else}{iso && !eds.length && !status ? 'No Bible here whose licence allows songs' : 'Choose a Bible …'}{/if}
			</button>
		</div>
		{/if}
		<div class="field">
			<span id="book-label">Book</span>
			<button class="lang" aria-labelledby="book-label" aria-haspopup="dialog" disabled={!edition} onclick={(e) => openPicker('book', e)}>
				{book ? book.name : 'Choose a book …'}
			</button>
		</div>
		<div class="field">
			<span id="chapter-label">Chapter</span>
			<div class="chapter">
				<button class="step" aria-label="Previous chapter" disabled={at <= 0} onclick={() => chooseChapter(chapters[at - 1])}>‹</button>
				<button class="lang" aria-labelledby="chapter-label" aria-haspopup="dialog" disabled={!book || (!chapters.length && !bookLoading)}
					onclick={(e) => openPicker('chapter', e)}>{chapter || (bookLoading ? 'Loading …' : 'Choose …')}</button>
				<button class="step" aria-label="Next chapter" disabled={at < 0 || at >= chapters.length - 1} onclick={() => chooseChapter(chapters[at + 1])}>›</button>
			</div>
		</div>
	</section>
	{/if}

	{#if picking}
		<LanguagePicker {langs} current={iso} onPick={(code) => chooseLanguage(code)} onClose={() => (picking = false)} />
	{/if}

	{#if ep}
		<EditionPicker editions={eds} current={edId} anchor={ep} onPick={(id) => chooseEdition(id)} onClose={() => (ep = null)} />
	{/if}

	{#if bp}
		<BookPicker books={edition?.books || []} book={bookCode} {chapter} {chapters} loading={bookLoading} tab={bp.tab} anchor={bp.anchor}
			onBook={(code) => openBook(code)} onChapter={(c) => chooseChapter(c)} onClose={() => (bp = null)} />
	{/if}

	{#if status}<p class="status">{status}</p>{/if}
	{#if error}
		<p class="error">{error}{#if lost}&nbsp;<button class="again" onclick={tryAgain}>Try again</button>{/if}</p>
	{/if}

	{#if result && !status}
		{#if edition.draft}
			<p class="note">This is a draft translation, not yet reviewed: read the song against the text before you use it.
				{#if edition.draft.review}<a href={edition.draft.review.replaceAll('{book}', bookCode).replaceAll('{chapter}', String(chapter))}
					target="_blank" rel="noopener">Help review this chapter</a>.{/if}</p>
		{/if}
		{#if !edition.alignment || alignment?.kind === 'none'}
			<p class="note">This Bible has no word alignment to the Hebrew and Greek yet, so each verse is one line and the voices and moods are left out.</p>
		{:else if off}
			<p class="note">This chapter's text differs from the text the alignment was made from, so each verse is one line here.</p>
		{/if}
		{#if parts}
			<p class="note">Too long for one song: {parts.length} parts, each a song of its own with the same Styles.</p>
			<nav class="parts">
				{#each parts as p, i (p.label)}
					<button class:on={shown === p} onclick={() => (part = i)}>Part {p.label}<span>{p.verses[0]}–{p.verses[1]} · {p.chars} characters</span></button>
				{/each}
			</nav>
		{/if}
		<!-- in Suno's order and with its names: Lyrics, then Styles; the choices folded away under Advanced -->
		<section class="out">
			<article>
				<header>
					<h2>Lyrics{parts ? ` · part ${shown.label}` : ''}</h2>
					<span class:over={shown.chars > maxChars}>{shown.chars} characters{shown.chars > maxChars ? `, over Suno's ${maxChars}` : ''}</span>
					<Copy text={shown.lyrics} label="Copy lyrics" />
				</header>
				<Lyrics text={shown.lyrics} tags={result.data?.profile?.tags} dir={edition.dir} />
			</article>
			<article>
				<header><h2>Styles</h2><Copy text={styled.style} label="Copy Styles" /></header>
				<pre class="style">{styled.style}</pre>
			</article>
			<details class="advanced" bind:open={advanced}>
				<summary>Advanced<span class="now">{chosen}</span></summary>
				{#if result.styleParts && !result.styleParts.fixed}
					<div class="selects">
						<label><span>Genre</span>
							<select value={typing ? OWN : genre} onchange={(e) => pickGenre(e.currentTarget.value)}>
								<option value="">The book's: {result.styleParts.genre}</option>
								{#if LOCAL[iso]}
									<optgroup label={current?.name || iso}>
										{#each LOCAL[iso] as [label, text] (label)}<option value={text}>{label}</option>{/each}
									</optgroup>
								{/if}
								<optgroup label="Genres">
									{#each GENRES as [label, text] (label)}<option value={text}>{label}</option>{/each}
								</optgroup>
								{#if own.length}
									<optgroup label="Your own">
										{#each own as text (text)}<option value={text}>{text}</option>{/each}
									</optgroup>
								{/if}
								<option value={OWN}>Type your own …</option>
							</select>
						</label>
						<label><span>Narrator</span>
							<select value={lead} onchange={(e) => setLead(e.currentTarget.value)}>
								{#each VOICES as [label, value] (label)}<option value={value}>{label}</option>{/each}
							</select>
						</label>
					</div>
					{#if typing}
						<input class="owngenre" value={genre} placeholder="Your own: genre, tempo, instruments" aria-label="Your own genre"
							onchange={(e) => { setGenre(e.currentTarget.value); typing = false; }} />
					{/if}
				{:else}
					<div class="selects">
						<label><span>Narrator</span>
							<select value={lead} onchange={(e) => setLead(e.currentTarget.value)}>
								{#each VOICES as [label, value] (label)}<option value={value}>{label}</option>{/each}
							</select>
						</label>
					</div>
				{/if}
				{#if result.styleParts && !result.styleParts.fixed}
					<p class="hint">Your genre replaces the book's; {result.styleParts.language ? `“${result.styleParts.language}” and ` : ''}the
						chapter's mood{result.styleParts.mood ? ` (“${result.styleParts.mood}”)` : ''} {result.styleParts.language ? 'stay' : 'stays'}.
						The narrator's voice is tagged in the lyrics; the speakers keep their own. Kept in this browser.</p>
				{/if}
			</details>
			<details class="notes">
				<summary>Sources and details{parts ? `, part ${shown.label}` : ''}</summary>
				<div class="copy"><Copy text={styled.fix(shown.notes)} label="Copy the notes" /></div>
				<pre>{styled.fix(shown.notes)}</pre>
			</details>
		</section>

		<!-- the two copies Suno needs, always in reach (at the bottom on a phone) -->
		<div class="actions" role="toolbar" aria-label="Copy for Suno">
			{#if parts}
				<span class="switch" role="group" aria-label="Part">
					{#each parts as p, i (p.label)}
						<button class:on={shown === p} aria-pressed={shown === p} onclick={() => (part = i)}>{p.label}</button>
					{/each}
				</span>
			{/if}
			<Copy text={styled.style} label="Copy Styles" />
			<Copy text={shown.lyrics} label={parts ? `Copy lyrics ${shown.label}` : 'Copy lyrics'} primary />
		</div>
	{/if}
</main>

<footer>
	<p>Lyrics are the Bible text itself, word for word; line breaks, voices and moods come from the Hebrew and Greek
		through <a href="https://huggingface.co/bcv-commons">bcv-commons</a> data, by
		<a href="https://github.com/bcv-commons/bible-song-builder">bible-song-builder</a>. Texts from the
		<a href="https://github.com/bcv-commons/bibles">bibles catalog</a>; each song's notes give its sources and licences.</p>
</footer>

<style>
	/* the colours: light, or dark when the device is set to dark; the gold of bibel.wiki in both */
	:global(:root) {
		color-scheme: light dark;
		--bg: #fafaf7; --card: #fff; --line: #e3e3df; --text: #1d1d1f; --muted: #6f6a60; --faint: #ccc;
		--soft: #f3efe5; --soft-hover: #e6dcc4; --soft-text: #3d2f12; --mark: #ecd9a6;
		--accent: #8a6d3b; --accent-hover: #75592c; --accent-text: #6b4f1d; --on-accent: #fff; --on-accent-dim: #f3ead8;
		--head: #6b4f1d; --note-bg: #fff6e0; --note-line: #ecd9a6; --error: #a12; --bar: rgb(250 250 247 / 0.95);
		--v-female: #c2416b; --v-female-ink: #7a1f3f; --v-male: #2f6db5; --v-male-ink: #1c4475;
		--v-divine: #8a5cc2; --v-divine-ink: #4b2a78; --v-group: #2f8a5c; --v-group-ink: #1f5a3c;
	}
	@media (prefers-color-scheme: dark) {
		:global(:root) {
			--bg: #121212; --card: #1c1c1e; --line: #34343a; --text: #ecebe6; --muted: #a3a09a; --faint: #4a4a50;
			--soft: #2a2722; --soft-hover: #3a342a; --soft-text: #ece3cf; --mark: #5a4a26;
			--accent: #c9a24a; --accent-hover: #d8b35c; --accent-text: #dcb860; --on-accent: #17130a; --on-accent-dim: #3a2f15;
			--head: #3a2d12; --note-bg: #2a2416; --note-line: #5a4a26; --error: #ff7b7b; --bar: rgb(24 24 26 / 0.92);
			--v-female: #f07aa0; --v-female-ink: #f6b3c8; --v-male: #6aa6f0; --v-male-ink: #b3d2f7;
			--v-divine: #b693ec; --v-divine-ink: #d6c3f5; --v-group: #5cc48e; --v-group-ink: #a7e2c3;
		}
	}
	:global(body) {
		margin: 0;
		font: 16px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif;
		color: var(--text);
		background: var(--bg);
	}
	:global(select), :global(input) { background: var(--card); color: var(--text); }
	header, main, footer { max-width: 60rem; margin: 0 auto; padding: 0 1rem; }
	h1 { margin: 1.5rem 0 0.25rem; font-size: 1.8rem; letter-spacing: -0.02em; }
	header.compact h1 { margin: 0.6rem 0 0; font-size: 1.1rem; }
	h1 span { color: var(--accent); font-weight: 500; }
	a { color: var(--accent-text); }
	.pick { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: 0.75rem; margin: 1.25rem 0; }
	.field { display: flex; flex-direction: column; font-size: 0.85rem; color: var(--muted); gap: 0.25rem; }
	button.lang { font: inherit; font-size: 1rem; text-align: left; padding: 0.45rem; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--text); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	button.lang:hover:not(:disabled) { border-color: var(--accent); }
	button.lang .own { color: var(--muted); }
	.chapter { display: flex; gap: 0.3rem; }
	.chapter button.lang { flex: 1; text-align: center; }
	.step { font: inherit; font-size: 1.1rem; width: 2.2rem; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--accent-text); cursor: pointer; }
	.step:disabled { color: var(--faint); cursor: default; }
	.byhand { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 1rem; }
	.byhand button, .imported button { font: inherit; font-size: 0.9rem; padding: 0.35rem 0.7rem; border: 1px solid var(--accent); border-radius: 6px; background: var(--card); color: var(--accent-text); cursor: pointer; }
	.byhand button.on { background: var(--accent); color: var(--on-accent); }
	.imported { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 0.6rem 1rem; margin-top: 0.75rem; }
	.imported p { margin: 0.2rem 0; }
	.imported .small { font-size: 0.85rem; color: var(--muted); }
	.status { color: var(--muted); }
	.error { color: var(--error); }
	.selects { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 0.5rem 0.75rem; margin-top: 0.6rem; }
	.selects label { display: flex; flex-direction: column; gap: 0.2rem; min-width: 0; font-size: 0.8rem; color: var(--muted); }
	.selects select { font: inherit; font-size: 0.95rem; padding: 0.4rem 0.5rem; border: 1px solid var(--line); border-radius: 6px; background: var(--card);
		color: var(--text); min-width: 0; width: 100%; text-overflow: ellipsis; }
	.owngenre { box-sizing: border-box; width: 100%; margin-top: 0.5rem; font: inherit; font-size: 0.9rem; padding: 0.4rem 0.6rem;
		border: 1px solid var(--line); border-radius: 6px; }
	.owngenre:focus { outline: 2px solid var(--accent); border-color: var(--accent); }
	pre.style { margin-top: 0.75rem; padding: 0.55rem 0.75rem; border-radius: 6px; background: var(--soft); font-size: 0.95rem; }
	.hint { margin: 0.4rem 0 0; color: var(--muted); font-size: 0.8rem; }
	.update { position: sticky; top: 0; z-index: 10; margin: 0; padding: 0.5rem 1rem; background: var(--note-bg); border-bottom: 1px solid var(--note-line); font-size: 0.95rem; }
	.update button { font: inherit; padding: 0.15rem 0.7rem; border: 1px solid var(--accent); border-radius: 6px; background: var(--accent); color: var(--on-accent); cursor: pointer; }
	.again { font: inherit; font-size: 0.9rem; padding: 0.2rem 0.7rem; border: 1px solid var(--error); border-radius: 6px; background: var(--card); color: var(--error); cursor: pointer; }
	.note { background: var(--note-bg); border: 1px solid var(--note-line); border-radius: 6px; padding: 0.5rem 0.75rem; font-size: 0.9rem; }
	.parts { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 0 0 1rem; }
	.parts button { font: inherit; font-size: 0.95rem; padding: 0.35rem 0.8rem; border: 1px solid var(--accent); border-radius: 6px; background: var(--card); color: var(--accent-text); cursor: pointer; display: flex; flex-direction: column; align-items: flex-start; }
	.parts button span { font-size: 0.78rem; color: var(--muted); }
	.parts button.on { background: var(--accent); color: var(--on-accent); }
	.parts button.on span { color: var(--on-accent-dim); }
	.out { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; padding-bottom: 4.5rem; }
	/* the passage bar: the reference large, the language and Bible small; stays on top */
	.passage { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
		gap: 0.4rem 1rem; margin: 0.5rem -1rem 1rem; padding: 0.5rem 1rem; background: var(--bar);
		backdrop-filter: blur(6px); border-bottom: 1px solid var(--line); }
	.ref { display: flex; align-items: center; gap: 0.3rem; min-width: 0; }
	.ref .book, .ref .ch { font: inherit; font-size: 1.25rem; font-weight: 650; padding: 0.2rem 0.5rem; border: 0; border-radius: 6px;
		background: none; color: var(--text); cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.ref .book { min-width: 0; }
	.ref .ch { color: var(--accent); }
	.ref .book:hover:not(:disabled), .ref .ch:hover:not(:disabled) { background: var(--soft); }
	.ref .step { height: 2.2rem; }
	.src { display: flex; gap: 0.4rem; min-width: 0; }
	.src button { font: inherit; font-size: 0.85rem; padding: 0.25rem 0.7rem; border: 1px solid var(--line); border-radius: 999px; background: var(--soft);
		color: var(--soft-text); cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 14rem; }
	.src button:hover:not(:disabled) { border-color: var(--accent); }
	/* the action bar: fixed at the bottom, as wide as the page */
	.actions { position: fixed; z-index: 20; left: 50%; transform: translateX(-50%); bottom: 0; box-sizing: border-box; width: min(60rem, 100%);
		display: flex; align-items: center; justify-content: flex-end; gap: 0.5rem; padding: 0.6rem 1rem calc(0.6rem + env(safe-area-inset-bottom));
		background: var(--bar); backdrop-filter: blur(6px); border-top: 1px solid var(--line); box-shadow: 0 -6px 18px rgb(0 0 0 / 0.06); }
	.actions :global(button) { font-size: 0.95rem; padding: 0.5rem 0.9rem; }
	.switch { display: flex; margin-right: auto; border: 1px solid var(--accent); border-radius: 6px; overflow: hidden; }
	.switch button { font: inherit; border: 0; background: var(--card); color: var(--accent-text); cursor: pointer; padding: 0.5rem 0.8rem; }
	.switch button + button { border-left: 1px solid var(--accent); }
	.switch button.on { background: var(--accent); color: var(--on-accent); }
	details.advanced { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 0.6rem 1rem; }
	details.advanced summary { cursor: pointer; font-weight: 600; color: var(--muted); }
	details.advanced .now { margin-left: 0.6rem; font-weight: 400; color: var(--accent-text); }
	details.advanced .selects { margin-top: 0.4rem; }
	details.notes { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 0.6rem 1rem; }
	details.notes summary { cursor: pointer; font-weight: 600; color: var(--muted); }
	details.notes .copy { margin-top: 0.5rem; }
	details.notes pre { font-size: 0.8rem; color: var(--muted); }
	@media (max-width: 640px) {
		.passage { justify-content: center; }
		.ref { width: 100%; justify-content: center; }
		.ref .step:first-child { margin-right: auto; }
		.ref .step:last-child { margin-left: auto; }
		.src { width: 100%; justify-content: center; }
		.actions { justify-content: stretch; }
		.actions :global(button) { flex: 1; }
		.switch { flex: 0 0 auto; }
		.switch button { flex: 0 0 auto; }
		.selects { grid-template-columns: minmax(0, 1fr); }
		.parts { flex-wrap: nowrap; }
		.parts button { flex: 1 1 0; min-width: 0; }
	}
	article { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 0.75rem 1rem; }
	article header h2 { white-space: nowrap; }
	article header { display: flex; align-items: center; gap: 0.75rem; padding: 0; margin: 0; max-width: none; }
	article h2 { font-size: 1rem; margin: 0; flex: 1; }
	article header span { font-size: 0.85rem; color: var(--muted); }
	@media (max-width: 640px) { article header span { font-size: 0.75rem; margin-left: auto; text-align: right; } }
	article header span.over { color: var(--error); }
	pre { white-space: pre-wrap; font: inherit; margin: 0.5rem 0 0; }
	footer { margin: 2rem auto; font-size: 0.85rem; color: var(--muted); }
</style>
