/**
 * Yume's original character, drawn as layered vector art (MIT, like the rest
 * of this repository). Anime cel style: dark coloured lineart, two-tone
 * shading, hair strands, fabric texture. Plain shapes only (no filters), so
 * it stays cheap to redraw on integrated graphics.
 *
 * Moving parts carry ids that SvgAvatar animates:
 *   root > hairBack + body + head
 *   body > torso, scarf, armR / armL (upper arm > forearm > hand)
 *   head > face, ears, blush, eyes (iris, lid, lash), mouth, sideLocks, bangs, brows
 *
 * Waist-up framing; see VIEWBOX. Head pivot at the neck (150, 262).
 */

type Pt = [number, number];
const f = (v: number) => (Math.round(v * 10) / 10).toString();

const LINE = "#45242e"; // lineart for clothes and hair
const SKIN_LINE = "#8f5150";
const LASH = "#26131c";
const HAIR_LINE = "#4d3249"; // softer lineart for hair
const STRAND = "#4a3f5c";
const SHINE = "#c9bfd8";

/** The drawing's coordinate box (viewBox), in user units. */
export const VIEWBOX = { x: 0, y: 50, width: 300, height: 570 };

// ---------------------------------------------------------------- eyes

/** Almond eye-white outline for the left eye: outer corner (-x) lifted, inner corner at +x. */
const EYE_WHITE = "M -17 -6 C -12 -12 9 -12 16 -3 C 13 3.5 6 6 -2 6 C -10 6 -15 1.5 -17 -6 Z";

/**
 * Upper-lid paths for an openness of 0 (shut) .. 1 (fully open). The lid
 * slides down over the iris instead of squashing the eye, so heavy lids still
 * show a round iris.
 */
export function eyeLid(open: number): { lash: string; lid: string } {
  const d = Math.round(Math.max(0, Math.min(1, 1 - open)) * 22 * 10) / 10;
  const c = f(-12 + d);
  return {
    lash: `M -17 -6 C -12 ${c} 9 ${c} 16 -3`,
    lid: `M -22 -24 L 22 -24 L 22 -3 L 16 -3 C 9 ${c} -12 ${c} -17 -6 L -22 -6 Z`,
  };
}

/**
 * Lower lid for a raise of 0 (normal) .. 1 (cheeks pushed up in a smile):
 * the skin below the eye rises, turning the eye into a happy crescent.
 */
export function eyeLowLid(raise: number): { lid: string; line: string } {
  const u = Math.round(Math.max(0, Math.min(1, raise)) * 6 * 10) / 10;
  const curve = `C 13 ${f(3.5 - u)} 6 ${f(6 - u)} -2 ${f(6 - u)} C -10 ${f(6 - u)} -15 ${f(1.5 - u * 0.6)} -17 -6`;
  return {
    lid: `M 22 -3 L 16 -3 ${curve} L -22 -6 L -22 16 L 22 16 Z`,
    line: `M 13 0.5 ${curve.replace(/^C 13 [^ ]+/, `C 11 ${f(4 - u)}`)}`,
  };
}

/** Closed-eye strokes: relaxed (lashes down) and smiling (^). */
export const EYE_CLOSED = "M -17 -4 Q -1 6 16 -2";
export const EYE_CLOSED_SMILE = "M -17 1 Q 0 -8 16 0";

function eye(side: "L" | "R"): string {
  const lid = eyeLid(1);
  const low = eyeLowLid(0);
  return `
  <g id="eye${side}">
    <g id="eyeOpen${side}">
      <path d="M -15 -14 C -7 -18.5 5 -18.5 13 -12" stroke="#b97f78" stroke-width="1.1" fill="none" stroke-linecap="round"/>
      <path d="${EYE_WHITE}" fill="#fffefe"/>
      <g clip-path="url(#eyeClip)">
        <path d="M -17 -6 C -12 -12 9 -12 16 -3 L 16 1 C 8 -6 -10 -6 -17 -1 Z" fill="#dde2f1"/>
        <g id="iris${side}"><g transform="scale(.86)">
          <ellipse cx="0" cy="-1" rx="9.5" ry="11.5" fill="url(#iris)"/>
          <path d="M -9.5 -1 C -9.5 -9 -5 -12.5 0 -12.5 C 5 -12.5 9.5 -9 9.5 -1 C 5 -6 -5 -6 -9.5 -1 Z" fill="#081633" opacity=".6"/>
          <path d="M 0 1.5 L -6.5 8 M 0 1.5 L -3 10 M 0 1.5 L 0 10.5 M 0 1.5 L 3 10 M 0 1.5 L 6.5 8 M 0 1.5 L 8.5 3 M 0 1.5 L -8.5 3" stroke="#d6f3ff" stroke-width=".6" opacity=".45"/>
          <ellipse cx="0" cy="6" rx="6.5" ry="3.6" fill="#bdefff" opacity=".5"/>
          <ellipse cx="0" cy="-0.5" rx="5.4" ry="7" fill="none" stroke="#5fb4f2" stroke-width=".6" opacity=".7"/>
          <ellipse cx="0" cy="-0.5" rx="3.8" ry="5.4" fill="#0a1430"/>
          <ellipse cx="0" cy="-1" rx="9.5" ry="11.5" fill="none" stroke="#0c1e48" stroke-width="1.2"/>
          <ellipse cx="-4" cy="-5.5" rx="3.3" ry="3.7" fill="#fff"/>
          <circle cx="3.8" cy="-2.5" r="1.3" fill="#fff" opacity=".95"/>
          <circle cx="2.4" cy="6" r=".9" fill="#fff" opacity=".8"/>
        </g></g>
        <path id="lidShadow${side}" d="${lid.lash}" transform="translate(0 3)" stroke="#8d96c4" stroke-width="7" fill="none" opacity=".3"/>
        <path id="lowLid${side}" d="${low.lid}" fill="#fbe4da"/>
        <path id="lid${side}" d="${lid.lid}" fill="url(#lid)"/>
      </g>
      <path id="lash${side}" d="${lid.lash}" stroke="${LASH}" stroke-width="3.3" fill="none" stroke-linecap="round"/>
      <path d="M -14 -9 C -19 -10 -23 -12 -26 -15 C -23.5 -10 -21 -7 -17 -4 Z" fill="${LASH}"/>
      <path d="M -17 -6 C -20 -6.5 -23 -8 -26 -10.5 C -24 -6.5 -21.5 -4 -18 -2.5 Z" fill="${LASH}"/>
      <path d="M 16 -3 Q 17.6 -0.5 16 2" stroke="#df9799" stroke-width="1.1" fill="none" stroke-linecap="round"/>
      <path id="lowLash${side}" d="${low.line}" stroke="#6e4654" stroke-width="1" fill="none" stroke-linecap="round" opacity=".75"/>
      <path d="M -14.5 1.5 l -2.4 2.4 M -11 4.2 l -1.7 2.6" stroke="${LASH}" stroke-width=".8" stroke-linecap="round" opacity=".7"/>
    </g>
    <path id="eyeClosed${side}" d="${EYE_CLOSED}" stroke="${LASH}" stroke-width="2.8" fill="none" stroke-linecap="round" visibility="hidden"/>
  </g>`;
}

// ---------------------------------------------------------------- hair

const CROWN = "M 89 182 C 85 126 112 103 150 102 C 188 103 215 126 211 182";

/**
 * Locks between `start` and `end` through alternating tip / notch points
 * (tips at even indices). Tips are softly rounded rather than needle-sharp.
 */
function locks(start: Pt, pts: Pt[], end: Pt, round = 2.2): string {
  let d = "";
  let [px, py] = start;
  const curveTo = (x: number, y: number) => {
    d += ` C ${f(px - 2)} ${f(py + (y - py) * 0.45)} ${f(x + 4)} ${f(y - (y - py) * 0.35)} ${f(x)} ${f(y)}`;
    [px, py] = [x, y];
  };
  pts.forEach(([x, y], i) => {
    if (i % 2) return curveTo(x, y);
    curveTo(x + round, y - round * 1.8);
    d += ` Q ${x} ${f(y + 0.8)} ${f(x - round)} ${f(y - round * 1.8)}`;
    [px, py] = [x - round, y - round * 1.8];
  });
  curveTo(end[0], end[1]);
  return d;
}

/** Even fringe of pointed locks with a small centre part; longer locks at the temples. */
const BANG_LOCKS: Pt[] = [
  [204, 206], [195, 172], [186, 194], [176, 162], [166, 188], [158, 150], [151, 176],
  [147, 142], [140, 178], [134, 152], [124, 190], [115, 164], [104, 198],
];
const BANGS = `${CROWN}${locks([211, 182], BANG_LOCKS, [89, 182])} Z`;

/** A strand from (x, y) up toward the crown, bending in toward the part. */
function strandUp(x: number, y: number, len: number): string {
  const cx = 149;
  const top = Math.max(108, y - len);
  return `M ${f(x)} ${f(y)} C ${f(x + (cx - x) * 0.08)} ${f(y - (y - top) * 0.4)} ${f(x + (cx - x) * 0.3)} ${f(y - (y - top) * 0.75)} ${f(x + (cx - x) * 0.45)} ${f(top)}`;
}

/** One strand up the middle of each lock. */
function bangStrands(): string {
  return BANG_LOCKS.filter((_, i) => i % 2 === 0).map(([x, y]) => strandUp(x, y - 9, 70)).join(" ");
}

/** Finer, fainter strands beside the main ones and up from each notch. */
function fineStrands(): string {
  const tips = BANG_LOCKS.filter((_, i) => i % 2 === 0).map(([x, y]) => strandUp(x + (x < 149 ? 3 : -3), y - 15, 55));
  const notches = BANG_LOCKS.filter((_, i) => i % 2 === 1).map(([x, y]) => strandUp(x, y - 2, 40));
  return [...tips, ...notches].join(" ");
}

/**
 * Twisted (drill) curl ponytail: stacked coils that narrow toward the tip,
 * drawn bottom-up so each coil overlaps the one below.
 */
export const PONYTAIL_PIVOT = { x: 212, y: 240 };
function drillCurl(): string {
  const n = 7;
  let out = "";
  for (let i = n - 1; i >= 0; i--) {
    const t = i / (n - 1);
    const cx = 215 + 8 * t + Math.sin(t * Math.PI) * 3;
    const cy = 266 + 120 * t;
    const rx = 15 - 7 * t;
    const ry = 11 - 3 * t;
    out += `
    <g transform="translate(${f(cx)} ${f(cy)}) rotate(-18)">
      <ellipse rx="${f(rx)}" ry="${f(ry)}" fill="url(#hairFront)" stroke="${HAIR_LINE}" stroke-width=".9"/>
      <path d="M ${f(-rx * 0.85)} ${f(ry * 0.1)} C ${f(-rx * 0.5)} ${f(ry * 0.95)} ${f(rx * 0.5)} ${f(ry * 0.95)} ${f(rx * 0.85)} ${f(ry * 0.1)} C ${f(rx * 0.5)} ${f(ry * 0.6)} ${f(-rx * 0.5)} ${f(ry * 0.6)} ${f(-rx * 0.85)} ${f(ry * 0.1)} Z" fill="${STRAND}" opacity=".35"/>
      <path d="M ${f(-rx * 0.7)} ${f(ry * 0.05)} C ${f(-rx * 0.3)} ${f(ry * 0.35)} ${f(rx * 0.3)} ${f(ry * 0.3)} ${f(rx * 0.7)} ${f(-ry * 0.1)}" stroke="${STRAND}" stroke-width=".6" fill="none" opacity=".45"/>
      <path d="M ${f(-rx * 0.6)} ${f(-ry * 0.5)} C ${f(-rx * 0.2)} ${f(-ry * 0.85)} ${f(rx * 0.2)} ${f(-ry * 0.85)} ${f(rx * 0.55)} ${f(-ry * 0.45)}" stroke="${SHINE}" stroke-width="1.3" fill="none" opacity=".6" stroke-linecap="round"/>
    </g>`;
  }
  return `
  <path d="M 202 262 C 200 300 208 350 217 394 L 231 390 C 233 350 231 300 229 262 Z" fill="url(#hairDeep)"/>
  <path d="M 220 392 C 216 404 221 414 230 411 C 224 410 222 404 225 396 Z" fill="url(#hairFront)" stroke="${HAIR_LINE}" stroke-width=".9" stroke-linejoin="round"/>
  ${out}
  <path d="M 204 240 C 202 250 203 258 205 268 L 223 262 C 223 254 221 246 220 240 Z" fill="url(#hairFront)" stroke="${HAIR_LINE}" stroke-width=".9" stroke-linejoin="round"/>
  <path d="M 208 244 C 208 252 209 258 211 264 M 215 243 C 216 250 217 256 218 262" stroke="${STRAND}" stroke-width=".7" fill="none" opacity=".5"/>
  <g transform="rotate(-20 212 240)">
    <ellipse cx="212" cy="240" rx="10.5" ry="6.5" fill="url(#stripes)" stroke="${LINE}" stroke-width="1"/>
    <path d="M 203 238 Q 212 235 221 238 M 203 242 Q 212 245 221 242" stroke="#1b4ea6" stroke-width=".8" fill="none" opacity=".6"/>
    <ellipse cx="212" cy="240" rx="10.5" ry="6.5" fill="url(#gloss)"/>
  </g>`;
}

/** Strands and shading for the left half of the back hair (mirrored for the right). */
const BACK_HAIR_HALF = `
  <path d="M 68 262 C 80 284 100 292 116 286 C 98 284 82 274 74 254 Z" fill="${STRAND}" opacity=".3"/>
  <g stroke="${STRAND}" stroke-width=".9" fill="none" opacity=".6" stroke-linecap="round">
    <path d="M 70 160 C 66 200 65 236 72 262"/><path d="M 78 146 C 73 192 73 232 82 270"/>
    <path d="M 88 176 C 86 216 89 252 100 280"/><path d="M 66 196 C 64 226 66 248 71 260"/>
    <path d="M 96 200 C 96 236 100 262 110 282"/>
  </g>
  <g stroke="${STRAND}" stroke-width=".6" fill="none" opacity=".35" stroke-linecap="round">
    <path d="M 74 170 C 70 210 70 240 77 266"/><path d="M 84 160 C 80 200 80 240 90 274"/><path d="M 92 190 C 92 226 95 254 104 278"/>
  </g>
  <g stroke="${SHINE}" fill="none" stroke-linecap="round">
    <path d="M 74 132 C 70 166 69 196 71 222" stroke-width="1.3" opacity=".55"/>
    <path d="M 82 128 C 78 150 77 170 78 186" stroke-width="1" opacity=".45"/>
    <path d="M 64 178 C 63 214 62 244 68 266" stroke-width="1" opacity=".35"/>
  </g>`;

/** Strands for the left side lock (mirrored for the right). */
const SIDE_LOCK_HALF = `
  <g stroke="${STRAND}" stroke-width=".95" fill="none" opacity=".65" stroke-linecap="round">
    <path d="M 96 170 C 90 206 90 240 100 266"/><path d="M 104 200 C 102 228 106 252 118 270"/>
  </g>
  <g stroke="${STRAND}" stroke-width=".6" fill="none" opacity=".4" stroke-linecap="round">
    <path d="M 100 150 C 94 180 92 210 94 236"/><path d="M 108 176 C 106 210 108 236 114 254"/><path d="M 92 190 C 89 220 91 246 98 262"/>
  </g>
  <path d="M 92 168 C 88 196 88 220 91 240" stroke="${SHINE}" stroke-width="1.5" fill="none" opacity=".6" stroke-linecap="round"/>
  <path d="M 98 150 C 96 166 95 180 95 192" stroke="${SHINE}" stroke-width="1" fill="none" opacity=".45" stroke-linecap="round"/>
  <path d="M 96 262 C 102 274 112 280 124 278" stroke="${STRAND}" stroke-width="2.5" fill="none" opacity=".4" stroke-linecap="round"/>`;

/** The anime "angel ring" highlight: a jagged band of light across the crown. */
function angelRing(k = 1): string {
  const q = (t: number): Pt => [
    (1 - t) ** 2 * 100 + 2 * (1 - t) * t * 150 + t * t * 200,
    (1 - t) ** 2 * 146 + 2 * (1 - t) * t * 114 + t * t * 146,
  ];
  const top: string[] = [];
  const bottom: string[] = [];
  const n = 20;
  for (let i = 0; i <= n; i++) {
    const [x, y] = q(i / n);
    const drop = [1.5, 6.5, 2.5, 8, 1, 5.5, 3, 7][i % 8] ?? 2;
    top.push(`${f(x)} ${f(y - 2.5 * k)}`);
    bottom.push(`${f(x + (i % 2 ? 1 : 0))} ${f(y + drop * k)}`);
  }
  return `M ${top.join(" L ")} L ${bottom.reverse().join(" L ")} Z`;
}

/** Crescent moon (hair clip), opening to the right. */
function moon(cx: number, cy: number, r: number): string {
  const top = `${f(cx + r * 0.45)} ${f(cy - r * 0.9)}`;
  const bottom = `${f(cx + r * 0.45)} ${f(cy + r * 0.9)}`;
  return `M ${top} A ${r} ${r} 0 1 0 ${bottom} A ${f(r * 0.95)} ${f(r * 0.95)} 0 0 1 ${top} Z`;
}

function sparkle(cx: number, cy: number, r: number): string {
  const s = r * 0.24;
  return `M ${cx} ${cy - r} L ${f(cx + s)} ${f(cy - s)} L ${cx + r} ${cy} L ${f(cx + s)} ${f(cy + s)} L ${cx} ${cy + r} L ${f(cx - s)} ${f(cy + s)} L ${cx - r} ${cy} L ${f(cx - s)} ${f(cy - s)} Z`;
}

// ---------------------------------------------------------------- emotion effects

/** Where each effect sits on the head (viewBox units). */
export const TEAR_AT = { x: 116, y: 211 };
export const SWEAT_AT = { x: 197, y: 150 };
export const ANGER_AT = { x: 188, y: 122 };
export const SPARKLES_AT = [
  { x: 92, y: 128, r: 7 },
  { x: 212, y: 108, r: 5.5 },
  { x: 222, y: 172, r: 4.5 },
];

/** A water drop pointing up, with a small highlight; `k` scales it. */
function drop(k: number, fill: string, line: string): string {
  const p = (x: number, y: number) => `${f(x * k)} ${f(y * k)}`;
  return `<path d="M ${p(0, -6)} C ${p(3, -1)} ${p(5, 2)} ${p(5, 4.5)} C ${p(5, 8)} ${p(-5, 8)} ${p(-5, 4.5)} C ${p(-5, 2)} ${p(-3, -1)} ${p(0, -6)} Z" fill="${fill}" stroke="${line}" stroke-width=".9"/>
    <path d="M ${p(-2.2, 2.5)} Q ${p(-2.4, 5)} ${p(-0.6, 6)}" stroke="#fff" stroke-width="${f(1.1 * k)}" fill="none" stroke-linecap="round" opacity=".85"/>`;
}

// ---------------------------------------------------------------- arms

/** Joint positions for the left arm (viewer's left); the right arm is mirrored. */
export const SHOULDER = { x: 70, y: 330 };
export const ELBOW = { x: 64, y: 452 };
export const WRIST = { x: 126, y: 548 };

/** One finger: a capsule with a nail and a knuckle crease, `len` long, `w` wide. */
function finger(y: number, w: number, len: number, angle: number): string {
  const h = w / 2;
  return `
    <g transform="translate(23 ${y}) rotate(${angle})">
      <rect x="-2" y="${f(-h)}" width="${f(len + 2)}" height="${f(w)}" rx="${f(h)}" fill="url(#hand)" stroke="${SKIN_LINE}" stroke-width=".85"/>
      <rect x="${f(len - 4.8)}" y="${f(-h + 0.9)}" width="4.2" height="${f(w - 1.8)}" rx="1.6" fill="#f8d3cc" stroke="#dea49a" stroke-width=".4"/>
      <path d="M ${f(len * 0.42)} ${f(-h + 0.9)} Q ${f(len * 0.42 + 1)} 0 ${f(len * 0.42)} ${f(h - 0.9)}" stroke="#dfa294" stroke-width=".5" fill="none"/>
    </g>`;
}

/** Back of a relaxed hand, fingers draped forward. Local frame: wrist at the origin, fingers along +x. */
const HAND = `
  <path d="M 4 -9 C 9 -15 16 -17.5 22 -17 C 25 -16.8 25.5 -13.5 23 -12.6 C 17 -11.5 11 -10.5 6 -7 Z" fill="url(#hand)" stroke="${SKIN_LINE}" stroke-width=".9" stroke-linejoin="round"/>
  <path d="M 19.5 -16.6 C 22 -16.8 24 -16 23.6 -14.2 C 22 -14 20.5 -14.3 19.5 -15 Z" fill="#f8d3cc"/>
  ${finger(7.6, 4.2, 15, 14)}${finger(3.2, 4.8, 18.5, 9)}${finger(-1.4, 5, 20, 5)}${finger(-6.2, 5, 18.5, 1)}
  <path d="M -2 -9 C 6 -11.5 15 -12 22 -10.5 C 26 -9.5 27.5 -5 27 0 C 26.5 5 25 9 21 10 C 13 11.5 5 11 -2 9 Z" fill="url(#hand)" stroke="${SKIN_LINE}" stroke-width="1" stroke-linejoin="round"/>
  <path d="M 4 -5 L 22 -6.5 M 4 0 L 22 -1.5 M 4 5 L 21 3.5" stroke="#eec3b5" stroke-width=".7" opacity=".7" stroke-linecap="round"/>
  <path d="M 24.5 -8 Q 26 -6 24.8 -4 M 25 -3 Q 26.4 -1 25.2 1 M 24.8 2 Q 26 4 24.6 6" stroke="#dfa294" stroke-width=".6" fill="none"/>
  <path d="M 3 -7 C 10 -9 17 -9 22 -8" stroke="#fff" stroke-width="1" fill="none" opacity=".55" stroke-linecap="round"/>`;

/**
 * One arm in the receptionist pose: hanging from the shoulder, forearm across
 * the waist, hand resting over the other. Nested groups so the forearm and
 * hand follow the upper arm.
 */
function arm(side: "L" | "R"): string {
  return `
  <g id="arm${side}">
    <path d="M 58 318 C 46 346 43 398 47 452 C 54 460 74 462 83 454 C 85 420 88 384 90 350 C 84 334 72 322 58 318 Z" fill="url(#sleeve)" stroke="${LINE}" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M 52 340 C 48 380 48 420 50 446" stroke="#2a2d35" stroke-width="5" fill="none" opacity=".35" stroke-linecap="round"/>
    <path d="M 62 324 C 70 330 78 340 84 352" stroke="#6b7180" stroke-width="1" fill="none" opacity=".7"/>
    <path d="M 60 420 C 66 424 74 424 80 420 M 56 436 C 64 440 72 440 80 436" stroke="#2a2d35" stroke-width="1" fill="none" opacity=".6" stroke-linecap="round"/>
    <g id="forearm${side}">
      <path d="M 47 446 C 45 461 51 472 58 476 L 115 557 C 125 556 134 550 139 541 L 83 449 C 72 442 56 441 47 446 Z" fill="url(#sleeve)" stroke="${LINE}" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M 58 470 C 66 466 74 462 80 456 M 72 486 C 78 480 84 476 88 470" stroke="#2a2d35" stroke-width="1" fill="none" opacity=".6" stroke-linecap="round"/>
      <path d="M 64 476 L 116 553" stroke="#2a2d35" stroke-width="4" opacity=".3" stroke-linecap="round"/>
      <path d="M 106.5 545 L 131 529.5" stroke="#eef0f5" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M 114.5 556 L 139 541 L 142.5 546 L 118 561 Z" fill="#f7f8fc" stroke="${LINE}" stroke-width="1" stroke-linejoin="round"/>
      <g id="hand${side}">
        <g transform="translate(128 551) rotate(34)">${HAND}</g>
      </g>
    </g>
  </g>`;
}

// ---------------------------------------------------------------- outfit

/** Left lapel of the jacket; the right one is the same path mirrored. */
const LAPEL = "M 127 282 L 110 312 L 120 318 L 106 327 L 146 408 L 150 400 L 133 312 Z";
const LAPEL_PIPING = "M 111.8 313.6 L 118 318 L 108 327.5 L 145.6 403.5";
const TORSO =
  "M 126 280 C 104 286 76 296 62 312 C 52 322 50 340 54 356 L 72 380 C 80 410 90 440 90 465 " +
  "C 90 500 74 545 64 600 L 236 600 C 226 545 210 500 210 465 C 210 440 220 410 228 380 " +
  "L 246 356 C 250 340 248 322 238 312 C 224 296 196 286 174 280 Z";

// ---------------------------------------------------------------- the drawing

export const CHARACTER_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.width} ${VIEWBOX.height}" preserveAspectRatio="xMidYMax meet" aria-label="Yume">
  <defs>
    <linearGradient id="hair" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#9285a2"/>
      <stop offset="0.5" stop-color="#75688a"/>
      <stop offset="1" stop-color="#594d6e"/>
    </linearGradient>
    <linearGradient id="hairFront" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#9a8eaa"/>
      <stop offset="0.65" stop-color="#7a6d8f"/>
      <stop offset="1" stop-color="#63577a"/>
    </linearGradient>
    <linearGradient id="hairDeep" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5e5274"/>
      <stop offset="1" stop-color="#3f3554"/>
    </linearGradient>
    <linearGradient id="skin" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f6d5c7"/>
      <stop offset="0.35" stop-color="#fff1e9"/>
      <stop offset="1" stop-color="#fdeee6"/>
    </linearGradient>
    <linearGradient id="hand" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff1e9"/>
      <stop offset="1" stop-color="#f6d6c8"/>
    </linearGradient>
    <linearGradient id="lid" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0.6" stop-color="#fbe6dc"/>
      <stop offset="1" stop-color="#e9bcae"/>
    </linearGradient>
    <linearGradient id="iris" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#10285c"/>
      <stop offset="0.45" stop-color="#1f5fb4"/>
      <stop offset="0.8" stop-color="#3ea0ea"/>
      <stop offset="1" stop-color="#a6e2ff"/>
    </linearGradient>
    <linearGradient id="jacket" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#555a66"/>
      <stop offset="1" stop-color="#3b3f4a"/>
    </linearGradient>
    <linearGradient id="sleeve" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#3d414c"/>
      <stop offset="1" stop-color="#565b67"/>
    </linearGradient>
    <linearGradient id="shirt" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#d9dce6"/>
      <stop offset="0.3" stop-color="#f7f8fc"/>
      <stop offset="1" stop-color="#e6e8f0"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fdeeb6"/>
      <stop offset="1" stop-color="#d8a648"/>
    </linearGradient>
    <linearGradient id="gloss" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".55"/>
      <stop offset=".5" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="cheek">
      <stop offset="0" stop-color="#f08a92" stop-opacity=".7"/>
      <stop offset="1" stop-color="#f08a92" stop-opacity="0"/>
    </radialGradient>
    <pattern id="stripes" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
      <rect width="8" height="8" fill="#3aa2ee"/>
      <rect width="2.6" height="8" fill="#eef7ff"/>
      <rect x="4.6" width="1.6" height="8" fill="#1b4ea6"/>
    </pattern>
    <pattern id="twill" width="4" height="4" patternUnits="userSpaceOnUse">
      <path d="M 0 4 L 4 0" stroke="#6a7080" stroke-width=".5"/>
    </pattern>
    <path id="faceShape" d="M 101 140 C 100.5 160 100.5 180 102 196 C 103.5 212 107 226 113 234 C 120 243 132 251 142 255 Q 150 260.5 158 255 C 168 251 180 243 187 234 C 193 226 196.5 212 198 196 C 199.5 180 199.5 160 199 140 C 199 118 178 106 150 106 C 122 106 101 118 101 140 Z"/>
    <path id="bangsShape" d="${BANGS}"/>
    <path id="torsoShape" d="${TORSO}"/>
    <path id="sideL" d="M 100 128 C 86 162 82 204 84 238 C 86 260 96 276 112 280 C 120 282 127 279 130 275 Q 131.5 272.5 128.5 271.5 C 119 268 112 258 108 246 C 103 226 102 198 107 168 Z"/>
    <path id="ear" d="M 104 184 C 96 178 89 184 91 195 C 93 206 98 214 106 214 Z"/>
    <clipPath id="faceClip"><use href="#faceShape"/></clipPath>
    <clipPath id="torsoClip"><use href="#torsoShape"/></clipPath>
    <clipPath id="eyeClip"><path d="${EYE_WHITE}"/></clipPath>
  </defs>

  <g id="root">
    <g id="hairBack">
      <path fill="url(#hair)" stroke="${HAIR_LINE}" stroke-width="1.2" stroke-linejoin="round" d="M 150 92 C 92 92 60 130 62 184 C 63 222 60 250 68 270 C 76 290 98 296 116 288 L 184 288 C 202 296 224 290 232 270 C 240 250 237 222 238 184 C 240 130 208 92 150 92 Z"/>
      <path fill="url(#hairDeep)" d="M 112 196 C 109 236 111 266 116 288 L 184 288 C 189 266 191 236 188 196 C 176 214 124 214 112 196 Z"/>
      ${BACK_HAIR_HALF}
      <g transform="translate(300 0) scale(-1 1)">${BACK_HAIR_HALF}</g>
    </g>

    <g id="body">
      <path fill="#fce9df" stroke="${SKIN_LINE}" stroke-width="1.1" d="M 137 232 L 137 288 Q 150 298 163 288 L 163 232 Z"/>
      <path fill="#efc3b4" d="M 137 240 Q 150 266 163 240 L 163 256 Q 150 276 137 256 Z"/>

      <use href="#torsoShape" fill="url(#jacket)" stroke="${LINE}" stroke-width="1.4"/>
      <g clip-path="url(#torsoClip)">
        <rect x="40" y="270" width="220" height="340" fill="url(#twill)" opacity=".35"/>
        <path d="M 72 380 C 80 410 90 440 90 465 C 90 500 74 545 64 600 L 88 600 C 92 560 100 510 102 470 C 98 440 88 410 82 370 Z" fill="#2c2f38" opacity=".45"/>
        <path d="M 228 380 C 220 410 210 440 210 465 C 210 500 226 545 236 600 L 212 600 C 208 560 200 510 198 470 C 202 440 212 410 218 370 Z" fill="#2c2f38" opacity=".3"/>
        <path d="M 90 468 C 116 478 184 478 210 468" stroke="#2a2d35" stroke-width="1.2" fill="none" opacity=".6"/>
        <path d="M 65 586 C 105 600 195 600 235 586 L 236 600 L 64 600 Z" fill="#2b2e36"/>
        <path d="M 65 586 C 105 600 195 600 235 586" stroke="#eef0f5" stroke-width="1.8" fill="none"/>
        <g stroke="#6b7180" stroke-width="1" fill="none" stroke-linecap="round" opacity=".55">
          <path d="M 110 420 C 112 445 112 460 110 480 C 106 520 100 560 96 596"/><path d="M 190 420 C 188 445 188 460 190 480 C 194 520 200 560 204 596"/>
        </g>
      </g>

      <path fill="url(#shirt)" stroke="${LINE}" stroke-width="1" d="M 126 278 Q 150 290 174 278 L 168 312 L 150 404 L 132 312 Z"/>
      <path d="M 150 312 L 150 404" stroke="#c9ccd8" stroke-width="1"/>
      <path fill="#f9fafd" stroke="${LINE}" stroke-width="1.1" stroke-linejoin="round" d="M 134 274 C 138 284 144 290 150 295 L 139 310 L 124 290 Z"/>
      <path fill="#f9fafd" stroke="${LINE}" stroke-width="1.1" stroke-linejoin="round" d="M 166 274 C 162 284 156 290 150 295 L 161 310 L 176 290 Z"/>

      <path d="${LAPEL}" fill="#4a4f5b" stroke="${LINE}" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="${LAPEL}" transform="translate(300 0) scale(-1 1)" fill="#4f5461" stroke="${LINE}" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="${LAPEL_PIPING}" stroke="#eef0f5" stroke-width="1.8" fill="none" stroke-linejoin="round"/>
      <path d="${LAPEL_PIPING}" transform="translate(300 0) scale(-1 1)" stroke="#eef0f5" stroke-width="1.8" fill="none" stroke-linejoin="round"/>
      <path d="M 150 408 L 150 590" stroke="${LINE}" stroke-width="1.3"/>
      <path d="M 152.6 410 L 152.6 590" stroke="#eef0f5" stroke-width="1.6"/>
      <g fill="#2b2e36" stroke="#1d1f25" stroke-width=".8">
        <circle cx="144" cy="432" r="3.4"/><circle cx="144" cy="476" r="3.4"/>
      </g>
      <g fill="none" stroke="#6b7080" stroke-width=".7"><circle cx="143.3" cy="431.3" r="1.6"/><circle cx="143.3" cy="475.3" r="1.6"/></g>
      <path d="M 182 372 L 208 368" stroke="#eef0f5" stroke-width="1.6" stroke-linecap="round"/>
      <rect x="94" y="364" width="30" height="8" rx="1.2" fill="#f6f7fb" stroke="#9aa0ae" stroke-width=".7" transform="rotate(4 109 368)"/>
      <text x="109" y="370.2" font-size="5.2" font-family="sans-serif" font-weight="700" text-anchor="middle" letter-spacing=".8" fill="#3b4150" transform="rotate(4 109 368)">YUME</text>

      <path fill="url(#stripes)" stroke="${LINE}" stroke-width="1" d="M 137 278 Q 150 289 163 278 L 164 286 Q 150 298 136 286 Z"/>
      <path fill="url(#stripes)" stroke="${LINE}" stroke-width="1.1" stroke-linejoin="round" d="M 147 298 C 137 308 129 324 128 346 C 136 336 145 320 152 302 Z"/>
      <path fill="url(#stripes)" stroke="${LINE}" stroke-width="1.1" stroke-linejoin="round" d="M 151 300 C 152 318 156 334 165 346 C 165 328 161 311 155 298 Z"/>
      <path d="M 145 304 C 139 314 134 326 132 338" stroke="#fff" stroke-width="1.2" fill="none" opacity=".5" stroke-linecap="round"/>
      <ellipse cx="150" cy="294" rx="7.5" ry="6" fill="url(#stripes)" stroke="${LINE}" stroke-width="1.1"/>
      <ellipse cx="150" cy="294" rx="7.5" ry="6" fill="url(#gloss)"/>

      <g transform="translate(300 0) scale(-1 1)">${arm("R")}</g>
      ${arm("L")}
    </g>

    <g id="head">
      <g id="ponytail">${drillCurl()}</g>
      <use href="#ear" fill="#fbe3d8" stroke="${SKIN_LINE}" stroke-width="1.1"/>
      <path d="M 101 189 C 96 188 95 194 97 200 C 98 204 100 206 102 207" stroke="#d99b8f" stroke-width="1" fill="none" stroke-linecap="round"/>
      <use href="#ear" transform="translate(300 0) scale(-1 1)" fill="#fbe3d8" stroke="${SKIN_LINE}" stroke-width="1.1"/>

      <use href="#faceShape" fill="url(#skin)" stroke="${SKIN_LINE}" stroke-width="1.2"/>
      <g clip-path="url(#faceClip)">
        <path d="M 102 160 C 101 178 101 186 102 196 C 103.5 212 107 226 113 234 C 120 243 132 251 142 255 Q 146.5 257 150 257.7 C 137 250 123 240 116 230 C 109 218 105.5 196 105 160 Z" fill="#f0c3b4" opacity=".75"/>
        <use href="#bangsShape" transform="translate(-2 6)" fill="#ecb9aa" opacity=".8"/>
        <path d="M 120 242 C 128 248 136 252 142 253.5 Q 150 256.5 158 253.5 C 164 252 172 248 180 242 C 172 250 164 254.5 158 256 Q 150 259 142 256 C 136 254.5 128 250 120 242 Z" fill="#f0c3b4" opacity=".55"/>
      </g>

      <g id="blushL" opacity=".3">
        <ellipse cx="121" cy="220" rx="13" ry="6.5" fill="url(#cheek)"/>
        <path d="M 116 218 l -2 4.2 M 120.5 218 l -2 4.2 M 125 218 l -2 4.2" stroke="#e07a84" stroke-width="1" stroke-linecap="round"/>
      </g>
      <g id="blushR" opacity=".3">
        <ellipse cx="179" cy="220" rx="13" ry="6.5" fill="url(#cheek)"/>
        <path d="M 179 218 l -2 4.2 M 183.5 218 l -2 4.2 M 188 218 l -2 4.2" stroke="#e07a84" stroke-width="1" stroke-linecap="round"/>
      </g>

      <g transform="translate(126 200) scale(.92)">${eye("L")}</g>
      <g transform="translate(174 200) scale(-.92 .92)">${eye("R")}</g>

      <path d="M 152 209 C 153.5 214 154.5 219 154 223.5 L 150.5 224.5 C 152 220 152.5 214 152 209 Z" fill="#ecb8aa" opacity=".75"/>
      <path d="M 154 223.6 Q 151.4 226.2 148.2 224.6" stroke="#c07a70" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      <circle cx="150.6" cy="220.8" r=".9" fill="#fff" opacity=".75"/>
      <path id="mouth" d="M 143.5 238 Q 150 240.5 156.5 238" fill="#963c4c" stroke="#7a2f3f" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>

      <g id="sideLocks">
        <use href="#sideL" fill="url(#hairFront)" stroke="${HAIR_LINE}" stroke-width="1.1" stroke-linejoin="round"/>
        <use href="#sideL" transform="translate(300 0) scale(-1 1)" fill="url(#hairFront)" stroke="${HAIR_LINE}" stroke-width="1.1" stroke-linejoin="round"/>
        ${SIDE_LOCK_HALF}
        <g transform="translate(300 0) scale(-1 1)">${SIDE_LOCK_HALF}</g>
      </g>

      <g stroke="${HAIR_LINE}" stroke-width=".8" fill="none" opacity=".6" stroke-linecap="round">
        <path d="M 140 103 C 136 96 130 93 123 94"/><path d="M 162 103 C 168 97 174 95 180 97"/><path d="M 150 102 C 151 96 154 92 158 90"/>
      </g>
      <use href="#bangsShape" transform="translate(-1.5 3)" fill="url(#hairDeep)" stroke="${HAIR_LINE}" stroke-width=".8" stroke-linejoin="round" opacity=".85"/>
      <use href="#bangsShape" fill="url(#hairFront)" stroke="${HAIR_LINE}" stroke-width="1.2" stroke-linejoin="round"/>
      <g stroke="${STRAND}" stroke-width="1" fill="none" opacity=".6" stroke-linecap="round">
        <path d="${bangStrands()}"/>
      </g>
      <g stroke="${STRAND}" stroke-width=".6" fill="none" opacity=".38" stroke-linecap="round">
        <path d="${fineStrands()}"/>
      </g>
      <path d="M 147 142 C 147 130 148 118 150 106" stroke="${STRAND}" stroke-width="1.2" fill="none" opacity=".6" stroke-linecap="round"/>
      <path d="${angelRing(1.9)}" fill="${SHINE}" opacity=".18"/>
      <path d="${angelRing()}" fill="#d6cde3" opacity=".42"/>
      <path d="M 186 180 C 182 162 174 148 164 138" stroke="#e4def0" stroke-width="1.1" fill="none" opacity=".5" stroke-linecap="round"/>
      <path d="M 120 176 C 120 160 124 148 132 138" stroke="#e4def0" stroke-width=".9" fill="none" opacity=".4" stroke-linecap="round"/>
      <path d="${moon(110, 152, 6.5)}" fill="url(#gold)" stroke="#a9772f" stroke-width=".9" stroke-linejoin="round"/>
      <path d="${sparkle(117.5, 160, 3.2)}" fill="#fff3c4" stroke="#a9772f" stroke-width=".6"/>

      <g transform="translate(126 176)"><path id="browL" d="M -18 3.5 Q -6 -5.5 15 -1.5 Q -5 -2.2 -18 3.5 Z" fill="#45384f" stroke="#45384f" stroke-width=".6" stroke-linejoin="round" opacity=".85"/></g>
      <g transform="translate(174 176) scale(-1 1)"><path id="browR" d="M -18 3.5 Q -6 -5.5 15 -1.5 Q -5 -2.2 -18 3.5 Z" fill="#45384f" stroke="#45384f" stroke-width=".6" stroke-linejoin="round" opacity=".85"/></g>

      <!-- Emotion effects: hidden until an expression or mood fades them in. -->
      <g id="fxTear" opacity="0" visibility="hidden">
        <g id="fxTearDrop" transform="translate(${TEAR_AT.x} ${TEAR_AT.y})">${drop(0.75, "#cfeaff", "#86b8e2")}</g>
      </g>
      <g id="fxSweat" opacity="0" visibility="hidden">
        <g id="fxSweatDrop" transform="translate(${SWEAT_AT.x} ${SWEAT_AT.y}) rotate(-12)">${drop(1.25, "#d9efff", "#8cbfe6")}</g>
      </g>
      <g id="fxAnger" opacity="0" visibility="hidden">
        <g id="fxAngerMark" transform="translate(${ANGER_AT.x} ${ANGER_AT.y})">
          <path d="M -7 -2.5 Q -2.5 -2.5 -2.5 -7 M 2.5 -7 Q 2.5 -2.5 7 -2.5 M 7 2.5 Q 2.5 2.5 2.5 7 M -2.5 7 Q -2.5 2.5 -7 2.5" stroke="#e0505e" stroke-width="2.6" fill="none" stroke-linecap="round"/>
        </g>
      </g>
      <g id="fxSparkle" opacity="0" visibility="hidden">
        ${SPARKLES_AT.map((p, i) => `<g id="fxSpark${i}" transform="translate(${p.x} ${p.y})"><path d="${sparkle(0, 0, p.r)}" fill="#fff6c9" stroke="#e2b64a" stroke-width=".8" stroke-linejoin="round"/></g>`).join("\n        ")}
      </g>
    </g>
  </g>
</svg>`;

/** Bounding box of the drawn character in viewBox units (for click-through). */
export const CHARACTER_BOUNDS = { x: 43, y: 92, width: 214, height: 528 };
/** Points (viewBox units) used for layout, gaze and the mouth. */
export const FACE_CENTER = { x: 150, y: 200 };
export const HEAD_PIVOT = { x: 150, y: 262 };
export const MOUTH_CENTER = { x: 150, y: 238 };
