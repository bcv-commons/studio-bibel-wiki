// static/data/drafts.json: for every draft repository in drafts.json, its language, names, books and
// chapters (npm run data, every time, also when the release is already in place).
//
// A repository has no index of its own, and listing its files needs the GitHub API, which a visitor's
// browser may not call often enough (60 requests an hour per address); so the list is made here. The
// chapters themselves are fetched live by the page (raw.githubusercontent.com), so an edit shows at
// once; only a new chapter or book waits for the next npm run data. A chapter is listed only when its
// alignment (.align) is there too.
//
// A repository that can't be read keeps its entry as it was in static/data/drafts.json, so a network
// error never loses a draft. GITHUB_TOKEN, if set, raises the API limit.
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const BOOKS = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM '
	+ 'EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH '
	+ '1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV').split(' ');

async function get(url, as = 'json') {
	const api = url.startsWith('https://api.github.com/');
	const headers = api && process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
	for (let attempt = 1; ; attempt++) {
		try {
			const r = await fetch(url, { headers });
			if (!r.ok && (r.status < 500 || attempt === 3)) throw Object.assign(new Error(`${url}: HTTP ${r.status}`), { final: true });
			if (r.ok) return as === 'json' ? r.json() : r.text();
		} catch (e) {
			if (e.final || attempt === 3) throw e;
		}
		await new Promise((r) => setTimeout(r, 2000 * attempt));
	}
}

/** "# 1 Mosebog, kapitel 20" -> "1 Mosebog"; "# Psalm 23" -> "Psalm" (as bibel-wiki's update-drafts) */
const bookNameOf = (title) => {
	const t = title.replace(/^#\s*/, '').trim();
	return (t.includes(',') ? t.replace(/,[^,]*$/, '') : t.replace(/\s+\d+\s*$/, '')).trim();
};

async function readDraft({ repo, branch = 'main' }, review) {
	const name = repo.split('/')[1];
	const raw = `https://raw.githubusercontent.com/${repo}/${branch}`;
	const [tree, language] = await Promise.all([
		get(`https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`),
		get(`${raw}/.tanakh/language.json`)
	]);
	if (tree.truncated) throw new Error(`${repo}: file list truncated`);
	const paths = new Set(tree.tree.map((f) => f.path));
	const chapters = {};
	for (const path of paths) {
		const m = /^([1-3A-Z]{3})\/\1_(\d{3})\.md$/.exec(path);
		if (m && BOOKS.includes(m[1]) && paths.has(path.replace(/\.md$/, '.align'))) (chapters[m[1]] ??= []).push(Number(m[2]));
	}
	const books = [];
	let draftWord = null;
	for (const code of BOOKS) {
		const list = chapters[code]?.sort((a, b) => a - b);
		if (!list?.length) continue;
		// the book's name in the language, from its first chapter's title
		const md = await get(`${raw}/${code}/${code}_${String(list[0]).padStart(3, '0')}.md`, 'text');
		const title = md.split('\n').find((l) => l.startsWith('# '));
		draftWord ??= /^\s*maturity:\s*"(.*)"\s*$/m.exec(md)?.[1] ?? null;
		books.push({ code, name: title ? bookNameOf(title) : code, chapters: list });
	}
	return [`t:${name}`, {
		repo, branch, iso: language.code, name: language.name, native: language.native ?? language.name, draftWord,
		review: review ? review.replaceAll('{repo}', name) : null, books
	}];
}

/** Writes static/data/drafts.json; returns how many drafts it lists */
export async function drafts(root, out) {
	const config = JSON.parse(await readFile(join(root, 'drafts.json'), 'utf8'));
	const file = join(out, 'drafts.json');
	const before = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : {};
	const list = {};
	for (const d of config.drafts || []) {
		try {
			const [id, entry] = await readDraft(d, config.review);
			list[id] = entry;
		} catch (e) {
			const kept = Object.entries(before).find(([, v]) => v.repo === d.repo);
			if (kept) list[kept[0]] = kept[1];
			console.warn(`static/data/drafts.json: ${d.repo}: ${e.message}${kept ? ' (kept as it was)' : ' (left out)'}`);
		}
	}
	await writeFile(file, JSON.stringify(list));
	const n = Object.values(list).map((e) => `${e.repo} ${e.books.reduce((s, b) => s + b.chapters.length, 0)}`);
	console.log(`static/data/drafts.json: ${n.length} drafts (${n.join(', ')} chapters)`);
	return n.length;
}
