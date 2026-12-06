import { useMemo } from 'react';
import { create } from 'qrcode';

export function QrCode({ value, size = 220 }: { value: string; size?: number }) {
  const { count, path } = useMemo(() => {
    const { modules } = create(value, { errorCorrectionLevel: 'M' });
    let d = '';
    for (let row = 0; row < modules.size; row++) {
      for (let col = 0; col < modules.size; col++) {
        if (modules.get(row, col)) d += `M${col} ${row}h1v1h-1z`;
      }
    }
    return { count: modules.size, path: d };
  }, [value]);

  return (
    <svg className="qr-code" viewBox={`-2 -2 ${count + 4} ${count + 4}`} width={size} height={size} shapeRendering="crispEdges">
      <rect x={-2} y={-2} width={count + 4} height={count + 4} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
