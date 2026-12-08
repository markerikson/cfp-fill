# CFP Fill

A browser extension that fills conference Call-For-Papers forms from a JSON file of your speaker profile and talks. It runs in a sidebar in Firefox and Chrome. It works on ordinary HTML forms and on Google Forms.

CFP Fill never submits a form, or clicks buttons or links - it's solely focused on filling fields with the same bio and talk details you have to write or paste in every time. It fills fields, highlights what it changed, and leaves the review and the submit button to you. 

(and sorry, it doesn't write the talks or abstracts for you either! 🤣)

![CFP Fill sidebar next to a Google Form with filled fields outlined](docs/screenshot.png)

## What it does

1. Load your data: a `CfpData` JSON file with your contact details, links, headshots, bios and talks. Each text field can have several variants: a long and a short abstract, a third-person and a first-person bio.
2. Pick the talk you're submitting.
3. **Scan page** finds the form fields and reads their labels, descriptions, character limits and options.
4. Label rules map each field to a value: "Short Bio (3 - 5 sentences, third person)" gets the third-person bio variant closest to 3-5 sentences, "Talk Title" gets the talk title, and so on.
5. The review table shows each field, the value it will get and the character count against any limit. You can change the value or variant per field, copy it to the clipboard, or leave the field empty. Yes/No questions, file uploads and event-specific questions show up under **Needs attention**.
6. **Fill** writes the values into the page and outlines each filled field.
7. You read the form and submit it yourself.

**Remember changes for this page** saves the values you picked by hand for that form URL. The next scan of that form reuses them. You can list, delete, export and import saved mappings on the options page.

## Install

Requires Node and pnpm.

```sh
pnpm install
pnpm build            # Chrome: .output/chrome-mv3
pnpm build:firefox    # Firefox: .output/firefox-mv2
```

**Chrome:** open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and choose `.output/chrome-mv3`. Click the toolbar icon to open the side panel.

**Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and choose `.output/firefox-mv2/manifest.json`. Click the toolbar icon to toggle the sidebar. Temporary add-ons are removed when Firefox restarts. To keep it installed, sign it as an unlisted add-on with `web-ext sign --channel unlisted` (needs AMO API credentials and your own add-on ID in `wxt.config.ts`).

`pnpm dev` and `pnpm dev:firefox` start a browser with the extension loaded and reload it on changes.

## Your data

The format is defined in [`src/schema.ts`](src/schema.ts), with a generated JSON Schema in [`schema/cfp-data.schema.json`](schema/cfp-data.schema.json) (`pnpm schema` regenerates it). [`fixtures/cfp-data.json`](fixtures/cfp-data.json) is a complete invented example.

You write the JSON yourself or generate it from wherever you keep your speaker material. [`examples/joplin-exporter`](examples/joplin-exporter) is an exporter that builds it from tagged Joplin notes.

In short:

- `profile.contact`: `name`, `email`, `company`, `role`, `location`, `country`, `pronouns`, `gender`, `phone`, `diet` (dietary needs or allergies), `tshirt` (size, matched to the closest option in a dropdown), plus any other keys you want. A form question with no matching key is left for you to answer.
- `profile.links`: `bluesky`, `twitter`, `github`, `blog`, `linkedin`, `talks` (a page listing your past talks), plus others.
- `profile.headshots`: named image URLs. The first one is the default.
- `profile.fields`: text fields such as `bio`, `speaking_history`, `credentials`, `fun_facts`.
- `talks[]`: each has an `id`, `title`, optional `status: "retired"`, `meta` (`level`, `format` such as Talk or Workshop, `type` such as Deep dive or Case study, `language`, `video`) and text fields such as `abstract`, `outline`, `takeaways`, `pitch`.

A text field holds one or more variants:

```json
"bio": {
  "variants": [
    { "name": "Full", "person": "third", "text": "..." },
    { "name": "Short", "isDefault": true, "person": "third", "text": "..." }
  ]
}
```

When a form gives a character limit, CFP Fill picks the longest variant that fits. When the label asks for a number of sentences or words, it picks the closest match. "Short" or "brief" picks the shortest, and "third person" or "first person" filters by `person`. Otherwise it uses the default variant.

### Loading it

Open the options page (the **Options** link in the sidebar) and use one of:

- **Paste JSON**
- **Import a file**
- **Fetch from a URL**: defaults to `http://127.0.0.1:41190/cfp-data.json`. Serve the folder with your export, for example `python -m http.server 41190 --directory out`, and click **Reload data** in the sidebar after you regenerate it.

The data stays in the extension's local storage. Nothing is sent anywhere.

## Espanso snippets

For forms the extension can't reach, you can generate [Espanso](https://espanso.org) text-expansion snippets from the same file. Requires [Bun](https://bun.sh).

```sh
pnpm espanso path/to/cfp-data.json --out cfp.yml
```

This writes one snippet per value: `:bsky`, `:gh`, `:blog`, `:talks`, `:headshot`, `:bio-short`, `:bio-medium`, and per active talk `:<id>-title`, `:<id>-abs-long`, `:<id>-outline` and so on. Copy `cfp.yml` into your Espanso match folder (`espanso path` shows where it is).

## Development

```sh
pnpm test        # Vitest with happy-dom
pnpm typecheck
```

`fixtures/forms/` has a saved copy of a public Google Form and a plain HTML form covering the label sources the scanner handles. The fill tests run Fill on every fixture and fail if a submit event fires or any button or link is clicked.

## License

MIT
