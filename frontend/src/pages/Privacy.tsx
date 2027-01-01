/**
 * What this explorer sees and keeps, and how to show it less. The page only
 * claims what the server reports about this installation (GET /api/v1/site)
 * and what the code in this repository does.
 */
import { Link } from 'react-router-dom';
import { Card } from '../components/ui';
import { BurnerLink } from '../components/Burner';
import { useTitle } from '../lib/hooks';
import { useBurner, useSite } from '../lib/site';
import { ECO } from '../lib/links';

export function PrivacyPage() {
  useTitle('Privacy');
  const { site, loaded } = useSite();
  const burner = useBurner();
  const p = site.privacy;
  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">Ownership · Liberty · Privacy</span>
          <h1>What this explorer sees, and how to show it less</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 820 }}>No account, no cookies, no analytics and no third-party scripts. A block explorer still learns something from every question it is asked. This page says what, in plain words.</p>
        </div>
      </div>

      <div className="grid grid-2">
        <Card title="What the server sees">
          <ul className="plain-list">
            <li>Like every website: your internet address, and which pages, addresses, transactions and inscriptions you ask for. Looking up your own address tells the explorer that somebody at your internet address is interested in it.</li>
            <li>
              <b>Access log: </b>
              {!loaded || p.accessLog === null ? 'this page could not ask the server whether it keeps one.' : p.accessLog
                ? 'this installation keeps one. The web server writes the internet address, the page and the time of each visit.'
                : 'this installation keeps none. The web server writes nothing about visits to disk.'}
            </li>
            <li>To hold back floods of requests, the API counts requests per internet address in memory for one minute. Nothing of that is stored.</li>
            <li>A network in front of the server, such as a content delivery network, can keep records of its own. The explorer cannot speak for it.</li>
            <li>Transactions you broadcast through the explorer reach the network from this server, so the network does not see your internet address. The explorer does.</li>
          </ul>
        </Card>

        <Card title="Keys and coins">
          <ul className="plain-list">
            <li>The explorer never holds a key or a coin. Not in the market, not when inscribing, not when swapping.</li>
            <li><Link to="/inscribe">Inscribing in the browser</Link> makes a one-time key on your device. It is kept in memory only and written nowhere but the recovery file you download.</li>
            <li>The <Link to="/market">market</Link> stores offers that sellers signed. An offer names the seller's address, and with it everything that address has done and holds.</li>
            <li>GlobalBoost Burner is a separate page with its own storage. This explorer cannot read its keys, its addresses or its balance. A link from here into the burner carries its context after the “#”, which browsers never send to a server.</li>
            <li>Pictures resized here are redrawn in your browser, which leaves out what a camera writes into a photo: place, time and device. Nothing is uploaded until you inscribe.</li>
          </ul>
        </Card>

        <Card title="When you swap">
          <ul className="plain-list">
            <li>
              <b>SimpleSwap (third party).</b> Your request goes to this server, which passes it on. SimpleSwap learns the coins, the amount and the addresses of the swap, and
              {p.swapForwardsAddress ? ' on this installation also your internet address, because the operator switched that on.' : ' sees this server’s internet address, not yours.'}
              {' '}It can hold a swap for checks under its own rules. Card and bank payments go through a payment provider that asks who you are.
            </li>
            {site.swap.treasury.enabled && (
              <li><b>The {site.swap.treasury.name} treasury desk (you pay first).</b> An order keeps the BSTY address you gave, what you paid with and how much, the id of the SimpleSwap exchange that carried the payment, and later the transaction that paid you. No name, no email and no internet address. Whoever has the order id can see the order. Paid orders are kept as the desk's books; unpaid ones are deleted after sixty days. The payment itself is a SimpleSwap exchange, as above.</li>
            )}
            <li><b>Biconomy (exchange, optional).</b> The server reads public prices. Your browser does not contact the exchange until you follow a link there. An account at an exchange is tied to whatever the exchange asks of you.</li>
            <li><b>Atomic swaps (trustless).</b> An offer on the board is public and contains two public keys of the burner that made it. An answer is shown to the maker only. Both locks of a swap carry the same hash, so the two halves can be matched across the two chains by anybody.</li>
            <li>Ids of your swaps and the manage codes of your offers and listings are kept in this browser's storage, so the pages can show them again. Clearing the site's data removes them.</li>
          </ul>
        </Card>

        <Card title="Show less">
          <ul className="plain-list">
            <li><b>Tor Browser works here.</b> The pages need no account and no script from elsewhere.{p.onionUrl ? <> This explorer is also an onion service: <a href={p.onionUrl} className="mono break">{p.onionUrl.replace(/\/$/, '')}</a></> : ''}</li>
            <li><b>Burner, local mode.</b> One switch in <BurnerLink to={burner.settings} className="">the burner's settings</BurnerLink> and nothing in the wallet talks to a server until you switch it off. Work out an inscription or an offer in local mode, and go online for the moment that needs it.</li>
            <li><b>A fresh burner for each purpose.</b> A burner's address is public the moment you use it. Sweep it to a wallet you keep, and light a new one. The burner offers that itself when one has been used a lot.</li>
            <li><b>Your own node.</b> The <a href={ECO.wallet} target="_blank" rel="noopener">GlobalBoost Wallet ↗</a> checks every block itself, has Tor built in, and can broadcast over Tor only. It asks this explorer only for what a node does not know: inscriptions, the market and fee estimates.</li>
            <li><b>Your own explorer.</b> This software is open source. Run it next to your node and point the burner at it in its settings: then nobody but you sees what you look up.</li>
          </ul>
        </Card>
      </div>

      <Card title="What is public for good">
        <p className="muted" style={{ marginTop: 0 }}>Every chain here is public. Payments, addresses and inscriptions stay readable by everybody, forever, and <b>an inscription cannot be taken down</b> by you, by this explorer or by anybody else. Think before you put a face, a name or a place on a chain.</p>
        <p className="small dim" style={{ marginBottom: 0 }}>For operators: the settings behind this page are <code>ACCESS_LOG</code>, <code>SIMPLESWAP_FORWARD_CLIENT_IP</code> and <code>ONION_URL</code>. See docs/PRIVACY.md.</p>
      </Card>
    </>
  );
}
