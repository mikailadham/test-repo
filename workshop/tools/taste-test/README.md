# Taste test

Two designs at a time. Tap the one you like. After 32 taps it knows your style, says how sure it is, and gives the result to Your Claude skill.

You can stop at any time and carry on later, on the PC or the phone. Every tap is saved.

## Using it

- Tap a design, or press the left and right arrow keys.
- "Neither" (up arrow) and "Can't tell" (down arrow) are real answers. Things you weren't sure of come back in a different design.
- "Undo" (Backspace) goes back one tap, as often as you like.
- "Hint" says what is different in this pair.
- In the music pair, sound only plays after you press "Hear it".

At the end you see a sample page in your style and three lists: **Clear**, **Leaning** and **Too close to call**. "Make Workshop look like this" restyles Workshop, and "Put Workshop's look back" returns it to how it was before.

If your answers look like random tapping, it says so and doesn't change your Claude skill. You can still hand the result over yourself.

## How it decides

No Claude here, only sums, so the same answers always give the same result.

- Every topic is asked once. The other taps go to the topics where another answer tells it the most.
- For each topic it works out how likely each choice is to be your favourite. It also works out how steady you are, from pairs that come back.
- **Clear** means you picked it at least twice, in different designs, and hardly ever went against it. **Leaning** means you picked it, but not enough to be sure. Anything else is **too close to call** and Claude is told not to assume.
- Which design goes on which side is random. Always tapping the same side counts as not looking.

In tests with made-up people, someone with fixed tastes never got a wrong "clear" answer. Someone picking at random from all four buttons is always told it is unclear. Someone who tosses a coin between the two designs is told so almost nine times in ten, because a coin sometimes looks steady by luck.

## Files

| File                           | What it does                                                    |
| ------------------------------ | --------------------------------------------------------------- |
| `topics.mjs`                   | what is asked, and the choices                                  |
| `engine.mjs`                   | picks the next pair and scores the answers                      |
| `style.mjs`                    | turns answers into colours, fonts, sizes and timings            |
| `talk.mjs`                     | the replies in the "How Claude talks" part                      |
| `web/scenes.js`, `scenes.css`  | the designs                                                     |
| `web/moves.js`                 | movement                                                        |
| `web/clips.js`, `web/sound.js` | the car edits, and the two pieces of music                      |
| `web/sample.js`                | the page at the end                                             |
| `web/play.js`                  | the test itself, on both the PC and the phone                   |
| `art/`                         | the program that draws the pictures. Only needed to change them |

All pictures, clips and sounds are made here. There are no real cars, photos, people or songs in them.

Your answers are in `taste-test/` in Workshop's data folder: `run.json` is the current test and `before.json` is the last finished one.

### Drawing the pictures again

It needs a C++ compiler. From `art/`:

```
g++ -O3 -march=native -ffast-math -o render render.cpp
./render still 0.5 960 720 200 out/still.pfm
node bake.mjs out
```

The words after `render` are the scene, the moment from 0 to 1, the width, the height, how many rays per dot, and the file. Shots are 576 by 324 and need every frame, named like `sweep-00.pfm`. `bake.mjs` lists how many frames each shot has.

## Not tested on Linux

- Real phones. It was checked in Chromium at phone size, not in Safari on an iPhone or Chrome on Android. Try the movement, the car clips and the sound on yours.
- How the music sounds through real speakers. An iPhone may keep it quiet when its silent switch is on.
- Edge and Chrome on Windows.
