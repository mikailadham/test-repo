# 44 · Eyes that follow you

Friendly made-up creatures, drawn in SVG, whose pupils follow the cursor inside the whites of their eyes. They blink now and then (each one on its own), squint when the cursor comes very close, go wide-eyed with an "o" mouth when you click, lean a little toward what they're watching, and doze off with floating Z's when left alone, waking with a start when you move. With the keyboard they look at whatever has focus, and in a text field they follow the caret as you type. A creature with paws covers its eyes while a password field has focus, and peeks if "show password" is ticked.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import FollowEyes, { type CreatureSpec } from '../components/follow-eyes/FollowEyes';
const pim: CreatureSpec = {
  name: 'Pim',
  body: 'blob',
  color: '#b8a4ff',
  top: 'antennae',
  eyes: 2,
  cheeks: true,
  feet: true,
};
---

<FollowEyes client:visible creatures={[pim]} dozeAfter={8}>
  <h2>Pim looked everywhere for this page.</h2>
</FollowEyes>

<!-- A crowd, described once for screen readers -->
<FollowEyes client:visible creatures={crowd} label="Twelve small creatures watching the cursor" lean={8} />

<!-- Sign-in: wrap the password field (and its checkbox) in data-fe-cover -->
<FollowEyes client:visible creatures={[{ ...bo, paws: true }]} surprise="self">
  <form>
    …
    <div data-fe-cover>
      <input type="password" data-fe-secret />
      <label>
        <input type="checkbox" data-fe-show /> Show password
      </label>
    </div>
  </form>
</FollowEyes>
```

Lay the creatures out with CSS on `.fe-stage` (they're plain SVGs that fill their width). Children go after the stage.

### A creature

`CreatureSpec` (in `creatures.ts`): `name`, `body` (`blob`, `bean`, `ghost`, `box`, `pear`, `drop`), `color`, `belly`, `eyes` (1, 2 or 3), `eyeSize`, `top` (`ears`, `antennae`, `horns`, `sprout`, `tuft`), `accent` (antenna tips, horns), `mouth` (`smile`, `grin`, `tooth`), `cheeks`, `spots`, `feet`, `paws`, and `describe` for the accessible description.

## Props

| Prop         | Default           | What it does                                                                              |
| ------------ | ----------------- | ----------------------------------------------------------------------------------------- |
| `creatures`  | (required)        | One or more creatures.                                                                    |
| `label`      | none              | One description for the whole group (each creature is then hidden from readers).          |
| `dozeAfter`  | `14`              | Seconds with nothing happening before they doze off. `0` = never.                         |
| `blinkEvery` | `4.5`             | Average seconds between one creature's blinks. `0` = never.                               |
| `squint`     | `1.6`             | Squint when the pointer is within this many eye-widths of an eye. `0` = never.            |
| `lean`       | `4`               | Degrees the body leans toward what it's watching.                                         |
| `surprise`   | `page`            | What makes them jump: a click anywhere (`page`), only on the element (`self`), or `none`. |
| `watchFocus` | `true`            | Look at whatever gets keyboard focus on the page (and the caret in text fields).          |
| `cover`      | `[data-fe-cover]` | While focus is inside a match, creatures with paws cover their eyes.                      |

## How it works

- **The eyes**: each eye is a white ellipse clipped to itself, with the pupil, an upper lid and a lower lid inside the clip. The lids are ellipses in a slightly darker body colour, with a darker edge, that slide down and up; the curve of their edge reads as an eyelid. Blink, squint, sleep and peek are just lid positions.
- **Following**: each frame reads where every eye is on screen first, then writes. The pupil moves toward the target, further the further away the target is (an easing curve, so close up they look almost straight at you, and both eyes converge), and is kept inside the white. The most recent of pointer and keyboard focus wins.
- **Surprise** is a little spring on the eye size (and the pupils shrink); with reduced motion it's a plain step.
- **The loop only runs while something moves**: pointer moves, a blink, a lid closing, a spring settling. It stops a few frames after everything is still, and doesn't run off screen. Blinks and dozing are timers; the Z's and the sleepy breathing are CSS animations.

## Behaviour

- **Touch:** they follow your finger while it's down, then look ahead again. A tap makes them jump.
- **Keyboard:** focus a field or button and they look at it; type and they read along.
- **Reduced motion:** the eyes still follow (it's direct manipulation) but without easing; no random blinking, no springy surprise (it switches), no lean, and dozing closes the eyes without animating the Z's or the breathing.
- **No JS:** the creatures look straight ahead. Everything else on the page works as normal (the "show password" checkbox only switches the field with JS).

## Sound

A blink gives a tiny tick (`anima/tick`, quieter for small creatures); a click a short springy boing (`ai-studio/boing`, pitched up). Dozing breathes in and snores softly every few seconds (`follow-eyes/breath`, `follow-eyes/snore`), and waking up gives a little chirp (`follow-eyes/hm`). Covering the eyes is a soft cloth rustle (`components/petal-1`, `petal-2` to uncover) and a peek a small blip (`anima/bind`).
