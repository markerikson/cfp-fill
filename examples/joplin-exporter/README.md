# Joplin exporter

An example data producer. It reads tagged Markdown notes from [Joplin](https://joplinapp.org) through its local REST API and writes a `CfpData` file for the extension. If you keep your speaker material somewhere else, this shows the shape of an exporter: fetch notes, parse them into `profile` and `talks`, and report problems per note.

Requires [Bun](https://bun.sh).

## Usage

1. In Joplin, open Options → Web Clipper, enable the Web Clipper service, and copy the token from Advanced options.
2. Put it in `.env` at the repo root: `JOPLIN_TOKEN=...`. Set `JOPLIN_URL` too if Joplin isn't on the default `http://127.0.0.1:41184`.
3. Run one of:

```sh
bun examples/joplin-exporter/export.ts            # write out/cfp-data.json
bun examples/joplin-exporter/export.ts --check    # validate the notes, write nothing
bun examples/joplin-exporter/export.ts --serve    # serve http://127.0.0.1:41190/cfp-data.json
```

`--serve` uses the extension's default data URL and exports again on every request, so **Reload data** in the sidebar picks up note edits right away.

`pnpm test:examples` runs the parser tests against the notes in `fixtures/`.

## Note format

Tag exactly one note `cfp-profile` and one note per talk `cfp-talk`.

Each `##` heading is a field. Its key is the heading lowercased with non-alphanumeric runs turned into `_`, so `## Speaking History` becomes `speaking_history`. `###` headings under a field are variants, and the first one is the default. A field with no `###` has one variant named `default`. Add `(first person)` or `(third person)` to a variant heading to set `person`. Without it, the exporter guesses from the text.

```markdown
## Bio

### Full (third person)

Robin Example is a Staff Widget Engineer at Example Corp. ...

### Short (first person)

I build widgets.
```

`## Contact`, `## Headshots`, `## Links` (profile) and `## Meta` (talk) are `- key: value` lists instead of text.

A talk note needs:

- `## Meta` with an `id` in kebab-case. `status: retired` hides the talk by default. `level` defaults to `Intermediate`, `format` to `Talk` and `language` to `English`.
- `## Title`
- `## Abstract`

Other fields such as `## Outline`, `## Takeaways` and `## Pitch` are optional.

`## References` and `## Private Notes` are never exported. Text before the first `##` is ignored.

Markdown becomes plain text for the form: emphasis markers are removed, links become `text (url)`, and list items keep their `- ` markers. The original Markdown stays in each variant's `markdown` field.

Errors leave a talk out of the export and the other talks still export. These cause an error: a missing title, abstract or id, a duplicate talk id, a `---` separator inside a field, and text between a field heading and its first variant heading. See `fixtures/` for complete examples, including a broken note.
