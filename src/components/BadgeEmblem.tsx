import { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Lock, X } from 'lucide-react';

export type BadgeShape = 'circle' | 'hex' | 'oct' | 'ros12' | 'ros16';

export interface BadgeTier {
  lv: number;
  days: number;
  name: string;
  metal: string;
  glyph: string;
  shape: BadgeShape;
  desc: string;
  /** 7-stop high-contrast metallic reflection gradient for bezel rim */
  rim: readonly [string, string, string, string, string, string, string];
  /** 3-stop dark oxidized coin thickness / side-wall gradient */
  edge: readonly [string, string, string];
  /** 3-stop concave recessed struck-metal dial dish radial gradient */
  face: readonly [string, string, string];
  /** 5-stop polished relief metal gradient for central math glyph */
  glyphStops: readonly [string, string, string, string, string];
  /** Accent hue for progress bar & metadata */
  glow: string;
  /** [readableMid, deepShadow, topHighlight, bottomBounce] */
  ribbon: readonly [string, string, string, string];
  /** [sunlitBlade, midtone, shadedBlade] */
  laurel?: readonly [string, string, string];
  crown?: boolean;
  /** [gemHighlight, gemDeep] for Lv.7+ crown settings */
  gem?: readonly [string, string];
  /** Static PVD iridescent titanium-obsidian finish */
  holo?: boolean;
}

export const BADGE_TIERS: readonly BadgeTier[] = [
  {
    lv: 1,
    days: 1,
    name: '萌芽',
    metal: '紫铜',
    glyph: '+',
    shape: 'circle',
    desc: '第一笔落下，口算之旅由此启程。',
    rim: ['#FFF1E6', '#E59F73', '#9E532B', '#3E1C0B', '#B8693E', '#F0BA92', '#6B3416'],
    edge: ['#3B1908', '#8A4824', '#2A1105'],
    face: ['#AD6238', '#6B3318', '#2C1206'],
    glyphStops: ['#FFF9F5', '#FDDDC4', '#E29768', '#964E27', '#F2BE98'],
    glow: '#D9804E',
    ribbon: ['#B85E31', '#692C10', '#E89B6E', '#421A08'],
  },
  {
    lv: 2,
    days: 7,
    name: '破土',
    metal: '青铜',
    glyph: '−',
    shape: 'circle',
    desc: '坚持一周，练习节奏开始形成。',
    rim: ['#FDF3D6', '#CFA254', '#8A6222', '#342208', '#A97A31', '#E6C57E', '#573A10'],
    edge: ['#2E1E06', '#765319', '#211403'],
    face: ['#91692A', '#563B12', '#231604'],
    glyphStops: ['#FFFBEF', '#F5DF9F', '#D4A54C', '#7A5414', '#EBD07E'],
    glow: '#C89844',
    ribbon: ['#966E24', '#4F360B', '#D8B36A', '#301F05'],
  },
  {
    lv: 3,
    days: 14,
    name: '精进',
    metal: '白银',
    glyph: '×',
    shape: 'hex',
    desc: '两周打磨，速度与准度同步提升。',
    rim: ['#FFFFFF', '#DDE2E9', '#8E98A8', '#333A46', '#ABB4C2', '#EEF2F7', '#565F6E'],
    edge: ['#2A303A', '#737D8D', '#1E232B'],
    face: ['#798393', '#424956', '#1A1E25'],
    glyphStops: ['#FFFFFF', '#E2E7EE', '#8F99A9', '#3E4654', '#CBD2DC'],
    glow: '#94A3B8',
    ribbon: ['#697383', '#353C47', '#C9D0DB', '#20242C'],
  },
  {
    lv: 4,
    days: 30,
    name: '恒心',
    metal: '赤金',
    glyph: '÷',
    shape: 'hex',
    desc: '整整一个月，练习已成为习惯。',
    rim: ['#FFFBE0', '#F5CB5C', '#B67B16', '#462A03', '#D49A2B', '#FDE187', '#754B08'],
    edge: ['#3B2402', '#9C6912', '#271701'],
    face: ['#AA7516', '#613E07', '#291801'],
    glyphStops: ['#FFFDF0', '#FCE082', '#C58A1E', '#5D3904', '#EAC04D'],
    glow: '#E5AA2E',
    ribbon: ['#BD8214', '#6E4606', '#F4CC63', '#402702'],
  },
  {
    lv: 5,
    days: 60,
    name: '心算',
    metal: '铂金',
    glyph: '√',
    shape: 'oct',
    desc: '六十天沉淀，数字在脑中自然流动。',
    rim: ['#F6FFFD', '#B2E6DE', '#4B968D', '#133C38', '#73B9B0', '#DCF7F2', '#27655E'],
    edge: ['#113531', '#3E7F77', '#0A211F'],
    face: ['#2F7C74', '#164540', '#071D1B'],
    glyphStops: ['#FAFFFE', '#C2EEE7', '#579E95', '#1F534E', '#A1DDD4'],
    glow: '#49B8AB',
    ribbon: ['#2B7D75', '#11413C', '#9EDBD2', '#092522'],
    laurel: ['#F2FFFC', '#8BC6BD', '#2D6D66'],
  },
  {
    lv: 6,
    days: 100,
    name: '速算',
    metal: '蓝宝',
    glyph: 'π',
    shape: 'oct',
    desc: '百日不辍，出手即是答案。',
    rim: ['#EEF4FF', '#7BA8F5', '#2753B8', '#0D1E52', '#4D7ED9', '#CFE1FF', '#193580'],
    edge: ['#0C1A47', '#244A9E', '#070F2B'],
    face: ['#274CA8', '#142A66', '#060E28'],
    glyphStops: ['#F5F9FF', '#ACC9FA', '#4271CC', '#163075', '#8EB6F7'],
    glow: '#4B82EC',
    ribbon: ['#2550BA', '#0E245C', '#92B8FA', '#08153A'],
    laurel: ['#FFF5CF', '#C99838', '#6B480C'],
  },
  {
    lv: 7,
    days: 200,
    name: '神算',
    metal: '紫晶',
    glyph: '∑',
    shape: 'ros12',
    desc: '两百天锤炼，复杂运算也举重若轻。',
    rim: ['#F9EFFF', '#C595F7', '#6E32B8', '#240B4B', '#965CE0', '#E4CCFF', '#411878'],
    edge: ['#1D083D', '#5B289B', '#110424'],
    face: ['#5B29A3', '#2E115C', '#0F0424'],
    glyphStops: ['#FCF7FF', '#DAB8FF', '#884DCF', '#3B1570', '#BE91F5'],
    glow: '#9F64E8',
    ribbon: ['#6D34B8', '#2E0E5C', '#C9A1FA', '#1A0736'],
    laurel: ['#FFF5CF', '#C99838', '#6B480C'],
    crown: true,
    gem: ['#F5D0FE', '#6D28D9'],
  },
  {
    lv: 8,
    days: 365,
    name: '宗师',
    metal: '幻彩曜石',
    glyph: '∞',
    shape: 'ros16',
    desc: '整整一年的坚持，致敬无限可能。',
    rim: ['#FFFFFF', '#D4D9E6', '#7F879A', '#1B1E28', '#A6AEC2', '#EEF1F8', '#3F4554'],
    edge: ['#0B0D14', '#4A5060', '#06070B'],
    face: ['#2B2D3D', '#10121A', '#040407'],
    glyphStops: ['#FFFFFF', '#DFD9FF', '#99B2DC', '#3D3B54', '#E5D1EC'],
    glow: '#B896E8',
    ribbon: ['#383B4E', '#0F1017', '#C5CBD9', '#06070A'],
    laurel: ['#FFFFFF', '#B5BED1', '#485063'],
    crown: true,
    gem: ['#E0F2FE', '#6366F1'],
    holo: true,
  },
];

export function getBadgeTier(totalDays: number): BadgeTier | null {
  let matched: BadgeTier | null = null;
  for (const tier of BADGE_TIERS) {
    if (totalDays >= tier.days) matched = tier;
  }
  return matched;
}

export function getNextBadgeTier(totalDays: number): BadgeTier | null {
  for (const tier of BADGE_TIERS) {
    if (totalDays < tier.days) return tier;
  }
  return null;
}

export function getBadgeProgress(totalDays: number): {
  current: BadgeTier | null;
  next: BadgeTier | null;
  pct: number;
  remaining: number;
} {
  const current = getBadgeTier(totalDays);
  const next = getNextBadgeTier(totalDays);
  if (!next) {
    return { current, next: null, pct: 100, remaining: 0 };
  }
  const base = current ? current.days : 0;
  const span = Math.max(1, next.days - base);
  const pct = Math.min(100, Math.max(0, Math.round(((totalDays - base) / span) * 100)));
  return { current, next, pct, remaining: Math.max(0, next.days - totalDays) };
}

const CENTER = 70;
const INRADIUS_RATIO: Record<BadgeShape, number> = {
  circle: 1,
  hex: 0.866,
  oct: 0.924,
  ros12: 0.89,
  ros16: 0.9,
};
// Restrained static pearlescent PVD titanium-obsidian reflection stops (no rotation/animation)
const HOLO_STATIC_STOPS: readonly { offset: string; color: string }[] = [
  { offset: '0', color: '#FFFFFF' },
  { offset: '0.16', color: '#CBD4E6' },
  { offset: '0.3', color: '#E8D3EB' },
  { offset: '0.45', color: '#272936' },
  { offset: '0.58', color: '#8FB2CE' },
  { offset: '0.72', color: '#C6B9DC' },
  { offset: '0.86', color: '#F0ECE2' },
  { offset: '1', color: '#393D4D' },
];
const GLYPH_FONT_SIZE: Record<string, number> = {
  '∞': 46,
  '∑': 36,
  '√': 38,
  'π': 40,
};
const GLYPH_DY: Record<string, number> = {
  '√': 2,
  'π': -1,
  '∑': 0,
  '∞': -2,
};
const LATHE_RADII: readonly number[] = [31.5, 27.5, 23.5, 19.5, 15.5, 11.5];

function fmt(n: number): string {
  return n.toFixed(2);
}

function buildPolygonPath(sides: number, r: number, startDeg: number, innerR?: number): string {
  const count = innerR ? sides * 2 : sides;
  const pts: string[] = [];
  for (let i = 0; i < count; i++) {
    const a = ((startDeg + (i * 360) / count) * Math.PI) / 180;
    const rad = innerR && i % 2 === 1 ? innerR : r;
    pts.push(`${fmt(CENTER + rad * Math.cos(a))} ${fmt(CENTER + rad * Math.sin(a))}`);
  }
  return `M${pts.join(' L')} Z`;
}

function buildShapePath(shape: BadgeShape, r: number): string {
  switch (shape) {
    case 'circle':
      return `M ${CENTER - r} ${CENTER} A ${r} ${r} 0 1 0 ${CENTER + r} ${CENTER} A ${r} ${r} 0 1 0 ${CENTER - r} ${CENTER} Z`;
    case 'hex':
      return buildPolygonPath(6, r, -90);
    case 'oct':
      return buildPolygonPath(8, r, -90 + 22.5);
    case 'ros12':
      return buildPolygonPath(12, r, -90, r * 0.88);
    case 'ros16':
      return buildPolygonPath(16, r, -90, r * 0.9);
  }
}

const LAUREL_LEAVES = Array.from({ length: 8 }, (_, i) => {
  const R = 57.5;
  const a = 118 + i * 15;
  const rad = (a * Math.PI) / 180;
  const s = 1 - i * 0.045;
  return {
    key: i,
    x: fmt(CENTER + R * Math.cos(rad)),
    y: fmt(CENTER + R * Math.sin(rad)),
    tan: a + 90,
    s,
  };
});

const LAUREL_STEM_D = (() => {
  const R = 57.5;
  const a0 = (112 * Math.PI) / 180;
  const a1 = (228 * Math.PI) / 180;
  return `M${fmt(CENTER + R * Math.cos(a0))} ${fmt(CENTER + R * Math.sin(a0))} A ${R} ${R} 0 0 1 ${fmt(CENTER + R * Math.cos(a1))} ${fmt(CENTER + R * Math.sin(a1))}`;
})();

function SculptedLeaf({
  length,
  width,
  sunFill,
  shadeFill,
  veinStroke,
}: {
  length: number;
  width: number;
  sunFill: string;
  shadeFill: string;
  veinStroke: string;
}) {
  const l = fmt(length);
  const w = fmt(width);
  const x1 = fmt(length * 0.34);
  const x2 = fmt(length * 0.72);
  return (
    <g>
      <path d={`M0 0 Q ${x1} -${w} ${x2} -${fmt(width * 0.72)} Q ${fmt(length * 0.92)} -${fmt(width * 0.25)} ${l} 0 Z`} fill={sunFill} />
      <path d={`M0 0 Q ${x1} ${w} ${x2} ${fmt(width * 0.72)} Q ${fmt(length * 0.92)} ${fmt(width * 0.25)} ${l} 0 Z`} fill={shadeFill} />
      <line x1="0.4" y1="0" x2={fmt(length * 0.88)} y2="0" stroke={veinStroke} strokeWidth="0.45" strokeOpacity="0.85" />
    </g>
  );
}

interface BadgeEmblemProps {
  tier: BadgeTier;
  size?: number;
  locked?: boolean;
  ribbon?: boolean;
  className?: string;
}

export function BadgeEmblem({
  tier,
  size = 120,
  locked = false,
  ribbon = true,
  className,
}: BadgeEmblemProps) {
  const rawId = useId();
  const id = `nb${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const showDetail = size >= 80;
  const showGrooves = size >= 48;

  const geometry = useMemo(() => {
    const rRim = 48;
    const isRos = tier.shape.startsWith('ros');
    const rFace = isRos ? 35 : 37;
    const faceShape: BadgeShape = isRos ? 'circle' : tier.shape;
    const rimD = buildShapePath(tier.shape, rRim);
    const stepD = buildShapePath(faceShape, isRos ? 39.2 : 41.2);
    const faceD = buildShapePath(faceShape, rFace);
    const faceIn = rFace * INRADIUS_RATIO[faceShape];
    const rimIn = rRim * INRADIUS_RATIO[tier.shape] + 1.8;
    const beadR = (faceIn + rimIn) / 2;

    const beadCount = tier.lv >= 5 ? 32 : 24;
    const beads =
      tier.lv >= 2
        ? Array.from({ length: beadCount }, (_, i) => {
            const a = ((i * 360) / beadCount - 90) * (Math.PI / 180);
            return {
              x: fmt(CENTER + beadR * Math.cos(a)),
              y: fmt(CENTER + beadR * Math.sin(a)),
            };
          })
        : [];

    const ticks =
      tier.lv >= 3
        ? Array.from({ length: 36 }, (_, i) => {
            const a = ((i * 10 - 90) * Math.PI) / 180;
            const major = i % 3 === 0;
            const r1 = faceIn - (major ? 7.6 : 5.9);
            const r2 = faceIn - 3.3;
            return {
              major,
              x1: fmt(CENTER + r1 * Math.cos(a)),
              y1: fmt(CENTER + r1 * Math.sin(a)),
              x2: fmt(CENTER + r2 * Math.cos(a)),
              y2: fmt(CENTER + r2 * Math.sin(a)),
            };
          })
        : [];

    return { rimD, stepD, faceD, faceIn, beads, ticks };
  }, [tier.shape, tier.lv]);

  const rimFill = tier.holo ? `url(#${id}h)` : `url(#${id}r)`;
  const glyphFill = tier.holo ? `url(#${id}h)` : `url(#${id}g)`;
  const fontSize = GLYPH_FONT_SIZE[tier.glyph] ?? 44;
  const glyphY = CENTER + (GLYPH_DY[tier.glyph] ?? 0);
  const rimStops = [0, 0.14, 0.31, 0.49, 0.65, 0.84, 1];
  const glyphOffsets = [0, 0.24, 0.5, 0.74, 1];

  return (
    <svg
      viewBox="0 0 140 140"
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
      style={{
        display: 'block',
        overflow: 'visible',
        filter: locked ? 'grayscale(1) contrast(0.95) brightness(0.9)' : undefined,
        opacity: locked ? 0.36 : undefined,
      }}
    >
      <defs>
        {/* High-contrast 7-stop metallic bezel reflection */}
        <linearGradient id={`${id}r`} x1="0.1" y1="0.05" x2="0.9" y2="0.95">
          {tier.rim.map((c, i) => (
            <stop key={i} offset={fmt(rimStops[i])} stopColor={c} />
          ))}
        </linearGradient>

        {/* Horizontal dark oxidized coin thickness gradient */}
        <linearGradient id={`${id}ed`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={tier.edge[0]} />
          <stop offset="0.35" stopColor={tier.edge[1]} />
          <stop offset="0.65" stopColor={tier.edge[0]} />
          <stop offset="1" stopColor={tier.edge[2]} />
        </linearGradient>

        {/* Concave recessed struck metal dish radial gradient */}
        <radialGradient id={`${id}f`} cx="0.34" cy="0.28" r="0.74" fx="0.32" fy="0.25">
          <stop offset="0" stopColor={tier.face[0]} />
          <stop offset="0.56" stopColor={tier.face[1]} />
          <stop offset="1" stopColor={tier.face[2]} />
        </radialGradient>

        {/* Polished high-relief central glyph metal gradient */}
        <linearGradient id={`${id}g`} x1="0.15" y1="0" x2="0.85" y2="1">
          {tier.glyphStops.map((c, i) => (
            <stop key={i} offset={fmt(glyphOffsets[i])} stopColor={c} />
          ))}
        </linearGradient>

        {/* Outer chamfer bevel (top-left bright, bottom-right deep shadow) */}
        <linearGradient id={`${id}bv`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="0.28" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="0.52" stopColor="#000" stopOpacity="0.08" />
          <stop offset="0.82" stopColor="#000" stopOpacity="0.45" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.2" />
        </linearGradient>

        {/* Stepped inner bezel inverse chamfer */}
        <linearGradient id={`${id}bv2`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.62" />
          <stop offset="0.48" stopColor="#000" stopOpacity="0.12" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.5" />
        </linearGradient>

        {/* Recessed overhang inner-wall shadow */}
        <linearGradient id={`${id}in`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.72" />
          <stop offset="0.45" stopColor="#000" stopOpacity="0.15" />
          <stop offset="0.78" stopColor="#fff" stopOpacity="0.1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.42" />
        </linearGradient>

        {/* 3D hemispherical dome bead radial gradient */}
        <radialGradient id={`${id}bd`} cx="0.35" cy="0.3" r="0.65">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.35" stopColor={tier.rim[1]} />
          <stop offset="0.82" stopColor={tier.rim[2]} />
          <stop offset="1" stopColor={tier.edge[0]} />
        </radialGradient>

        {/* Brushed metallic curved nameplate ribbon gradient */}
        <linearGradient id={`${id}rb`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={tier.ribbon[2]} />
          <stop offset="0.22" stopColor={tier.ribbon[0]} />
          <stop offset="0.78" stopColor={tier.ribbon[1]} />
          <stop offset="1" stopColor={tier.ribbon[3]} />
        </linearGradient>

        {/* Subtle ribbon horizontal cylindrical sheen */}
        <linearGradient id={`${id}rbh`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity="0.32" />
          <stop offset="0.28" stopColor="#fff" stopOpacity="0.18" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.04" />
          <stop offset="0.74" stopColor="#000" stopOpacity="0.12" />
          <stop offset="1" stopColor="#000" stopOpacity="0.38" />
        </linearGradient>

        {/* Static upper-left specular dome highlight */}
        <radialGradient id={`${id}hl`} cx="0.5" cy="0.4" r="0.55">
          <stop offset="0" stopColor="#fff" stopOpacity="0.44" />
          <stop offset="0.58" stopColor="#fff" stopOpacity="0.1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>

        <clipPath id={`${id}c`}>
          <path d={geometry.rimD} />
        </clipPath>
        <clipPath id={`${id}fc`}>
          <path d={geometry.faceD} />
        </clipPath>

        {/* Grounded two-stage physical shadow (tight contact + soft ambient) */}
        <filter id={`${id}ds`} x="-30%" y="-30%" width="160%" height="170%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="1.4" result="b1" />
          <feOffset in="b1" dx="0" dy="1.8" result="o1" />
          <feFlood floodColor="#000" floodOpacity="0.46" result="f1" />
          <feComposite in="f1" in2="o1" operator="in" result="s1" />
          <feGaussianBlur in="SourceAlpha" stdDeviation="3.8" result="b2" />
          <feOffset in="b2" dx="0" dy="4.8" result="o2" />
          <feFlood floodColor="#000" floodOpacity="0.3" result="f2" />
          <feComposite in="f2" in2="o2" operator="in" result="s2" />
          <feMerge>
            <feMergeNode in="s2" />
            <feMergeNode in="s1" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        {/* Subtle relief shadow for laurel & crown */}
        <filter id={`${id}sd`} x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="1.6" stdDeviation="1.2" floodColor="#000" floodOpacity="0.42" />
        </filter>

        {tier.laurel && (
          <>
            <linearGradient id={`${id}ls`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={tier.laurel[0]} />
              <stop offset="1" stopColor={tier.laurel[1]} />
            </linearGradient>
            <linearGradient id={`${id}ld`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={tier.laurel[1]} />
              <stop offset="1" stopColor={tier.laurel[2]} />
            </linearGradient>
          </>
        )}

        {tier.gem && (
          <radialGradient id={`${id}gm`} cx="0.35" cy="0.3" r="0.7">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset="0.32" stopColor={tier.gem[0]} />
            <stop offset="1" stopColor={tier.gem[1]} />
          </radialGradient>
        )}

        {/* Static pearlescent PVD iridescent titanium-obsidian gradient for Lv.8 */}
        {tier.holo && (
          <linearGradient id={`${id}h`} x1="0.06" y1="0.04" x2="0.94" y2="0.96">
            {HOLO_STATIC_STOPS.map((st, i) => (
              <stop key={i} offset={st.offset} stopColor={st.color} />
            ))}
          </linearGradient>
        )}
      </defs>

      {/* 3D Sculpted Crown for Lv.7+ */}
      {tier.crown && tier.laurel && (
        <g filter={`url(#${id}sd)`}>
          {/* Shaded crown rear thickness */}
          <path
            d="M49 25.5 L44.5 9.5 L57.5 16.5 L70 4.5 L82.5 16.5 L95.5 9.5 L91 25.5 Z"
            fill={tier.laurel[2]}
          />
          {/* Sunlit left facets */}
          <path d="M50 24 L45 8 L58 15 L70 3 L70 24 Z" fill={`url(#${id}ls)`} />
          {/* Shaded right facets */}
          <path d="M70 3 L82 15 L95 8 L90 24 L70 24 Z" fill={`url(#${id}ld)`} />
          {/* Stepped crown base band with engraved fillet */}
          <path
            d="M49.5 21 Q70 18.8 90.5 21 L90.5 25.2 Q70 23 49.5 25.2 Z"
            fill={`url(#${id}ls)`}
            stroke={tier.laurel[2]}
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
          <line x1="52" y1="22.8" x2="88" y2="22.8" stroke={tier.laurel[2]} strokeWidth="0.45" strokeOpacity="0.65" />
          {[56, 63, 70, 77, 84].map((cx) => (
            <circle key={cx} cx={cx} cy={cx === 70 ? 21.8 : 22.4} r="0.95" fill={tier.laurel![0]} stroke={tier.laurel![2]} strokeWidth="0.35" />
          ))}
          {/* Outer crown contour */}
          <path
            d="M50 24 L45 8 L58 15 L70 3 L82 15 L95 8 L90 24 Z"
            fill="none"
            stroke={tier.laurel[2]}
            strokeWidth="0.7"
            strokeLinejoin="round"
          />
          {/* Center cabochon jewel setting with static specular pin-dot */}
          <circle cx="70" cy="4.2" r="3.1" fill={tier.laurel[2]} />
          <circle cx="70" cy="4.2" r="2.3" fill={tier.gem ? `url(#${id}gm)` : tier.glow} />
          <circle cx="69.1" cy="3.4" r="0.65" fill="#FFFFFF" opacity="0.95" />
          {/* Side jewel settings */}
          <circle cx="45" cy="8.2" r="2.2" fill={tier.laurel[2]} />
          <circle cx="45" cy="8.2" r="1.55" fill={tier.gem ? `url(#${id}gm)` : tier.glow} />
          <circle cx="44.4" cy="7.6" r="0.45" fill="#FFFFFF" opacity="0.9" />
          <circle cx="95" cy="8.2" r="2.2" fill={tier.laurel[2]} />
          <circle cx="95" cy="8.2" r="1.55" fill={tier.gem ? `url(#${id}gm)` : tier.glow} />
          <circle cx="94.4" cy="7.6" r="0.45" fill="#FFFFFF" opacity="0.9" />
        </g>
      )}

      {/* 3D Sculpted Laurel Wreath for Lv.5+ */}
      {tier.laurel && (
        <g filter={`url(#${id}sd)`}>
          {[false, true].map((mirrored) => (
            <g
              key={mirrored ? 'r' : 'l'}
              transform={mirrored ? 'translate(140 0) scale(-1 1)' : undefined}
            >
              <path
                d={LAUREL_STEM_D}
                fill="none"
                stroke={tier.laurel![2]}
                strokeWidth="2.1"
                strokeLinecap="round"
              />
              <path
                d={LAUREL_STEM_D}
                fill="none"
                stroke={`url(#${id}ls)`}
                strokeWidth="1.0"
                strokeLinecap="round"
              />
              {LAUREL_LEAVES.map((leaf) => (
                <g key={leaf.key}>
                  <g transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.tan - 36})`}>
                    <SculptedLeaf
                      length={13.8 * leaf.s}
                      width={3.6 * leaf.s}
                      sunFill={`url(#${id}ls)`}
                      shadeFill={`url(#${id}ld)`}
                      veinStroke={tier.laurel![0]}
                    />
                  </g>
                  <g transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.tan + 28})`}>
                    <SculptedLeaf
                      length={11.8 * leaf.s}
                      width={3.1 * leaf.s}
                      sunFill={`url(#${id}ls)`}
                      shadeFill={`url(#${id}ld)`}
                      veinStroke={tier.laurel![0]}
                    />
                  </g>
                </g>
              ))}
            </g>
          ))}
        </g>
      )}

      {/* Grounded medallion body */}
      <g filter={`url(#${id}ds)`}>
        {/* 3D Solid coin thickness / oxidized rim side-wall */}
        <path
          d={geometry.rimD}
          transform="translate(0 3)"
          fill={`url(#${id}ed)`}
          stroke={tier.edge[2]}
          strokeWidth="6.2"
          strokeLinejoin="round"
        />

        {/* Outer chamfered metallic bezel */}
        <path
          d={geometry.rimD}
          fill={rimFill}
          stroke={rimFill}
          strokeWidth="6"
          strokeLinejoin="round"
        />
      </g>

      {/* Clipped static anisotropic bowtie brushed-metal sheen on bezel */}
      <g clipPath={`url(#${id}c)`} pointerEvents="none">
        <path d="M70 70 L18 -10 L76 -10 Z" fill="#FFFFFF" opacity="0.19" />
        <path d="M70 70 L124 150 L66 150 Z" fill="#FFFFFF" opacity="0.14" />
        <path d="M70 70 L150 28 L150 86 Z" fill="#000000" opacity="0.2" />
        <path d="M70 70 L-10 112 L-10 56 Z" fill="#000000" opacity="0.18" />
      </g>

      {/* Outer crisp chamfer highlight/shadow edge */}
      <path
        d={geometry.rimD}
        fill="none"
        stroke={`url(#${id}bv)`}
        strokeWidth="1.35"
        strokeLinejoin="round"
      />

      {/* Secondary inner stepped bezel chamfer */}
      <path
        d={geometry.stepD}
        fill="none"
        stroke={`url(#${id}bv2)`}
        strokeWidth="1.1"
        strokeLinejoin="round"
      />

      {/* 3D Hemispherical metallic studs/beads for Lv.2+ */}
      {geometry.beads.map((b, i) => (
        <g key={i}>
          <circle
            cx={b.x}
            cy={b.y}
            r="1.25"
            transform="translate(0.32 0.42)"
            fill="#000000"
            opacity="0.52"
          />
          <circle
            cx={b.x}
            cy={b.y}
            r="1.12"
            fill={`url(#${id}bd)`}
          />
        </g>
      ))}

      {/* Concave recessed struck-metal dial well */}
      <path
        d={geometry.faceD}
        fill={`url(#${id}f)`}
        stroke={tier.holo ? `url(#${id}h)` : tier.edge[1]}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Clipped sunburst & lathe-turned concentric satin metallic texture */}
      <g clipPath={`url(#${id}fc)`} pointerEvents="none">
        <path d="M70 70 L28 18 L78 14 Z" fill="#FFFFFF" opacity="0.11" />
        <path d="M70 70 L114 122 L62 126 Z" fill="#FFFFFF" opacity="0.08" />
        <path d="M70 70 L124 38 L128 84 Z" fill="#000000" opacity="0.22" />
        <path d="M70 70 L16 102 L12 56 Z" fill="#000000" opacity="0.2" />

        {showGrooves &&
          LATHE_RADII.filter((r) => r < geometry.faceIn - 2.5).map((r, idx) => (
            <circle
              key={r}
              cx={CENTER}
              cy={CENTER}
              r={r}
              fill="none"
              stroke={idx % 2 === 0 ? '#FFFFFF' : '#000000'}
              strokeWidth="0.35"
              strokeOpacity={idx % 2 === 0 ? 0.075 : 0.16}
            />
          ))}

        {/* Inner recessed hairline fillet ring */}
        <circle
          cx={CENTER}
          cy={CENTER}
          r={fmt(geometry.faceIn - 2.1)}
          fill="none"
          stroke={tier.glyphStops[1]}
          strokeWidth="0.45"
          strokeOpacity="0.26"
        />
      </g>

      {/* Deep inner-wall overhang shadow */}
      <path
        d={geometry.faceD}
        fill="none"
        stroke={`url(#${id}in)`}
        strokeWidth="3.1"
        strokeLinejoin="round"
      />

      {/* Micro-engraved chapter-ring dial ticks for Lv.3+ */}
      {geometry.ticks.map((tk, i) => (
        <g key={i}>
          <line
            x1={tk.x1}
            y1={tk.y1}
            x2={tk.x2}
            y2={tk.y2}
            transform="translate(-0.25 -0.25)"
            stroke="#000000"
            strokeOpacity={tk.major ? 0.65 : 0.35}
            strokeWidth={tk.major ? 1.0 : 0.6}
            strokeLinecap="round"
          />
          <line
            x1={tk.x1}
            y1={tk.y1}
            x2={tk.x2}
            y2={tk.y2}
            transform="translate(0.18 0.18)"
            stroke={tier.glyphStops[0]}
            strokeOpacity={tk.major ? 0.85 : 0.45}
            strokeWidth={tk.major ? 0.85 : 0.5}
            strokeLinecap="round"
          />
        </g>
      ))}

      {/* High-relief die-struck central math glyph */}
      <g
        fontFamily="Georgia,'Times New Roman',serif"
        fontWeight="700"
        fontSize={fontSize}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {/* Grounded cast shadow on concave dial */}
        <text x={CENTER + 0.9} y={glyphY + 2.2} fill="#000000" opacity="0.64">
          {tier.glyph}
        </text>
        {/* Solid raised metallic side-wall extrusion */}
        <text
          x={CENTER + 0.5}
          y={glyphY + 1.15}
          fill={tier.edge[1]}
          stroke={tier.edge[2]}
          strokeWidth="0.4"
          strokeLinejoin="round"
        >
          {tier.glyph}
        </text>
        {/* Upper-left specular chamfer bevel catch-light */}
        <text x={CENTER - 0.4} y={glyphY - 0.5} fill="#FFFFFF" opacity="0.52">
          {tier.glyph}
        </text>
        {/* Main polished metallic relief face */}
        <text
          x={CENTER}
          y={glyphY}
          fill={glyphFill}
          stroke={tier.edge[2]}
          strokeWidth="0.35"
          strokeLinejoin="round"
        >
          {tier.glyph}
        </text>
      </g>

      {/* Static glass-like specular polish crescent & subtle bounce arc */}
      <g clipPath={`url(#${id}c)`} pointerEvents="none">
        <ellipse
          cx="52"
          cy="36"
          rx="42"
          ry="18"
          transform="rotate(-26 52 36)"
          fill={`url(#${id}hl)`}
          opacity="0.72"
        />
        <path
          d="M90 108 A 40 40 0 0 0 112 80"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.22"
        />
      </g>

      {/* Folded brushed metallic nameplate ribbon */}
      {ribbon && showDetail && (
        <g filter={`url(#${id}sd)`}>
          {/* Rear folded ribbon tails */}
          <path d="M16 111.5 L38 111.5 L38 129.5 L27 123.5 L16 129.5 Z" fill={tier.ribbon[3]} />
          <path d="M124 111.5 L102 111.5 L102 129.5 L113 123.5 L124 129.5 Z" fill={tier.ribbon[3]} />
          {/* Dark cast fold-crease triangles */}
          <path d="M27.5 123 L38 123.5 L38 117.5 Z" fill="#000000" opacity="0.48" />
          <path d="M112.5 123 L102 123.5 L102 117.5 Z" fill="#000000" opacity="0.48" />
          {/* Curved metallic nameplate front */}
          <path
            d="M27.5 106 Q70 100 112.5 106 L112.5 124 Q70 118 27.5 124 Z"
            fill={`url(#${id}rb)`}
            stroke={tier.holo ? `url(#${id}h)` : tier.rim[2]}
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          {/* Horizontal cylindrical sheen */}
          <path
            d="M27.5 106 Q70 100 112.5 106 L112.5 124 Q70 118 27.5 124 Z"
            fill={`url(#${id}rbh)`}
            pointerEvents="none"
          />
          {/* Top specular edge & inner hairline border */}
          <path
            d="M28.5 106.8 Q70 100.8 111.5 106.8"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="0.7"
            strokeOpacity="0.65"
          />
          <path
            d="M30.5 108.2 Q70 102.6 109.5 108.2 L109.5 121.6 Q70 116 30.5 121.6 Z"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="0.4"
            strokeOpacity="0.28"
          />
          {/* Engraved/embossed days label */}
          <text
            x="70"
            y="114.2"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="10"
            fontWeight="800"
            letterSpacing="1"
            fill="#000000"
            opacity="0.5"
            fontFamily="system-ui,-apple-system,sans-serif"
          >
            {tier.days} 天
          </text>
          <text
            x="70"
            y="113.4"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="10"
            fontWeight="800"
            letterSpacing="1"
            fill="#FFFFFF"
            fontFamily="system-ui,-apple-system,sans-serif"
          >
            {tier.days} 天
          </text>
        </g>
      )}
    </svg>
  );
}

interface BadgeWallSheetProps {
  open: boolean;
  totalCheckinDays: number;
  onClose: () => void;
}

export function BadgeWallSheet({
  open,
  totalCheckinDays,
  onClose,
}: BadgeWallSheetProps) {
  const { current, next, pct, remaining } = useMemo(
    () => getBadgeProgress(totalCheckinDays),
    [totalCheckinDays]
  );
  const [selectedLv, setSelectedLv] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedLv(current?.lv ?? BADGE_TIERS[0].lv);
    }
  }, [open, current?.lv]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const displayTier = current ?? BADGE_TIERS[0];
  const selectedTier =
    BADGE_TIERS.find((t) => t.lv === selectedLv) ?? displayTier;
  const selectedUnlocked = totalCheckinDays >= selectedTier.days;
  const unlockedCount = current ? current.lv : 0;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px] numa-view-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="我的打卡徽章"
        className="w-full max-w-md max-h-[82dvh] flex flex-col rounded-t-3xl bg-white dark:bg-[#111115] border-t border-x border-[#E4E4E7] dark:border-white/[0.1] p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3 shadow-2xl overflow-y-auto numa-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle & Header */}
        <div className="shrink-0 space-y-2">
          <div className="w-10 h-1 rounded-full mx-auto bg-[#E4E4E7] dark:bg-white/[0.12]" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                打卡徽章
              </h2>
              <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] font-num tabular-nums">
                按累计打卡天数升级（断签不降级）· 已解锁 {unlockedCount} / {BADGE_TIERS.length}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭徽章墙"
              className="w-7 h-7 rounded-lg bg-[#F4F4F6] dark:bg-white/[0.06] flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] numa-press shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Hero Badge (static matte recessed showcase disc) */}
        <div className="shrink-0 flex items-center gap-3.5 rounded-2xl bg-[#F6F6F8] dark:bg-white/[0.03] border border-[#EAEAEA] dark:border-white/[0.06] p-3 overflow-hidden">
          <div
            className="relative shrink-0 w-[104px] h-[104px] rounded-full flex items-center justify-center border border-[#E4E4E7]/90 dark:border-white/[0.08]"
            style={{
              background:
                'radial-gradient(circle at 38% 30%, rgba(255,255,255,0.12) 0%, rgba(0,0,0,0.06) 68%, rgba(0,0,0,0.14) 100%)',
              boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.12)',
            }}
          >
            <BadgeEmblem
              tier={displayTier}
              size={88}
              locked={!current}
            />
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className="px-1.5 py-0.5 rounded-md text-[10px] font-bold tracking-wider text-white font-num tabular-nums"
                style={{
                  background: `linear-gradient(135deg, ${displayTier.rim[1]}, ${displayTier.ribbon[1]})`,
                }}
              >
                LV.{current ? current.lv : 0}
              </span>
              <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                {current ? `${current.metal}徽章` : '首次打卡解锁'}
              </span>
            </div>

            <div className="text-lg font-bold tracking-tight text-[#09090B] dark:text-[#FAFAFA] leading-tight">
              {current ? current.name : '尚未获得徽章'}
            </div>

            <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] leading-snug">
              {current ? current.desc : '完成第一次打卡，点亮你的第一枚「萌芽」徽章。'}
            </p>

            <div className="space-y-1 pt-0.5">
              <div className="flex items-center justify-between text-[10.5px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                <span>
                  {next
                    ? `距「${next.name}」还差 ${remaining} 天`
                    : '已集齐全部 8 枚徽章'}
                </span>
                <span>{next ? `${totalCheckinDays}/${next.days}` : `${totalCheckinDays}天`}</span>
              </div>
              <div className="h-1.5 rounded-full bg-[#E4E4E7] dark:bg-white/[0.08] overflow-hidden">
                <div
                  className="numa-progress-fill h-full rounded-full"
                  style={{
                    width: `${pct}%`,
                    background: `linear-gradient(90deg, ${displayTier.rim[1]}, ${displayTier.glow})`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* 8-Tier Badge Grid */}
        <div className="grid grid-cols-4 gap-1.5">
          {BADGE_TIERS.map((tier) => {
            const unlocked = totalCheckinDays >= tier.days;
            const isSelected = selectedTier.lv === tier.lv;
            return (
              <button
                key={tier.lv}
                type="button"
                onClick={() => setSelectedLv(tier.lv)}
                aria-pressed={isSelected}
                className={`relative rounded-xl py-2 px-1 flex flex-col items-center gap-0.5 transition-colors numa-press ${
                  isSelected
                    ? 'bg-[#F4F5F8] dark:bg-white/[0.08] ring-1 ring-inset ring-[#18181B]/15 dark:ring-white/20'
                    : 'hover:bg-[#F4F5F8]/70 dark:hover:bg-white/[0.04]'
                }`}
              >
                <div className="relative">
                  <BadgeEmblem
                    tier={tier}
                    size={54}
                    locked={!unlocked}
                    ribbon={false}
                  />
                  {!unlocked && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-[#F4F4F6] dark:bg-[#1E1E24] border border-[#E4E4E7] dark:border-white/[0.1] flex items-center justify-center text-[#71717A]"
                    >
                      <Lock className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] leading-tight">
                  {tier.name}
                </span>
                <span className="text-[10px] font-num tabular-nums text-[#71717A] dark:text-[#A1A1AA] leading-none">
                  {tier.days}天
                </span>
              </button>
            );
          })}
        </div>

        {/* Selected Tier Detail */}
        <div className="shrink-0 rounded-xl bg-[#F4F5F8] dark:bg-white/[0.04] px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                Lv.{selectedTier.lv} {selectedTier.name}
              </span>
              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                · {selectedTier.metal} · 符号 {selectedTier.glyph}
              </span>
            </div>
            <p className="text-[10.5px] text-[#71717A] dark:text-[#A1A1AA] truncate mt-0.5">
              {selectedTier.desc}
            </p>
          </div>
          <span
            className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium font-num tabular-nums ${
              selectedUnlocked
                ? 'bg-emerald-500/12 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                : 'bg-[#E4E4E7]/70 dark:bg-white/[0.07] text-[#52525B] dark:text-[#A1A1AA]'
            }`}
          >
            {selectedUnlocked ? (
              <>
                <Check className="w-3 h-3" />
                已解锁
              </>
            ) : (
              `差 ${selectedTier.days - totalCheckinDays} 天`
            )}
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
}
