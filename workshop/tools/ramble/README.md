# Rambling to prompt

Talk or type, however it comes out, and get a clear build prompt with nothing made up.

## How it works

- `tool.mjs` keeps each ramble in its own file and saves while they type.
- `write.mjs` asks Claude for the parts of the prompt, then builds the text itself. It adds the last line, once.
- `web/panel.js` is the page. The phone uses the same one.

**Nothing made up.** For each line, Claude has to copy the words it came from. The code looks for those words in the ramble, the answers, the style file and the prompt before it. A line it can't place is marked, with a button to take it out. This catches a line without a source. It can't prove that a line with a source says the right thing, so their own words stay next to the prompt.

**Nothing lost.** Words are saved on the PC, and kept on the device until the PC has them. When one page is changed on two devices, both versions are kept. Wiping most of a long page by accident can be undone.

**Night shift** gets the prompt without the last line, because it asks its own questions first.

## Talking

The page never uses the browser's speech service. Phones use the microphone on their keyboard. On Windows, Windows + H types what you say, and Microsoft's own page says it needs the internet and sends the voice to Microsoft, so the screen says that too.

## Data

In `ramble/` in Workshop's data folder: one `r-<id>.json` for each ramble.

## Not tested

- Windows + H, and the microphone on real iPhone and Android keyboards.
- Where the microphone sits on the keyboard can differ between phones.
