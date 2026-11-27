# MORIS — app

The source code of **[moris-markets.netlify.app](https://moris-markets.netlify.app)**, a non-custodial
web app for trading stock tokens on **Robinhood Chain** (chain ID 4663).

Published for transparency: you can read exactly what the site does with your wallet.
This is **not open source** — see [LICENSE](LICENSE).

## What it does

| Feature | Powered by |
|---|---|
| Wallets | Browser wallets via EIP-6963 (OKX, Rabby, MetaMask, Coinbase…), optional WalletConnect |
| Prices & token list | LI.FI token API |
| Charts, 24h change, recent trades | GeckoTerminal |
| Trade & baskets (swaps) | LI.FI quotes → DEX aggregators on Robinhood Chain |
| Bridge in & out | LI.FI routes (LI.FI Intents, Across, Relay, Layerswap…) |
| Borrow | Morpho Blue `0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010` |
| Earn | Morpho Vault V2 USDG vaults (ERC-4626) |
| Balances, activity, history | Blockscout + Robinhood Chain RPC |
| Points | LI.FI transfer records |

## Safety, in code

All of these are in [`assets/web3.js`](assets/web3.js) and the page scripts:

- MORIS never holds funds or keys; every action is signed in your own wallet.
- Every swap/bridge transaction is checked **before** your wallet is asked to sign: it must target
  the LI.FI Diamond, be on the right network, pay out only to your own address, and not ask for more
  native ETH than you are spending. Anything else is refused.
- Token approvals are for the exact amount of each action — never unlimited.
- Earn deposits are only approved after the vault is confirmed to hold USDG.
- Borrowing and withdrawals above 90% of a market's liquidation LTV are blocked.
- Wallet libraries are served from the site itself (`assets/vendor/`), not a CDN; `_headers` sets a
  strict Content-Security-Policy and blocks framing.

## Not included

Company and chain logos are trademarks of their owners and are **not** in this repository.
Without them the site shows coloured initials instead.

## Structure

Plain HTML, CSS and JavaScript — no build step.

```
index.html  app.html  markets.html  trade.html  baskets.html  bridge.html
borrow.html earn.html history.html  points.html docs.html     research.html
article.html legal.html 404.html
assets/config.js   settings (integrator ID, RPCs, safety limits)
assets/web3.js     wallet, transactions, LI.FI, Morpho
assets/shell.js    live data, layout, shared UI
assets/vendor/     viem + WalletConnect bundles
_headers, netlify.toml, vercel.json
```

## Security reports

Found a problem? Please open a private
[security advisory](https://github.com/MorisMarkets/moris-app/security/advisories/new)
rather than a public issue.

---

MORIS is an independent project and is not affiliated with, endorsed by or sponsored by
Robinhood Markets, Inc. Nothing here is financial advice.
