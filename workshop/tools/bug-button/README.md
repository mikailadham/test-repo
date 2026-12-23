# Bug button

Press a shortcut anywhere in Windows, circle what is broken, type a few words, and get a clear message that asks for the fix.

## How it works

- `helper.ps1` is a small Windows script. It holds the shortcut and takes the picture.
- `helper.mjs` starts it, talks to it one line at a time, and starts it again if it falls over. After a few falls it stays off and the screen says so.
- `picture.mjs` paints over private parts and draws the circles.
- `write.mjs` asks Claude for the parts of the message, then puts the message together.
- `web/editor.js` is the drawing. It works with a mouse, touch or a keyboard.

**The shortcut.** Ctrl + Alt + B to start with. If another program has it, the screen says so. When you change it, the old one is kept until the new one works. Windows tells the script when that one shortcut is pressed. The script can't see any other key, and nothing about keys is written down.

**It stops with Workshop.** The script ends when Workshop closes, and also when Workshop is killed.

**Private parts.** A cover replaces the pixels, and the picture from before is deleted. This happens before Claude gets anything, and also when you choose "Later", go back to the desk or close the tab. Until then the whole picture is on this PC. Pictures you don't finish are deleted after a week, the next time Workshop starts.

**Nothing goes to Claude before you press the button.** It gets the picture with the covers painted in, a close-up of each circle, and your words.

**No made-up causes.** Claude is told to write what can be seen and what you said. It isn't checked by code, so read the message before you use it.

**Not on Windows, or the script isn't allowed?** Paste, drop or choose a picture. The big button then uses the browser's own screen sharing.

## Data

In `bug-button/` in Workshop's data folder: `bugs.json`, `settings.json`, and the pictures in `files/`. Screen pictures pass through `incoming/` and are deleted from there.

## Checking the script on Windows

```
powershell -ExecutionPolicy Bypass -File workshop\tools\bug-button\helper.ps1 -SelfTest
```

It takes one picture, takes and lets go of a shortcut, prints what happened as JSON, deletes the picture and ends. `ok` says if it all worked. On Windows, the tests run it too.

## Not tested

There was no Windows here. The script was checked by compiling it against .NET Framework 4.8, and by running it on Linux with stand-ins for the Windows parts. Still to try on a real PC:

- The real shortcut and real screen pictures.
- Two or more screens, and screens at different sizes in Windows settings.
- Antivirus programs, and work PCs that block scripts.
- Films and other protected windows. Windows may show those as black.
- The browser's screen sharing, and "Copy picture" into other apps.
