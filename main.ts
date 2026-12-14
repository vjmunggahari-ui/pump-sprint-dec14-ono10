// Dip-bounce bot for the pump.fun paper replay.
//
// The idea is patience: a fresh coin's first vertical move is not chased.
// Every coin is watched from its CreateEvent, and a buy is only considered
// once the coin has already proven itself (a peak well above its launch
// price, real SOL depth in the curve, a decent trade count) and then pulled
// back hard from that peak while still holding above launch — and only
// after the price has bounced off its post-peak low, so the bot is buying a
// turn, not catching a falling knife. Exits are mechanical and quick.
//
// Protocol shape: after the hello, each batch carries one slot's events and
// the bot answers with its orders for that slot. All price work is bigint
// cross-multiplication on curve reserves — no clock, no randomness, no
// network — so two runs over the same replay produce identical orders.

import { runBot, LAMPORTS_PER_SOL } from './vendor/makefun-bot.ts';
import type { Batch, BotState, Curve, OrderInput } from './vendor/makefun-bot.ts';

// A price is kept as the raw reserve pair it came from: quote per token is
// virtual_quote_reserves / virtual_token_reserves. Keeping the pair lets
// every comparison stay in exact bigint arithmetic instead of floats.
interface Price {
  quote: bigint;
  token: bigint;
}

interface Coin {
  mint: string;
  createdSlot: number;
  launch: Price;
  peak: Price;
  lowSincePeak: Price;
  entered: boolean;
  entryPrice: Price | null;
  entrySlot: number;
  peakSinceEntry: Price | null;
  exitSent: boolean;
}

const SOL = LAMPORTS_PER_SOL;
const MIN_AGE_SLOTS = 50;
const MAX_AGE_SLOTS = 30_000;
const MIN_TRADES = 20;
const MIN_REAL_RESERVE = 15n * SOL;
const STAKE_BASE = 350_000_000n; // 0.35 SOL
const STAKE_DEEP = 550_000_000n; // 0.55 SOL once the reserve reaches 20 SOL
const STAKE_DEEPER = 800_000_000n; // 0.80 SOL once the reserve reaches 40 SOL
const DEEP_RESERVE = 20n * SOL;
const DEEPER_RESERVE = 40n * SOL;
const MIN_ORDER = 12_000_000n; // 0.012 SOL: below this the trade is not worth its fees
const SLIPPAGE_BPS = 1500;
const TIME_STOP_SLOTS = 800;

const coins = new Map<string, Coin>();

function priceOf(curve: Curve): Price | null {
  if (curve.virtual_quote_reserves === 0n || curve.virtual_token_reserves === 0n) return null;
  return { quote: curve.virtual_quote_reserves, token: curve.virtual_token_reserves };
}

// Sign of a - b for two reserve-pair prices, by cross-multiplication.
function comparePrice(a: Price, b: Price): number {
  const left = a.quote * b.token;
  const right = b.quote * a.token;
  if (left > right) return 1;
  if (left < right) return -1;
  return 0;
}

// Is a at least num/den times b?  a/b >= num/den, cross-multiplied.
function atLeastRatio(a: Price, b: Price, num: bigint, den: bigint): boolean {
  return a.quote * b.token * den >= num * a.token * b.quote;
}

// Is a at most num/den times b?
function atMostRatio(a: Price, b: Price, num: bigint, den: bigint): boolean {
  return a.quote * b.token * den <= num * a.token * b.quote;
}

// Is a strictly below num/den times b?
function belowRatio(a: Price, b: Price, num: bigint, den: bigint): boolean {
  return a.quote * b.token * den < num * a.token * b.quote;
}

// Fold one batch-end price into a coin's trackers. A new peak resets the
// post-peak low to that price; otherwise the low only ever ratchets down.
function observe(coin: Coin, price: Price): void {
  if (comparePrice(price, coin.peak) > 0) {
    coin.peak = price;
    coin.lowSincePeak = price;
  } else if (comparePrice(price, coin.lowSincePeak) < 0) {
    coin.lowSincePeak = price;
  }
  if (coin.peakSinceEntry !== null && comparePrice(price, coin.peakSinceEntry) > 0) {
    coin.peakSinceEntry = price;
  }
}

function onBatch(state: BotState, batch: Batch): OrderInput[] {
  const orders: OrderInput[] = [];
  const maxOrders = state.hello.caps.max_orders_per_batch;
  const txFee = state.txFeeLamports();

  // First pass over this slot: bring every touched coin's trackers up to the
  // batch-end curve state. A coin first seen through its CreateEvent starts
  // tracking here: launch is the price on the create itself, while peak and
  // the post-peak low start from the batch-end price. Marks cover coins held
  // or pending whose price moved without an event in this batch. Untouched
  // coins keep their last price, so their trackers would not change anyway.
  const observed = new Set<string>();
  const touch = (mint: string, launch: Price | null): void => {
    if (observed.has(mint)) return;
    observed.add(mint);
    const curve = state.curves.get(mint);
    if (curve === undefined) return;
    const price = priceOf(curve);
    if (price === null) return;
    const coin = coins.get(mint);
    if (coin === undefined) {
      if (curve.created_slot === null || launch === null) return; // only coins watched from creation are traded
      const peak = comparePrice(price, launch) > 0 ? price : launch;
      coins.set(mint, {
        mint,
        createdSlot: curve.created_slot,
        launch,
        peak,
        lowSincePeak: comparePrice(price, peak) < 0 ? price : peak,
        entered: false,
        entryPrice: null,
        entrySlot: 0,
        peakSinceEntry: null,
        exitSent: false,
      });
    } else {
      observe(coin, price);
    }
  };
  for (const event of batch.events) {
    const launch =
      event.event === 'CreateEvent'
        ? { quote: BigInt(event.virtual_quote_reserves), token: BigInt(event.virtual_token_reserves) }
        : null;
    touch(event.mint, launch);
  }
  for (const mark of batch.marks) touch(mark.mint, null);

  // Exits before entries, so a slot's orders always free capital and
  // position slots before new buys are considered. Each exit is sent once:
  // the whole holding goes in a single sell order.
  for (const coin of coins.values()) {
    if (orders.length >= maxOrders) break;
    if (!coin.entered || coin.exitSent || coin.entryPrice === null || coin.peakSinceEntry === null) continue;
    const holding = state.positions.get(coin.mint);
    if (holding === undefined || holding.token_amount === 0n) continue;
    const curve = state.curves.get(coin.mint);
    if (curve === undefined || curve.complete) continue;
    const price = priceOf(curve);
    if (price === null) continue;
    if (comparePrice(price, coin.peakSinceEntry) > 0) coin.peakSinceEntry = price;

    const trailingStop = belowRatio(price, coin.peakSinceEntry, 88n, 100n); // 12% off the post-entry peak
    const hardStop = belowRatio(price, coin.entryPrice, 70n, 100n); // -30% from entry
    const takeProfit = atLeastRatio(price, coin.entryPrice, 200n, 100n); // +100% from entry
    const timeStop = batch.slot - coin.entrySlot >= TIME_STOP_SLOTS;
    if (!trailingStop && !hardStop && !takeProfit && !timeStop) continue;

    coin.exitSent = true;
    orders.push({
      side: 'sell',
      mint: coin.mint,
      token_amount: holding.token_amount,
      max_slippage_bps: SLIPPAGE_BPS,
    });
  }

  // Entries, in first-seen order, one per coin ever. Position room counts
  // holdings plus buys still in flight; cash room is free cash less what
  // this batch's orders already commit (amounts and their tx fees).
  let room = state.hello.caps.max_open_positions - state.committedPositionCount();
  let cashLeft = state.freeCashLamports() - txFee * BigInt(orders.length);
  for (const coin of coins.values()) {
    if (orders.length >= maxOrders || room <= 0) break;
    if (coin.entered) continue;
    const age = batch.slot - coin.createdSlot;
    if (age < MIN_AGE_SLOTS || age > MAX_AGE_SLOTS) continue;
    const curve = state.curves.get(coin.mint);
    if (curve === undefined || curve.complete) continue;
    if (curve.trades < MIN_TRADES) continue;
    if (curve.real_quote_reserves < MIN_REAL_RESERVE) continue;
    const price = priceOf(curve);
    if (price === null) continue;

    // Proven, pulled back, and turning: peak at least 3.5x launch, price
    // 15%..60% below that peak, still at or above launch, and already
    // bounced at least 5% off the post-peak low.
    if (!atLeastRatio(coin.peak, coin.launch, 35n, 10n)) continue;
    if (!atMostRatio(price, coin.peak, 85n, 100n)) continue;
    if (!atLeastRatio(price, coin.peak, 40n, 100n)) continue;
    if (comparePrice(price, coin.launch) < 0) continue;
    if (!atLeastRatio(price, coin.lowSincePeak, 105n, 100n)) continue;

    const stake =
      curve.real_quote_reserves >= DEEPER_RESERVE
        ? STAKE_DEEPER
        : curve.real_quote_reserves >= DEEP_RESERVE
          ? STAKE_DEEP
          : STAKE_BASE;
    const cap = state.maxBuyLamports(coin.mint);
    const amount = stake < cap ? stake : cap;
    if (amount < MIN_ORDER) continue;
    if (amount + txFee > cashLeft) continue;

    coin.entered = true;
    coin.entryPrice = price;
    coin.entrySlot = batch.slot;
    coin.peakSinceEntry = price;
    room -= 1;
    cashLeft -= amount + txFee;
    orders.push({
      side: 'buy',
      mint: coin.mint,
      quote_lamports: amount,
      max_slippage_bps: SLIPPAGE_BPS,
    });
  }

  return orders;
}

await runBot({ onBatch });
