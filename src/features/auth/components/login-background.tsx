import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

const NIGHT_STARS = [
  { id: 's1', top: '8%', left: '18%', size: 12, fourPoint: true, delay: 0 },
  { id: 's2', top: '14%', left: '30%', size: 6, fourPoint: false, delay: 0.6 },
  { id: 's3', top: '9%', left: '72%', size: 14, fourPoint: true, delay: 1.1 },
  { id: 's4', top: '18%', left: '84%', size: 7, fourPoint: false, delay: 0.4 },
  { id: 's5', top: '26%', left: '12%', size: 10, fourPoint: true, delay: 1.4 },
  { id: 's6', top: '28%', left: '90%', size: 11, fourPoint: true, delay: 0.8 },
  { id: 's7', top: '6%', left: '56%', size: 6, fourPoint: false, delay: 1.7 },
  { id: 's8', top: '20%', left: '64%', size: 5, fourPoint: false, delay: 0.2 },
  { id: 's9', top: '38%', left: '22%', size: 6, fourPoint: false, delay: 1.2 },
  { id: 's10', top: '36%', left: '78%', size: 7, fourPoint: false, delay: 0.9 },
];

/**
 * Cheerful elementary-school (murid SD) storybook vector background for the Login page.
 * Adapts to Light/Dark modes and respects reduced-motion preferences.
 */
export const LoginBackground: React.FC = () => {
  const prefersReducedMotion = useReducedMotion();

  const floatAnim = (offsetY = -10, duration = 6, delay = 0) =>
    prefersReducedMotion
      ? undefined
      : {
          y: [0, offsetY, 0],
          transition: {
            duration,
            delay,
            repeat: Infinity,
            ease: 'easeInOut' as const,
          },
        };

  const driftAnim = (offsetX = 18, duration = 14, delay = 0) =>
    prefersReducedMotion
      ? undefined
      : {
          x: [0, offsetX, 0],
          transition: {
            duration,
            delay,
            repeat: Infinity,
            ease: 'easeInOut' as const,
          },
        };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none fixed inset-0 z-0 overflow-hidden bg-gradient-to-b from-sky-200 via-sky-100 to-amber-50 dark:from-slate-950 dark:via-indigo-950 dark:to-slate-900 transition-colors duration-500"
    >
      {/* Soft Radial Sky Accents */}
      <div className="absolute -top-24 -left-24 h-96 w-96 rounded-full bg-amber-200/40 blur-3xl dark:bg-indigo-500/20" />
      <div className="absolute top-1/4 -right-24 h-80 w-80 rounded-full bg-sky-300/30 blur-3xl dark:bg-sky-500/15" />

      {/* Light Mode: Soft Pastel Rainbow Arc */}
      <svg
        viewBox="0 0 900 320"
        className="dark:hidden absolute top-0 left-1/2 -translate-x-1/2 w-[920px] max-w-[140vw] opacity-35"
        fill="none"
      >
        <path d="M 80 310 A 370 280 0 0 1 820 310" stroke="#fca5a5" strokeWidth="18" strokeLinecap="round" />
        <path d="M 102 310 A 348 260 0 0 1 798 310" stroke="#fdba74" strokeWidth="18" strokeLinecap="round" />
        <path d="M 124 310 A 326 240 0 0 1 776 310" stroke="#fde047" strokeWidth="18" strokeLinecap="round" />
        <path d="M 146 310 A 304 220 0 0 1 754 310" stroke="#86efac" strokeWidth="18" strokeLinecap="round" />
        <path d="M 168 310 A 282 200 0 0 1 732 310" stroke="#93c5fd" strokeWidth="18" strokeLinecap="round" />
      </svg>

      {/* Light Mode: Smiling Sun & Fluffy Drifting Clouds */}
      <div className="dark:hidden">
        <motion.div
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  scale: [1, 1.04, 1],
                  rotate: [-6, 6, -6],
                  transition: { duration: 3.5, repeat: Infinity, ease: 'easeInOut' },
                }
          }
          className="absolute top-5 left-5 sm:top-8 sm:left-10 w-20 h-20 sm:w-28 sm:h-28"
        >
          <svg viewBox="0 0 120 120" className="w-full h-full drop-shadow-sm">
            <circle cx="60" cy="60" r="46" fill="#fef08a" opacity="0.45" />
            {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((angle) => (
              <line
                key={angle}
                x1="60"
                y1="10"
                x2="60"
                y2="20"
                stroke="#f59e0b"
                strokeWidth="4.5"
                strokeLinecap="round"
                transform={`rotate(${angle} 60 60)`}
              />
            ))}
            <circle cx="60" cy="60" r="30" fill="#fde047" stroke="#f59e0b" strokeWidth="3" />
            {/* Rosy cheeks & friendly smile */}
            <circle cx="47" cy="63" r="3.5" fill="#fb923c" opacity="0.55" />
            <circle cx="73" cy="63" r="3.5" fill="#fb923c" opacity="0.55" />
            <circle cx="51" cy="55" r="2.6" fill="#78350f" />
            <circle cx="69" cy="55" r="2.6" fill="#78350f" />
            <path d="M 52 65 Q 60 72 68 65" fill="none" stroke="#78350f" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
        </motion.div>

        {/* Cloud 1 (Left-upper) */}
        <motion.div
          animate={driftAnim(24, 6.5, 0)}
          className="absolute top-16 left-24 sm:top-14 sm:left-40 w-28 sm:w-40 opacity-90"
        >
          <svg viewBox="0 0 160 76" className="w-full h-auto drop-shadow-sm">
            <path
              d="M 32 62 H 128 C 142 62 150 52 150 41 C 150 31 141 23 130 23 C 126 11 114 4 100 4 C 86 4 74 12 70 23 C 65 19 58 17 51 17 C 36 17 25 27 25 40 C 17 42 12 48 12 54 C 12 59 20 62 32 62 Z"
              fill="#ffffff"
            />
          </svg>
        </motion.div>

        {/* Cloud 2 (Right-upper) */}
        <motion.div
          animate={driftAnim(-26, 7.5, 0.4)}
          className="absolute top-12 right-6 sm:top-16 sm:right-20 w-32 sm:w-44 opacity-90"
        >
          <svg viewBox="0 0 180 82" className="w-full h-auto drop-shadow-sm">
            <path
              d="M 35 68 H 145 C 160 68 170 57 170 45 C 170 34 160 25 147 26 C 142 12 128 4 112 4 C 96 4 82 14 78 27 C 71 21 62 18 53 18 C 36 18 24 30 24 44 C 15 46 10 52 10 59 C 10 64 20 68 35 68 Z"
              fill="#ffffff"
            />
          </svg>
        </motion.div>

        {/* Cloud 3 (Mid-right, desktop) */}
        <motion.div
          animate={driftAnim(20, 8.5, 0.8)}
          className="hidden md:block absolute top-36 right-1/4 w-32 opacity-75"
        >
          <svg viewBox="0 0 150 70" className="w-full h-auto">
            <path
              d="M 28 58 H 122 C 134 58 142 49 142 39 C 142 30 134 22 123 22 C 118 11 107 5 94 5 C 80 5 69 13 66 24 C 60 19 52 17 44 17 C 30 17 20 27 20 38 C 13 40 9 45 9 51 C 9 55 17 58 28 58 Z"
              fill="#ffffff"
            />
          </svg>
        </motion.div>
      </div>

      {/* Dark Mode: Glowing Crescent Moon & Twinkling Stars */}
      <div className="hidden dark:block">
        <motion.div
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  scale: [1, 1.03, 1],
                  transition: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' },
                }
          }
          className="absolute top-6 left-6 sm:top-10 sm:left-12 w-20 h-20 sm:w-24 sm:h-24"
        >
          <svg viewBox="0 0 100 100" className="w-full h-full">
            <circle cx="50" cy="50" r="42" fill="#fde68a" opacity="0.14" />
            <path
              d="M 58 18 A 30 30 0 1 0 82 64 A 24 24 0 1 1 58 18 Z"
              fill="#fde68a"
            />
            <circle cx="72" cy="30" r="2.2" fill="#fef08a" />
          </svg>
        </motion.div>

        {NIGHT_STARS.map((star) => (
          <motion.div
            key={star.id}
            animate={
              prefersReducedMotion
                ? undefined
                : {
                    opacity: [0.35, 1, 0.35],
                    scale: [0.85, 1.15, 0.85],
                    transition: {
                      duration: 1.6,
                      delay: star.delay * 0.5,
                      repeat: Infinity,
                      ease: 'easeInOut',
                    },
                  }
            }
            style={{ top: star.top, left: star.left, width: star.size, height: star.size }}
            className="absolute"
          >
            {star.fourPoint ? (
              <svg viewBox="0 0 24 24" className="w-full h-full">
                <path
                  d="M12 1 L14.8 9.2 L23 12 L14.8 14.8 L12 23 L9.2 14.8 L1 12 L9.2 9.2 Z"
                  fill="#fef08a"
                />
              </svg>
            ) : (
              <div className="h-full w-full rounded-full bg-amber-100/90 shadow-[0_0_8px_rgba(254,240,138,0.8)]" />
            )}
          </motion.div>
        ))}
      </div>

      {/* Left Flank: Hot Air Balloon, Paper Airplane & Playful School Icons */}
      <motion.div
        animate={floatAnim(-15, 3.0, 0)}
        className="absolute top-[22%] left-2 sm:left-[5%] md:left-[7%] w-16 sm:w-24 md:w-28 opacity-85 sm:opacity-95"
      >
        <svg viewBox="0 0 120 155" className="w-full h-auto drop-shadow-md">
          {/* Balloon envelope */}
          <path
            d="M 60 10 C 26 10 14 38 18 66 C 22 92 44 106 48 115 H 72 C 76 106 98 92 102 66 C 106 38 94 10 60 10 Z"
            fill="#fb7185"
          />
          <path
            d="M 60 10 C 42 10 34 38 37 66 C 40 92 52 106 54 115 H 66 C 68 106 80 92 83 66 C 86 38 78 10 60 10 Z"
            fill="#fbbf24"
          />
          <path
            d="M 60 10 C 52 10 49 38 51 66 C 53 92 57 106 58 115 H 62 C 63 106 67 92 69 66 C 71 38 68 10 60 10 Z"
            fill="#38bdf8"
          />
          {/* Ropes */}
          <line x1="49" y1="115" x2="52" y2="128" stroke="#92400e" strokeWidth="2" />
          <line x1="71" y1="115" x2="68" y2="128" stroke="#92400e" strokeWidth="2" />
          {/* Basket */}
          <rect x="46" y="128" width="28" height="18" rx="4" fill="#d97706" stroke="#92400e" strokeWidth="2" />
          <line x1="46" y1="135" x2="74" y2="135" stroke="#92400e" strokeWidth="1.5" />
        </svg>
      </motion.div>

      <motion.div
        animate={floatAnim(-11, 2.4, 0.3)}
        className="hidden sm:block absolute top-[46%] left-[3%] md:left-[8%] w-24 md:w-32 opacity-85"
      >
        <svg viewBox="0 0 140 80" className="w-full h-auto">
          {/* Dashed flight trail */}
          <path
            d="M 6 66 Q 36 42 64 52"
            fill="none"
            stroke="#3b82f6"
            strokeOpacity="0.45"
            strokeWidth="2.5"
            strokeDasharray="5 5"
            strokeLinecap="round"
          />
          {/* Paper airplane */}
          <polygon points="64,34 126,18 84,56" fill="#ffffff" stroke="#60a5fa" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="84,56 126,18 93,47" fill="#bfdbfe" />
          <polygon points="84,56 93,47 89,62" fill="#93c5fd" />
        </svg>
      </motion.div>

      {/* Subtle playful school doodles on left flank */}
      <motion.div
        animate={floatAnim(-10, 3.2, 0.6)}
        className="hidden lg:block absolute top-[58%] left-[14%] w-16 opacity-80"
      >
        <svg viewBox="0 0 80 80" className="w-full h-auto drop-shadow-sm">
          {/* Friendly Pencil */}
          <g transform="rotate(-28 40 40)">
            <rect x="33" y="16" width="14" height="40" rx="2" fill="#facc15" stroke="#ca8a04" strokeWidth="2" />
            <rect x="33" y="10" width="14" height="8" rx="2" fill="#f472b6" />
            <rect x="33" y="16" width="14" height="4" fill="#cbd5e1" />
            <polygon points="33,56 47,56 40,70" fill="#fde68a" />
            <polygon points="38,65 42,65 40,70" fill="#334155" />
          </g>
        </svg>
      </motion.div>

      <div className="hidden md:flex absolute top-[35%] left-[15%] items-center gap-2 text-primary/35 dark:text-sky-300/30 font-extrabold text-xl">
        <span>+</span>
        <span className="text-amber-500/45 dark:text-amber-300/35 text-base">★</span>
        <span>=</span>
      </div>

      {/* Right Flank: Cute Rocket, Open Storybook & School Doodles */}
      <motion.div
        animate={floatAnim(-16, 2.6, 0.2)}
        className="absolute top-[20%] right-2 sm:right-[5%] md:right-[8%] w-16 sm:w-24 md:w-28 opacity-85 sm:opacity-95"
      >
        <svg viewBox="0 0 120 140" className="w-full h-auto drop-shadow-md">
          <g transform="rotate(-14 60 70)">
            {/* Rocket exhaust flame */}
            <path d="M 51 103 Q 60 130 69 103 Z" fill="#fb923c" />
            <path d="M 55 103 Q 60 120 65 103 Z" fill="#fde047" />
            {/* Side fins */}
            <path d="M 41 78 L 26 98 L 43 96 Z" fill="#ef4444" />
            <path d="M 79 78 L 94 98 L 77 96 Z" fill="#ef4444" />
            {/* Rocket body */}
            <path d="M 60 16 C 78 34 82 68 76 102 H 44 C 38 68 42 34 60 16 Z" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="2" />
            {/* Nose cone */}
            <path d="M 60 16 C 69 25 74 36 76 44 H 44 C 46 36 51 25 60 16 Z" fill="#ef4444" />
            {/* Window */}
            <circle cx="60" cy="64" r="11" fill="#38bdf8" stroke="#0284c7" strokeWidth="3" />
            <circle cx="56" cy="60" r="3" fill="#ffffff" opacity="0.8" />
          </g>
        </svg>
      </motion.div>

      <motion.div
        animate={floatAnim(-12, 2.8, 0.5)}
        className="hidden sm:block absolute top-[48%] right-[4%] md:right-[9%] w-20 md:w-24 opacity-85"
      >
        <svg viewBox="0 0 110 86" className="w-full h-auto drop-shadow-sm">
          {/* Open Storybook */}
          <path d="M 12 22 C 28 16 44 18 55 26 L 55 68 C 44 61 28 60 12 65 Z" fill="#ffffff" stroke="#3b82f6" strokeWidth="3" strokeLinejoin="round" />
          <path d="M 98 22 C 82 16 66 18 55 26 L 55 68 C 66 61 82 60 98 65 Z" fill="#eff6ff" stroke="#3b82f6" strokeWidth="3" strokeLinejoin="round" />
          <line x1="22" y1="34" x2="45" y2="36" stroke="#93c5fd" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="22" y1="43" x2="45" y2="45" stroke="#93c5fd" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="22" y1="52" x2="40" y2="53" stroke="#93c5fd" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="77" cy="40" r="7" fill="#fde047" />
          <line x1="65" y1="54" x2="88" y2="52" stroke="#93c5fd" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      </motion.div>

      {/* Playful ABC & Lightbulb Doodles on right flank */}
      <motion.div
        animate={floatAnim(-9, 3.0, 0.7)}
        className="hidden lg:flex absolute top-[38%] right-[16%] flex-col items-center gap-1 opacity-75"
      >
        <span className="text-sm font-black tracking-widest text-rose-500/50 dark:text-rose-300/40">A B C</span>
        <svg viewBox="0 0 48 48" className="w-9 h-9">
          <path d="M 24 8 A 11 11 0 1 0 31 28 L 29 33 H 19 L 17 28 A 11 11 0 0 0 24 8 Z" fill="#fde047" stroke="#eab308" strokeWidth="2" />
          <rect x="19" y="34" width="10" height="5" rx="2" fill="#94a3b8" />
        </svg>
      </motion.div>

      {/* Bottom Landscape: Layered Rolling Hills + Anchored School & Trees */}
      <div className="absolute bottom-0 inset-x-0 h-44 sm:h-52 md:h-60">
        {/* Rolling Hills Wave SVG (abstract curved bands only, safe to stretch) */}
        <svg
          viewBox="0 0 1440 240"
          preserveAspectRatio="none"
          className="absolute bottom-0 inset-x-0 w-full h-full"
        >
          {/* Back Hill */}
          <path
            d="M0,120 C240,40 480,150 760,95 C1020,45 1240,115 1440,80 L1440,240 L0,240 Z"
            className="fill-emerald-300/80 dark:fill-emerald-950/80 transition-colors duration-500"
          />
          {/* Middle Hill */}
          <path
            d="M0,150 C300,105 560,185 880,135 C1140,95 1300,155 1440,130 L1440,240 L0,240 Z"
            className="fill-emerald-400/90 dark:fill-emerald-900/85 transition-colors duration-500"
          />
          {/* Front Hill */}
          <path
            d="M0,185 C360,155 680,210 1040,175 C1240,155 1350,180 1440,170 L1440,240 L0,240 Z"
            className="fill-green-500 dark:fill-slate-900/95 transition-colors duration-500"
          />
        </svg>

        {/* Bottom-Left Cluster: Stylized Indonesian SD School Building & Bendera Merah Putih */}
        <svg
          viewBox="0 0 320 190"
          className="absolute bottom-0 left-0 sm:left-4 md:left-8 w-52 sm:w-64 md:w-80 h-auto"
        >
          {/* Back tree */}
          <rect x="24" y="128" width="10" height="36" rx="3" fill="#92400e" />
          <circle cx="29" cy="112" r="24" className="fill-emerald-600 dark:fill-emerald-800" />
          <circle cx="17" cy="122" r="14" className="fill-emerald-500 dark:fill-emerald-700" />

          {/* SD School Building */}
          <rect x="64" y="96" width="152" height="72" rx="6" className="fill-amber-50 dark:fill-slate-800" stroke="#cbd5e1" strokeWidth="2" />
          {/* Terracotta pitched roof */}
          <polygon points="54,98 140,56 226,98" fill="#dc2626" />
          <polygon points="62,98 140,62 218,98" fill="#ef4444" />
          {/* Center gable & clock */}
          <polygon points="116,96 140,66 164,96" className="fill-amber-100 dark:fill-slate-700" />
          <circle cx="140" cy="84" r="7" fill="#ffffff" stroke="#dc2626" strokeWidth="2" />
          <line x1="140" y1="84" x2="140" y2="80" stroke="#334155" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="140" y1="84" x2="143" y2="85" stroke="#334155" strokeWidth="1.5" strokeLinecap="round" />

          {/* Door */}
          <rect x="128" y="126" width="24" height="42" rx="4" fill="#92400e" />
          <circle cx="147" cy="147" r="2" fill="#fde047" />

          {/* Windows (glow warm yellow in dark mode) */}
          <rect x="78" y="114" width="28" height="22" rx="4" className="fill-sky-200 dark:fill-amber-300" stroke="#94a3b8" strokeWidth="2" />
          <line x1="92" y1="114" x2="92" y2="136" stroke="#94a3b8" strokeWidth="1.5" />
          <rect x="174" y="114" width="28" height="22" rx="4" className="fill-sky-200 dark:fill-amber-300" stroke="#94a3b8" strokeWidth="2" />
          <line x1="188" y1="114" x2="188" y2="136" stroke="#94a3b8" strokeWidth="1.5" />

          {/* Bendera Merah Putih Flagpole */}
          <rect x="234" y="66" width="4" height="104" rx="2" fill="#e2e8f0" />
          <circle cx="236" cy="65" r="4" fill="#fbbf24" />
          <rect x="238" y="69" width="38" height="12" fill="#ef4444" />
          <rect x="238" y="81" width="38" height="12" fill="#ffffff" />

          {/* Bushes & Flowers */}
          <circle cx="52" cy="166" r="14" className="fill-green-600 dark:fill-emerald-800" />
          <circle cx="68" cy="169" r="11" className="fill-green-500 dark:fill-emerald-700" />
          <circle cx="268" cy="168" r="15" className="fill-green-600 dark:fill-emerald-800" />
          <circle cx="286" cy="171" r="11" className="fill-green-500 dark:fill-emerald-700" />
          {/* Little flowers */}
          <circle cx="62" cy="164" r="3" fill="#fde047" />
          <circle cx="272" cy="163" r="3" fill="#fb7185" />
          <circle cx="284" cy="168" r="2.8" fill="#fde047" />
        </svg>

        {/* Bottom-Right Cluster: Storybook Trees, Flowers & Flying Kite */}
        <svg
          viewBox="0 0 280 190"
          className="absolute bottom-0 right-0 sm:right-4 md:right-8 w-44 sm:w-56 md:w-72 h-auto"
        >
          {/* Kite in sky above right hill */}
          <g transform="translate(52, 22)">
            <path d="M 28 42 Q 16 64 26 84 Q 34 100 18 118" fill="none" stroke="#94a3b8" strokeWidth="1.8" strokeDasharray="3 3" />
            <polygon points="28,0 48,20 28,44 8,20" fill="#f43f5e" />
            <polygon points="28,0 48,20 28,22" fill="#fbbf24" />
            <polygon points="28,22 28,44 8,20" fill="#38bdf8" />
          </g>

          {/* Rounded Trees */}
          <rect x="148" y="122" width="12" height="46" rx="3" fill="#92400e" />
          <circle cx="154" cy="100" r="30" className="fill-emerald-600 dark:fill-emerald-800" />
          <circle cx="136" cy="112" r="18" className="fill-emerald-500 dark:fill-emerald-700" />

          <rect x="216" y="110" width="14" height="58" rx="4" fill="#78350f" />
          <circle cx="223" cy="88" r="34" className="fill-green-600 dark:fill-emerald-900" />
          <circle cx="242" cy="102" r="20" className="fill-emerald-500 dark:fill-emerald-800" />

          {/* Bushes & Colorful Flowers */}
          <circle cx="116" cy="168" r="14" className="fill-green-600 dark:fill-emerald-800" />
          <circle cx="186" cy="168" r="16" className="fill-green-500 dark:fill-emerald-800" />
          <circle cx="256" cy="170" r="14" className="fill-green-600 dark:fill-emerald-800" />
          <circle cx="112" cy="163" r="3.2" fill="#fde047" />
          <circle cx="182" cy="163" r="3.2" fill="#fb7185" />
          <circle cx="194" cy="167" r="2.8" fill="#38bdf8" />
          <circle cx="252" cy="166" r="3" fill="#fde047" />
        </svg>
      </div>
    </div>
  );
};
