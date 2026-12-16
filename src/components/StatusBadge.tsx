import type { ReactNode } from 'react';

export type BadgeTone = 'success' | 'warning' | 'info' | 'danger' | 'neutral';

interface StatusBadgeProps {
  tone?: BadgeTone;
  /** A state that needs someone now; its dot pulses (stopped under reduced motion). */
  live?: boolean;
  /** A kind of document ("Custom") rather than a state: outlined, without the dot. */
  tag?: boolean;
  className?: string;
  children: ReactNode;
}

/** A status word in a pill with a leading dot, so the state never rests on colour alone. */
export default function StatusBadge({ tone = 'neutral', live = false, tag = false, className = '', children }: StatusBadgeProps) {
  const toneClass = tone === 'neutral' ? '' : `ka-badge--${tone}`;
  return <span className={`ka-badge ${toneClass} ${live ? 'ka-badge--live' : ''} ${tag ? 'ka-badge--tag' : ''} ${className}`}>{children}</span>;
}
