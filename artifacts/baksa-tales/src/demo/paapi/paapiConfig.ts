/**
 * Paapi Bear: the secret villain who sneaks onto the About page.
 * Every number and switch for him lives here, so he can be tuned without touching the component.
 */

export type PaapiPose = 'sneaky' | 'laugh' | 'honey' | 'stare' | 'peekaboo' | 'entrance' | 'lazy' | 'run';

/**
 * The picture files, in /public/brand/paapi. Each is a transparent WebP picture wrapped in a small SVG file
 * (so it can be committed as text); a plain .webp or .png works just as well here.
 */
export type PaapiAssetKey = 'idle' | 'head' | 'laugh' | 'honey' | 'sleep' | 'run' | 'stare' | 'peekLeft' | 'peekRight';

export interface PaapiAsset {
  src: string;
  /** Natural size in pixels, used to keep the right shape (never stretched). */
  width: number;
  height: number;
  /** Centres of his two eyes, as fractions of the picture's width and height (for the red glow and the sleepy lids). */
  eyes: [{ x: number; y: number }, { x: number; y: number }];
  /** How wide one eye glow is, as a fraction of the picture's width. */
  eyeSize: number;
  /** Tilt of his eyes in degrees (his head leans), used for the sleepy lids. */
  eyeTilt: number;
  /** Where honey drips from, as fractions of the picture (only for pictures with the pot). */
  drip?: { x: number; y: number };
}

/**
 * Only two pictures exist so far: the full standing pose and his hooded head (for peeking).
 * Every pose points at one of these. To add new art, drop the file in /public/brand/paapi,
 * add it here, and point the pose at it in PAAPI_CONFIG.poses below. Nothing else changes.
 */
export const PAAPI_ASSETS: Partial<Record<PaapiAssetKey, PaapiAsset>> = {
  idle: {
    src: '/brand/paapi/paapi-idle.svg', width: 380, height: 347,
    eyes: [{ x: 0.416, y: 0.333 }, { x: 0.517, y: 0.299 }], eyeSize: 0.05, eyeTilt: -17,
    drip: { x: 0.598, y: 0.612 },
  },
  head: {
    src: '/brand/paapi/paapi-head.svg', width: 360, height: 313,
    eyes: [{ x: 0.341, y: 0.653 }, { x: 0.529, y: 0.587 }], eyeSize: 0.093, eyeTilt: -17,
  },
  // Ready for more art later, for example:
  // laugh: { src: '/brand/paapi/paapi-laugh.webp', width: 600, height: 560, eyes: [...], eyeSize: 0.05, eyeTilt: 0 },
};

export interface PaapiPoseSetting {
  enabled: boolean;
  /** Which picture this pose uses. Falls back to 'idle' if that picture is not in PAAPI_ASSETS. */
  asset: PaapiAssetKey;
  /** What he says by himself during this pose, if anything. */
  say?: string;
  /** When the line appears, in milliseconds after he shows up. */
  sayAt?: number;
  /** Fixed length for poses that have their own rhythm (milliseconds). Others use the random visible time below. */
  fixedDuration?: number;
}

export const PAAPI_CONFIG = {
  /** Wait before his first appearance, in milliseconds: a random time between these two. */
  firstDelay: [15_000, 35_000] as [number, number],
  /** Wait between appearances. */
  gap: [15_000, 35_000] as [number, number],
  /** How long he stays each time. */
  visible: [4_000, 8_000] as [number, number],
  /** Extra time he stays after a click, so people can read his line. */
  clickLinger: 2_400,
  /** His width in pixels on each screen size (height follows the picture's shape). */
  width: { desktop: 180, tablet: 150, mobile: 112 },
  /** Stacking order: above the page, below the bag drawer (70) and the Bea button (88). */
  zIndex: 55,
  /** A tiny "heh-heh" when someone clicks him. Never plays on its own. */
  sound: false,
  poses: {
    sneaky:   { enabled: true, asset: 'head', fixedDuration: 5_000 },
    laugh:    { enabled: true, asset: 'idle', say: 'Mwahahaha!', sayAt: 500 },
    honey:    { enabled: true, asset: 'idle' },
    stare:    { enabled: true, asset: 'idle', say: "I've been watching you...", sayAt: 1_200 },
    peekaboo: { enabled: true, asset: 'head', fixedDuration: 4_800 },
    entrance: { enabled: true, asset: 'idle', say: 'The boss has arrived!', sayAt: 900 },
    lazy:     { enabled: true, asset: 'idle', fixedDuration: 7_000 },
    run:      { enabled: true, asset: 'idle', fixedDuration: 3_200 },
  } as Record<PaapiPose, PaapiPoseSetting>,
  /** One of these, at random, when someone clicks him. */
  clickLines: [
    "Caught me, didn't you?",
    "Don't tell the bees!",
    'This honey is MINE!',
    "I'm the real boss here.",
    'You saw nothing!',
    'Evil looks good on me.',
    'The bees are plotting against me!',
  ],
};

export function poseAsset(pose: PaapiPose): PaapiAsset {
  const key = PAAPI_CONFIG.poses[pose].asset;
  return PAAPI_ASSETS[key] ?? PAAPI_ASSETS.idle!;
}
