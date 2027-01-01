import { Link } from 'react-router-dom';
import { Card } from '../components/ui';
import { useTitle } from '../lib/hooks';
import { API_BASE } from '../lib/api';

const base = API_BASE || (typeof location !== 'undefined' ? location.origin : '');

const GROUPS: [string, [string, string, string?][]][] = [
  ['Network', [
    ['/api/v1/status', 'Node and indexer status (heights, sync progress).'],
    ['/api/v1/stats', 'Difficulty, hashrate, supply, halving, Taproot status, counts, last 24 h.'],
    ['/api/v1/charts/:metric?period=1m|3m|6m|1y|3y|all', 'Daily series: hashrate, difficulty, tx-count, fees, fee-rate, inscriptions, block-size, block-weight, block-time.'],
    ['/api/v1/richlist?limit=100', 'Addresses with the largest balances.'],
  ]],
  ['Blocks', [
    ['/api/v1/blocks?before=:height&limit=15', 'Latest blocks, newest first.'],
    ['/api/v1/blocks/tip', 'Height, hash and time of the last indexed block.'],
    ['/api/v1/block/:heightOrHash', 'Block header, size, fees, fee span, miner tag, first boost (field firstSat).'],
    ['/api/v1/block/:heightOrHash/txs?page=0&limit=25', 'Transactions with inputs, outputs and inscriptions.'],
    ['/api/v1/block/:heightOrHash/txids', 'All transaction ids in block order.'],
    ['/api/v1/block/:height/inscriptions', 'Inscriptions created in the block.'],
  ]],
  ['Transactions', [
    ['/api/v1/tx/:txid', 'Full transaction: prevouts, witness, scripts, envelopes, runestone, spends.'],
    ['/api/v1/tx/:txid/hex', 'Raw transaction hex.'],
    ['/api/v1/tx/:txid/outspends', 'Which transaction spent each output.'],
  ]],
  ['Addresses (P2PKH, P2SH, P2WPKH, P2WSH, P2TR, P2PK)', [
    ['/api/v1/address/:address', 'Balance, totals, tx count, UTXO count, unconfirmed change.'],
    ['/api/v1/address/:address/txs?before=:height-:index&limit=25', 'History, newest first, plus unconfirmed transactions.'],
    ['/api/v1/address/:address/utxo?page=0&limit=50', 'Unspent outputs with the inscriptions they hold.'],
    ['/api/v1/address/:address/inscriptions?page=0', 'Inscriptions owned by the address.'],
    ['/api/v1/address/:address/utxo/pending', 'Unspent outputs including unconfirmed ones (used by the inscribe tool).'],
  ]],
  ['Mempool and fees', [
    ['/api/v1/mempool', 'Summary, projected blocks, fee histogram, recommended fees.'],
    ['/api/v1/mempool/recent', 'Ten most recent unconfirmed transactions.'],
    ['/api/v1/mempool/blocks', 'Projected blocks only.'],
    ['/api/v1/fees/recommended', 'Recommended fee rates in boost/vB.'],
  ]],
  ['Inscriptions and boosts', [
    ['/api/v1/inscriptions?category=&location=&tag=&metaprotocol=&metaprotocolContains=&title=&q=&contentType=&address=&parent=&delegate=&charm=&news=1&metadata=1&dateFrom=&dateTo=&from=&to=&heightFrom=&heightTo=&kind=&brc20=1&sort=number|date|size|fee&order=desc&page=0&limit=48', 'Every filter combines with the others; repeat category, location, tag or charm to require several. Cards carry title, metaprotocol, ord number and charms.'],
    ['/api/v1/inscriptions/latest?limit=12', 'Newest inscriptions.'],
    ['/api/v1/inscription/:idOrNumber', 'Everything indexed: owner, location and boost point (satpoint), boost (sat) and rarity, decoded metadata, title, date, categories, places, tags, ord number, curse, charms, Ethereum teleburn address, parents, children, delegate. Negative numbers and ord:<n> are ord-globalboost numbers.'],
    ['/api/v1/inscription/:id/transfers', 'Genesis and every transfer.'],
    ['/api/v1/inscription/:id/related', 'Same metaprotocol (and family), category, owner, parent, delegate and transaction; previous and next news.'],
    ['/api/v1/facets/:field?<filters>&prefix=&limit=30', 'Values with counts for category, location, tag, metaprotocol, contentType, title or date, under the same filters.'],
    ['/api/v1/boost/:boost', 'Block, offset, rarity and inscriptions of a boost. /api/v1/sat/:sat answers the same.'],
    ['/content/:id', 'Raw content (sandboxed, immutable cache). Works for unconfirmed reveals too.'],
    ['/preview/:id', 'Safe HTML preview page for embedding.'],
  ]],
  ['Live news feed', [
    ['/api/v1/news?category=&location=&q=&dateFrom=&dateTo=&sort=number|date&order=desc&page=0&limit=20', '“Today’s Major Events” style inscriptions with their events; unconfirmed ones in "pending" on the first page.'],
    ['/api/v1/messages?q=&page=0&limit=25', 'On-chain messages decoded as text where possible (segwit commitments and runestones left out); unconfirmed ones in "pending".'],
  ]],
  ['Marketplace', [
    ['/api/v1/market/listings?status=active&kind=&collection=&metaprotocol=&seller=&q=&minPrice=&maxPrice=&sort=newest&page=0&limit=24', 'Listings with the inscription card, price in boosts, seller and whether a purchase is pending; "floor" is the lowest price under the same filters. status: active, sold, moved or delisted. sort: newest, oldest, price_asc, price_desc or number.'],
    ['/api/v1/market/listings/:id', 'One listing with the seller-signed offer (PSBT), "verified" (re-checked against the chain for this response) and every inscription on the offered output.'],
    ['/api/v1/market/inscription/:id', 'The active listing of an inscription and its earlier ones.'],
    ['/api/v1/market/sell/prepare?inscription=&price=&payout=', 'The unsigned offer for the owner to sign with SINGLE|ANYONECANPAY.'],
    ['/api/v1/market/listings', 'List an inscription: send {"inscription": "<id>", "psbt": "<signed offer>"}; returns the listing id and a manage code.', 'POST'],
    ['/api/v1/market/listings/:id/delist', 'Hide a listing: send {"token": "<manage code>"}. The signed offer itself stays valid until the inscription moves.', 'POST'],
    ['/api/v1/market/listings/:id/buy', 'The purchase transaction for the buyer to sign: send {"payFrom", "receive", "feeRate"}; returns the PSBT and the cost breakdown.', 'POST'],
    ['/api/v1/market/broadcast', 'Broadcast a signed purchase: send {"signed": "<PSBT or raw transaction>"}; returns {"txid"}.', 'POST'],
  ]],
  ['Getting BSTY: atomic swap board', [
    ['/api/v1/swap/offers?give=&want=&sort=rate&page=0&limit=24', 'Open atomic swap offers made in GlobalBoost Burner, between BSTY and BTC, LTC or DOGE. give and want are the maker\'s side: give=bsty lists people who sell BSTY. Amounts are in the smallest unit of each coin. "offer" is the text the burner opens at #/swap/o/<offer>. sort: rate (best for a taker first), newest or amount.'],
    ['/api/v1/swap/offers/:id', 'One offer, with "open" and the number of answers.'],
    ['/api/v1/swap/offers', 'Put an offer on the board: send {"offer": "<offer link or text from the burner>"}; returns the offer and a manage code. The board holds no key and no coin.', 'POST'],
    ['/api/v1/swap/offers/:id/answers', 'A taker\'s answer: send {"answer": "<answer link or text from the burner>"}. It is checked against the offer and shown to the maker only.', 'POST'],
    ['/api/v1/swap/offers/:id/answers/read', 'The answers to an offer, for its maker: send {"token": "<manage code>"}. Each "answer" opens in the maker\'s burner at #/swap/t/<answer>.', 'POST'],
    ['/api/v1/swap/offers/:id/close', 'Take an offer off the board: send {"token": "<manage code>"}.', 'POST'],
  ]],
  ['Getting BSTY: the treasury desk', [
    ['/api/v1/treasury/quote?from=usd:usd&amount=100', 'What an amount would buy at the desk: what SimpleSwap would deliver to the operator, times the desk\'s price. "problem" says in words why an amount would not work. 501 when the operator runs no desk ("treasury" in /api/v1/site says whether it does, and at what price).'],
    ['/api/v1/treasury/orders', 'Open an order: send {"from", "amount", "address": "<your BSTY address>", "refundAddress"}. Starts the payment at SimpleSwap with the operator\'s own address as its destination and answers with where to pay. You pay first; the operator sends the BSTY afterwards.', 'POST'],
    ['/api/v1/treasury/orders/:id', 'Where an order stands: waiting, paying, due (arrived: "owed" is what the desk owes, in boosts), sent (with the transaction), failed or cancelled. The id is long and random, and is the only way to an order.'],
    ['/api/v1/treasury/desk/orders', 'For the operator, with the desk token as "Authorization: Bearer": every order, what is due first. Also POST .../desk/orders/:id/sent {"txid"} and .../cancel {"note"}. The explorer sends nothing itself: it finds the operator\'s payment on the chain.'],
  ]],
  ['Getting BSTY: SimpleSwap and the exchange', [
    ['/api/v1/swap/currencies', 'Currencies SimpleSwap swaps (a third party; the explorer passes requests on and never holds coins). 501 when the operator has not set a key.'],
    ['/api/v1/swap/pairs?from=btc:btc&fixed=false', 'What a currency can be swapped to, as ticker:network.'],
    ['/api/v1/swap/estimate?from=btc:btc&to=usdt:eth&amount=0.01&fixed=false', 'The estimated amount that arrives, with the smallest and largest amount the pair takes.'],
    ['/api/v1/swap/exchanges', 'Start an exchange at SimpleSwap: send {"from", "to", "amount", "addressTo", "extraIdTo", "refundAddress", "fixed"}; returns the exchange with the deposit address to send the coins to.', 'POST'],
    ['/api/v1/swap/exchanges/:id', 'Where an exchange stands: waiting, confirming, exchanging, sending, finished, failed, refunded or expired.'],
    ['/api/v1/swap/bsty-market?spend=25', 'BSTY/USDT on Biconomy from its public market data: last price, best bid and ask, a day\'s volume, the order book, and what "spend" USDT would buy (or "sell" BSTY would bring) against the book before fees. No order is placed.'],
  ]],
  ['This installation', [
    ['/api/v1/site', 'What is switched on here: the burner wallet\'s address, the market, the ways of getting BSTY with whom each asks you to trust, and the privacy settings (access log, onion address).'],
  ]],
  ['Broadcasting', [
    ['/api/v1/tx', 'Broadcast a signed transaction: send {"hex": "..."}; returns {"txid": "..."}. Rate limited.', 'POST'],
  ]],
  ['Tokens', [
    ['/api/v1/brc20', 'BRC-20 tickers with deploy and mint inscription counts (not validated).'],
    ['/api/v1/brc20/:tick', 'Inscriptions for one ticker.'],
    ['/api/v1/runestones?etchings=1', 'Decoded runestones, newest first.'],
    ['/api/v1/rune/:name', 'Etching details of a rune.'],
  ]],
  ['Search and recursion', [
    ['/api/v1/search?q=', 'Resolves a txid, block, address, inscription id or #number, ord number (-611, ord 611), boost, rune, or any other words (type explore).'],
    ['/r/blockheight · /r/blockhash · /r/blockhash/:height · /r/blocktime', 'Recursive endpoints for inscriptions (ord compatible).'],
    ['/r/inscription/:id · /r/metadata/:id · /r/children/:id · /r/sat/:sat', 'Recursive inscription data (ord\'s names, so inscriptions written for ord work unchanged).'],
  ]],
];

export function ApiDocs() {
  useTitle('API');
  return (
    <>
      <div className="page-head"><div className="title"><span className="eyebrow">Developers</span><h1>REST API</h1></div></div>
      <Card>
        <p style={{ marginTop: 0 }}>
          All endpoints are public and return JSON. Writes are few: broadcasting a signed transaction, the marketplace, and the swap page. None of them takes a key. Amounts are in boosts (1 BSTY = 100,000,000 boosts) and fee rates in boost/vB; times are Unix seconds.
          Field names that come from ord keep ord&apos;s spelling for compatibility with the GlobalBoost Wallet and ord tools: <code>sat</code> is the boost number, <code>satInfo</code> its details, <code>satpoint</code> the boost point, <code>firstSat</code> a block&apos;s first boost.
          Live updates are pushed over a WebSocket at <code>/api/v1/ws</code> (messages of type <code>blocks</code>, <code>mempool</code> and <code>feed</code>, the last when a news inscription or on-chain message enters the mempool).
        </p>
        <pre className="code">{`curl ${base}/api/v1/blocks/tip
curl ${base}/api/v1/address/<address>/utxo
curl ${base}/api/v1/inscription/0
curl "${base}/api/v1/news?category=Politics&location=Ukraine"
curl ${base}/api/v1/inscription/-611`}</pre>
      </Card>
      {GROUPS.map(([title, eps]) => (
        <Card key={title} title={title}>
          {eps.map(([path, desc, method = 'GET']) => (
            <div className="endpoint" key={path}>
              <span className="method">{method}</span>
              <div>
                <code className="break">{path}</code>
                <div className="small muted">{desc}</div>
              </div>
            </div>
          ))}
        </Card>
      ))}
      <p className="small dim">Looking for something else? <Link to="/">Back to the explorer</Link>.</p>
    </>
  );
}
