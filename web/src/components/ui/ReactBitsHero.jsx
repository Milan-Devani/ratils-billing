import React, { useEffect, useState } from 'react';
import { cn } from '../../lib/format';

/**
 * React Bits (JS-TW) inspired SplitText animated hero headline.
 * Animates word-by-word once on load; immediately renders static text when prefers-reduced-motion is active.
 */
export function SplitHeroText({ text = '', className = '' }) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setEntered(true);
      return undefined;
    }
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const words = String(text).split(' ');

  return (
    <span className={cn('inline', className)}>
      {words.map((word, idx) => (
        <React.Fragment key={`${word}-${idx}`}>
          <span className="inline-block overflow-hidden align-bottom">
            <span
              style={{ transitionDelay: `${idx * 38}ms` }}
              className={cn(
                'inline-block transition-all duration-500 ease-out',
                entered ? 'translate-y-0 opacity-100' : 'translate-y-5 opacity-0'
              )}
            >
              {word}
            </span>
          </span>
          {idx < words.length - 1 ? ' ' : ''}
        </React.Fragment>
      ))}
    </span>
  );
}

/**
 * React Bits (JS-TW) inspired DotGrid subtle architectural ledger background.
 * Calm, non-distracting warm-stone grid dots for the homepage hero only.
 */
export function SubtleLedgerDotGrid({ className = '' }) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
      style={{
        backgroundImage: 'radial-gradient(#CFCAC0 1.15px, transparent 1.15px)',
        backgroundSize: '24px 24px',
        maskImage: 'radial-gradient(ellipse 80% 70% at 50% 35%, #000 55%, transparent 100%)',
        WebkitMaskImage: 'radial-gradient(ellipse 80% 70% at 50% 35%, #000 55%, transparent 100%)',
        opacity: 0.55,
      }}
    />
  );
}
