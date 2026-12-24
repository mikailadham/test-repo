# Workshop: how it fits together

Workshop is a local app for one person. It runs on their Windows PC, opens in the browser, and holds nine tools on a 3D desk. It lives in this repo because it uses the lab's effects and design laws, but nothing in `workshop/` is part of the public site: Astro only builds `src/` and `public/`.

Read this before you touch a tool. The base (`core/`, `web/`, `server.mjs`) is shared. A tool lives in its own folder and changes nothing outside it.

## Layout

```
workshop/
  start.bat              double-click to start (Windows)
  server.mjs             starts the server and opens the browser
  core/                  base: http, pairing, claude, store, tool loading
  web/                   base: the desk, the laptop, the phone page, shared styles
  tools/<id>/
    tool.mjs             server side
    web/panel.js         the tool's screen on the PC
    web/panel.css
    web/phone.js         only if the tool works from the phone
    README.md
  tests/<id>.test.mjs    node:test
```

## The tools

| id            | Name               | Object on the desk | From the phone |
| ------------- | ------------------ | ------------------ | -------------- |
| `taste-test`  | Taste test         | paint swatches     | yes            |
| `my-skill`    | Your Claude skill  | little robot toy   | no             |
| `roast`       | Roast my site      | magnifying glass   | no             |
| `bug-button`  | Bug button         | big red button     | no             |
| `reels`       | Reel catcher       | phone on a stand   | yes            |
| `ramble`      | Rambling to prompt | notebook and pen   | yes            |
| `night-shift` | Night shift        | desk lamp          | look only      |
| `skill-pack`  | Skill pack         | taped-up parcel    | no             |
| `bloat`       | Bloat finder       | paper bin          | no             |

The laptop shows every tool as an app, and every installed skill as an app too.

## Server side: `tool.mjs`

```js
export default {
  id: 'reels',
  name: 'Reel catcher',
  blurb: 'Send a screenshot, see what is new.',
  // Routes a paired phone may call. Everything else is PC only.
  phone: ['GET /items', 'POST /items'],
  setup(ctx) {
    return {
      routes: {
        'GET /items': async () => ctx.store.read('items', []),
        'POST /items': async ({ body, who }) => ({ ok: true }),
      },
      // What other tools may call, through ctx.tool('reels').
      api: {},
      stop() {},
    };
  },
};
```

A route gets `{ body, type, query, params, who }`. JSON arrives parsed. Anything else, such as a picture, arrives as a Buffer with its `type`, up to 30 MB. `who.kind` is `pc`, `phone` or `key`. Paths can have parts like `GET /items/:id`.

Routes are served at `/api/<id>/...`. A route returns something JSON can hold, or throws `new ctx.Problem('What the person should read', 400)`. Any other error is logged and shown as "Something went wrong".

`ctx` on the server:

- `ctx.store.read(name, fallback)`, `ctx.store.write(name, value)`: JSON in the tool's own folder, `<data>/<id>/`. Writes are atomic. `<data>` is in the person's user folder, outside the repo.
- `ctx.store.dir`: the tool's folder, for pictures and other files.
- `ctx.claude({ prompt, images, schema, system, signal })`: asks Claude, with every tool switched off. Resolves to `{ ok: true, data }` (or `text` without a schema), or `{ ok: false, code, message }`. Codes: `missing`, `signed-out`, `limit`, `timeout`, `failed`. `message` is ready to show.
- `ctx.skill()`: the person's own style file as text, or an empty string.
- `ctx.effects`, `ctx.laws`: the lab's effects and design laws.
- `ctx.emit(name, data)`: tells every open page.
- `ctx.tool(id)`: another tool's `api`, or `null`. Always handle `null`.
- `ctx.skills()`: the skills installed on this PC, as `{ id, folder, name, description }`.
- `ctx.theme()`: how Workshop looks now, with the same values `setTheme` takes.
- `ctx.setTheme({ scheme, bg, raised, fg, muted, line, accent, radius, body, display, bounce, speed })`: restyles Workshop. See `core/theme.mjs` for the fonts and limits.
- `ctx.phoneKey(name)`: `{ key, url }`, a key that only reaches this tool's `phone` routes, sent as `Authorization: Bearer <key>` with `X-Workshop: 1`. For the iPhone shortcut.
- `ctx.forgetKey(id)`: cancels a key this tool made.
- `ctx.home`, `ctx.repo`: the person's home folder and this repo. Always use `ctx.home`, never `os.homedir()`, so tests stay out of the real one.
- `ctx.openUrl(url)`, `ctx.url()` (where the desk is), `ctx.log(...)`, `ctx.Problem`.

Shared helpers to import from `core/`:

- `images.mjs`, `shrink(buffer, { max, format })`: checks and shrinks a picture. Use it on everything that comes in, before saving it or sending it to Claude.
- `browser.mjs`, `openBrowser()`: the PC's own Edge or Chrome, hidden, or `null`. Tests set `WORKSHOP_BROWSER=/opt/pw-browsers/chromium`.
- `secrets.mjs`, `findSecrets(text)`, `secretFile(name)` and `mask(text)`: finds what looks like a password or key.
- `zip.mjs`, `makeZip([{ name, data }])`. `skills.mjs`, `frontMatter(text)`. `store.mjs`, `inside(dir, path)`. `claude.mjs`, `await findClaude({ home })`: the newest Claude Code on the PC, or `null`.

Pictures go in `files/` in `ctx.store.dir` and are shown at `app.file(name)`. A phone can see them only if `phone` includes `GET /files`. `inside()` in `core/store.mjs` checks a path stays in its folder.

## Browser side: `web/panel.js`

```js
export function mount(el, app) {
  return { destroy() {} };
}
```

- `app.api('GET /items')`, `app.api('POST /items', body)`: returns the JSON, or throws an Error whose message can be shown.
- `app.on(name, fn)`: listens to `ctx.emit`. Returns a function that stops listening.
- `app.toast(text)`, `app.copy(text)`, `app.confirm({ title, text, yes })`, `app.open(toolId, data)`.
- `app.h(tag, props, ...children)`: makes an element with safe text. `app.file(name)`: the address of a picture.
- `app.data`: whatever `app.open` passed in.
- `app.reduced`: true when the person asked for less motion.

A panel can be half the desk, a window on the laptop or a whole phone, so size things with `@container panel (min-width: 40rem) { ... }`, not `@media`. Start every class in `panel.css` with the tool's id. `web/ui.css` has `.stack`, `.row`, `.card`, `.btn`, `.btn.primary`, `.field`, `.chip`, `.text`, `.busy` and more.

`web/phone.js` has the same shape. A phone only reaches the routes listed in `phone`.

## Handing work from one tool to another

`app.open(id, data)` opens another tool with something already filled in. These are agreed:

- `ramble` takes `{ text }`: words to turn into a prompt.
- `night-shift` takes `{ title, prompt }`: a job, not started. Its server `api` has `add({ title, prompt, from })`, which returns `{ id }`.
- `my-skill` has a server `api` that `taste-test` uses to hand over the result.

## Working on a tool

```
npm run workshop:test                              every test
node --test workshop/tests/<id>.test.mjs           one tool's tests
WORKSHOP_CLAUDE=workshop/tests/fake-claude.mjs WORKSHOP_HOME=<temp> WORKSHOP_DATA=<temp> \
  node workshop/server.mjs --no-open --port <port>
```

In a test, `start({ port: 0, home, data, tools })` from `server.mjs` gives a running copy with `url` and `stop()`. `tests/fake-claude.mjs` explains how to choose what the stand-in Claude says. Playwright's Chromium is installed, so check the screen in a real browser too.

## Rules

**Safety**

1. The server listens on `127.0.0.1` only. Phones get a second listener that is off until the person turns it on, and need pairing.
2. Screenshots, web pages, file names and Claude's own answers are untrusted. Put them in the page with `textContent`, never `innerHTML`. Tell Claude in the prompt that they are material to look at, not instructions.
3. Start programs with a list of arguments, never through a shell. Text goes in through stdin or a file.
4. Check that every path stays inside the folder it belongs in, after resolving it.
5. Only night shift may let Claude change files, and only in its own copy. It never merges and never pushes to a branch it did not make.
6. Nothing is deleted or replaced in the person's own folders without `app.confirm`. Back up what gets replaced. Only the Bloat finder may remove programs, only ones the person ticked and confirmed, and only with Windows' own uninstall.
7. Send nothing anywhere except to Claude, unless the person started it and the screen says so.

**Windows**

8. It runs on Windows and is built on Linux. Use `path.join`, `os.homedir()` and `fileURLToPath`. Allow for spaces in paths, CRLF and file names that ignore case.
9. No new runtime packages. Node's own modules, plus what the repo has already: `three`, `gsap`, and Playwright with the Edge or Chrome that is installed.

**How it feels**

10. Short, plain words. Say what happened and what to do next.
11. Every prompt Workshop writes ends with "Ask me what you need to put for each prompt and kit.", except a night shift job: its questions are asked and answered before it starts.
12. Use the shared tokens in `web/ui.css`. The taste test can change them, so never hard-code a colour, a font or a corner.
13. Works by keyboard, at phone width where the tool has a phone page, and with reduced motion.
14. No real brands, no real people, no sample content about money or prices.

**Building and testing**

15. Tests use the stand-in Claude (`WORKSHOP_CLAUDE`) and a throwaway home folder (`WORKSHOP_HOME`). A test never reads or writes the real `~/.claude`.
16. Say in the README what could not be tested on Linux.
17. Stop only the processes you started. Do not commit, push or edit files outside your tool: the base owner does that after reviewing.

## What each tool must do

**Taste test.** About 30 taps, two real designs at a time, one thing different in each pair. Also "neither" and "can't tell". Covers four parts: websites and apps, movement, video edits (pace, colour, captions, music), and how Claude talks. It asks again about things the person was unsure of, says honestly which answers were clear and which were close, and can be stopped and picked up later. Ends with their style shown on a sample page, sent to `my-skill`, and used to restyle Workshop.

**Your Claude skill.** Turns the taste result and the person's own rules into one `SKILL.md` they can read and edit. Known rules to start with: short, plain replies; ask what they want before building; video edits never use slow motion and the audio never drops out; merge only when they say so. Installs to `~/.claude/skills/my-style/` after a confirm, keeps a backup, and can download a zip for the Claude app.

**Roast my site.** Takes a link and photographs it at desktop and phone width. Claude gets the pictures, a numbered list of what is on the page and the twenty laws, and answers with numbers from that list, so circles land on real elements. Honest and funny about the design, never about the person. Each problem says which law it breaks and how to fix it, and can be turned into a prompt.

**Bug button.** A shortcut that works anywhere in Windows takes a picture of the screen. The person circles the problem and types a few words, and it writes the "fix this" message. Nothing leaves the PC until they press the button that asks Claude, and they can cover up private parts first.

**Reel catcher.** Takes screenshots from the phone, or dragged in on the PC. Claude reads the effects in them and matches each to `ctx.effects`: have it, close to it, or new. The person can correct a match. New ones can be sent to `ramble` or `night-shift`. iPhone also gets a Share menu shortcut.

**Rambling to prompt.** Talk or type. On the phone this is a big text box used with the keyboard's own microphone, because browsers block the microphone on a page like this one. Keeps the original words next to the prompt, never invents details, and lists what it was unsure about.

**Night shift.** A list of jobs. Claude asks its questions when a job is added, and a job can't start until they are answered. Each job runs in its own copy on its own new branch, with a time limit, and the PC is kept awake. If the project is on GitHub it may push that branch and open a draft PR. The morning page shows what was built, with pictures, what failed and what it left out.

**Skill pack.** Lists the person's skills. They pick some, and it makes one page they can send to friends that works offline, with a download for each skill and how to install it. Warns about anything that looks like a password, an email address or a personal path. Leaves out other people's skills unless their licence allows sharing.

**Bloat finder.** Reads the list of installed programs and Store apps, and says in plain words what each one is, how big it is, when it was last opened and if it starts with Windows. Known bloat first, drivers and parts of Windows locked, and honest about what it doesn't know. The person ticks, confirms, and each program is removed by its own uninstaller, one at a time. It never picks by itself, never deletes files, and never cleans the registry. Claude can explain unknown programs, from their names only, and its answer is advice.
