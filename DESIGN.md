# DESIGN.md — Stridewood visual spec

How Stridewood looks. Read this before designing a screen, component or set art.
The **coding** rules (Tailwind vs. inline style, `AppText`, `Tap`, animation on the UI thread) live in
[AGENTS.md §5](AGENTS.md#5-conventions); this file is the **visual** source of truth, and the values
come from `src/theme/tokens.json` / `src/theme/tokens.ts`. When the two disagree, fix the doc.

---

## 1. Principles

- **Mint canvas, white rounded cards, green primary, orange accent, navy ink, friendly flat illustrations.**
- **Feel first.** Every press springs, every reward has a haptic; motion is part of the design, not decoration.
- **One bold thing per screen.** One filled button, one hero (art, ring or pack); everything around it stays quiet.
- **Light, not heavy.** Surfaces lift a little off the mint (§5); colour does the separating, not shadow.
- **Every element earns its place.** No decorative controls, no duplicate links to the same screen, no empty
  space a player has to scroll past.

## 2. Colour

Only from `tokens.json` (Tailwind classes such as `bg-primary-soft`, or `colors.*` in TS). Never hard-code a hex
in a component; add a token instead.

| Token | Hex | Use |
|---|---|---|
| `canvas` | `#F4FBF8` | Screen background |
| `card` | `#FFFFFF` | Cards, pills, inputs, the tab bar |
| `mint` / `mint.soft` / `mint.deep` | `#C9F2E3` / `#E6F8F0` / `#A5E6CF` | Brand mint panels, empty ring tracks, bars |
| `primary` / `.dark` / `.light` / `.soft` | `#2EC38F` / `#1FA676` / `#4FDCAA` / `#D7F5E9` | Filled buttons, progress, success. `.dark` for green text/icons and thin strokes on white (≥3:1); `.light` only as the leading end of Home's ring gradient; `.soft` for tinted tiles and chips |
| `accent` / `.dark` / `.soft` | `#FF8A3C` / `#F0711F` / `#FFE9D9` | The one action to take (arrow, price tag), unread dots, streak flame |
| `ink` / `ink.soft` | `#2B2E4A` / `#5B6078` | Headings and numbers / secondary text |
| `muted` | `#9AA0B4` | Hints, placeholders, disabled |
| `sky` / `.soft` / `.dark` | `#6CC5F5` / `#CFEFFF` / `#2F8FCF` | Third tint (time, info) |
| `pine.ink` / `.front` / `.near` / `.mid` / `.far` | `#17483B` / `#1A7658` / `#4DB995` / `#86D8BC` / `#B0E8D4` | The name on the launch splash and every forest (§8 "Woodland"): `.ink` for the name on `mint` (8.5:1), then the tree layers from front to back; `.front` only in onboarding. White text only on `.front` (5.6:1) |
| `line` | `#EEF1F5` | Dividers, hairlines |
| `wood.*`, `sun`, `butter`, `petal`, `danger` | | Currency art, illustration, errors |

**Text contrast rule.** `muted` is only **2.6:1** on white, below the 4.5:1 that small text needs. Use it for
hints, placeholders and disabled states only. Any text a player has to read (labels, units, captions under a
number) uses `tone="soft"` (`ink.soft`, ≥5:1 on white and on every `*.soft` tint). Coloured text on a tint of
its own colour (orange on `accent.soft`) fails too: put `ink` text on tints and keep the colour in the icon.

**Rarity colours** (`rarity.*` in `tokens.json`, read through `RARITY_COLOR` in `src/data/rarity.ts`). The base
shades of Common and Legendary are only ~1.5:1 on white, so a dot or label there nearly disappears.

| Shade | `RARITY_COLOR` | Use |
|---|---|---|
| base | `.main` | Art, card frames, glitter, reveal effects, bars and pips with a label beside them |
| `dark` | `.dark` | **Dots and text on white** (≥3:1 for every rarity, checked in `rarity.test.ts`), fills under white text |
| `light` | `.light` | Tints behind item art |

3:1 is enough for dots and large text. A small rarity label is `ink` or `ink.soft` text next to a `dark` dot.

| Rarity | base | `dark` (on white) | `light` |
|---|---|---|---|
| Common | `#C9D3E0` | `#7C8798` (3.6:1) | `#F2F5FA` |
| Uncommon | `#4FD67B` | `#1E8C46` (4.3:1) | `#B8F5CB` |
| Rare | `#4AA8FF` | `#1C5FC2` (6.1:1) | `#BFE0FF` |
| Epic | `#B76BFF` | `#6B2BC4` (7.6:1) | `#E3C6FF` |
| Legendary | `#FFC73A` | `#C97709` (3.4:1) | `#FFF0B3` |

**Tints for grouping.** Three soft tints mark kinds of things side by side: `primary.soft` (distance, building),
`accent.soft` (energy, Wood, streak), `sky.soft` (time). A tinted tile has no shadow (§5).

## 3. Type

Plus Jakarta Sans, always through `AppText` (`weight` + `tone` props; never font or colour classes).

| Weight | Font | Use |
|---|---|---|
| `heavy` | ExtraBold 800 | Screen titles, big numbers, names |
| `strong` | Bold 700 | Card titles, button labels, chip labels |
| `semi` | SemiBold 600 | Units next to a number, small links |
| `body` | Medium 500 | Everything else |

Sizes in use: `text-xs` (12) captions and chips · `text-sm` (14) secondary lines · `text-base` (16) card titles
and buttons · `text-lg`/`text-xl` (18/20) section headers and tile numbers · 24+ via `AnimatedCounter` for hero
numbers. `tailwind.config.js` sets them in px, because 1 rem is 14 px here, not 16 (#262): a new size goes there in px too.
**Nothing a player reads is below 12**, and text inputs use 16; where 12 doesn't fit, use a shape
(`FootprintShape`) instead of smaller text. Android's font size setting multiplies these, so give a chip a
`minHeight`, never a `height`, and let labels wrap to 2 lines; put a row's parts under each other when the screen has
less than 325 dp of width per unit of font scale (`useFitsBeside`); `maxFontSizeMultiplier` only where the container
can't grow (a ring, a badge over an icon) and a screen-reader label says the same. A unit sits on the number's baseline in a smaller `semi` + `soft` style ("2.3 km"); nest the
`AppText`s to share the baseline. A smaller text that comes **first** ("≈ 4.8 km") also needs the number's line height
(`text-xs leading-7` in `text-xl`): Android takes the first piece's for every line and cuts the number off (#273).

Copy: sentence case on buttons ("Buy pack"), active verbs, one name per action, errors that say how to fix it.
**Town or city:** *town* is the place the player dreams of and builds (the tagline, onboarding, default names like
"Bry’s Town"); *city* is the thing they manage (the City tab, "New city", "Clear city", saving and signing in).
A spot on the lawn is a *lot*, never a square. An error names what failed and the next step, and one about a
purchase says whether the Wood was spent, or to check it when we can’t know.

## 4. Shape

Radii from `tokens.json`: **`card` 28** (cards, sheets, the tab bar's top) · **`tile` 20** (tiles, inner art panels,
popovers) · **`chip` 14** (badges, price tags). Pills and icon buttons are `rounded-full`.

**One frame per thing.** Inside a card, group with space, type or a `line` divider, never another box: a box in a
card reads as two frames around one thing. A filled shape inside a card is only for:
- **artwork**, which runs to the card's edges when it leads the card (a small picture beside text keeps its own tile)
- **a control or a status chip**
- **a temporary state**, such as a highlighted row

Tiles that are frames themselves (`StatTile`, the collection grid) sit straight on the page, with no card around them.

**Nested corners.** Where a shape does sit inside a card, its radius ≈ the card's radius − the padding between them,
rounded to the nearest token: ~10 dp of padding in a `card` takes `tile`, ~16 dp takes `chip`.

## 5. Elevation (default for every component)

Stridewood uses **one subtle shadow** for everything that floats. It replaced the heavier shadow on
2026-11-27, app-wide.

| Token (`tokens.ts`) | Value | Use |
|---|---|---|
| **`cardShadow`** | `boxShadow: '0px 3px 12px rgba(27, 122, 90, 0.08)'` | Every white surface that floats: `Card`, `IconButton`, `WoodPill`, `NotificationBell`, inputs, `OtpInput`, `DeleteButton`, `Popover`, toasts, City overlays. `Card` applies it already |
| **`barShadow`** | `boxShadow: '0px -3px 12px rgba(27, 122, 90, 0.06)'` | Surfaces pinned to the bottom edge (the tab bar): casts upwards |
| none | | Tinted tiles (`StatTile`), art panels inside a card, anything on a tint |

Rules:
- **Use `boxShadow` only.** Never `elevation` or `shadowColor/Opacity/Radius/Offset` for UI surfaces. On Android
  those ignore opacity and blur and draw a fixed grey shadow, which is what made the old cards look heavy.
- **Don't stack shadows.** A control on a card, or a pill on a tinted panel, takes no depth of its own; let colour
  separate it: `IconButton` and `DeleteButton` take `flat` there, just the icon on the card. A card never goes
  inside a card (§4).
- **Need it on top?** Use tree order or `zIndex`, not `elevation` (on Android, `elevation` also changes which
  sibling draws on top; we no longer rely on that anywhere).
- **New shadows are a design decision.** Use the tokens; if a surface truly needs another depth, add a token
  here and in `tokens.ts` rather than an inline value.

The only intentional exceptions:
- **Accent glows**: the orange halo under the one filled accent control (`PriceTag`) and the bell's
  breathing unread dot (`dotGlow` in `tokens.ts`). They mark *the action*, not elevation. A new glow only goes under the screen's
  single filled accent control.
- **Game cards in the pack opening** (`components/card/CardStack.tsx`): physical cards in a scene keep a real
  drop shadow for depth.

## 6. Components

Reuse the kit (`src/components/ui/`) before making anything new; new shared UI goes there.

| Need | Use | Notes |
|---|---|---|
| A floating white surface | `Card` | `rounded-card`, `cardShadow` built in. No boxes inside: dividers and space (§4) |
| Anything tappable | `Tap` (or a kit button on it) | Press spring, soft release (one small settle), haptic. Display-only cards are a plain `View`, never a `Tap` with no action |
| The main action | `PillButton` (filled) | **One per screen.** Secondary: `PillButton variant="outline"` or `TextButton`; Wood costs via `price` |
| Section title + right side | `SectionHeader` | `action` for a link, or `right` for a status chip (e.g. Home's streak) |
| Stats side by side | `StatTile` | Soft tint, white icon chip, number + unit on one line (the unit wraps with large text), `soft` label. On the page, not inside a card. An estimated number gets a small `soft` "≈" in front and is read out as "About …" |
| Wood balance | `WoodPill` | Tappable with `onPress`; `canBuy` adds the shopping-bag cue |
| Progress to a goal | `ProgressRing` | Track `primary.soft`, arc `primary` (`primary.dark` when met). The daily goal's ring (`GoalRing`: Home's steps card and the goal popup) alone uses `laps`: a `primary.dark` to `primary.light` gradient whose second lap overlaps past the goal |
| Animated numbers | `AnimatedCounter` | Odometer for balances and totals |
| Destructive confirm | `DeleteButton` | Confirms in place |
| A label on artwork | `GlowTag` | `new` orange, `completed` green, `foil-complete` `sky` with ink text and the four-point star (foil's mark everywhere), Legendary meter tags gold. One badge per set: `foil-complete` replaces `completed` |
| Feedback | `toast()` | `<Toaster />` is mounted once in the root layout |
| Tooltip / menu | `Popover` | Above its trigger, caret on the trigger's centre |

**Chips and pills keep labels on one line** (`numberOfLines={1}`): Android can measure a label a hair narrower
than it draws and wrap the last word inside a one-line chip ("1-day" + hidden "streak").

Icons: Feather or MaterialCommunityIcons from `components/ui/icons.tsx`; icon-only `Tap`s need an
`accessibilityLabel`. Individual item art, the interactive city and the booster wrapper use
Skia. Use PNGs for authored onboarding scenes, setup and auth headers, and illustrated
set-detail banners. See [illustration and asset direction](#8-illustration--asset-direction).

## 7. Motion & feedback

See AGENTS.md §5 "Animation & gestures" and the §1 north star: springs on release, gesture values follow the
finger 1:1, animation on the UI thread, haptics through `lib/haptics.ts`, reduced motion respected. Rarity
reveals follow the single table in `logic/revealFx.ts`.

**Subtle, and the same everywhere.** Every spring and entrance comes from `src/theme/motion.ts`: at most a
~5% overshoot that settles in one move (damping ratio 0.7), panels and layout with none, and things arrive by
fading in from ~90% size, never zooming from nothing. The pack opening is the one place allowed to be bigger.

## 8. Illustration & asset direction

### Shared visual language

Illustrate Stridewood as a warm, playful town built at a walking pace. Use simple rounded
silhouettes, thin dark espresso outlines, broad matte pastel fills and restrained shading.
Use one clear focal subject and a few supporting shapes. Let quieter backgrounds, visible
gaps between objects and one or two accents carry the hierarchy. Simplify fine texture,
roof tiles and window details until the scene reads at phone size. Use flat colour planes
to show depth, with a soft contact shadow where an object meets the ground.

Use mint and sage for trails and greenery, cream and butter yellow for light, coral and
blush for warmth, and soft sky blue or subdued teal for contrast. Wood reads as warm brown
bark and a pale cut end with a simple ring. Use the illustration palette inside the artwork.
Use §2 tokens for app surfaces, icons, text and controls.
[Wood currency reference](assets/log-currency.svg)

### Woodland

Stridewood is a town in a pine forest. The first-open scene shows the forest up close; the
rest of the app keeps it in the distance, so it sets the place without competing with it.

- **Scenery, behind things.** The forest stands behind or around the subject and never covers
  a building, a number or a control. Where trees stand in front of something, they stay short
  enough not to reach over it.
- **Flat shapes, no outlines.** A pine is one plain silhouette with a slightly darker side
  away from the light. Outlines belong to the subjects: buildings, props and the mascot.
- **Paler with distance.** `pine.near`, then `.mid`, then `.far`, then tints of `.far` until the
  trees fade into the panel's mint. `pine.front` is for onboarding only.
- **Still.** Nothing in the forest loops or sways outside onboarding. It may move with the
  camera, or arrive once with the screen it belongs to. The burning logs on the streak card do move:
  they are that card's subject, not scenery.
- **On a card, only for walking.** The forest appears when walking is rewarded (the Wood popup, the
  daily goal, the streak) and on Home's steps card, where today's steps grow it: ten pines wait there, pale, and one turns
  green per tenth of the goal. It never appears on a question or a warning. "Foil set unlocked" stays plain too: trees would
  blur the mystery building's silhouette.
- **Buttons and text stay as they are.** No green theme for controls, no leaves on cards, no
  text on trees.

On the City tab the town is a clearing: two lots stay open around the lawn, and the trees thin
out into the mint. The lawn lies level with the clearing: a green checker with no sides or
thickness. The top view is a plan, so it shows no forest.
[City forest: empty, built, expand mode, 26×26, top view](assets/reference/city-forest.webp)

### Beaver mascot

The beaver has a rounded warm-brown body, a cream muzzle and belly, small dark oval eyes,
two visible buck teeth and a broad paddle tail with sparse hatch marks. A white or
off-white ribbed construction hard hat establishes the builder identity. A brown tool belt
with a small warm brass buckle and one or two tools can support the scene. Keep the paws
bare and the face approachable, with a clear expression suited to the action.

Use the mascot as a character reference when drawing a new action. For walking, show a
readable stride and a balanced tail. When it handles a pack or building, give it two
natural forelimbs with bent elbows and paws that visibly grip or support the object. Keep
the helmet, face and paddle tail recognisable across poses. Keep fur, tools and hatching
simple enough to read at the size of the header.
[Home hero](assets/beaver-long-stride-forest-card.svg)

### Onboarding overview

The three intro scenes teach the game loop. Keep the beaver large and readable, use one
clear action per frame, and carry the same outline weight and level of detail across the
set. Use the shipped **1,086 × 1,448 px** portrait PNGs as the standard framing.

| Scene | Composition | Approved art |
|---|---|---|
| Walk | The beaver reaches for a Wood log along a mint trail. A distant village and flag suggest a destination. | [Walk](assets/onboarding-preview-1.webp) |
| Collect | The beaver opens a peach pack. Two building cards and a star emerge against a buttery yellow field, with other packs and Wood nearby. | [Collect](assets/onboarding-preview-2.webp) |
| Build | The beaver lowers a small cottage close to its body over a plot, with a simple peach-and-sage neighbourhood behind it. | [Build](assets/onboarding-preview-3.webp) |

Fill the illustration area through the edges with sky or ground. Leave room around the
beaver, rewards and buildings for the curve and sideways drift during paging. Place the
heading, description and navigation in the app. The scene mapping and cover crop live in
[OnboardingArt](src/components/onboarding/OnboardingArt.tsx), and
[ArtPanel](src/components/onboarding/ArtPanel.tsx) supplies the curved bottom edge.

### Setup and account headers

Use objects to communicate each task. The compact headers put one object or a small
related group in the lower two-thirds, with quiet sky behind the status area and back
button. Keep the main shapes low enough to survive the bottom-anchored crop on shorter
phones and high enough to clear the lower curve. Reserve labels, fields, progress and
buttons for the app.

| Screen | Motif and palette | Approved PNG |
|---|---|---|
| What should we call you? | Cream name badge, mint profile glyph and pencil on blush pink | [1,122 × 900](assets/onboarding/onboarding-profile-objects.webp) |
| Count my steps | Phone with two footprints and one Wood log along a mint trail | [1,104 × 900](assets/onboarding/onboarding-count-steps-objects.webp) |
| Set my daily goal | Coral bullseye and finish pennant on butter yellow | [1,122 × 900](assets/onboarding/onboarding-daily-goal-objects.webp) |
| Keep your city safe | Brick townhouse and mint shield on sky blue | [1,110 × 900](assets/onboarding/onboarding-save-city-objects.webp) |
| Welcome back | Gold key and open padlock on sky blue | [1,122 × 900](assets/onboarding/onboarding-welcome-back-objects.webp) |
| Save with your email / enter your code | Cream envelope with a mint flap and coral seal on mint | [1,122 × 900](assets/onboarding/onboarding-save-email-objects.webp) |

Match the target header aspect and keep the visible scene opaque. When replacing an
existing curved PNG at the same dimensions, reuse its approved alpha edge and check it
against the app clip for a smooth join. The email and code screens share one illustration.

### Booster set detail banners

A banner previews the neighbourhood a player could build from the set. Choose a
recognisable landmark from the set's actual items and support it with a few streets,
buildings or props that belong together. Carry the set's palette into the sky, ground and
architecture. Use the source item art to match roof shapes, building proportions and
signature colours. The scenery and buildings carry the composition. Keep mascot and
booster wrapper art out of the banner, and render the back button, set title, price and
other controls in the app.

**Cozy Downtown uses Main Street at Sunset.** The teal-roof Clock Tower anchors the scene
behind a cream bakery with a coral striped awning and a warm brick townhouse. A small lamp,
quiet path and sage greenery give the street a lived-in feel. A coral sky, golden sun and
amber windows set the time of day. Use this as the reference for simplicity, framing and
visual hierarchy when creating a banner for another set.
[Approved Cozy Downtown banner](assets/booster/cozy-downtown-main-street-sunset-mockup.png)

Export full-bleed opaque PNG artwork. The approved Cozy Downtown file is **1,062 × 1,032 px**,
or 3× its approximately **354 × 344 px** reference slot. Use the app's rounded container.
Keep the upper-left corner quiet behind the back button and the lower **14%** free of key
objects so the live title and price can overlap calm ground. Check the responsive slot on the
[set detail screen](src/app/set/%5Bid%5D.tsx). Its `SetScene` currently draws the placeholder.
The approved banner is the integration reference.

### Brief and review

For each new asset, record the screen, target aspect and export dimensions, approved
art references, focal subject and action, palette, and where the app crops or overlays
controls. Use the references for shape, outline and colour decisions. Generate a single
composition per image and inspect it in the real layout at display size before export.

- Check the scene at phone size and on a shorter layout. Confirm the focal silhouette,
  pose or object reads immediately and the key features survive the crop.
- Compare buildings and props against the actual set items. Make the most recognisable
  feature legible with the fewest lines.
- Check the exported dimensions, opacity and edges. A transparent curve should appear
  only where the design requires it. Inspect it against light and dark backgrounds for
  stray pixels, unintended transparency and dark patches.
- Preview with live headings, buttons and overlays. Check the back button, title and
  price areas, then keep those controls and their copy in the app.
