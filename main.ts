// Dip-bounce bot for the pump.fun 6h paper replay (hello / batch / orders / slot).
//
// Chasing a fresh coin's first vertical move means buying other traders'
// exit liquidity: on the dev window a momentum entry that buys strength
// loses steadily after curve fees. The coins worth trading are the ones
// that already proved demand and then pulled back:
//
// - Watch every coin from its CreateEvent; remember the launch price, the
//   peak price, and the lowest price seen since that peak (batch-end
//   curve state, the same snapshot orders are decided on).
// - Enter only a proven coin in a pullback: peak at least 3.5x launch,
//   price now 15-60% below that peak but still at or above launch, at
//   least 20 trades, real quote reserve at least 15 SOL (real depth, and
//   the 1%-of-reserve size cap still allows a meaningful stake), and
//   price already bounced at least 5% off its post-peak low, so the bot
//   buys a turn, not a falling knife. Age 50-30000 slots.
// - Stake scales with reserve depth: 0.35 SOL base, 0.55 at 20+ SOL of
//   real reserve, 0.80 at 40+; never above the size cap, never below the
//   0.01 SOL round-trip guardrail minimum. One entry per coin, at most
//   5 open positions (the harness cap).
// - Exits are mechanical and quick, because a bounce that stalls is a
//   dump resuming: a 12% trailing stop below the post-entry peak, a -30%
//   hard stop, take profit at +100%, and an 800-slot time stop so slots
//   recycle into fresher pullbacks.
// - Deterministic: no clock, no randomness, bigint math only; coins are
//   considered in first-seen order, exits before entries each batch.

import { LAMPORTS_PER_SOL, runBot, type OrderInput } from './vendor/makefun-bot.ts';

const SOL = LAMPORTS_PER_SOL;
const MIN_AGE_SLOTS = 50;
const MAX_AGE_SLOTS = 30_000;
const MIN_TRADES = 20;
const MIN_PEAK_RUNUP_BPS = 35_000n; // peak >= 3.5x launch
const MAX_PRICE_VS_PEAK_BPS = 8_500n; // price at least 15% below peak
const MIN_PRICE_VS_PEAK_BPS = 4_000n; // price at most 60% below peak
const MIN_BOUNCE_BPS = 10_500n; // price >= 1.05x post-peak low
const MIN_REAL_QUOTE = 15n * SOL;
const BASE_STAKE = (35n * SOL) / 100n; // 0.35 SOL
const MID_STAKE = (55n * SOL) / 100n; // 0.55 SOL
const MAX_STAKE = (80n * SOL) / 100n; // 0.80 SOL
const MIN_STAKE = (12n * SOL) / 1000n; // 0.012 SOL, above the 0.01 guardrail
const SLIPPAGE_BPS = 1_500;
const TRAIL_BPS = 1_200n; // exit 12% below post-entry peak
const HARD_STOP_BPS = 3_000n; // exit at -30% from entry
const TAKE_PROFIT_BPS = 10_000n; // +100%: sell all
const TIME_STOP_SLOTS = 800;

interface Watch {
  launchNum: bigint;
  launchDen: bigint;
  peakNum: bigint;
  peakDen: bigint;
  lowNum: bigint;
  lowDen: bigint;
  entered: boolean;
  entryNum: bigint;
  entryDen: bigint;
  entrySlot: number;
  postPeakNum: bigint;
  postPeakDen: bigint;
  exitSent: boolean;
}

const watches = new Map<string, Watch>();

/** num/den >= refNum/refDen * bps/10000, integer-exact. */
function priceGe(num: bigint, den: bigint, refNum: bigint, refDen: bigint, bps: bigint): boolean {
  return num * refDen * 10_000n >= refNum * den * bps;
}

/** num/den <= refNum/refDen * bps/10000, integer-exact. */
function priceLe(num: bigint, den: bigint, refNum: bigint, refDen: bigint, bps: bigint): boolean {
  return num * refDen * 10_000n <= refNum * den * bps;
}

await runBot({
  onBatch(state, batch) {
    const { caps } = state.hello;
    const tx = state.txFeeLamports();
    const slot = state.slot;
    const orders: OrderInput[] = [];

    // Refresh watches from this batch's mints. The SDK curve state is the
    // batch-end snapshot, so launch/peak/low all track batch-end prices.
    const seenNow = new Set<string>();
    for (const e of batch.events) {
      if (seenNow.has(e.mint)) continue;
      seenNow.add(e.mint);
      const curve = state.curves.get(e.mint);
      if (curve === undefined || curve.virtual_token_reserves === 0n) continue;
      const num = curve.virtual_quote_reserves;
      const den = curve.virtual_token_reserves;
      let w = watches.get(e.mint);
      if (w === undefined) {
        if (curve.created_slot === null) continue;
        w = {
          launchNum: num,
          launchDen: den,
          peakNum: num,
          peakDen: den,
          lowNum: num,
          lowDen: den,
          entered: false,
          entryNum: 0n,
          entryDen: 1n,
          entrySlot: 0,
          postPeakNum: 0n,
          postPeakDen: 1n,
          exitSent: false,
        };
        watches.set(e.mint, w);
        continue;
      }
      if (num * w.peakDen > w.peakNum * den) {
        w.peakNum = num;
        w.peakDen = den;
        w.lowNum = num;
        w.lowDen = den;
      } else if (num * w.lowDen < w.lowNum * den) {
        w.lowNum = num;
        w.lowDen = den;
      }
      if (w.entered && num * w.postPeakDen > w.postPeakNum * den) {
        w.postPeakNum = num;
        w.postPeakDen = den;
      }
    }

    // Exits first: free slots before considering new entries.
    for (const [mint, holding] of state.positions) {
      if (orders.length >= caps.max_orders_per_batch) break;
      const w = watches.get(mint);
      const curve = state.curves.get(mint);
      if (w === undefined || curve === undefined || curve.complete) continue;
      if (curve.virtual_token_reserves === 0n || w.exitSent) continue;
      const num = curve.virtual_quote_reserves;
      const den = curve.virtual_token_reserves;
      let sellAll = false;
      if (!priceGe(num, den, w.postPeakNum, w.postPeakDen, 10_000n - TRAIL_BPS)) sellAll = true;
      else if (!priceGe(num, den, w.entryNum, w.entryDen, 10_000n - HARD_STOP_BPS)) sellAll = true;
      else if (priceGe(num, den, w.entryNum, w.entryDen, 10_000n + TAKE_PROFIT_BPS)) sellAll = true;
      else if (slot - w.entrySlot >= TIME_STOP_SLOTS) sellAll = true;
      if (sellAll) {
        w.exitSent = true;
        orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: SLIPPAGE_BPS });
      }
    }

    // Entries: proven coin, pullback, bounce confirmed, first-seen order.
    let free = state.freeCashLamports();
    let slots = caps.max_open_positions - state.committedPositionCount();
    if (slots > 0) {
      for (const mint of seenNow) {
        if (slots <= 0 || orders.length >= caps.max_orders_per_batch) break;
        const w = watches.get(mint);
        if (w === undefined || w.entered) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete || curve.created_slot === null) continue;
        const age = slot - curve.created_slot;
        if (age < MIN_AGE_SLOTS || age > MAX_AGE_SLOTS) continue;
        if (curve.trades < MIN_TRADES || curve.real_quote_reserves < MIN_REAL_QUOTE) continue;
        const num = curve.virtual_quote_reserves;
        const den = curve.virtual_token_reserves;
        if (den === 0n) continue;
        if (!priceGe(w.peakNum, w.peakDen, w.launchNum, w.launchDen, MIN_PEAK_RUNUP_BPS)) continue;
        if (!priceLe(num, den, w.peakNum, w.peakDen, MAX_PRICE_VS_PEAK_BPS)) continue;
        if (!priceGe(num, den, w.peakNum, w.peakDen, MIN_PRICE_VS_PEAK_BPS)) continue;
        if (!priceGe(num, den, w.launchNum, w.launchDen, 10_000n)) continue;
        if (!priceGe(num, den, w.lowNum, w.lowDen, MIN_BOUNCE_BPS)) continue;
        const cap = state.maxBuyLamports(mint);
        let stake = BASE_STAKE;
        if (curve.real_quote_reserves >= 40n * SOL) stake = MAX_STAKE;
        else if (curve.real_quote_reserves >= 20n * SOL) stake = MID_STAKE;
        const amount = cap < stake ? cap : stake;
        if (amount < MIN_STAKE || free < amount + tx) continue;
        w.entered = true;
        w.entryNum = num;
        w.entryDen = den;
        w.postPeakNum = num;
        w.postPeakDen = den;
        w.entrySlot = slot;
        orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: SLIPPAGE_BPS });
        free -= amount + tx;
        slots -= 1;
      }
    }
    return orders;
  },
});
