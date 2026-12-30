# DESIGN.md — the api.qa site

The interface design. **Not** the root `DESIGN.md`, which is the architecture and
threat model. `docs/new-site.md` says how the site is built and what turns on when.

When the code and this file disagree after a change, fix the code, or change this
file on purpose.

## The idea

**A grade you can check.** The letter is printed with the requests and answers it
was judged from, the seal is drawn from the report's own fingerprint, and the box
next to the card shows the exact text `curl` gets. Show the evidence. Don't
decorate it.

It's a sibling of apis.ax: same two materials, type and parts, with one thing of
its own, the grade colors.

## Rules

- **Every page works before any script runs.** The Worker sends finished HTML. The
  script adds movement, and grading without a page load.
- **One source for people and agents.** A page's HTML and its markdown come from
  the same data in `src/site`. A line that's in one is in the other.
- **Nothing untrue, and nothing that looks like a placeholder.** If the service
  doesn't do it yet, it's behind a switch in `src/site/launch.ts`.
- **No request to anyone else.** Fonts, scripts and images are on api.qa.
- **No hand-drawn icons, and no typed characters as icons.** Lucide only, in the
  sprite in `src/site/pages.ts`. The logo comes from `src/icons.ts` everywhere:
  pages, the browser tab, the home screen and share images. Don't redraw it.
- **Say "graded", never "certified"** (`docs/default-provider-program.md`, §4).
- **The checker never imports the site.** Same report in, same page out.

## Materials and color

Two materials: bone paper and charcoal. `.dk` is a section printed on the other
one. Dark mode swaps the paper, and cards go dark with it.

Color means something or it isn't there:

- `--g-aplus` to `--g-f`: the six grades, green to red. A+ and A are green, F is red.
- `--pass` and `--fail`: a yes and a no.
- `--hl`: a value inside code.

Every token has a light and a dark value in `site/css/kit.css`. In the dark, two
surfaces that touch need a line or a shadow between them, because their values are
too close to tell apart.

## Type

Geist for what a person wrote. Geist Mono for what the machine said: domains,
commands, digests, labels, buttons.

Phones have their own sizes, in `site/css/phone.css`: 42, 34, 26, 20, 18, 17, 16,
15, 14, 13 and 12 px. Don't add one.

- Headlines break where the meaning does, and no line is one word.
- Code never wraps. It scrolls sideways, and fades on the side that has more.
- Prompts and sentences wrap.

## Phones

Check every change at 320, 375, 390 and 430 px, in light and dark.

- Words come before pictures, and nothing sits side by side if it has to squeeze.
- Everything you can tap is at least 44 px tall.
- The bar slides away as you read down and comes back when you scroll up.

## Movement

- The answers land one square at a time, because that's how the check runs.
- One 3D object on the whole site: the letter in the grade section. Its file loads
  when that section is near.
- `prefers-reduced-motion` turns all of it off, and nothing is lost.

## Accessibility

WCAG 2.2 AA in both themes. One `h1` per page, a skip link, visible focus,
arrow keys in every group of tabs, and a yes or no is always a word too, never
only a color.

## Print

A report is something people file. On paper it's ink on white, with no controls,
and the grade keeps its color. The block is at the end of `site/css/qa.css`.
