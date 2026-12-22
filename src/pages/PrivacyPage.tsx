import { Link } from 'react-router';
import { TERMS_EFFECTIVE_DATE, TERMS_VERSION } from '../lib/terms';

export function PrivacyPage() {
  return (
    <div className="page legal-page">
      <div className="glass-card legal-card">
        <span className="legal-eyebrow mono">CircuitX · Privacy</span>
        <h1 className="legal-title">Privacy Policy</h1>
        <p className="legal-meta muted">
          Updated {TERMS_EFFECTIVE_DATE} · Version {TERMS_VERSION}
        </p>

        <section className="legal-section">
          <h2>Scope &amp; Contact</h2>
          <p>
            This Privacy Policy describes how the CircuitX interface at <span className="mono">circuitx.trade</span>{' '}
            uses information. It does not govern the independent practices of your wallet provider, Starknet,
            Hyperliquid, or other third-party networks you choose to interact with. For privacy questions, contact the
            official{' '}
            <a href="https://x.com/circuitxtrade" target="_blank" rel="noreferrer" className="terms-inline-link">
              @circuitxtrade ↗
            </a>{' '}
            account. Never share private keys or seed phrases.
          </p>
        </section>

        <section className="legal-section">
          <h2>Information Used by the Interface</h2>
          <p>
            When you connect a wallet or sign in, the interface uses your public wallet address, network state, token
            balances, open positions, referral attribution, and public transaction data to deliver trading, portfolio,
            and tokenomics features. If you sign in with email through Privy, your email address is used solely for
            authentication and account linking.
          </p>
          <p>
            Website and API infrastructure may process IP addresses, request paths, browser or device metadata,
            timestamps, and error logs to operate the service, prevent abuse, and diagnose technical issues.
          </p>
        </section>

        <section className="legal-section">
          <h2>Browser Storage &amp; Wallet-Signed Acceptance</h2>
          <p>
            When you sign the Terms of Use prompt with your wallet, the interface stores the accepted terms version,
            acceptance timestamp, wallet address, and signature in your browser&apos;s local storage so you are not
            prompted on every visit. Clearing site storage removes this record, and a material Terms update requires a
            new signature.
          </p>
          <p>
            Browser storage may also remember local UI preferences such as selected markets, wallet connection state, or
            slippage settings. You can clear this anytime through your browser&apos;s site-data controls.
          </p>
        </section>

        <section className="legal-section">
          <h2>Third-Party Providers &amp; Public Networks</h2>
          <p>
            Delivering the interface involves infrastructure and protocol providers including Starknet RPC nodes,
            Hyperliquid, Privy, AVNU, Layerswap, Supabase, and web hosting providers. Each provider processes data under
            its own privacy policy and may operate in jurisdictions outside your location.
          </p>
        </section>

        <section className="legal-section">
          <h2>Shielded Balances Have Limits</h2>
          <p>
            Your compatible wallet manages shielded balance keys, proofs, and approvals. CircuitX never requests your
            seed phrase or private keys. Shielded trading is not a guarantee of complete anonymity: public contracts,
            prices, swaps, deposits, and withdrawals may remain visible or linkable.
          </p>
        </section>

        <section className="legal-section">
          <h2>Retention, Your Choices &amp; Updates</h2>
          <p>
            Public blockchain records cannot be altered or erased by CircuitX. Local browser preferences remain until
            you clear them. Operational and security logs are retained according to provider configurations and lawful
            obligations.
          </p>
          <p>
            You may disconnect your wallet and clear browser storage at any time. This Policy may be updated as
            features and providers evolve; the date above reflects the current version. For the conditions of using the
            interface, read our{' '}
            <Link to="/terms" className="terms-inline-link">
              Terms of Use
            </Link>
            .
          </p>
        </section>

        <div className="legal-foot">
          <Link to="/trade" className="terms-inline-link">
            Return to CircuitX ↗
          </Link>
        </div>
      </div>
    </div>
  );
}
