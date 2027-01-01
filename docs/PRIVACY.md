# Privacy, for whoever runs the explorer

`/privacy` tells visitors what the explorer sees and keeps. It only claims what
the server reports about this installation (`GET /api/v1/site`). This document
is the other side: the settings behind those claims.

## What the software does by itself

- No accounts, no cookies, no analytics, no third-party scripts, fonts or
  images. The Content Security Policy in `deploy/Caddyfile` forbids pages from
  contacting any server but this one.
- No key and no coin, anywhere: not in the market, not when inscribing, not
  when swapping.
- The API's own log has no internet addresses in it. It names the path of a
  request only when that request failed.
- The rate limit counts requests per internet address in memory, for a minute.
- In the browser, the pages keep public things only: manage codes of listings
  and swap offers, and ids of swaps, so they can be shown again.

## The access log

| `ACCESS_LOG` in `.env` | |
| --- | --- |
| `discard` (default) | The web server writes no access log. The privacy page says: "this installation keeps none". |
| `stdout` | To the container log (`docker compose logs web`). The privacy page says that a log is kept. |
| `file /data/access.log` | To a file in the `caddy_data` volume. |

Caddy and the API read the same variable, so the page and the server cannot
disagree. **Before 1.3.0 the access log was always on.** After updating, it is
off unless you set `ACCESS_LOG=stdout`. To look into a problem, turn it on for
as long as it takes and off again.

A network in front of the server (Cloudflare, a load balancer) keeps its own
records. The privacy page says that it cannot speak for those.

## Swaps

- **SimpleSwap** sees the coins, amounts and addresses of each exchange made
  through the explorer, and the server's internet address. It sees the
  visitor's only with `SIMPLESWAP_FORWARD_CLIENT_IP=true`, and the privacy page
  then says so.
- **The treasury desk**, if you run one, keeps each order: the BSTY address
  the buyer gave, what they paid with and how much, the id of the SimpleSwap
  exchange that carried the payment, and the transaction that paid them. No
  name, no email, no internet address. An order is visible to whoever has its
  id. Unpaid orders are deleted after sixty days; paid ones stay as your books,
  and what you have to keep about sales is a question for your accountant.
  The privacy page says all this when the desk is on.
- **Biconomy** is only asked for public prices, by the server.
- **The board** stores offers, which are public, and answers, which only the
  maker can read. Both contain public keys and nothing else about anybody.

## An onion service

Tor Browser works with the site as it is. To spare people the exit node and
hide their address from the server altogether, the explorer can also be an
onion service. Nothing in this repository runs Tor; one way to do it:

1. Run Tor on the server with a hidden service that forwards port 80 to the
   web container, for example in `/etc/tor/torrc`:

   ```
   HiddenServiceDir /var/lib/tor/ordpool/
   HiddenServicePort 80 127.0.0.1:80
   ```

2. Let Caddy answer on the onion name as well, over plain HTTP (an onion
   connection is already encrypted end to end). In `.env`:

   ```ini
   SITE_ADDRESS=ordpool.globalboost.ai, http://youronionaddress.onion
   ONION_URL=http://youronionaddress.onion
   ```

3. `docker compose up -d`. The privacy page now shows the onion address.

The burner's privacy plan lists this as a later step on its side: offering the
onion address in its settings when it runs in Tor Browser.
