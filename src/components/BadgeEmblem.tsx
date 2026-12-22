import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react';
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
  rim: readonly [string, string, string, string, string];
  face: readonly [string, string];
  glyphStops: readonly [string, string];
  glow: string;
  ribbon: readonly [string, string];
  laurel?: readonly [string, string];
  crown?: boolean;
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
    rim: ['#FFE3CC', '#E39A6A', '#9A4E26', '#C87446', '#F6C7A1'],
    face: ['#A3592F', '#4A220F'],
    glyphStops: ['#FFF2E6', '#F0AE80'],
    glow: '#F59E5B',
    ribbon: ['#C46A3A', '#7A3415'],
  },
  {
    lv: 2,
    days: 7,
    name: '破土',
    metal: '青铜',
    glyph: '−',
    shape: 'circle',
    desc: '坚持一周，练习节奏开始形成。',
    rim: ['#FBEAC0', '#CFA052', '#7A5317', '#B88738', '#EED497'],
    face: ['#7B5622', '#352307'],
    glyphStops: ['#FFF6DC', '#E8C27A'],
    glow: '#E0B060',
    ribbon: ['#A47A2C', '#5E400F'],
  },
  {
    lv: 3,
    days: 14,
    name: '精进',
    metal: '白银',
    glyph: '×',
    shape: 'hex',
    desc: '两周打磨，速度与准度同步提升。',
    rim: ['#FFFFFF', '#D5DAE1', '#7B8494', '#B4BBC6', '#F4F6F9'],
    face: ['#5D6676', '#22262E'],
    glyphStops: ['#FFFFFF', '#C3CAD5'],
    glow: '#CBD5E1',
    ribbon: ['#7D8797', '#3F4651'],
  },
  {
    lv: 4,
    days: 30,
    name: '恒心',
    metal: '赤金',
    glyph: '÷',
    shape: 'hex',
    desc: '整整一个月，练习已成为习惯。',
    rim: ['#FFF6CF', '#F5C451', '#A86F12', '#E0A93A', '#FFE89A'],
    face: ['#8E5C0E', '#3A2302'],
    glyphStops: ['#FFF9E0', '#F7C64F'],
    glow: '#FBBF24',
    ribbon: ['#D4951F', '#80520A'],
  },
  {
    lv: 5,
    days: 60,
    name: '心算',
    metal: '铂金',
    glyph: '√',
    shape: 'oct',
    desc: '六十天沉淀，数字在脑中自然流动。',
    rim: ['#F2FFFC', '#A9E8DF', '#3F8F87', '#7CC9BE', '#DDFBF6'],
    face: ['#1E6560', '#082523'],
    glyphStops: ['#F2FFFD', '#9FE7DC'],
    glow: '#5EEAD4',
    ribbon: ['#2F8C83', '#124E49'],
    laurel: ['#F4FFFD', '#86C7BE'],
  },
  {
    lv: 6,
    days: 100,
    name: '速算',
    metal: '蓝宝',
    glyph: 'π',
    shape: 'oct',
    desc: '百日不辍，出手即是答案。',
    rim: ['#E4F0FF', '#6EA8FF', '#1E40AF', '#4F86F0', '#C7DEFF'],
    face: ['#1E3A8A', '#071230'],
    glyphStops: ['#EEF5FF', '#93C0FF'],
    glow: '#60A5FA',
    ribbon: ['#2B59D1', '#112A70'],
    laurel: ['#FFF2C4', '#D9A43A'],
  },
  {
    lv: 7,
    days: 200,
    name: '神算',
    metal: '紫晶',
    glyph: '∑',
    shape: 'ros12',
    desc: '两百天锤炼，复杂运算也举重若轻。',
    rim: ['#F6E8FF', '#C08BFF', '#5B21B6', '#9B5CF0', '#E9D3FF'],
    face: ['#4C1D95', '#14072E'],
    glyphStops: ['#FBF4FF', '#D3AEFF'],
    glow: '#C084FC',
    ribbon: ['#7C3AED', '#350C78'],
    laurel: ['#FFF2C4', '#D9A43A'],
    crown: true,
  },
  {
    lv: 8,
    days: 365,
    name: '宗师',
    metal: '幻彩曜石',
    glyph: '∞',
    shape: 'ros16',
    desc: '整整一年的坚持，致敬无限可能。',
    rim: ['#FFFFFF', '#C9CFE0', '#5B6170', '#A8AFC2', '#F2F4FA'],
    face: ['#1C1C28', '#000000'],
    glyphStops: ['#FFFFFF', '#C7B8FF'],
    glow: '#F0ABFC',
    ribbon: ['#2A2A3A', '#050508'],
    laurel: ['#FFFFFF', '#AFC3FF'],
    crown: true,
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
const HOLO_STOPS = ['#FF8BD8', '#9C8CFF', '#62D8FF', '#7CFFC4', '#FFE58A', '#FF9F7A', '#FF8BD8'];
const SPARK_PATH = 'M0 -5 L1.1 -1.1 L5 0 L1.1 1.1 L0 5 L-1.1 1.1 L-5 0 L-1.1 -1.1 Z';
const SPARK_POSITIONS: readonly [number, number, number][] = [
  [22, 30, 1],
  [120, 38, 0.8],
  [116, 98, 0.65],
  [24, 92, 0.6],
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
  const R = 57;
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
  const R = 57;
  const a0 = (112 * Math.PI) / 180;
  const a1 = (228 * Math.PI) / 180;
  return `M${fmt(CENTER + R * Math.cos(a0))} ${fmt(CENTER + R * Math.sin(a0))} A ${R} ${R} 0 0 1 ${fmt(CENTER + R * Math.cos(a1))} ${fmt(CENTER + R * Math.sin(a1))}`;
})();

interface BadgeEmblemProps {
  tier: BadgeTier;
  size?: number;
  locked?: boolean;
  ribbon?: boolean;
  fx?: boolean;
  className?: string;
}

export function BadgeEmblem({
  tier,
  size = 120,
  locked = false,
  ribbon = true,
  fx = false,
  className,
}: BadgeEmblemProps) {
  const rawId = useId();
  const id = `nb${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const anim = fx && !locked;
  const showDetail = size >= 80;

  const geometry = useMemo(() => {
    const rRim = 48;
    const isRos = tier.shape.startsWith('ros');
    const rFace = isRos ? 35 : 37;
    const faceShape: BadgeShape = isRos ? 'circle' : tier.shape;
    const rimD = buildShapePath(tier.shape, rRim);
    const faceD = buildShapePath(faceShape, rFace);
    const faceIn = rFace * INRADIUS_RATIO[faceShape];
    const rimIn = rRim * INRADIUS_RATIO[tier.shape] + 3;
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
            const r1 = faceIn - (major ? 7.5 : 6);
            const r2 = faceIn - 3.5;
            return {
              major,
              x1: fmt(CENTER + r1 * Math.cos(a)),
              y1: fmt(CENTER + r1 * Math.sin(a)),
              x2: fmt(CENTER + r2 * Math.cos(a)),
              y2: fmt(CENTER + r2 * Math.sin(a)),
            };
          })
        : [];

    return { rimD, faceD, beads, ticks };
  }, [tier.shape, tier.lv]);

  const rimFill = tier.holo ? `url(#${id}h)` : `url(#${id}r)`;
  const glyphFill = tier.holo ? `url(#${id}h)` : `url(#${id}g)`;
  const fontSize = GLYPH_FONT_SIZE[tier.glyph] ?? 44;
  const glyphY = CENTER + (GLYPH_DY[tier.glyph] ?? 0);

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
        filter: locked ? 'grayscale(1) brightness(1.15)' : undefined,
        opacity: locked ? 0.32 : undefined,
      }}
    >
      <defs>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
          {tier.rim.map((c, i) => (
            <stop key={i} offset={fmt(i / (tier.rim.length - 1))} stopColor={c} />
          ))}
        </linearGradient>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
          {tier.face.map((c, i) => (
            <stop key={i} offset={fmt(i / (tier.face.length - 1))} stopColor={c} />
          ))}
        </linearGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          {tier.glyphStops.map((c, i) => (
            <stop key={i} offset={fmt(i / (tier.glyphStops.length - 1))} stopColor={c} />
          ))}
        </linearGradient>
        <linearGradient id={`${id}bv`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.4" />
        </linearGradient>
        <linearGradient id={`${id}in`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.6" />
          <stop offset="0.55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.25" />
        </linearGradient>
        <radialGradient id={`${id}hl`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}gw`}>
          <stop offset="0.4" stopColor={tier.glow} stopOpacity="0.6" />
          <stop offset="1" stopColor={tier.glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}sh`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.6" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}rb`} x1="0" y1="0" x2="0" y2="1">
          {tier.ribbon.map((c, i) => (
            <stop key={i} offset={fmt(i / (tier.ribbon.length - 1))} stopColor={c} />
          ))}
        </linearGradient>
        <clipPath id={`${id}c`}>
          <path d={geometry.rimD} />
        </clipPath>
        <filter id={`${id}ds`} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#000" floodOpacity="0.38" />
        </filter>
        {tier.laurel && (
          <linearGradient id={`${id}l`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={tier.laurel[0]} />
            <stop offset="1" stopColor={tier.laurel[1]} />
          </linearGradient>
        )}
        {tier.holo && (
          <linearGradient id={`${id}h`} x1="0" y1="0" x2="1" y2="1">
            {HOLO_STOPS.map((c, i) => (
              <stop key={i} offset={fmt(i / (HOLO_STOPS.length - 1))} stopColor={c} />
            ))}
            {anim && (
              <animateTransform
                attributeName="gradientTransform"
                type="rotate"
                values="0 .5 .5;360 .5 .5"
                dur="6s"
                repeatCount="indefinite"
              />
            )}
          </linearGradient>
        )}
      </defs>

      {/* Ambient halo for Lv.4+ */}
      {tier.lv >= 4 && fx && !locked && (
        <circle cx={CENTER} cy={CENTER} r="69" fill={`url(#${id}gw)`} opacity="0.7">
          {anim && (
            <animate
              attributeName="opacity"
              values="0.45;1;0.45"
              dur="3.2s"
              repeatCount="indefinite"
            />
          )}
        </circle>
      )}

      {/* Crown for Lv.7+ */}
      {tier.crown && tier.laurel && (
        <g>
          <path
            d="M50 24 L45 8 L58 15 L70 3 L82 15 L95 8 L90 24 Z"
            fill={`url(#${id}l)`}
            stroke={tier.laurel[1]}
            strokeWidth="0.8"
            strokeLinejoin="round"
          />
          <circle
            cx="70"
            cy="4.5"
            r="2.6"
            fill={tier.holo ? `url(#${id}h)` : tier.glow}
            stroke="#fff"
            strokeWidth="0.6"
          />
          <circle cx="45" cy="8" r="1.9" fill={tier.glow} />
          <circle cx="95" cy="8" r="1.9" fill={tier.glow} />
        </g>
      )}

      {/* Laurel wreath for Lv.5+ */}
      {tier.laurel && (
        <g>
          {[false, true].map((mirrored) => (
            <g
              key={mirrored ? 'r' : 'l'}
              transform={mirrored ? 'translate(140 0) scale(-1 1)' : undefined}
            >
              <path
                d={LAUREL_STEM_D}
                fill="none"
                stroke={`url(#${id}l)`}
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              {LAUREL_LEAVES.map((leaf) => (
                <g key={leaf.key}>
                  <g transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.tan - 34})`}>
                    <ellipse
                      cx={fmt(7 * leaf.s)}
                      cy="0"
                      rx={fmt(7.6 * leaf.s)}
                      ry={fmt(2.9 * leaf.s)}
                      fill={`url(#${id}l)`}
                    />
                  </g>
                  <g transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.tan + 30})`}>
                    <ellipse
                      cx={fmt(6 * leaf.s)}
                      cy="0"
                      rx={fmt(6.4 * leaf.s)}
                      ry={fmt(2.5 * leaf.s)}
                      fill={`url(#${id}l)`}
                      opacity="0.85"
                    />
                  </g>
                </g>
              ))}
            </g>
          ))}
        </g>
      )}

      {/* Metallic rim */}
      <g filter={`url(#${id}ds)`}>
        <path d={geometry.rimD} fill={rimFill} stroke={rimFill} strokeWidth="6" strokeLinejoin="round" />
      </g>
      <path d={geometry.rimD} fill="none" stroke={`url(#${id}bv)`} strokeWidth="1.4" strokeLinejoin="round" />

      {/* Rim beads for Lv.2+ */}
      {geometry.beads.map((b, i) => (
        <circle
          key={i}
          cx={b.x}
          cy={b.y}
          r="1"
          fill={tier.holo ? '#fff' : tier.rim[0]}
          opacity="0.9"
        />
      ))}

      {/* Inner face */}
      <path
        d={geometry.faceD}
        fill={`url(#${id}f)`}
        stroke={tier.holo ? `url(#${id}h)` : tier.rim[2]}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d={geometry.faceD}
        fill="none"
        stroke={`url(#${id}in)`}
        strokeWidth="3.2"
        strokeLinejoin="round"
      />

      {/* Dial ticks for Lv.3+ */}
      {geometry.ticks.map((tk, i) => (
        <line
          key={i}
          x1={tk.x1}
          y1={tk.y1}
          x2={tk.x2}
          y2={tk.y2}
          stroke={tier.glyphStops[1]}
          strokeOpacity={tk.major ? 0.8 : 0.4}
          strokeWidth={tk.major ? 1 : 0.6}
          strokeLinecap="round"
        />
      ))}

      {/* Embossed math glyph */}
      <g
        fontFamily="Georgia,'Times New Roman',serif"
        fontWeight="700"
        fontSize={fontSize}
        textAnchor="middle"
        dominantBaseline="central"
      >
        <text x={CENTER} y={glyphY + 1.6} fill="#000" opacity="0.5">
          {tier.glyph}
        </text>
        <text x={CENTER} y={glyphY - 0.7} fill="#fff" opacity="0.35">
          {tier.glyph}
        </text>
        <text x={CENTER} y={glyphY} fill={glyphFill}>
          {tier.glyph}
        </text>
      </g>

      {/* Specular highlight and sweeping sheen */}
      <g clipPath={`url(#${id}c)`}>
        <ellipse
          cx="50"
          cy="38"
          rx="44"
          ry="22"
          transform="rotate(-28 50 38)"
          fill={`url(#${id}hl)`}
          opacity="0.7"
        />
        {anim && (
          <rect
            x="-40"
            y="-30"
            width="22"
            height="200"
            fill={`url(#${id}sh)`}
            transform="rotate(22 70 70)"
          >
            <animate
              attributeName="x"
              values="-40;160;160"
              keyTimes="0;0.32;1"
              dur={`${(4.2 + tier.lv * 0.15).toFixed(2)}s`}
              repeatCount="indefinite"
            />
          </rect>
        )}
      </g>

      {/* Twinkling sparkles for Lv.6+ hero */}
      {tier.lv >= 6 && anim && showDetail &&
        SPARK_POSITIONS.map(([x, y, s], i) => (
          <path
            key={i}
            d={SPARK_PATH}
            fill="#fff"
            transform={`translate(${x} ${y}) scale(${s})`}
            opacity="0"
          >
            <animate
              attributeName="opacity"
              values="0;1;0"
              dur="2.4s"
              begin={`${(i * 0.6).toFixed(1)}s`}
              repeatCount="indefinite"
            />
          </path>
        ))}

      {/* Days ribbon */}
      {ribbon && showDetail && (
        <g>
          <path d="M17 111 L38 111 L38 129 L27.5 123.5 L17 129 Z" fill={tier.ribbon[1]} />
          <path d="M123 111 L102 111 L102 129 L112.5 123.5 L123 129 Z" fill={tier.ribbon[1]} />
          <path
            d="M28 106 Q70 100 112 106 L112 124 Q70 118 28 124 Z"
            fill={`url(#${id}rb)`}
            stroke={tier.holo ? `url(#${id}h)` : tier.rim[1]}
            strokeWidth="0.9"
          />
          <text
            x="70"
            y="113.5"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="10"
            fontWeight="800"
            letterSpacing="1"
            fill="#fff"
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
  celebrateKey?: number;
  onClose: () => void;
}

export function BadgeWallSheet({
  open,
  totalCheckinDays,
  celebrateKey = 0,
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

        {/* Hero Badge */}
        <div
          className="shrink-0 flex items-center gap-3.5 rounded-2xl bg-[#F6F6F8] dark:bg-white/[0.03] border border-[#EAEAEA] dark:border-white/[0.06] p-3 overflow-hidden"
          style={{ '--badge-glow': `${displayTier.glow}75` } as CSSProperties}
        >
          <div className="relative shrink-0 w-[96px] h-[96px] flex items-center justify-center">
            {celebrateKey > 0 && current && (
              <div key={celebrateKey} className="numa-badge-rays" aria-hidden="true" />
            )}
            <div className={current ? 'numa-badge-float' : undefined}>
              <div key={celebrateKey} className={celebrateKey > 0 ? 'numa-badge-pop' : undefined}>
                <BadgeEmblem
                  tier={displayTier}
                  size={96}
                  locked={!current}
                  fx={Boolean(current)}
                />
              </div>
            </div>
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
            const isCurrent = current?.lv === tier.lv;
            const isSelected = selectedTier.lv === tier.lv;
            return (
              <button
                key={tier.lv}
                type="button"
                onClick={() => setSelectedLv(tier.lv)}
                aria-pressed={isSelected}
                className={`relative rounded-xl py-2 px-1 flex flex-col items-center gap-0.5 transition-all numa-press ${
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
                    fx={isCurrent}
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
