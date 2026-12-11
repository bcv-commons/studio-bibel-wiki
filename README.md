# studio.bibel.wiki

Make songs from the Bible in your language. Pick a language, a Bible, a book and a chapter, and the studio writes the
chapter's **lyrics**, its **Styles** and **notes**, ready to copy into [Suno](https://suno.com) (other music services
later). The finished songs are for [music.bibel.wiki](https://music.bibel.wiki), where people listen; this is where
they are made.

The lyrics are the Bible text itself, word for word. Line breaks, stanzas, who sings which words (voices) and the
mood of each section come from the Hebrew and Greek, through the
[bcv-commons](https://huggingface.co/bcv-commons) data and its word alignments, by the
[bible-song-builder](https://github.com/bcv-commons/bible-song-builder) library. Each song's notes give its sources
and licences.

## The page

Made for phones first; light or dark as the device is set, with bibel.wiki's gold.

- **The passage** (language, Bible, book, chapter) is chosen in panels that open as sheets from the bottom on a
  phone. Once a chapter is open, the passage stays in a bar at the top: tap a part of it to change it, ‹ › for the
  chapter before or after. Language, Bible, book and chapter are in the address (`?lang=fin&ed=d-FIN38CB&book=JHN&ch=19`),
  so a link opens the same song; the page also keeps the last one and opens there when it is started without one.
- **In Suno's order and with its names:** **Lyrics**, the text as a sheet with each voice in its colour (what is
  copied is the plain text with its tags), then **Styles**. A bar at the bottom holds "Copy Styles" and "Copy lyrics".
- **Too long for one song** (over 3,500 characters), a chapter comes in parts, A, B, …, each a song of its own with
  the same Styles; the bottom bar switches between them.
- **Advanced** (folded; its summary says what is chosen): the **genre** and the **narrator**.
  - The genre replaces the book's in the Styles: one of the studio's list (`src/lib/styles.js`, a few in the
    language's own tradition first, for some languages) or one typed in, which is kept on the list. The rest of the
    Styles stays the library's: "sung in <language>" and the chapter's mood words, and the genre's BPM is changed by
    the chapter's tempo (−15 % for a quiet chapter, say; `src/lib/song.js`).
  - The narrator, male or female, is handed to the library, which tags the narrator's lines with it
    (`[Female Lead Vocal]`); the other voices (Jesus, a woman, the people) keep their own tags.
  - Both are kept in the browser (`localStorage`), not in the address: a link gives the song as the book has it.
- **Sources and details** (folded): the song's notes, its sources and licences.
- **A new version of the site:** a tab left open notices it (on focus, and every 15 minutes) and offers a reload.

## How it works

Everything runs in the browser, just in time; the site is static (SvelteKit, `adapter-static`, on Netlify). The one
exception is a small function that adds the Digital Bible Platform key to a request (see below).

| What | From | When |
|---|---|---|
| Languages, Bibles, books, text routes | the [bibles catalog](https://github.com/bcv-commons/bibles), `cdn.bibel.wiki/catalog/` | when chosen |
| The book's text | its catalog route: [helloAO](https://bible.helloao.org), USJ or Sofria on the CDN (PKF collections as chapter files), or the [Digital Bible Platform](https://4.dbt.io) (DBT) one chapter at a time | when a chapter is chosen |
| The word alignment, the source word index, the verse map | bcv-commons datasets on Hugging Face ([part-alignments](https://huggingface.co/datasets/bcv-commons/part-alignments), CC BY 4.0, and the BSB's hand-made layer), at the revisions the release pins; each file once per page visit | then |
| The song plans and the config | this site, `/data/` (from the bible-song-builder release) | then |
| A draft's chapter and its alignment | the draft's repository on GitHub (`raw.githubusercontent.com`), see Drafts below | when a chapter is chosen |

A Bible is listed when its catalog route is one the studio reads (helloAO, USJ or Sofria on the CDN, PKF, DBT Sofria or
plain text). In the Bible panel the aligned Bibles come first; a Bible with no bcv-commons word alignment is marked,
and then each verse is one line, without voices or moods.

A song is an adaptation of its text, so the studio does not offer a Bible whose licence forbids derivatives (ND, under
every licence it is offered under). A DBT Bible is offered only where its licence is stated as Creative Commons or the
public domain, or for a book no Bible from another source has, or, as an exception, for a book it has aligned when no
Bible from another source has that book aligned (`src/lib/catalog.js`). The licence is the catalog's `license.spdx`;
a DBT Bible that states none is taken as ND where the same text (by the catalog's `overlap.json`) states ND under
another source. Several licences listed for one Bible are alternatives, so it is ND only if all of them are. The
language list holds only languages left with a Bible to offer: `npm run data` runs the same code against the catalog
when it makes `languages.json`.

### DBT and its key

DBT needs an API key, which must not reach the browser. `netlify/functions/dbt.mjs` answers
`/api/dbt/<fileset>/<BOOK>/<chapter>`: it adds the key (`DBT_API_KEY`) to the request for that one chapter and passes
DBT's answer back unchanged, and only to the site's own pages. It is the site's only server code. On Netlify the key is
an environment variable (scope Functions); locally it is in `.env` (git-ignored). For a DBT edition each chapter is
read on its own; when a singer is named in another chapter of the book, that chapter is read too.

## The release it is built on

`package.json` pins the library: `"bible-song-builder": "github:bcv-commons/bible-song-builder#vX.Y.Z"`.
`npm run data` (part of `dev` and `build`, `scripts/prepare-data.mjs`) downloads that tag's release files,
`config.json` and `plans.zip`, into `static/data/`, and makes an index of the aligned editions per language from the
part-alignments manifest at the revision that config pins (a New Testament aligned to a Hebrew
NT instead of the Greek is left out: the song plans can't use it), and the language list (above). It runs again when the
tag changes; delete `static/data/version.json` to run it anyway (to pick up catalog changes, say). So the library, the plans and the config always come
from one version. To move to a new release:
`npm install bible-song-builder@github:bcv-commons/bible-song-builder#vX.Y.Z` (a plain `npm install` after editing
the tag does not update it); the next `npm run data` fetches that release's files.

## Develop

```
npm install
netlify dev          # http://localhost:8888, with the DBT function (needs DBT_API_KEY in .env)
npm run dev          # http://localhost:5173 without it: everything but DBT Bibles
npm run build        # the site in build/
npm run preview
```

Both dev commands run `npm run data` first. `netlify dev` is the [Netlify CLI](https://docs.netlify.com/cli/get-started/);
it starts `npm run dev` itself and puts the function in front of it.

`SONG_DATA_DIR=<folder with config.json and plans.zip> npm run data` uses local release files instead of
downloading them.

### Drafts

The Tanakh drafts of [global-tanakh](https://github.com/global-tanakh) (CC0, one repository per language, the same as
bibel-wiki offers) are offered as one more Bible of their language, after its published ones: today Bernese Swiss
German (`gsw-be`), Danish (`dan`) and Palatine German (`pfl`). The repositories are listed in `drafts.json`; to add a
language, add its repository there. `npm run data` (`scripts/drafts.mjs`, on every run) lists each one's books and
chapters through the GitHub API into `static/data/drafts.json` (`GITHUB_TOKEN` raises the API limit; a repository
that can't be read keeps its entry as it was). The page reads a chapter live from the repository's `main` branch: the
text (`<BOOK>/<BOOK>_<CCC>.md`) and its word alignment to the Hebrew (`.align`, which carries the text's hash, so an
alignment made for an older text is not used). So unlike everything else here, a draft is not pinned: an edit shows at
once, a new chapter after the next `npm run data`. A language with only a draft (Bernese, Palatine) is in the
language list through it. The page marks a song from a draft as a draft not yet reviewed, with a link to review the
chapter. Edition ids are `t:<repository>` (`?ed=t-dan` in the address).

### Texts entered by hand

A text not yet in the catalog can be tried locally: put it in `import/<project>/` (git-ignored) as
`<book><chapter>.txt` with its alignment `<book><chapter>.align`, in make-tanakh's `full_align.py` format (for
example `mat005.txt`, `mat005.align`). The dev server lists them, and the page shows a button "✎ Entered by hand:
`<project>`" that uses the text as one more Bible. An alignment is used only while its text is unchanged (it carries the
text's hash); a chapter edited since is a line per verse. The built site does not have this.

## Licences

The code is MIT (`LICENSE`). `src/lib/vendor/verse_text/` is from bcv-commons/bibles, CC0. The Bible texts, the
alignments and the plans keep their own licences, which every song's notes list.
