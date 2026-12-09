# 08 · Book flip

A case study shown as a book. Drag a page, tap either side, use the buttons, or focus the book and press ← →. Two pages side by side on desktop, one at a time on phones.

## Use it

```astro
---
import BookFlip, { type BookPage } from '../components/book-flip/BookFlip';
const pages: BookPage[] = [
  { type: 'cover', kicker: 'Case study', title: 'Northbound', image: { src, alt } },
  { type: 'text', heading: 'The brief', body: ['…'] },
  { type: 'image', image: { src, alt }, caption: '…' },
  { type: 'end', heading: 'Thanks for reading', link: { href: '/work/next', label: 'Next →' } },
];
---

<BookFlip client:visible label="Northbound case study" pages={pages} />
```

## Props

| Prop         | Default    | What it does                                        |
| ------------ | ---------- | --------------------------------------------------- |
| `pages`      | (required) | Cover, text, image and end pages, in reading order. |
| `label`      | (required) | The book's name for screen readers.                 |
| `duration`   | `0.9`      | Seconds per page turn.                              |
| `breakpoint` | `760`      | Below this width (px), one page at a time.          |

## How it works

- CSS 3D: each sheet has a front and back face and rotates around the spine. The browser draws the perspective, GSAP drives the angle.
- Shading darkens a page as it lifts and lightens it as it lands. Stacking order swaps when a page passes the middle.
- Drag: a slow drag lands on whichever side the page is past, a quick flick turns it.
- Closed, the cover is centred. At the end, the back page is.
- Text sizes use container units, so the layout scales with the book.

## Behaviour

- **Keyboard:** ← → when the book is focused, plus the buttons. Hidden pages are `inert`, so Tab only reaches what's visible. Page changes are announced.
- **Touch:** swipe sideways to turn. Vertical scrolling still works.
- **Reduced motion:** pages turn instantly.
- **No JS:** the pages show as a plain stack.

## Known limits

- A turning page stays flat (a hard flip). A real paper curl is the v2 stretch in the plan.
- Page content is limited to the four page types.
