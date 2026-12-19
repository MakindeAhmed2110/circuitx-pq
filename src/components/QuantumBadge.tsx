import { QUANTUM_SCHEME_LABEL, quantumLabel, type QuantumStatus } from '../lib/quantumAccount';

export function ShieldIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 3 4.5 6v5.6c0 4.4 3.1 8.3 7.5 9.4 4.4-1.1 7.5-5 7.5-9.4V6L12 3Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="m8.8 12.2 2.2 2.2 4.3-4.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function QuantumBadge({ status, compact = false }: { status: QuantumStatus; compact?: boolean }) {
  return (
    <span className="quantum-chip" title={`Quantum-protected account: ${quantumLabel(status)}`}>
      <ShieldIcon />
      {compact ? 'Quantum' : `Quantum-protected · ${QUANTUM_SCHEME_LABEL[status.scheme]}`}
    </span>
  );
}
