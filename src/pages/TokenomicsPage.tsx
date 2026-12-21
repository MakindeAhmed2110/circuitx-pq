import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useMarkets } from '../markets/context';
import { avnuSpotAsset } from '../lib/avnuSpot';
import { shorten } from '../lib/format';
import {
  ANNOUNCED_BUYBACK_STRK,
  BUYBACK_POT_WALLET,
  BUYBACK_TXS,
  CUIT_ADDRESS,
  RECORDED_VOLUME_USD,
  TEAM_WALLET,
  VOLUME_ANNOUNCEMENT_URL,
  loadTokenomics,
  type TokenomicsSnapshot,
} from '../lib/tokenomics';
import { AllocationDonut, FlywheelArt, PotVessel, type DonutSegment } from '../components/tokenomics/Illustrations';

const EASE = [0.22, 1, 0.36, 1] as const;
const REFRESH_MS = 60_000;
const CUIT_LOGO = avnuSpotAsset('CUIT')!.logoUrl;

const voyagerTx = (h: string) => `https://voyager.online/tx/${h}`;
const voyagerContract = (a: string) => `https://voyager.online/contract/${a}`;

function num(value: number, digits = 2): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

function compact(value: number): string {
  return value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 });
}

function usd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return value >= 10_000
    ? `$${compact(value)}`
    : `$${value.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
}

function pct(value: number): string {
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
}

function date(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

const STEPS = [
  {
    title: 'Traders generate fees',
    body: 'Every perp and spot fill on CircuitX pays a small protocol fee. More volume, more fees.',
  },
  {
    title: 'Fees are converted to STRK',
    body: 'Protocol revenue is pooled into STRK, ready to be deployed on-chain.',
  },
  {
    title: 'STRK buys CUIT on the open market',
    body: 'Buybacks execute as public Starknet swaps — every one is verifiable on Voyager below.',
  },
  {
    title: 'The pot is redistributed to holders',
    body: 'Bought-back CUIT accumulates in the buyback pot. Once it fills, it is redistributed to CUIT holders.',
  },
];

function Skeleton() {
  return <span className="shimmer line-skeleton" />;
}

export function TokenomicsPage() {
  const { spotByCoin } = useMarkets();
  const [data, setData] = useState<TokenomicsSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const refresh = useCallback(() => {
    void loadTokenomics()
      .then((snapshot) => {
        setData(snapshot);
        setError(null);
        setUpdatedAt(new Date());
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  const strkPx = spotByCoin.get('avnu:STRK')?.markPx ?? 0;
  const cuitPx = spotByCoin.get('avnu:CUIT')?.markPx ?? 0;

  const stats = useMemo(() => {
    if (!data) return null;
    const parsedStrk = data.buybacks.reduce((s, b) => s + b.strkSpent, 0);
    const cuitBought = data.buybacks.reduce((s, b) => s + b.cuitBought, 0);
    const complete = data.failedTxs === 0 && parsedStrk > 0;
    const strkSpent = complete ? parsedStrk : Math.max(parsedStrk, ANNOUNCED_BUYBACK_STRK);
    const supply = data.totalSupply || 1;
    const teamPct = (data.teamBalance / supply) * 100;
    const potPct = data.potBalance != null ? (data.potBalance / supply) * 100 : 0;
    return { strkSpent, cuitBought, complete, teamPct, communityPct: 100 - teamPct, potPct };
  }, [data]);

  const segments: DonutSegment[] = useMemo(() => {
    if (!stats || !data) return [];
    const pot = Math.min(stats.potPct, data.potIsTeamWallet ? stats.teamPct : stats.communityPct);
    return [
      { label: 'Team', value: data.potIsTeamWallet ? stats.teamPct - pot : stats.teamPct, color: '#b8bcf9' },
      { label: 'Buyback pot', value: pot, color: '#13ddc5' },
      {
        label: 'Market & community',
        value: data.potIsTeamWallet ? stats.communityPct : stats.communityPct - pot,
        color: 'rgba(255,255,255,0.78)',
      },
    ].filter((s) => s.value > 0);
  }, [stats, data]);

  const avgPrice = stats && stats.cuitBought > 0 ? stats.strkSpent / stats.cuitBought : 0;

  const cards = [
    {
      label: 'Recorded protocol volume',
      value: `$${compact(RECORDED_VOLUME_USD)}+`,
      foot: (
        <a href={VOLUME_ANNOUNCEMENT_URL} target="_blank" rel="noreferrer" className="tk-link">
          Milestone announcement ↗
        </a>
      ),
    },
    {
      label: 'STRK deployed in buybacks',
      value: stats ? `${num(stats.strkSpent, 0)} STRK` : null,
      foot: <span>{stats && strkPx ? `≈ ${usd(stats.strkSpent * strkPx)} · ` : ''}{BUYBACK_TXS.length} on-chain buys</span>,
    },
    {
      label: 'CUIT bought back',
      value: stats ? (stats.cuitBought > 0 ? compact(stats.cuitBought) : '—') : null,
      foot: <span>{stats && stats.cuitBought > 0 ? `${pct((stats.cuitBought / (data?.totalSupply || 1)) * 100)} of supply` : 'Parsed from swap receipts'}</span>,
    },
    {
      label: 'Buyback pot',
      value: data ? (data.potBalance != null ? compact(data.potBalance) : '—') : null,
      foot: <span>{data?.potBalance && cuitPx ? `≈ ${usd(data.potBalance * cuitPx)} · ` : ''}Live CUIT balance</span>,
    },
  ];

  return (
    <div className="page tk-page">
      <section className="glass-card tk-hero">
        <div className="tk-hero-copy">
          <span className="tk-eyebrow">
            <span className="tk-live-dot" /> Live on Starknet
          </span>
          <h1 className="tk-title">CUIT Tokenomics</h1>
          <p className="tk-lede">
            CircuitX turns trading activity into buy pressure. Protocol fees fund open-market CUIT buybacks, and the
            buyback pot is redistributed to holders once it fills up.
          </p>
          <div className="tk-hero-meta">
            <div>
              <span className="tk-meta-label">Total supply</span>
              <span className="tk-meta-value">{data ? compact(data.totalSupply) : <Skeleton />}</span>
            </div>
            <div>
              <span className="tk-meta-label">CUIT price</span>
              <span className="tk-meta-value">{cuitPx ? `$${cuitPx.toPrecision(4)}` : '—'}</span>
            </div>
            <div>
              <span className="tk-meta-label">Market cap</span>
              <span className="tk-meta-value">{data && cuitPx ? usd(data.totalSupply * cuitPx) : '—'}</span>
            </div>
          </div>
          <a className="tk-contract mono" href={voyagerContract(CUIT_ADDRESS)} target="_blank" rel="noreferrer">
            {shorten(CUIT_ADDRESS, 8, 6)} ↗
          </a>
        </div>
        <div className="tk-hero-art">
          <FlywheelArt logoUrl={CUIT_LOGO} />
        </div>
      </section>

      <div className="summary-grid tk-stats">
        {cards.map((card, i) => (
          <motion.div
            key={card.label}
            className="glass-card summary-card tk-stat"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05, duration: 0.3, ease: EASE }}
          >
            <span className="muted">{card.label}</span>
            <span className="summary-value">{card.value ?? <Skeleton />}</span>
            <span className="t-b3 muted">{card.foot}</span>
          </motion.div>
        ))}
      </div>

      {error && !data && <p className="tk-error t-b3">Could not read Starknet right now. Retrying… ({error})</p>}

      <div className="tk-split">
        <section className="glass-card tk-panel">
          <header className="tk-panel-head">
            <h2>Supply distribution</h2>
            <span className="t-b3 muted">Live balances</span>
          </header>
          <div className="tk-alloc">
            <AllocationDonut
              segments={segments.length ? segments : [{ label: 'loading', value: 1, color: 'rgba(255,255,255,0.08)' }]}
              center={stats ? pct(stats.communityPct) : '—'}
              caption="community owned"
            />
            <ul className="tk-legend">
              <li>
                <span className="tk-swatch" style={{ background: '#b8bcf9' }} />
                <div>
                  <strong>Team</strong>
                  <a className="t-b3 muted mono tk-link" href={voyagerContract(TEAM_WALLET)} target="_blank" rel="noreferrer">
                    {shorten(TEAM_WALLET, 6, 4)} ↗
                  </a>
                </div>
                <span className="tk-legend-val">{stats ? pct(stats.teamPct) : <Skeleton />}</span>
              </li>
              <li>
                <span className="tk-swatch" style={{ background: 'rgba(255,255,255,0.78)' }} />
                <div>
                  <strong>Market &amp; community</strong>
                  <span className="t-b3 muted">Everything outside the team wallet</span>
                </div>
                <span className="tk-legend-val">{stats ? pct(stats.communityPct) : <Skeleton />}</span>
              </li>
              <li>
                <span className="tk-swatch" style={{ background: '#13ddc5' }} />
                <div>
                  <strong>Buyback pot</strong>
                  <a className="t-b3 muted mono tk-link" href={voyagerContract(BUYBACK_POT_WALLET)} target="_blank" rel="noreferrer">
                    {shorten(BUYBACK_POT_WALLET, 6, 4)} ↗
                  </a>
                </div>
                <span className="tk-legend-val">{stats ? pct(stats.potPct) : <Skeleton />}</span>
              </li>
            </ul>
          </div>
          {data && (
            <p className="t-b3 muted tk-footnote">
              Team holds {compact(data.teamBalance)} of {compact(data.totalSupply)} CUIT.
            </p>
          )}
        </section>

        <section className="glass-card tk-panel tk-pot">
          <header className="tk-panel-head">
            <h2>The buyback pot</h2>
            <span className="tk-badge">Filling</span>
          </header>
          <div className="tk-pot-body">
            <PotVessel level={0.42} />
            <div className="tk-pot-copy">
              <span className="tk-meta-label">Accumulated</span>
              <span className="tk-pot-value">
                {data ? (data.potBalance != null ? `${compact(data.potBalance)} CUIT` : '—') : <Skeleton />}
              </span>
              {data?.potBalance != null && cuitPx > 0 && (
                <span className="t-b3 muted">≈ {usd(data.potBalance * cuitPx)} at market</span>
              )}
              <p className="t-b2 muted">
                Every buyback adds CUIT to the pot. When it reaches its threshold, the pot is redistributed to CUIT
                holders, so holding CUIT means sharing in the protocol&apos;s growth.
              </p>
              {avgPrice > 0 && (
                <span className="t-b3 muted">Average buyback price: {avgPrice.toPrecision(3)} STRK per CUIT</span>
              )}
            </div>
          </div>
        </section>
      </div>

      <section className="glass-card tk-panel">
        <header className="tk-panel-head">
          <h2>How the flywheel works</h2>
        </header>
        <ol className="tk-steps">
          {STEPS.map((step, i) => (
            <motion.li
              key={step.title}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.08, duration: 0.4, ease: EASE }}
            >
              <span className="tk-step-num">0{i + 1}</span>
              <h3>{step.title}</h3>
              <p className="t-b2 muted">{step.body}</p>
            </motion.li>
          ))}
        </ol>
      </section>

      <section className="glass-card tk-panel">
        <header className="tk-panel-head">
          <h2>Buyback ledger</h2>
          <span className="t-b3 muted">
            {updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : 'Reading receipts…'}
          </span>
        </header>
        <div className="referrals-table-wrap">
          <table className="data-table tk-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Transaction</th>
                <th className="right">STRK spent</th>
                <th className="right">CUIT bought</th>
              </tr>
            </thead>
            <tbody>
              {!data
                ? BUYBACK_TXS.map((h) => (
                    <tr key={h}>
                      <td colSpan={4}>
                        <Skeleton />
                      </td>
                    </tr>
                  ))
                : data.buybacks.map((b) => (
                    <tr key={b.hash}>
                      <td className="muted">{date(b.timestamp)}</td>
                      <td className="mono">
                        <a className="tk-link" href={voyagerTx(b.hash)} target="_blank" rel="noreferrer">
                          {shorten(b.hash, 8, 6)} ↗
                        </a>
                      </td>
                      <td className="right mono">{b.strkSpent > 0 ? num(b.strkSpent, 2) : '—'}</td>
                      <td className="right mono">{b.cuitBought > 0 ? num(b.cuitBought, 0) : '—'}</td>
                    </tr>
                  ))}
            </tbody>
            {stats && (
              <tfoot>
                <tr>
                  <td colSpan={2}>
                    <strong>Total</strong>
                    {!stats.complete && <span className="t-b3 muted"> · announced figure</span>}
                  </td>
                  <td className="right mono">
                    <strong>{num(stats.strkSpent, 0)}</strong>
                  </td>
                  <td className="right mono">
                    <strong>{stats.cuitBought > 0 ? num(stats.cuitBought, 0) : '—'}</strong>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
    </div>
  );
}
