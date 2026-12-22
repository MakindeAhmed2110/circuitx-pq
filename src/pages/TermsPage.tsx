import { Link } from 'react-router';
import { TERMS_EFFECTIVE_DATE, TERMS_VERSION } from '../lib/terms';

export function TermsPage() {
  return (
    <div className="page legal-page">
      <div className="glass-card legal-card">
        <span className="legal-eyebrow mono">CircuitX · Terms</span>
        <h1 className="legal-title">Terms of Use</h1>
        <p className="legal-meta muted">
          Version {TERMS_VERSION} · Effective {TERMS_EFFECTIVE_DATE}
        </p>

        <section className="legal-section">
          <h2>Using CircuitX</h2>
          <p>
            These Terms of Use apply to the CircuitX web interface at <span className="mono">circuitx.trade</span>. By
            connecting a wallet, clicking <strong>Accept &amp; Sign</strong>, and signing the acceptance message, you
            agree to these Terms and our{' '}
            <Link to="/privacy" className="terms-inline-link">
              Privacy Policy
            </Link>
            . Do not use the interface if you do not agree.
          </p>
          <p>
            You must be at least 18 years old, have reached the age of majority in your jurisdiction, and be legally
            permitted to use the interface. Signing the acceptance prompt is a self-declaration and not identity or age
            verification.
          </p>
        </section>

        <section className="legal-section">
          <h2>Wallets, Smart Contracts &amp; Trading</h2>
          <p>
            You are solely responsible for your wallet, credentials, approvals, gas fees, and transactions. Never share
            your seed phrase or private keys. The interface helps you interact with wallets, smart contracts, and
            third-party protocols including Starknet, Hyperliquid, AVNU, and Layerswap.
          </p>
          <p>
            Confirmed on-chain transactions generally cannot be cancelled or reversed. Perpetual futures, leverage, and
            spot trading carry significant financial risk, including rapid liquidation and total loss of funds.
          </p>
        </section>

        <section className="legal-section">
          <h2>CUIT Token, Team Wallets &amp; Financial Risk</h2>
          <p>
            CircuitX, the CircuitX team, and co-founder <strong>Mankind</strong> are not responsible for any profit or
            loss made from the protocol&apos;s token (<strong>CUIT</strong>) or from any trade executed through the
            interface.
          </p>
          <p>
            CUIT tokens are subject to being bought and sold on open markets at any time, and nothing is promised or
            guaranteed — including future price, liquidity, market cap, protocol revenue, buybacks, or redistributions.
            Token prices can fall to zero, and you may lose all assets committed to a transaction.
          </p>
          <p>
            You expressly acknowledge and agree that tokens held in any wallet tied to the CircuitX team or co-founder
            Mankind may be bought, sold, transferred, or otherwise deployed at any time, and neither CircuitX nor
            co-founder Mankind will be held responsible for any market impact or loss resulting from such activity.
          </p>
          <p>
            CircuitX does not provide personalised financial, investment, legal, or tax advice. Displayed metrics,
            charts, logos, or listings are for informational purposes only and are not an endorsement or recommendation.
          </p>
        </section>

        <section className="legal-section">
          <h2>Quotes, Fees, Buybacks &amp; Data</h2>
          <p>
            Prices, funding rates, and USD values shown in the interface are estimates and may change before execution.
            Always review slippage, asset addresses, fees, and wallet prompts before signing. Network, protocol, pool,
            wallet, or bridge fees may apply.
          </p>
          <p>
            Any described buyback or redistribution mechanism (including on the Tokenomics page) is not a promise of
            returns or a guarantee of future purchases or distributions. Completed on-chain buybacks are distinct from
            future plans.
          </p>
        </section>

        <section className="legal-section">
          <h2>Shielded Balances (STRK20)</h2>
          <p>
            Shielded balances require a supported asset and compatible wallet. Shielded features do not guarantee
            complete anonymity or untraceability. Token contracts, public swaps, deposits, withdrawals, public
            addresses, or other metadata may remain visible or allow activity to be linked.
          </p>
        </section>

        <section className="legal-section">
          <h2>Waiver of Legal Claims &amp; Limitation of Liability</h2>
          <p>
            To the maximum extent permitted by applicable law, you agree that you will not bring any legal claims,
            demands, actions, or lawsuits against CircuitX, its contributors, or co-founder <strong>Mankind</strong>{' '}
            arising out of or related to your use of the interface, any smart contract or third-party service, or any
            purchase, sale, or holding of CUIT.
          </p>
          <p>
            The interface is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without warranties of any kind.
            Nothing in these Terms excludes rights or obligations that cannot be excluded under applicable law.
          </p>
        </section>

        <section className="legal-section">
          <h2>Acceptable Use, Availability &amp; Changes</h2>
          <p>
            Do not use the interface for unlawful activity, deception, impersonation, abusive content, deliberate
            service disruption, or attempts to compromise wallets or credentials. Access to the interface may be
            restricted to address abuse; this does not alter public blockchain data.
          </p>
          <p>
            The interface and third-party services may change or become unavailable without notice. Material updates to
            these Terms receive a new version number and require a fresh wallet-signed acceptance.
          </p>
        </section>

        <section className="legal-section">
          <h2>Privacy &amp; Contact</h2>
          <p>
            Read our{' '}
            <Link to="/privacy" className="terms-inline-link">
              Privacy Policy
            </Link>{' '}
            for details on how the interface handles information. For questions, contact the official{' '}
            <a href="https://x.com/circuitxtrade" target="_blank" rel="noreferrer" className="terms-inline-link">
              @circuitxtrade ↗
            </a>{' '}
            account. Never send private keys or seed phrases.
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
