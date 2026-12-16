import { Card } from '../components/ui';
import { EcoAnchor } from '../components/Layout';
import { useTitle } from '../lib/hooks';
import { ECOSYSTEM } from '../lib/links';

export function EcosystemPage() {
  useTitle('Ecosystem');
  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">GlobalBoost</span>
          <h1>Ecosystem and tools</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>Everything around this explorer: the main sites, the wallet with its built-in node and miner, the paper wallet, the inscribe tool, other explorers, and the source code.</p>
        </div>
      </div>
      {ECOSYSTEM.map((g) => (
        <Card key={g.title} title={g.title}>
          <div className="eco-grid">
            {g.links.map((l) => (
              <EcoAnchor key={l.label} link={l} className="eco-card">
                <span className="eco-card-title">{l.label}{!l.internal && <span className="dim"> ↗</span>}</span>
                <span className="eco-desc">{l.description}</span>
                {!l.internal && <span className="tiny dim break">{l.href.replace(/^https:\/\//, '')}</span>}
              </EcoAnchor>
            ))}
          </div>
        </Card>
      ))}
    </>
  );
}
