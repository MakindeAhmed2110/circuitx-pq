import { motion } from 'motion/react';

const EASE = [0.22, 1, 0.36, 1] as const;
const C = 260;
const R = 180;

function onOrbit(deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [C + R * Math.sin(rad), C - R * Math.cos(rad)];
}

const iconStroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const NODE_ICONS = {
  traders: (
    <>
      <path d="M6 3v3M6 16v5M18 3v5M18 18v3M12 5v4M12 17v2" {...iconStroke} />
      <rect x="3.8" y="6" width="4.4" height="10" rx="1" {...iconStroke} />
      <rect x="9.8" y="9" width="4.4" height="8" rx="1" {...iconStroke} />
      <rect x="15.8" y="8" width="4.4" height="10" rx="1" {...iconStroke} />
    </>
  ),
  fees: (
    <>
      <circle cx="12" cy="12" r="8.5" {...iconStroke} />
      <path d="M9 15l6-6" {...iconStroke} />
      <circle cx="9.3" cy="9.3" r="1.2" {...iconStroke} />
      <circle cx="14.7" cy="14.7" r="1.2" {...iconStroke} />
    </>
  ),
  buyback: (
    <>
      <path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5" {...iconStroke} />
    </>
  ),
  pot: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" {...iconStroke} />
      <circle cx="12" cy="12" r="3.4" {...iconStroke} />
      <path d="M12 8.6v1.2M12 14.2v1.2M15.4 12h-1.2M9.8 12H8.6M7 19v1.5M17 19v1.5" {...iconStroke} />
    </>
  ),
} as const;

const NODES: Array<{ id: keyof typeof NODE_ICONS; deg: number; title: string; sub: string }> = [
  { id: 'traders', deg: 0, title: 'Traders', sub: 'Perps & spot volume' },
  { id: 'fees', deg: 90, title: 'Protocol fees', sub: 'Collected on every fill' },
  { id: 'buyback', deg: 180, title: 'Buybacks', sub: 'Fees → STRK → CUIT' },
  { id: 'pot', deg: 270, title: 'Buyback pot', sub: 'Redistributed to holders' },
];

/** Fee → buyback → holder loop around the CUIT core. */
export function FlywheelArt({ logoUrl }: { logoUrl: string }) {
  const orbit = `M${C} ${C - R} A${R} ${R} 0 1 1 ${C - 0.01} ${C - R}`;
  return (
    <svg className="tk-flywheel" viewBox="0 0 520 520" role="img" aria-label="CUIT buyback flywheel">
      <defs>
        <linearGradient id="tk-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#13ddc5" />
          <stop offset="100%" stopColor="#b8bcf9" />
        </linearGradient>
        <radialGradient id="tk-core" cx="50%" cy="45%" r="60%">
          <stop offset="0%" stopColor="rgba(19,221,197,0.28)" />
          <stop offset="60%" stopColor="rgba(120,110,255,0.10)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0)" />
        </radialGradient>
        <radialGradient id="tk-node" cx="50%" cy="35%" r="70%">
          <stop offset="0%" stopColor="rgba(255,255,255,0.10)" />
          <stop offset="100%" stopColor="rgba(10,12,16,0.92)" />
        </radialGradient>
        <filter id="tk-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <clipPath id="tk-logo-clip">
          <circle cx={C} cy={C} r="46" />
        </clipPath>
        <path id="tk-orbit" d={orbit} />
      </defs>

      <circle cx={C} cy={C} r="150" fill="url(#tk-core)" />
      <circle cx={C} cy={C} r={R + 34} fill="none" stroke="rgba(255,255,255,0.04)" />
      <circle cx={C} cy={C} r={R - 34} fill="none" stroke="rgba(255,255,255,0.05)" strokeDasharray="2 6" />

      <motion.path
        d={orbit}
        fill="none"
        stroke="url(#tk-grad)"
        strokeWidth="1.5"
        strokeOpacity="0.55"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.6, ease: EASE }}
      />
      <path d={orbit} fill="none" stroke="url(#tk-grad)" strokeWidth="2" className="tk-orbit-dash" />

      {[45, 135, 225, 315].map((deg) => {
        const [x, y] = onOrbit(deg);
        return (
          <path
            key={deg}
            d="M-5 -6 L4 0 L-5 6"
            transform={`translate(${x} ${y}) rotate(${deg})`}
            fill="none"
            stroke="#13ddc5"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}

      {[0, 3, 6].map((begin) => (
        <circle key={begin} r="3.4" fill="#13ddc5" filter="url(#tk-glow)">
          <animateMotion dur="9s" begin={`${begin}s`} repeatCount="indefinite" rotate="auto">
            <mpath href="#tk-orbit" />
          </animateMotion>
        </circle>
      ))}

      <g className="tk-spin-slow">
        <circle cx={C} cy={C} r="74" fill="none" stroke="url(#tk-grad)" strokeOpacity="0.5" strokeDasharray="1 9" strokeWidth="2" />
      </g>
      <g className="tk-spin-rev">
        <circle cx={C} cy={C} r="62" fill="none" stroke="rgba(184,188,249,0.35)" strokeDasharray="40 14 4 14" />
      </g>
      <circle cx={C} cy={C} r="50" fill="#0b0d10" stroke="url(#tk-grad)" strokeWidth="1.5" />
      <image href={logoUrl} x={C - 46} y={C - 46} width="92" height="92" clipPath="url(#tk-logo-clip)" preserveAspectRatio="xMidYMid slice" />

      {NODES.map(({ id, deg, title, sub }, i) => {
        const [x, y] = onOrbit(deg);
        const labelBelow = deg !== 180;
        const ly = labelBelow ? y + 62 : y - 76;
        const anchor = deg === 90 ? 'end' : deg === 270 ? 'start' : 'middle';
        const lx = deg === 90 ? x + 44 : deg === 270 ? x - 44 : x;
        return (
          <motion.g
            key={id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 + i * 0.15, duration: 0.5, ease: EASE }}
          >
            <circle cx={x} cy={y} r="44" fill="url(#tk-node)" stroke="url(#tk-grad)" strokeWidth="1.2" />
            <circle cx={x} cy={y} r="44" fill="none" stroke="#13ddc5" strokeOpacity="0.25" className="tk-pulse" />
            <g transform={`translate(${x - 15.6} ${y - 15.6}) scale(1.3)`} color="#e9fffb">
              {NODE_ICONS[id]}
            </g>
            <text x={lx} y={ly} textAnchor={anchor} className="tk-node-title">
              {title}
            </text>
            <text x={lx} y={ly + 16} textAnchor={anchor} className="tk-node-sub">
              {sub}
            </text>
          </motion.g>
        );
      })}
    </svg>
  );
}

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function AllocationDonut({ segments, center, caption }: { segments: DonutSegment[]; center: string; caption: string }) {
  const r = 78;
  const circumference = 2 * Math.PI * r;
  const total = segments.reduce((sum, s) => sum + s.value, 0) || 1;
  let offset = 0;
  return (
    <svg className="tk-donut" viewBox="0 0 220 220" role="img" aria-label="CUIT allocation">
      <defs>
        <radialGradient id="tk-donut-bg" cx="50%" cy="50%" r="50%">
          <stop offset="60%" stopColor="rgba(19,221,197,0.06)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0)" />
        </radialGradient>
      </defs>
      <circle cx="110" cy="110" r="106" fill="url(#tk-donut-bg)" />
      <circle cx="110" cy="110" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="18" />
      <g transform="rotate(-90 110 110)">
        {segments.map((s, i) => {
          const len = (s.value / total) * circumference;
          const gap = segments.length > 1 && len > 4 ? 2 : 0;
          const el = (
            <motion.circle
              key={s.label}
              cx="110"
              cy="110"
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth="18"
              strokeDashoffset={-offset}
              initial={{ strokeDasharray: `0 ${circumference}` }}
              animate={{ strokeDasharray: `${Math.max(len - gap, 0)} ${circumference}` }}
              transition={{ delay: 0.2 + i * 0.18, duration: 1.1, ease: EASE }}
            />
          );
          offset += len;
          return el;
        })}
      </g>
      <circle cx="110" cy="110" r="58" fill="none" stroke="rgba(255,255,255,0.05)" strokeDasharray="1 5" />
      <text x="110" y="108" textAnchor="middle" className="tk-donut-value">
        {center}
      </text>
      <text x="110" y="128" textAnchor="middle" className="tk-donut-caption">
        {caption}
      </text>
    </svg>
  );
}

/** Reservoir that fills as buybacks accumulate; redistribution happens once it is full. */
export function PotVessel({ level }: { level: number }) {
  const clamped = Math.min(Math.max(level, 0.06), 0.94);
  const top = 40;
  const bottom = 236;
  const surface = bottom - (bottom - top) * clamped;
  const wave = (phase: number) =>
    `M-40 ${surface} q 30 ${-8 + phase} 60 0 t 60 0 t 60 0 t 60 0 t 60 0 t 60 0 V 260 H -40 Z`;
  return (
    <svg className="tk-vessel" viewBox="0 0 240 260" role="img" aria-label="Buyback pot filling">
      <defs>
        <linearGradient id="tk-liquid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(19,221,197,0.85)" />
          <stop offset="100%" stopColor="rgba(120,110,255,0.55)" />
        </linearGradient>
        <linearGradient id="tk-glass" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="rgba(255,255,255,0.10)" />
          <stop offset="45%" stopColor="rgba(255,255,255,0.02)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0.08)" />
        </linearGradient>
        <clipPath id="tk-vessel-clip">
          <rect x="40" y={top} width="160" height={bottom - top} rx="26" />
        </clipPath>
      </defs>

      {[0, 1, 2].map((i) => (
        <circle key={i} r="5" cx={92 + i * 28} cy="0" fill="#13ddc5" className="tk-drop" style={{ animationDelay: `${i * 0.9}s` }} />
      ))}

      <rect x="40" y={top} width="160" height={bottom - top} rx="26" fill="rgba(5,7,10,0.85)" />
      <g clipPath="url(#tk-vessel-clip)">
        <motion.g initial={{ y: bottom - surface }} animate={{ y: 0 }} transition={{ duration: 1.6, ease: EASE }}>
          <path d={wave(0)} fill="url(#tk-liquid)" className="tk-wave" />
        </motion.g>
        <motion.g initial={{ y: bottom - surface }} animate={{ y: -4 }} transition={{ duration: 1.8, ease: EASE }}>
          <path d={wave(14)} fill="rgba(19,221,197,0.25)" className="tk-wave rev" />
        </motion.g>
        {[0, 1, 2, 3, 4].map((i) => (
          <circle key={i} r={1.5 + (i % 3)} cx={70 + i * 25} cy={bottom - 10} fill="rgba(255,255,255,0.45)" className="tk-bubble" style={{ animationDelay: `${i * 0.7}s` }} />
        ))}
      </g>
      <rect x="40" y={top} width="160" height={bottom - top} rx="26" fill="url(#tk-glass)" stroke="rgba(255,255,255,0.18)" />
      <path d={`M56 ${top + 30} v ${bottom - top - 70}`} stroke="rgba(255,255,255,0.16)" strokeWidth="3" strokeLinecap="round" />
      {[0.25, 0.5, 0.75].map((m) => {
        const y = bottom - (bottom - top) * m;
        return <path key={m} d={`M184 ${y} h 10`} stroke="rgba(255,255,255,0.28)" />;
      })}
      <path d={`M48 ${top + 16} H192`} fill="none" stroke="rgba(184,188,249,0.6)" strokeDasharray="3 4" />
      <text x="120" y="254" textAnchor="middle" className="tk-vessel-mark">
        Redistribution at the line
      </text>
    </svg>
  );
}
