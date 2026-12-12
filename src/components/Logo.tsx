import { motion } from 'motion/react';

/**
 * Market Story mark: three lines of type, the top one breaks out into a rising chart
 * that ends in a signal dot. Data, turned into text.
 */
export function LogoMark({ size = 34, animate = true }: { size?: number; animate?: boolean }) {
  const t = (delay: number) => (animate ? { initial: { pathLength: 0 }, animate: { pathLength: 1 }, transition: { duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] as const } } : {});
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden className="logo-mark">
      <rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="var(--ink)" />
      <motion.path d="M6 12.5 H12 L15.5 9 L19 11 L25.5 5.5" stroke="var(--signal)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" {...t(0.15)} />
      <motion.path d="M6 18 H26" stroke="var(--paper)" strokeWidth="2.1" strokeLinecap="round" {...t(0.3)} />
      <motion.path d="M6 23.5 H20" stroke="var(--paper)" strokeOpacity="0.55" strokeWidth="2.1" strokeLinecap="round" {...t(0.42)} />
      <motion.circle cx="25.5" cy="5.5" r="2.2" fill="var(--signal)" initial={animate ? { scale: 0 } : false} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 14, delay: 0.9 }} />
    </svg>
  );
}

export function Wordmark({ big = false }: { big?: boolean }) {
  return (
    <span className={`wordmark${big ? ' big' : ''}`}>
      <span className="wm-a">Market</span>
      <span className="wm-b">Story</span>
    </span>
  );
}

export function Logo({ onClick }: { onClick?: () => void }) {
  return (
    <a className="logo" href="#/" onClick={onClick} aria-label="Market Story home">
      <LogoMark />
      <Wordmark />
    </a>
  );
}
