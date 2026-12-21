# Prompt builder

The page at `/build`. Pick effects from the lab, say what you're making, and it gives you two things:

- **A prompt for Claude.** It names each effect and where its code is, says how to set up the project (a new Astro + React site, an existing project or plain HTML), points Claude at the design-laws skill, and keeps the components' behaviour (reduced motion, touch and keyboard, fallbacks, sound off until tapped). Every prompt ends with "Ask me what you need to put for each prompt and kit.", so Claude asks what to put in before it builds.
- **A kit**, `lab-kit.zip`, packed in the browser:
  - `PROMPT.md`, the same prompt.
  - `lab-kit/src/…`, each effect's folder and every file it imports from outside it, byte for byte as in this repo. Every kit is tested to bundle on its own.
  - `lab-kit/examples/`, the lab's demo page for each effect (they import lab-only files, so they're for reference).
  - `lab-kit/public/…`, the videos and baked images the effects need, and with sound on, the sound kit, the sounds the effects play and `CREDITS.md`.
  - `lab-kit/README.md`, what to install (versions pinned from the lab) and what the base layout needs.
  - `.claude/skills/design-laws/SKILL.md`, where Claude Code finds the skill.

Choices live in the address (`#e=burst,glitch&what=…`), so **Copy link** shares them.

## How it's made

- `src/data/kit.ts` works out at build time what each effect needs: it follows relative imports out of the component's folder, finds the sounds its code plays and the files it uses from `public/`.
- `src/pages/kit/files/[...file].ts` serves each source file as plain text at `/kit/files/<repo path>.txt`, so the browser can fetch it.
- `prompt.ts` writes the prompt, the kit's README and the plan of what goes in the zip. It's plain functions, no DOM.
- `zip.ts` writes the zip (deflated where that helps, using the browser's `CompressionStream`).
- `PromptBuilder.tsx` is the page itself.

The site can't run Claude for you: it's static, so that would need a server and an API key. Paste the prompt into Claude Code in the folder where you unzipped the kit, or attach the zip in the Claude app.
