# Workshop

Nine tools on a 3D desk. It runs on your PC and uses your own Claude plan. Nothing in this folder is part of the public site.

[The guide](guide/workshop-guide.pdf) goes through everything, with pictures.

## Install it

Run `Workshop-Setup.exe`. Windows warns about it, because the file isn't signed: press **More info**, then **Run anyway**. Workshop then has its own window and icon, and nothing else needs installing. Closing the window stops it.

## Or start it from this folder

1. Install [Node.js 22](https://nodejs.org) if you don't have it.
2. Double-click `workshop/start.bat`. The first time takes a minute, because it downloads what it needs.
3. Your browser opens on the desk. Keep the black window open while you use it, and close it to stop.

Then press **Set up**. It checks that Claude Code is installed and signed in, and shows you what to do if it isn't. Claude Code is separate from the Claude app.

You can also run `npm run workshop`.

## The tools

| On the desk      | Tool               | What it does                                                  |
| ---------------- | ------------------ | ------------------------------------------------------------- |
| Paint swatches   | Taste test         | Shows you pairs of designs and learns what you like           |
| Robot            | Your Claude skill  | Turns your taste and your rules into a skill for Claude       |
| Magnifying glass | Roast my site      | Photographs a page and circles what to fix                    |
| Red button       | Bug button         | You circle what's broken, it writes the fix message           |
| Phone            | Reel catcher       | Reads screenshots of effects and tells you which ones are new |
| Notebook         | Rambling to prompt | Turns a long ramble into a clean prompt                       |
| Lamp             | Night shift        | Does jobs while you sleep, in copies, never merged            |
| Parcel           | Skill pack         | Makes one page of your skills to send to friends              |
| Paper bin        | Bloat finder       | Finds programs you don’t need, and removes the ones you tick  |

The laptop has all of them as apps, plus every Claude skill installed on your PC.

## Your phone

In **Set up**, press **Add a phone** and scan the code. Your phone and PC have to be on the same Wi-Fi.

- Nothing can reach Workshop from outside your PC until you do this.
- Each code works once and runs out in 5 minutes. You can forget a phone at any time.
- A paired phone can only use the tools that have a phone page.
- Phones are off each time Workshop starts. Tick the box in **Set up** to have them on by themselves. The iPhone Share menu needs that.
- What goes between your phone and PC is protected by your Wi-Fi password, not by https. Turn phones off on Wi-Fi you share with strangers.

## Where things are kept

Everything you make is in `AppData\Local\Workshop` in your Windows user folder. **Set up** shows the full path. It's outside this project, so it's never uploaded and you can update or download the project again without losing it. Delete that folder to start fresh.

Workshop only sends things to Claude, through your own Claude Code. The exceptions are ones you start yourself: roasting a page opens that page, night shift can upload a draft to GitHub if you let it, and a program you remove may open its own website.

## Not tested yet

The tests run on Linux in Chromium and on Windows in Edge or Chrome. The installer, the window and the bug button’s shortcut are tried on a real Windows PC too. The tests use a stand-in for Claude. The real Claude was tried once or twice, on Linux, in Reel catcher, Rambling to prompt, Roast my site, Bug button and Night shift. These still need a real try:

- The real Claude Code on Windows.
- `start.bat`, keeping the PC awake for a whole night shift, and opening folders.
- A real iPhone and a real Android phone on home Wi-Fi, and the iPhone Share menu.
- How smooth the desk is on a real graphics card.
- A draft uploaded to GitHub by night shift.
- Removing real programs with the Bloat finder. Its tests remove a dummy program and a dummy app on a real Windows PC.

To check the bug button's shortcut by itself, run this in PowerShell from the project folder:

```
powershell -ExecutionPolicy Bypass -File workshop\tools\bug-button\helper.ps1 -SelfTest
```

## Working on it

`app/` turns Workshop into the Windows app. `main.cjs` is the window. It starts the same `server.mjs` with a copy of Node that comes along, and has no other powers over the pages. `pack.mjs` gathers the files and makes the installer, on Windows:

```
npm ci
cd workshop/app
npm ci
npm run pack         makes out/Workshop-Setup.exe
npm start            opens the app without installing it
```

GitHub does this for every pull request that touches Workshop. It installs the result on a real Windows PC, opens every tool, closes it and removes it (`app/try.mjs`). The installer and the screen pictures are attached to the run. The version number is in `app/package.json`.

`node workshop/guide/make-guide.mjs` makes the guide again from `guide/guide.html`.

```
npm run workshop:test    the tests
npm run workshop:lab     refreshes lab.json after the lab's effects or laws change
```

[CONTRACT.md](CONTRACT.md) has the rules every tool follows. `desk/make-desk.py` models the desk in Blender and bakes its light.
