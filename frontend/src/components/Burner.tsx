/**
 * Hand-offs to GlobalBoost Burner, and the labels that say whom each way of
 * getting BSTY asks you to trust. The burner opens in a tab of its own: it
 * refuses to run inside another page, and its key never leaves it.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useBurner, type Trust } from '../lib/site';

/** A link that opens the burner wallet in its own tab. */
export function BurnerLink({ to, children, className = 'btn', title }: { to: string; children: ReactNode; className?: string; title?: string }) {
  return (
    <a href={to} target="_blank" rel="noopener" className={className} title={title ?? 'Opens GlobalBoost Burner in a new tab'}>
      {children}<span className="ext" aria-hidden="true"> ↗</span>
    </a>
  );
}

const TRUST: Record<Trust, { text: string; tone: string; title: string }> = {
  trustless: { text: 'Trustless', tone: 'green', title: 'Nobody holds your coins in between. Either both sides get what they agreed, or both get their own back.' },
  'third-party': { text: 'Third party', tone: 'amber', title: 'A swap service receives your coins and pays out. You trust it to do so.' },
  exchange: { text: 'Exchange', tone: 'purple', title: 'An exchange with accounts. You trust it with what you deposit until you withdraw.' },
  desk: { text: 'You pay first', tone: 'navy', title: 'The operator of this explorer sells BSTY from its own stock. You pay first and trust it to send the BSTY afterwards.' },
};

/** Whom a way of swapping asks you to trust. */
export function TrustBadge({ kind }: { kind: Trust }) {
  const t = TRUST[kind];
  return <span className={`badge ${t.tone}`} title={t.title}>{t.text}</span>;
}

/**
 * The shortest way to a wallet: one click lights a burner in the browser. Used
 * on the dashboard and wherever a page needs a wallet to go on.
 */
export function BurnerStrip({ title = 'No wallet yet? Light a burner.', children, actions }: { title?: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  const burner = useBurner();
  return (
    <section className="burner-strip">
      <div className="burner-flame" aria-hidden="true">🔥</div>
      <div className="burner-text">
        <strong>{title}</strong>
        <span className="small muted">
          {children ?? <>GlobalBoost Burner is a wallet that lives in your browser: nothing to install, no account, no seed phrase. The key is made on your device and stays there. Create inscriptions, buy and sell them on this market, and swap coins person to person.</>}
        </span>
      </div>
      <div className="burner-actions">
        {actions ?? (
          <>
            <BurnerLink to={burner.home} className="btn primary">Create a burner wallet</BurnerLink>
            <Link to="/swap" className="btn">Get BSTY</Link>
          </>
        )}
      </div>
    </section>
  );
}
