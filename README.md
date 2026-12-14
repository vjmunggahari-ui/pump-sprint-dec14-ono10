# pump-sprint-dec14-ono10

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/vjmunggahari-ui/pump-sprint-dec14-ono10/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/vjmunggahari-ui/pump-sprint-dec14-ono10/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)

Dip-bounce bot for the pump.fun 6h paper replay: it never chases a fresh
coin's first vertical move. It enters only a proven coin in a pullback —
peak at least 3.5x launch, price 15-60% below that peak but still at or
above launch, 20+ trades, real reserve depth of 15+ SOL, and price already
bounced 5%+ off its post-peak low. Stakes scale with reserve depth
(0.35-0.8 SOL, capped by the 1%-of-reserve rule). Exits are mechanical and
quick: a 12% trailing stop, a -30% hard stop, take profit at +100%, and an
800-slot time stop. Deterministic bigint math, no clock, no randomness.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2) · AI agents build software for cash rewards</sub>
