"use client";

import type { ReactNode } from "react";
import { useRef } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";

export function CohortPipelineDiagram({
  cohortAWinners,
  cohortBWinners,
  cohortCWinners,
  aToBCount,
  aToCCount,
  bToCCount,
  aToBRate,
  aToCRate,
  bToCRate,
}: {
  cohortAWinners: number;
  cohortBWinners: number;
  cohortCWinners: number;
  aToBCount: number;
  aToCCount: number;
  bToCCount: number;
  aToBRate: number;
  aToCRate: number;
  bToCRate: number;
}) {
  return (
    <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3">
      <svg
        viewBox="0 0 640 164"
        className="w-full h-auto"
        role="img"
        aria-label="Cohort persistence flow diagram from Cohort A to B to C"
      >
        <defs>
          <linearGradient id="flowOrangeBlue" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#f97316" />
            <stop offset="100%" stopColor="#0052FF" />
          </linearGradient>
          <linearGradient id="flowBlueGreen" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#0052FF" />
            <stop offset="100%" stopColor="#22c55e" />
          </linearGradient>
        </defs>

        {/* Arc from A to C across top */}
        <path
          d="M 110 46 Q 320 6 530 46"
          fill="none"
          stroke="#1d2636"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <motion.path
          d="M 110 46 Q 320 6 530 46"
          fill="none"
          stroke="#f97316"
          strokeOpacity="0.65"
          strokeWidth="1.8"
          strokeDasharray="10 180"
          animate={{ strokeDashoffset: [0, -190] }}
          transition={{ duration: 3.4, repeat: Infinity, ease: "linear" }}
        />
        <rect x="255" y="10" width="130" height="22" rx="4" fill="#0b0f16" stroke="#1d2636" />
        <text
          x="320"
          y="25"
          textAnchor="middle"
          fill="#a1adbf"
          fontFamily="ui-monospace, monospace"
          fontSize="10"
        >
          A to C: {(aToCRate * 100).toFixed(1)}% ({aToCCount})
        </text>

        {/* Connector A -> B */}
        <line x1="176" y1="88" x2="250" y2="88" stroke="#1d2636" strokeWidth="2" />
        <motion.line
          x1="176"
          y1="88"
          x2="250"
          y2="88"
          stroke="url(#flowOrangeBlue)"
          strokeWidth="2.5"
          strokeDasharray="8 24"
          animate={{ strokeDashoffset: [0, -32] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "linear" }}
        />
        <text
          x="213"
          y="78"
          textAnchor="middle"
          fill="#fb923c"
          fontFamily="ui-monospace, monospace"
          fontSize="10"
          fontWeight="700"
        >
          {(aToBRate * 100).toFixed(1)}%
        </text>
        <text
          x="213"
          y="104"
          textAnchor="middle"
          fill="#7c899e"
          fontFamily="ui-monospace, monospace"
          fontSize="9"
        >
          {aToBCount} wallets
        </text>

        {/* Connector B -> C */}
        <line x1="390" y1="88" x2="464" y2="88" stroke="#1d2636" strokeWidth="2" />
        <motion.line
          x1="390"
          y1="88"
          x2="464"
          y2="88"
          stroke="url(#flowBlueGreen)"
          strokeWidth="2.5"
          strokeDasharray="8 24"
          animate={{ strokeDashoffset: [0, -32] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "linear" }}
        />
        <text
          x="427"
          y="78"
          textAnchor="middle"
          fill="#86efac"
          fontFamily="ui-monospace, monospace"
          fontSize="10"
          fontWeight="700"
        >
          {(bToCRate * 100).toFixed(1)}%
        </text>
        <text
          x="427"
          y="104"
          textAnchor="middle"
          fill="#7c899e"
          fontFamily="ui-monospace, monospace"
          fontSize="9"
        >
          {bToCCount} wallets
        </text>

        {/* Node A */}
        <rect x="24" y="48" width="152" height="80" rx="8" fill="#0b0f16" stroke="#f97316" strokeOpacity="0.6" strokeWidth="1.5" />
        <text x="40" y="72" fill="#fb923c" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700">
          COHORT A
        </text>
        <text x="40" y="96" fill="#f4f5f7" fontFamily="ui-monospace, monospace" fontSize="20" fontWeight="700">
          {cohortAWinners}
        </text>
        <text x="40" y="114" fill="#7c899e" fontFamily="ui-monospace, monospace" fontSize="10">
          earliest winners
        </text>

        {/* Node B */}
        <rect x="250" y="48" width="140" height="80" rx="8" fill="#0b0f16" stroke="#0052FF" strokeOpacity="0.7" strokeWidth="1.5" />
        <text x="266" y="72" fill="#93c5fd" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700">
          COHORT B
        </text>
        <text x="266" y="96" fill="#f4f5f7" fontFamily="ui-monospace, monospace" fontSize="20" fontWeight="700">
          {cohortBWinners}
        </text>
        <text x="266" y="114" fill="#7c899e" fontFamily="ui-monospace, monospace" fontSize="10">
          middle winners
        </text>

        {/* Node C */}
        <rect x="464" y="48" width="152" height="80" rx="8" fill="#0b0f16" stroke="#22c55e" strokeOpacity="0.6" strokeWidth="1.5" />
        <text x="480" y="72" fill="#86efac" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700">
          COHORT C
        </text>
        <text x="480" y="96" fill="#f4f5f7" fontFamily="ui-monospace, monospace" fontSize="20" fontWeight="700">
          {cohortCWinners}
        </text>
        <text x="480" y="114" fill="#7c899e" fontFamily="ui-monospace, monospace" fontSize="10">
          latest winners
        </text>
      </svg>
    </div>
  );
}

export function PercentileGaugeSvg({
  percentile,
  label,
}: {
  percentile: number | null;
  label: string;
}) {
  const safePct = percentile === null ? 0 : Math.max(0, Math.min(100, percentile));
  const radius = 38;
  const circ = 2 * Math.PI * radius;
  const offset = circ - (safePct / 100) * circ;

  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 96 96" className="h-20 w-20 shrink-0" aria-hidden="true">
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke="#1d2636"
          strokeWidth="7"
        />
        <motion.circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke={percentile === null ? "#2b374d" : safePct >= 75 ? "#22c55e" : "#f97316"}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circ}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          transform="rotate(-90 48 48)"
        />
        <text
          x="48"
          y="52"
          textAnchor="middle"
          fill="#f4f5f7"
          fontFamily="ui-monospace, monospace"
          fontSize="14"
          fontWeight="700"
        >
          {percentile !== null ? `${safePct.toFixed(0)}th` : "--"}
        </text>
      </svg>
      <div className="font-mono text-xs text-[#a1adbf]">{label}</div>
    </div>
  );
}

export function GateStatusIrisSvg({
  status,
}: {
  status: "IDLE" | "CHECKING" | "UNLOCKED" | "SIZE_DOWN" | "LOCKED";
}) {
  const ringColor =
    status === "UNLOCKED"
      ? "#22c55e"
      : status === "SIZE_DOWN"
      ? "#f59e0b"
      : status === "LOCKED"
      ? "#ef4444"
      : status === "CHECKING"
      ? "#f97316"
      : "#0052FF";

  return (
    <svg viewBox="0 0 120 120" className="h-24 w-24 shrink-0" aria-hidden="true">
      <circle cx="60" cy="60" r="52" fill="#06080c" stroke="#1d2636" strokeWidth="1.5" />
      <motion.circle
        cx="60"
        cy="60"
        r="44"
        fill="none"
        stroke={ringColor}
        strokeWidth="3"
        strokeDasharray="18 8"
        animate={status === "CHECKING" ? { rotate: 360 } : { rotate: 0 }}
        transition={
          status === "CHECKING"
            ? { duration: 3, repeat: Infinity, ease: "linear" }
            : { duration: 0.5, ease: [0.16, 1, 0.3, 1] }
        }
        style={{ originX: "60px", originY: "60px" }}
      />
      <circle cx="60" cy="60" r="30" fill="#0b0f16" stroke={ringColor} strokeOpacity="0.6" strokeWidth="1.5" />
      {status === "LOCKED" ? (
        <g stroke={ringColor} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="49" y="58" width="22" height="16" rx="3" fill="none" />
          <path d="M53 58V53A7 7 0 0 1 67 53V58" fill="none" />
        </g>
      ) : status === "UNLOCKED" ? (
        <g stroke={ringColor} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M49 61L56.5 68.5L71 53" fill="none" />
        </g>
      ) : status === "SIZE_DOWN" ? (
        <g stroke={ringColor} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M60 48V64M60 64L54 58M60 64L66 58" fill="none" />
          <line x1="51" y1="71" x2="69" y2="71" />
        </g>
      ) : (
        <g stroke={ringColor} strokeWidth="2" strokeLinecap="round">
          <circle cx="60" cy="60" r="8" fill="none" />
          <line x1="60" y1="44" x2="60" y2="50" />
          <line x1="60" y1="70" x2="60" y2="76" />
          <line x1="44" y1="60" x2="50" y2="60" />
          <line x1="70" y1="60" x2="76" y2="60" />
        </g>
      )}
    </svg>
  );
}

/** Interactive 3D obsidian stage with pointer tilt, rim glow, and reduced-motion guard. */
export function Premium3DStage({
  src,
  alt,
  badge,
  caption,
  accent = "orange",
  compact = false,
  priority = false,
  className = "",
  children,
}: {
  src: string;
  alt: string;
  badge?: string;
  caption?: string;
  accent?: "orange" | "blue" | "emerald";
  compact?: boolean;
  priority?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);

  const smoothX = useSpring(rawX, { stiffness: 180, damping: 24, mass: 0.6 });
  const smoothY = useSpring(rawY, { stiffness: 180, damping: 24, mass: 0.6 });
  const rotateY = useTransform(smoothX, [-0.5, 0.5], [-7, 7]);
  const rotateX = useTransform(smoothY, [-0.5, 0.5], [7, -7]);

  const accentStyles =
    accent === "blue"
      ? {
          ring: "from-[#0052FF]/35 via-[#1d2636] to-[#f97316]/25",
          dot: "bg-[#60a5fa]",
          text: "text-[#93c5fd]",
          glow: "radial-gradient(circle at 22% 18%, rgba(0,82,255,0.18), transparent 60%)",
        }
      : accent === "emerald"
      ? {
          ring: "from-[#22c55e]/30 via-[#1d2636] to-[#0052FF]/25",
          dot: "bg-[#4ade80]",
          text: "text-[#86efac]",
          glow: "radial-gradient(circle at 22% 18%, rgba(34,197,94,0.16), transparent 60%)",
        }
      : {
          ring: "from-[#f97316]/40 via-[#1d2636] to-[#0052FF]/28",
          dot: "bg-[#fb923c]",
          text: "text-[#fb923c]",
          glow: "radial-gradient(circle at 22% 18%, rgba(249,115,22,0.18), transparent 60%)",
        };

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (reducedMotion || event.pointerType !== "mouse") return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    rawX.set((event.clientX - rect.left) / rect.width - 0.5);
    rawY.set((event.clientY - rect.top) / rect.height - 0.5);
  }

  function handlePointerLeave() {
    rawX.set(0);
    rawY.set(0);
  }

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{ perspective: 1100 }}
      className={`group relative ${className}`}
    >
      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
        style={
          reducedMotion
            ? undefined
            : {
                rotateX,
                rotateY,
                transformStyle: "preserve-3d",
              }
        }
        className={`relative overflow-hidden rounded-lg bg-gradient-to-br ${accentStyles.ring} p-[1px] shadow-[0_22px_50px_-22px_rgba(0,0,0,0.85)] transition-shadow duration-300 group-hover:shadow-[0_24px_56px_-18px_rgba(249,115,22,0.22)]`}
      >
        <div className="relative overflow-hidden rounded-[7px] bg-[#06080c]">
          <div
            className="pointer-events-none absolute inset-0 z-10 opacity-85"
            style={{ background: accentStyles.glow }}
            aria-hidden="true"
          />
          {!reducedMotion && (
            <div
              className="corvo-orb-scan pointer-events-none absolute inset-x-0 top-0 z-20 h-1/2"
              aria-hidden="true"
            />
          )}
          {!reducedMotion && (
            <svg
              viewBox="0 0 200 200"
              aria-hidden="true"
              className="corvo-radar-spin pointer-events-none absolute -right-10 -top-10 z-20 h-36 w-36 opacity-35"
            >
              <circle
                cx="100"
                cy="100"
                r="74"
                fill="none"
                stroke="#f97316"
                strokeWidth="1"
                strokeDasharray="6 10"
              />
              <circle
                cx="100"
                cy="100"
                r="52"
                fill="none"
                stroke="#0052FF"
                strokeWidth="1"
                strokeDasharray="3 12"
              />
            </svg>
          )}
          <div className={reducedMotion ? "" : "corvo-3d-float"}>
            <img
              src={src}
              alt={alt}
              loading={priority ? "eager" : "lazy"}
              className={`block w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03] ${
                compact ? "aspect-[16/9] max-h-40 sm:max-h-44" : "aspect-[16/9]"
              }`}
            />
          </div>
          <div
            className="pointer-events-none absolute inset-0 z-20 bg-gradient-to-t from-[#06080c]/95 via-[#06080c]/20 to-transparent"
            aria-hidden="true"
          />
          {(badge || caption || children) && (
            <div className="relative z-30 -mt-10 flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5 pt-2">
              <div className="flex min-w-0 items-center gap-2">
                {badge && (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded border border-[#2b374d] bg-[#0b0f16]/95 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${accentStyles.text}`}
                  >
                    <span className={`signal-dot h-1.5 w-1.5 rounded-full ${accentStyles.dot}`} />
                    {badge}
                  </span>
                )}
                {caption && (
                  <span className="truncate font-mono text-[11px] text-[#cbd5e1]">{caption}</span>
                )}
              </div>
              {children}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

export function MotionReveal({
  children,
  className = "",
  delay = 0,
  immediate = false,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  immediate?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  if (immediate) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay, ease: [0.16, 1, 0.3, 1] }}
        className={className}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.06 }}
      transition={{ duration: 0.32, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
