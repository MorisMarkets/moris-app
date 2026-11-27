/* MORIS configuration — edit these values before you deploy.
   Every page loads this file first; nothing else needs to change. */
window.MORIS_CONFIG = {
  /* Optional LI.FI integrator fee charged on swaps & bridges, e.g. 0.002 = 0.2%. Requires a registered
     integrator ID (portal.li.fi) — fees are collected by LI.FI and claimable there. 0 = no fee. */
  integratorFee: 0,

  /* WalletConnect (mobile wallets via QR code). Create a free project ID at https://cloud.reown.com
     and paste it here to enable it; leave empty to hide the option. */
  walletConnectProjectId: '',

  /* LI.FI integrator ID. Register your own (free) at https://portal.li.fi so that
     MORIS Points and fee collection can't be claimed by anyone else using the same name. */
  integrator: 'moris',

  /* Robinhood Chain RPCs, tried in order — if one is slow or down, the next is used automatically.
     For production, put a private endpoint (free tier from Alchemy, dRPC, etc.) first.
     Every URL must allow browser (CORS) requests. */
  rpcs: [
    'https://rpc.mainnet.chain.robinhood.com',
    'https://robinhood.drpc.org',
    'https://robinhood-rpc.publicnode.com',
  ],

  /* MORIS Points */
  seasonStart: '2026-11-01',   // first day of Season 1 (UTC)
  seasonWeeks: 12,
  pointsPerUsd: 0.1,           // 10 points per $100 of completed volume

  /* Trading safety */
  defaultSlippage: 0.01,       // 1%
  priceImpactWarn: 3,          // % — show a warning
  priceImpactBlock: 15,        // % — require an explicit confirmation

  /* Borrowing safety: MORIS blocks actions above this share of the market's liquidation LTV */
  borrowLimit: 0.9,
  healthAlert: 1.3,            // show a warning banner on every page when a loan's health falls below this

  /* Contracts allowed to receive swap/bridge transactions (LI.FI Diamond).
     Any quote that targets a different contract is refused before your wallet is asked to sign. */
  lifiDiamonds: [
    '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', // LI.FI Diamond — Ethereum, Base, Arbitrum and most EVM chains
    '0xB477751B76CF82d00a686A1232f5fCD772414Af3', // LI.FI Diamond — Robinhood Chain
  ],
};
