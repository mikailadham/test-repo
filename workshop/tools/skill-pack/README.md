# Skill pack

Pick some skills and get one HTML file to send to friends. It works offline and has a zip of each skill inside it.

## How it works

- `tool.mjs` checks each skill, keeps the person's answers and makes the page.
- `lib/read.mjs` reads every file and finds what someone may not want to send: keys, passwords, email addresses, phone numbers and folders with their name in them.
- `lib/licence.mjs` works out who made a skill and whether its licence lets people share it.
- `lib/page.mjs` writes the page.

**Nothing private by accident.** Each thing that's found blocks the skill until it's fixed, its file is left out, or the person says it's fine. Everything is read again when the page is made, so a file that changed after it was checked is asked about again. Files that can't be read from here, such as a PDF or another zip, are asked about as well.

**Other people's skills.** They only go in with a licence that allows sharing. The licence file always comes along, and `CREDITS.txt` says who made it. When there's no telling, the person is asked.

**A skill's text is never trusted.** All of it goes in as plain text. The page allows one script, by its fingerprint, and can't load or send anything.

## Data

In `skill-pack/` in Workshop's data folder: `skills.json` for the answers, `last.json`, the finished pages in `pages/` and a picture of the last one in `files/`.

## Limits

- The scan catches most keys, not all of them. Names of people and home addresses aren't looked for.
- Files over 5 MB and links to other places are skipped. The screen lists them.
- Licences are matched by their usual words. It isn't legal advice.

## Not tested

- Adding a zip to the real Claude app. The steps follow Anthropic's help page, and the buttons there can move.
- Opening the page in Safari, or from inside a chat app on a phone.
- Zips were opened with `unzip` on Linux, not with Windows Explorer.
