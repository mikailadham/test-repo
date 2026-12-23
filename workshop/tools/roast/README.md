# Roast my site

Paste a link and get an honest, funny look at the design: what is good, what isn't, and how to fix it. Every problem has a circle on a picture of the page.

## How it works

- `look.mjs` opens the page in Edge or Chrome at desktop and phone width, scrolls through it and takes a picture of each screen.
- `eyes.mjs` runs inside the page and lists what can be seen, with its place, size and colours.
- `measure.mjs` checks the facts in code: contrast, tiny text, small tap targets, sideways scrolling, missing alt text and broken pictures.
- `judge.mjs` asks Claude for its opinion and checks the answer.
- `web/` is the screen. `save.js` draws the picture you can keep.

**Circles land on real things.** Claude only answers with numbers from the list. A number or a law that isn't real is dropped, and so is a problem with nothing left to point at.

**Facts and opinions stay apart.** Measured things have letters. Claude's opinions have numbers.

**The page isn't trusted.** It opens in a fresh browser with no logins. Nothing is clicked or sent. A page from the internet can't reach anything on this PC or the home network. Text on the page that gives orders is treated as text on the page.

## Data

In `roast/` in Workshop's data folder: `roasts.json` is the list, `roast-<id>.json` is one roast, and the pictures are in `files/<id>/`. The page's pictures and words go to Claude. Nothing goes anywhere else.

## Limits

- It takes up to 9 desktop pictures and 10 phone pictures. A longer page keeps its start and its end, and the result says the middle was left out.
- Pages behind a login can't be roasted.
- Text over a photo is only marked when it is clearly too faint, so a close call can be missed.
- The phone picture is desktop Edge or Chrome at phone size, not a real phone.

## Not tested

- Finding and starting Edge or Chrome on Windows. All of this ran with Chromium on Linux.
- Sites that block automatic browsers. They may show a check page instead of the site.
