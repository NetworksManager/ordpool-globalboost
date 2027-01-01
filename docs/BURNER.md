# GlobalBoost Burner and the explorer

[GlobalBoost Burner](https://burner.globalboost.ai)
([source](https://github.com/NetworksManager/globalboost-burner-wallet)) is a
wallet that lives in a browser tab. A key is made on the device on the first
visit and never leaves it. It creates GlobalBoost Ordinals from a photo or a
few words, buys and sells them on this explorer's market, and swaps coins with
one other person across chains.

The explorer uses it as its wallet: wherever a page needs one, there is a
button that opens the burner on the right screen, with what the explorer
already knows filled in. This document says how the two fit together, which
links exist, and what is left to do on the burner's side.

## How they are joined

**By links, in a new tab.** The burner refuses to run inside another page's
frame, so that it cannot be dressed up to trick clicks. The explorer does not
try: every hand-off is an ordinary link with `target="_blank"`. What the link
carries comes after the `#`, which a browser never sends to a server.

**Not by keys, and not by reading.** The burner's storage belongs to its own
address. The explorer cannot read the burner's key, its addresses or its
balance, and the burner is not asked to share them. Where a page needs the
burner's address (the receiving address of an inscription, the destination of
a swap), it links to the burner screen that shows it, and the person pastes it.

**By the same protocols.** Nothing was changed on either side to make them
agree; they already did:

| | Explorer | Burner |
| --- | --- | --- |
| Market | `docs/MARKETPLACE.md`, routes under `/api/v1/market` | `src/chain/market.ts` calls those routes; `src/core/market` signs the same `SINGLE\|ANYONECANPAY` offer and checks the same purchase layout. Its tests run against a copy of the explorer's own market code. |
| Inscriptions | ord's envelope, as indexed here | `src/core/mint/envelope.ts` writes the same envelope, byte for byte what `micro-ordinals` (the library behind the explorer's inscribe tool) writes. |
| Balances, coins, fees, broadcast | `/api/v1/address/...`, `/fees/recommended`, `/tx` | `src/chain/ordpool.ts` |
| Swap offers | `backend/src/lib/swapboard.ts` reads them | `src/core/swap/terms.ts` writes them. The explorer's tests use offers made by that code. |

The burner reads the explorer from the browser, so `CORS_ORIGINS` has to allow
the burner's address. The default `*` does.

## Where the explorer opens the burner

`frontend/src/lib/burner.ts` builds every link. Each route below exists in the
burner today (`src/App.tsx` and `src/core/uri.ts` there).

| On the explorer | Opens | With |
| --- | --- | --- |
| Header, dashboard, `/swap`: **Create a burner wallet** | `#/` | Nothing. A first visit lights a new burner by itself: nothing to fill in. |
| Market: **Open this market in Burner** | `#/market` | |
| Listing page: **Buy in Burner** | `#/market/<id>` | The explorer's listing id. The burner checks the offer and the purchase itself before it signs. |
| Sell page: **Sell this one in Burner**; inscription page: **Open in Burner** | `#/ordinals/bsty/<inscription id>` | The inscription. If the burner holds it, **Sell** and **Send** are on that screen. |
| Sell page, without an id: **Choose one in Burner** | `#/ordinals` | |
| Inscribe, "Burner" tab: **Create it in Burner** | `#/mint` | |
| Inscribe, "Directly here": **Pay from Burner** | `#/pay?c=bsty&to=<commit address>&a=<amount>&m=Inscription` | The exact amount and the commit address. The burner shows its Send screen; nothing is sent until the person holds the button. |
| Inscribe and swap forms: **Show my burner's address** | `#/receive?c=bsty`, `#/assets/<net>` | |
| `/swap`, SimpleSwap deposit in BTC: **Pay from Burner** | `#/pay?c=btc&to=<deposit address>&a=<amount>` | |
| `/swap`, board: **Take in Burner** | `#/swap/o/<offer>` | The offer text. |
| `/swap`, your offers: **Open in Burner** | `#/swap/t/<answer>` | The taker's answer. |
| `/swap`: **Make an offer in Burner**, **Add funds** | `#/swap/new`, `#/fund` | |
| Privacy page: the burner's settings | `#/settings` | |

A link is only built from values that are what they should be (an inscription
id, a listing number, an address of letters and digits). Otherwise the button
is left out.

## Buying and selling, step for step

| | With the burner | With a console (unchanged) |
| --- | --- | --- |
| **Buy** | Listing page, **Buy in Burner**, **Buy**, **Review**, hold. | Type two addresses, copy a command, run it in the wallet console, paste the result, broadcast. |
| **Sell** | **Sell this one in Burner**, **Sell**, a price, hold. The burner keeps the manage code. | Type id, price and address, copy a command, run it, paste the result, keep the manage code. |
| **Create and sell** | In the burner: photo, preview, hold, then a price. Listed by itself after the first block. | Inscribe, wait for the block, then sell as above. |

The model is the same in all of them: the seller signs an offer, the buyer
pays the seller in one transaction, and the explorer holds nothing. The
GlobalBoost Wallet on the desktop does the same from its Ordinals screen.

One thing to know: the listing number is this explorer's. A burner whose
settings point at another Ordpool server would look the number up there.

## The inscribe page borrowed three things

- **Three steps and defaults.** "Simple", the form the page opens on, asks for a photo or a few words, an
  optional title and description, and the receiving address. The fee is the one
  the explorer recommends, 10,000 boosts travel with the inscription, and
  everything else is under "Advanced", unchanged.
- **Pictures made small on the device.** The burner's three sizes (Small 640 px
  and 60 kB, Standard 1200 px and 160 kB, Large 1800 px and 380 kB) with the
  explorer's own resizer. Redrawing a photo also leaves out what the camera
  wrote into the file: place, time and device. "Original" keeps the file as it
  is and says what that means.
- **Title and description as `title` and `description`**, the names both
  galleries look for, kept under 520 bytes together so ord-globalboost does not
  count the inscription as cursed.

What the explorer keeps and the burner does not need: the recovery file. The
explorer's one-time key exists only in the page, so the file is the way back.
The burner derives its one-time key from its own.

## What the burner does not take by link yet

These would shorten the hand-offs further. Each is a small change in the
burner, and the explorer's link builder is ready for them.

| Would be useful | Today | In the burner |
| --- | --- | --- |
| **Mint with the content filled in.** "Mint this" from the explorer's quick form. | `#/mint` opens empty; the person chooses the picture again. | A link cannot carry a picture of 160 kB. Words could travel: `#/mint?text=...&title=...`. For pictures, the explorer could hand the file over with the Web Share Target API once the burner is installed as an app. |
| **A swap offer with the coins filled in.** "Swap LTC for BSTY" from the finder. | `#/swap/new` prefills only inscriptions and NFTs (`give=inscription`, `give=nft`). | Read `give=coin&net=ltc&want=bsty&amount=...` in `NewSwap`. |
| **Send the answer without pasting.** | The taker copies the answer link from the burner to the board, and the maker opens it from the board. | Let the burner post the answer to `POST /api/v1/swap/offers/:id/answers` itself when the offer came from a board, and poll `.../answers/read` for its own offers. The API is there and allows it (CORS). |
| **Tell the explorer the address.** | The person pastes it. | Burner Connect could answer an `address` request after asking the person, as it already does for sessions. |

## Hosting your own pair

Set `BURNER_URL` in the explorer's `.env` to your burner's address (https, or
`http://localhost` for development), and point the burner at your explorer in
its Settings. `GET /api/v1/site` shows which burner the buttons open. An
address that is not https falls back to the official one, so a typing mistake
cannot send people to a strange page.

## What was tested

- `frontend/test/burner.test.ts`: every link, written the way the burner's own
  `buildPayLink()` and router read it; amounts as exact coins; values that are
  not what they should be are refused.
- In Chrome: the buttons on the market, listing, sell, inscription, inscribe
  and swap pages carry the right links. A photo of 3.2 MB became 158 kB at
  1200 x 800 in the quick form, and "Pay from Burner" carried the commit
  address and the exact amount.

**Not tested: the burner on the other end.** The links were checked against
the burner's source, not clicked through a live burner with coins in it. Before
announcing, do one purchase, one sale and one "Pay from Burner" inscription
from the explorer's buttons.
