# Bloat finder

Finds programs you don’t need, says what each one is, and removes the ones you tick.

1. Press **Look at my programs**. This only reads. It takes up to a minute.
2. Go through the list. Each program has its size, when you last opened it, if it starts with Windows, and how much memory it’s using now.
3. Tick what should go, press **Remove them**, and say yes. Nothing is ticked for you.

The list has four parts:

| Part                            | What’s in it                                                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| You can probably remove these   | Adverts, trials, old things that no longer work, add-ons that came with another download  |
| Keep these only if you use them | Fine for some people, not needed by others                                                |
| Workshop doesn’t know these     | Mostly programs you put there yourself. Claude can say what they are, if you ask it to    |
| Leave these alone               | Windows, drivers and shared parts. They have no tick box, and the server refuses them too |

**I use this** keeps a program out of the list from then on. **Starts with Windows** turns startup items off without removing them, with the same switch as Task Manager.

## How it removes things

- Store apps go straight away, only for you and not for other people on the PC. **Get it back** opens their page in the Microsoft Store.
- Other programs open their own uninstaller, one at a time. Windows may ask for permission first. Workshop waits until the program has left Windows’ list, so "Removed" means it’s gone.
- It never deletes files itself, never cleans the registry and never touches Windows services. Those are the things that break PCs.
- Something from an old look, or with another name than before, isn’t removed. Everything is looked up again first.

## What leaves the PC

Nothing, unless you press **Ask Claude what they are**. Then the names and makers of the programs Workshop doesn’t know go to Claude, and nothing else. Claude’s answer is only advice: it can’t tick, remove or lock anything.

When you last opened something comes from Windows’ own record on your PC. Not everything is in it, so no date doesn’t mean never.

Phones can’t use this tool.

## The files

- `scan.ps1` looks, and only looks.
- `act.ps1` does one thing: remove one app, start one uninstaller, turn one startup item on or off, or open a page in Windows settings.
- `catalogue.mjs` is what Workshop knows about common programs. The first rule that fits decides.
- `read.mjs` turns what Windows says into the list. `explain.mjs` is the question for Claude.

## Not tested

The tests remove a dummy program and a dummy Store app on a real Windows PC. These still need a real try:

- An uninstaller that needs permission from Windows, and saying no to that question.
- Real bloat, with uninstallers that try to talk you out of it.
- Opening the Microsoft Store with **Get it back**.
- The real Claude, with the names from your own PC.
