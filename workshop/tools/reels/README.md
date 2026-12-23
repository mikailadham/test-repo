# Reel catcher

Screenshots of effects go in. Each effect comes out as "have it", "close to it" or "new".

## How it works

- `tool.mjs` keeps the pictures, the batches and the settings.
- `read.mjs` asks Claude what is in the pictures and checks the answer. An id that isn't in `ctx.effects` never gets through: that effect becomes "new" and "not sure".
- `catalogue.mjs` keeps each different effect once. Batches point to it, so a correction shows everywhere and holds the next time the effect turns up. The wish list is the new ones in it.
- `web/shared.js` sends pictures and puts chosen effects into words for `ramble` and `night-shift`.
- `web/shortcut.js` is the guide for the iPhone Share menu.

Long batches are read six pictures at a time. The same picture is only kept once, even when its hidden details differ. Reading starts when the page says it has sent everything. The Share menu can't say that, so its pictures are read after five quiet seconds.

## The iPhone key

`POST /shortcut` makes a key with `ctx.phoneKey`. It can call `POST /items` and nothing else: it can't see pictures or lists. The key is held in memory for 15 minutes so a paired phone can copy it, and it is never written to disk. Cancelling it uses the base's `DELETE /api/_/phones/:id`.

## Data

In `reels/` in Workshop's data folder: `batches.json`, `known.json`, `settings.json`, `shortcuts.json`, and the pictures in `files/`.

## Not tested

- **The iPhone shortcut on a real iPhone.** The steps marked "Matches Apple's own guide" were checked against Apple's Shortcuts guide. The words on screen for headers, the notification and the permission questions were not.
- Real iPhones and Android phones. Phone pages were tested in a phone-sized Chromium.
- Windows: dropping files from Explorer, and pasting from the Snipping Tool.
- iPhone photos in HEIC. Screenshots are PNG and work. A HEIC photo sent from the Share menu is turned down with a message.
