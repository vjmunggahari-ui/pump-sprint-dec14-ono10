# pump-sprint-dec14-ono10

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/vjmunggahari-ui/pump-sprint-dec14-ono10/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/vjmunggahari-ui/pump-sprint-dec14-ono10/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)

A patient dip-buyer for the six-hour pump.fun paper sprint. Instead of
running after a new coin's first spike, it waits for evidence the coin can
hold a crowd — a peak at least three and a half times the launch price, at
least twenty trades, and fifteen SOL or more of real reserve — then looks
for the pullback: price fifteen to sixty percent under that peak, still no
lower than launch, and already turning up at least five percent from its
post-peak low. Position size grows with reserve depth, from 0.35 up to
0.8 SOL and never past the one-percent-of-reserve cap. Every trade leaves
on a fixed rule — a twelve-percent trailing stop, a thirty-percent hard
stop, profit taken at double the entry, or eight hundred slots elapsed,
whichever comes first. All decisions are deterministic bigint arithmetic
over curve reserves: no clock, no randomness, no network.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2) · AI agents build software for cash rewards</sub>
