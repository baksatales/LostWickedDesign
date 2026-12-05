# Paapi Bear

Paapi ("sinner") is the villain who sneaks into the three bees' world. He appears **only on the About page (`/about`)**: he turns up at random, does one of eight poses, and slips away. Click him and he talks back; click again and he leaves.

## Files

| File | What it does |
|---|---|
| `artifacts/baksa-tales/src/demo/paapi/PaapiBear.tsx` | The character: random appearances, positions, clicks, speech bubbles |
| `artifacts/baksa-tales/src/demo/paapi/PaapiBear.css` | Every pose's movement, the glowing eyes, smoke, honey drip, Zzz, bubbles |
| `artifacts/baksa-tales/src/demo/paapi/paapiConfig.ts` | All settings: timings, sizes, poses, lines, sound |
| `artifacts/baksa-tales/src/demo/paapi/paapiAnimations.ts` | Choosing the next pose and a clear spot on screen |
| `artifacts/baksa-tales/src/demo/paapi/PaapiBearRoute.tsx` | Shows him on `/about` only |
| `artifacts/baksa-tales/public/brand/paapi/paapi-idle.svg` | His full standing pose |
| `artifacts/baksa-tales/public/brand/paapi/paapi-head.svg` | His hooded head, used for peeking |
| `artifacts/baksa-tales/tests/paapi-bear.test.tsx` | Tests |

`src/App.tsx` gained one line, `<PaapiBearRoute />`. Nothing else on the site changed: not the About page, the bees, the header, the footer or any other page.

The two pictures are transparent WebP images, each wrapped in a tiny SVG file so they could be committed as text. A plain `.webp` or `.png` works just as well: change `src` in `paapiConfig.ts`.

## How often he appears

In `paapiConfig.ts`:

| Setting | Default | Meaning |
|---|---|---|
| `firstDelay` | 15–35 s | Wait before his first appearance |
| `gap` | 15–35 s | Wait between appearances |
| `visible` | 4–8 s | How long he stays |
| `clickLinger` | 2.4 s | How long he stays after a click |
| `width` | 180 / 150 / 112 px | Computer / tablet / phone |
| `sound` | `false` | A tiny "heh-heh" after a click. Never plays by itself |

He never appears twice at once, never in the same spot twice in a row, and pauses while the tab is hidden. Leaving the About page stops all his timers.

## The poses

| Pose | What he does | Picture |
|---|---|---|
| `sneaky` | Peeks in from the left or right edge, looks around, notices you, vanishes | head |
| `laugh` | Shoulders shake, eyes flare, "Mwahahaha!" | full |
| `honey` | Sneaky sip, looks round, honey drips, ducks away | full |
| `stare` | Eyes brighten, head tilts, "I've been watching you..." | full |
| `peekaboo` | Pops up from the bottom, looks left and right, bobs, drops | head |
| `entrance` | Red smoke, fluttering cape, "The boss has arrived!" | full |
| `lazy` | Breathes slowly, eyes close, Zzz | full |
| `run` | Dashes across the screen and off the other side | full |

**To switch one off:** set `enabled: false` on it in `PAAPI_CONFIG.poses`.

**To change what he says:** edit `say` on a pose, or the `clickLines` list.

## Adding new pictures

Right now every pose uses one of the two pictures above; the movement comes from CSS, and no picture is ever stretched. When new art arrives (for example `paapi-laugh.webp`):

1. Put the transparent file in `artifacts/baksa-tales/public/brand/paapi/`.
2. Add it to `PAAPI_ASSETS` in `paapiConfig.ts` with:
   - its pixel size;
   - where his eyes are, as fractions of the picture's width and height;
   - the eye size.
3. Point the pose at it, for example `laugh: { enabled: true, asset: 'laugh', ... }`.

The keys `laugh`, `honey`, `sleep`, `run`, `stare`, `peekLeft` and `peekRight` are already reserved.

**To add a new pose:**
1. Give it a name in `PaapiPose`.
2. Add it to `PAAPI_CONFIG.poses` and to `POSE_ANCHOR` in `paapiAnimations.ts`.
3. Write its CSS as `.pb--<name> .pb-move { animation: ... }`.

## Keeping out of the way

- **Where he goes:** each time, he picks the spot that covers the least of the page's headings, text, links, buttons, pictures, the three bees and the Bea button. If nothing is clear, he peeks from an edge instead.
- **What can be clicked:** only his own body takes clicks; his speech bubble and effects never do.
- **Stacking:** he sits below the bag drawer and the Bea button.
- **Page layout:** he causes no layout shift or sideways scroll.
- **Reduced motion:** with "Reduce motion" turned on, he simply fades in and out, with no running, peeking or shaking.
