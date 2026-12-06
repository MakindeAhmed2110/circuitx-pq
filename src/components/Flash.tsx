import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Briefly tints its content green or red when `value` moves up or down. */
export function Flash({ value, children, className = '' }: { value: number; children: ReactNode; className?: string }) {
  const previous = useRef(value);
  const [direction, setDirection] = useState<'up' | 'down' | null>(null);
  const [key, setKey] = useState(0);

  useEffect(() => {
    if (value === previous.current || !previous.current) {
      previous.current = value;
      return;
    }
    setDirection(value > previous.current ? 'up' : 'down');
    setKey((k) => k + 1);
    previous.current = value;
  }, [value]);

  return (
    <span key={key} className={`${className} ${direction ? `flash-${direction}` : ''}`.trim()}>
      {children}
    </span>
  );
}
