# Your Claude skill

One file that tells Claude how you like things: how to talk to you, how your websites, apps and movement should look, and how to edit your videos. Claude reads it whenever you ask for a website, an app, a video edit or a prompt.

It works before the taste test, with the rules you already gave and a few suggestions. The taste test then adds your colours, fonts, timings and editing style.

## Using it

- Untick a rule to turn it off. "Reword" changes it. "Add a rule" adds your own.
- Rules from the taste test are firm when your answers were clear. When you only leaned that way, they start with "Usually".
- If you take the test again, your own words stay. Where the new test disagrees with something you changed, it shows you both and you choose.
- Suggestions are marked. Any answer in the test replaces them.
- If the test disagrees with something you told Workshop, a clear answer wins and a close one doesn't. You see a note either way, with a button to switch.

**Install it** puts the file in `.claude/skills/my-style/SKILL.md` in your user folder, where Claude Code finds it. It always asks first. Changing a rule here doesn't change the installed file until you press "Update it".

**Download for the Claude app** makes `my-style.zip`. In the Claude app, open Customize, then Skills, press the plus button and choose "Upload a skill". The app keeps its own copy, so upload it again after you change your rules.

## What it won't do

- It never replaces a file you haven't been told about. If the file changes between your "yes" and the install, it stops and asks again.
- If there is already a `my-style` skill that Workshop didn't make, it says so. You can copy its rules in here first.
- If you or Claude edited the installed file, "Bring the changes in" adds those changes to your rules so the next install keeps them.
- It only ever writes `SKILL.md`. Other files in that folder stay as they are.
- If the `my-style` folder is a shortcut to somewhere else, it leaves it alone.

Every version it replaces is kept under "Older versions", and you can put one back.

To remove the skill completely, delete the `my-style` folder.

## Files

| File           | What it does                                                             |
| -------------- | ------------------------------------------------------------------------ |
| `rules.mjs`    | the starting rules, the rules each taste answer makes, and the file text |
| `tool.mjs`     | saves changes, installs, keeps older versions, makes the zip             |
| `web/panel.js` | the screen                                                               |

In `my-skill/` in Workshop's data folder, `rules.json` has your changes, `taste.json` the last taste result, `installed.json` what was last installed, and `backups/` the older versions.

Other tools can call `ctx.tool('my-skill').setTaste(result)` and `.text()`.

## Not tested on Linux

- Installing on Windows itself, including when a virus scanner is holding the file. It tries again for a second or so.
- Uploading the zip to the Claude app, and which rules Claude picks up in a real chat.
