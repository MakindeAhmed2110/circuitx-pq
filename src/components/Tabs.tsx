import { motion } from 'motion/react';

interface TabsProps<T extends string> {
  id: string;
  tabs: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Stretch tabs to share the row equally. */
  fill?: boolean;
  className?: string;
}

export function Tabs<T extends string>({ id, tabs, value, onChange, fill = true, className = '' }: TabsProps<T>) {
  return (
    <div className={`utabs ${fill ? 'fill' : ''} ${className}`} role="tablist">
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            role="tab"
            aria-selected={active}
            className={active ? 'utab active' : 'utab'}
            onClick={() => onChange(tab.value)}
          >
            {active && (
              <motion.span
                layoutId={`${id}-indicator`}
                className="utab-indicator"
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              />
            )}
            <span className="utab-label">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
