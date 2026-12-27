# Gofurs del Sol Staking Fun — The Blockchain Contracts

This document names the programs on Solana that the staking of Gofurs
del Sol runs on. It teaches how they work, says who controls them, and
gives their licenses in plain language. It ends with how to check each
fact yourself.

Every address and figure here was read from Solana's main network on
2026-12-25, or from the source named beside it. The chain is the
authority. The app reads it live, and lists the same addresses under
**Settings**, then **Contract Addresses**.

A best effort was made to get this document right. Its findings have not
been audited, though, and their accuracy cannot be guaranteed.
[Check It Yourself](#check-it-yourself) says where each fact can be read.

---

## Table of Contents

- [The Short Version](#the-short-version)
- [Words Used Here](#words-used-here)
- [The Contracts and Their Addresses](#the-contracts-and-their-addresses)
  - [The Programs](#the-programs)
  - [The Pool's Accounts](#the-pools-accounts)
- [How Staking Works](#how-staking-works)
  - [One Program, Many Pools](#one-program-many-pools)
  - [Staking](#staking)
  - [Weight and Shares](#weight-and-shares)
  - [Staking Tokens](#staking-tokens)
  - [Rewards](#rewards)
  - [Claiming](#claiming)
  - [Withdrawing](#withdrawing)
  - [The Pool's Switches](#the-pools-switches)
  - [What the Pool Held](#what-the-pool-held)
- [Who Controls What](#who-controls-what)
  - [The Published Source and the Deployed Program](#the-published-source-and-the-deployed-program)
- [A Pay Day on the Public Record](#a-pay-day-on-the-public-record)
- [The Licenses in Plain Language](#the-licenses-in-plain-language)
  - [Each Contract's License](#each-contracts-license)
  - [What the Business Source License Allows Today](#what-the-business-source-license-allows-today)
  - [How It Becomes Open Source](#how-it-becomes-open-source)
  - [What Free for Production Use Means](#what-free-for-production-use-means)
  - [What the Change Does Not Do](#what-the-change-does-not-do)
  - [The Token Itself](#the-token-itself)
  - [This App and the Licenses](#this-app-and-the-licenses)
- [Check It Yourself](#check-it-yourself)

---

## The Short Version

- Gofurs del Sol has no staking contract of its own. Its stake pool is
  an account inside a shared program, **SPL Token Staking**.
- You stake GOFURS for a lock-up of 60 days to 3 years. A longer
  lock-up weighs more, up to double.
- Rewards are whatever is sent to the pool's two reward vaults, one of
  GOFURS and one of SOL. They are shared by weight. Nothing is promised.
- Only a stake's owner can claim its rewards or withdraw it. The pool's
  authority can flip a few switches. The program's upgrade authority can
  replace the program's code, and that is the deepest trust in the
  system.
- The staking program's source is under the **Business Source License
  1.1**. It can be read, changed and tested today, but real use of the
  code needs its makers' permission. On **2027-11-13** it becomes open
  source under the GNU General Public License, and free for production
  use.
- The token itself has no contract of its own either. It lives in
  Solana's shared token program, which is open source already.
- This app copies none of the staking program's code.

## Words Used Here

- **Program**: Solana's word for a smart contract. It is code that
  lives on the chain.
- **Account**: a piece of data on the chain, at an address. A program
  keeps its data in accounts, apart from its code.
- **Mint**: the account that defines a token: its supply, its decimal
  places, and who may make more.
- **Token account**: an account that holds one owner's balance of one
  token.
- **Vault**: a token account that a program controls.
- **Program-derived address**: an address worked out from a program and
  some fixed words. No key exists for it, so only that program can sign
  for it.
- **Authority**: the address that is allowed to do a thing.
- **Wrapped SOL**: SOL held in a token account, one for one, so that
  programs can move it like any other token.

## The Contracts and Their Addresses

### The Programs

| Program                  | Address                                        | What it does for staking                                   |
| ------------------------ | ---------------------------------------------- | ---------------------------------------------------------- |
| SPL Token Staking        | `STAKEGztX7S1MUHxcQHieZhELCntb9Ys9BgUbeEtMu1`  | Holds the pool and every stake, and pays the rewards       |
| SPL Token                | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`  | Holds and moves GOFURS, sGOFURS and wrapped SOL            |
| Associated Token Account | `ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL` | Makes a wallet's token accounts                            |
| System                   | `11111111111111111111111111111111`             | Makes accounts and moves SOL                               |
| Compute Budget           | `ComputeBudget111111111111111111111111111111`  | Sets a transaction's compute limit and priority fee        |
| Metaplex Token Metadata  | `metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s`  | Holds each token's name and symbol; the app never calls it |

### The Pool's Accounts

| Account                     | Address                                        | What it is                                           |
| --------------------------- | ---------------------------------------------- | ---------------------------------------------------- |
| Stake pool                  | `3RW79ZnKub3CNHpnqtCBJVD3oxUU8gpstdXvhbq7QpqP` | The pool's settings and counts                       |
| GOFURS mint                 | `4xnxNjLkeVoJEAUFjj5xTvkdTLGYHtrdyyXThGDFhwmr` | The token that is staked; 6 decimal places           |
| sGOFURS mint                | `DgUqT2QwShdoxHCq46A4mfdiRQDZzTk353mrkLjCKXkS` | The staking token; 5 decimal places                  |
| Stake vault                 | `CGa6BddpuRnaq5gMjC6dCA8JqUWDsy6rdAYjZYhAWvYJ` | Holds every staked GOFURS                            |
| GOFURS reward vault         | `HFwhY4y7ao83XMLLAF3ETZ1KWtXBVmBaenwwcJ14bWMu` | Holds GOFURS rewards                                 |
| SOL reward vault            | `Cgny4CnDdebPbyhN13mpc8t6vsQb1uUXp6Z2ne8RokRL` | Holds SOL rewards, as wrapped SOL                    |
| Pool authority, and creator | `26DR1a6zST23A34eNX8ERiNab9FAuGdeWivMLAt915nb` | May change the pool's switches and add reward vaults |
| Program upgrade authority   | `7btJUBpZq3pzhYJBF9pkCBJ4xa4de1ZnUeJ4WiA5TiHT` | May replace the staking program's code               |
| Program data                | `4fjr3EV9w9A3t6LjTzpxu3Bd5VEHdyMEhvKBZeBWyemw` | Holds the staking program's code                     |

The pool's own address is the token authority of all three vaults. It
is a program-derived address of the staking program, so only that
program can move what the vaults hold.

## How Staking Works

### One Program, Many Pools

SPL Token Staking is a shared program. Anyone may open a pool in it,
for any token of Solana's token program. A pool is one account of 1,120
bytes. It names its token, its vaults, its weights, its shortest and
longest lock-up, its switches and its authority.

The Gofurs del Sol pool's first transaction was on 2024-04-11. Its SOL
reward vault was added on 2024-04-16.

### Staking

A stake is made with the program's `deposit` instruction. In one
transaction:

1. The GOFURS you stake leave your token account for the pool's vault.
2. The program makes a **receipt** for the stake. It is a new account
   that records the amount, the lock-up, the moment by the chain's own
   clock, and the stake's shares.
3. The program mints you **staking tokens**, sGOFURS, for the stake's
   shares.

The receipt's address is worked out from your wallet, the pool, and the
stake's number: 0 for a wallet's first stake, 1 for its next. So one
wallet can hold many stakes side by side, each with its own lock-up.

The network asks a deposit of SOL for every account, called rent. The
wallet that stakes pays it for the receipt: about 0.0011 SOL when this
was written. It comes back to the stake's owner when the stake is
withdrawn.

A lock-up shorter than 60 days is refused. A lock-up longer than 1,095
days counts as 1,095 days.

### Weight and Shares

A longer lock-up gives a stake more weight. In this pool the weight
rises in a straight line, from 1 at 60 days to 2 at 1,095 days. Those
four numbers are the pool's own settings, fixed when it was opened:

```text
weight = 1 + (lock-up − 60 days) ÷ (1,095 days − 60 days)
shares = tokens staked × weight
```

| Lock-up    | Weight | Shares for 10 GOFURS |
| ---------- | ------ | -------------------- |
| 60 days    | 1.000  | 10.000000            |
| 90 days    | 1.029  | 10.289855            |
| 180 days   | 1.116  | 11.159420            |
| 365 days   | 1.295  | 12.946859            |
| 730 days   | 1.647  | 16.473429            |
| 1,095 days | 2.000  | 20.000000            |

The program calls a stake's shares its **effective stake**, and the
pool's sum of them the **total weighted stake**. A stake's weight is
fixed when the stake is made. It does not fall as the lock-up runs
down, and it does not fall when the lock-up ends.

The number of shares one staked token gets is sometimes called the
share rate. Here it depends on the lock-up alone, and it does not
ratchet: it neither rises nor falls as time goes on. The date of a
stake, its size, the pool's size and the rewards already paid play no
part. The published source has no instruction that changes a pool's
weights or lock-ups once the pool is open.

### Staking Tokens

`$sGOFURS` is the Liquid Staking Token for `$gofurs`. It is not a
Staking Reward.

The staking tokens stand for the stake's shares: 10 GOFURS staked for
365 days mint 12.94685 sGOFURS. sGOFURS has five decimal places where
GOFURS has six. The program drops a digit so that the largest total it
could ever mint still fits the number a token's supply is kept in.

They are ordinary tokens, and can be sent like any other. Two things
follow:

- **A stake cannot be withdrawn without them.** Withdrawing burns the
  same amount again, from the owner's wallet. Send them away, and the
  stake stays where it is until that amount is back.
- **They carry no rewards.** Rewards belong to the receipt, and only
  its owner can claim them. sGOFURS without the receipt is no claim on
  the pool.

### Rewards

The program pays no fixed rate and mints no rewards. A pool has up to
ten reward vaults, and its rewards are only what is sent to them. An
ordinary token transfer is enough, from anyone. This pool has two
vaults: one of GOFURS, one of wrapped SOL.

The program counts rewards like this:

1. Every stake, claim and withdrawal first looks at each reward vault.
2. Whatever has arrived since the last look is divided by the pool's
   shares at that moment.
3. The answer is added to a running count for that vault: its
   **rewards per share**. The program's name for it is
   `rewards_per_effective_stake`.

Each receipt remembers the count as it stood when the stake was made,
or when it last claimed. What a stake may claim is the count's rise
since then, times its shares.

An example. The pool's stakes add up to 1,000 shares, and 50 SOL
arrive in the SOL vault. The count rises by 0.05 SOL a share. A stake
of 12.946859 shares may then claim 0.647343 SOL.

**Nothing watches the vaults.** On Solana, a program runs only when a
transaction calls it, and the SPL Token program tells no other program
of a transfer. So the staking program has no part in paying a reward
in: it finds the reward in the vault's balance, the next time it looks.
It has no instruction that takes a reward in, and none that gives one
back. Whoever sends tokens to a reward vault gives them to the stakers
for good.

**The SOL vault counts wrapped SOL only.** Plain SOL sent to its
address raises the account's lamports, but not its token balance. The
program does not see it until someone calls the SPL Token program's
`SyncNative` on the vault, which anyone may.

**A reward vault is a token account, and not a wallet.** An app that
takes its address for a wallet opens a new token account in the
vault's name instead. No key exists for that name, and the program has
no instruction that moves what goes there. 2 GOFURS went into such an
account on 2024-04-16, and they are still there.

Four things follow from the way the program counts:

- **A stake earns only from rewards that arrive after it is made.** A
  reward goes to the stakes that are open when it arrives.
- **Rewards are shared by shares, not by time.** A stake made a minute
  before a reward arrives takes its full part of it.
- **A stake keeps earning after its lock-up ends**, at the same weight,
  until it is withdrawn.
- **Unclaimed rewards wait.** The program sets no deadline for a claim.

### Claiming

The `claim_all` instruction pays a stake everything it may claim, from
every reward vault at once, and leaves the stake as it is. Only the
stake's owner can send it. SOL rewards arrive as wrapped SOL, and the
app can turn them into plain SOL in the same transaction.

### Withdrawing

The `withdraw` instruction ends a stake, whole. The program has no way
to take out a part. It works only once the lock-up has ended, by the
chain's clock. In one transaction it:

1. returns the staked GOFURS,
2. burns the stake's sGOFURS,
3. pays every reward still unclaimed,
4. closes the receipt, and returns its rent to the owner.

There is no early withdrawal, and no penalty that buys one. Before the
lock-up ends, the program refuses.

### The Pool's Switches

The pool's authority can turn four switches on and off. The pool keeps
them as one number: the sum of those that are on.

| Value | The program's name     | What it does when it is on                         |
| ----- | ---------------------- | -------------------------------------------------- |
| 1     | `ESCAPE_HATCH_ENABLED` | Every stake can be withdrawn, whatever its lock-up |
| 4     | `DISABLE_DEPOSITS`     | Every new stake is refused                         |
| 8     | `DEPOSIT_IGNORES_LP`   | A new stake mints no staking tokens                |
| 16    | `WITHDRAW_IGNORES_LP`  | A withdrawal burns no staking tokens               |

The number was 0 when this was written: no switch was on. The app
reads it at every refresh.

### What the Pool Held

Read on 2026-12-25 at 17:26 UTC:

| Figure                                        | Value                              |
| --------------------------------------------- | ---------------------------------- |
| GOFURS staked                                 | 468.686838                         |
| GOFURS in existence                           | 4,617.602844, so 10.15% was staked |
| Open stakes                                   | 226, owned by 177 wallets          |
| Shares in all                                 | 752.775092                         |
| Average weight                                | 1.606                              |
| sGOFURS in existence                          | 750.97850                          |
| GOFURS waiting to be claimed                  | 0.319881                           |
| SOL waiting to be claimed                     | 252.987925844                      |
| SOL counted for one share, since 2024-04-16   | 1.885873523                        |
| GOFURS counted for one share, since the start | 0.028901                           |
| Newest stake or withdrawal                    | 2026-10-12                         |

Past rewards promise nothing. The program pays out only what someone
sends in.

## Who Controls What

**You** control your stake. Only the owner's signature can claim a
stake's rewards or withdraw it.

**The pool's authority** is `26DR1a6z…`. It is an ordinary key: one
signature is enough. With the program as published, it can:

- turn the four switches on and off (`set_flags`),
- add reward vaults, up to ten (`add_reward_pool`),
- hand the authority to another address (`transfer_authority`),
- rename the staking token (`update_token_meta`).

With the program as published, it cannot take staked tokens out of the
vault, take rewards out of a reward vault, change a stake, or change
the weights and lock-ups the pool was opened with.

The program has one more instruction for an authority,
`dangerously_mint_stake_mint`, which mints staking tokens at will. The
published source lets it work for three other pools only, which it
names. It refuses this pool.

**The program's upgrade authority** is `7btJUBpZ…`. It can replace the
staking program's code. The vaults obey the pool's address, and only
the program can sign for that address. So new code could do anything
with what the vaults hold. Every staker trusts this authority, whether
they know it or not.

That address is a program-derived address: no key exists for it. The
program's four newest upgrades were each carried out through the Squads
multisig program, version 3
(`SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu`). A multisig acts only
when enough of its member keys approve. How many keys this one needs,
and who holds them, this project has not looked up. The newest upgrade
was on 2024-04-17 at 20:46:54 UTC.

**Nobody** can make more GOFURS, and nobody can freeze a holder's
GOFURS: the mint has no mint authority and no freeze authority. sGOFURS
is minted by the pool itself, and has no freeze authority either.

### The Published Source and the Deployed Program

The source is published at
[mithraiclabs/spl-token-staking](https://github.com/mithraiclabs/spl-token-staking).
No public record proves that the code on the chain was built from it.
OtterSec's registry of verified builds answered "not verified" for this
program on 2026-12-25.

What this project did check:

- The pool and its 226 receipts decode with the account layouts in the
  published source. The receipts' amounts add up to what the vault
  holds, and their shares to the pool's own total, to the last digit.
- The code on the chain names nine instructions of its own. They are
  the nine in the published source.
- Real transactions carry the published source's instruction markers.
  Of 235 instructions read back from the chain, sent between 2024 and
  2026, every one matched `deposit`, `claim_all` or `withdraw`.
- The program counts what is in a vault, however it got there. On
  2026-12-25 a node of the network tried out transfers to the reward
  vaults, each with a real stake's claim after it. None was signed or
  sent. After 1 GOFURS or 1 wrapped SOL, the claim paid the stake's
  share of it. After 1 plain SOL it paid nothing more, until
  `SyncNative` ran as well. A stake made after a reward arrived took no
  part of it.
- The app tries every transaction out on the network before it asks
  for a signature, and again before it sends it.

The source's own security note names Mad Shield as its auditor. No
audit report is in the repository, and this project has not read one.

## A Pay Day on the Public Record

Three posts on X from May 31, 2024 tell how much was staked then, and
of a reward paid to the pool's stakers.
[A search for "gofurs del sol" on the Latest tab](https://x.com/search?q=%22gofurs+del+sol%22&src=recent_search_click&f=live)
finds them. X may ask a reader to sign in before it shows a search. The
dates are as X showed them. The posts say, in their own words:

GOFURS (`@GOFURS404`), May 31, 2024:

> 876 \$GOFURS Del Sol are now staked 🚀
>
> That is \~36% of total user owned supply 🤯
>
> \#Solana

Dip Catcher (`@TantoNomini`), May 31, 2024, quoting the post below:

> Happy big pay day gofurs Del sol stakers. More awesome rewards to
> come via `stake.gofursdelsol.com`

GOFURS (`@GOFURS404`), May 31, 2024:

> HAPPY BIG PAY DAY GOFUR GANG 💸
>
> \$116K of \$SOL has been rewarded to \$GOFURS Del Sol stakers 💰
>
> \#Solana

The chain's record agrees with both figures it can speak to:

- **The reward.** On 2024-05-31, the pool's authority sent wrapped SOL
  to the SOL reward vault in two ordinary transfers:
  [10 SOL at 21:37:48 UTC](https://solscan.io/tx/3r2YmyS4Dv87YewWHpB9bqp9iVJP5CuAkPS7HnUtg9he2W9mog8LzuEtz7FNtkN9LykXth2Zx6TH9kFV6Fv6o6at)
  and
  [690 SOL at 21:40:57 UTC](https://solscan.io/tx/58osKtzobtPp8J29E37Y2TpsPdqc8VHvFr9cUW6ckP3bENEE4j2qsJPL5Ah6AoRU1bU7dzEseewc1UXFkQ6FPcsL).
  CoinGecko's daily price of SOL was 166.91 dollars at the start of
  that day and 165.69 dollars at its end. So 700 SOL was worth about
  116,000 dollars.
- **The stake.** The stake vault held 603.948404 GOFURS at the end of
  2024-05-30 UTC, and 878.054347 at the end of 2024-05-31, after 76
  transactions that day. It passed 876 during 2024-05-31 UTC.
- **The share.** The chain has no measure of "user owned supply", so
  36% cannot be checked. 876 is 19% of the GOFURS that exist today.

The day also shows how rewards work. Nothing ran on a schedule. One
wallet sent 700 SOL to a vault, and the program shared it among the
stakes that were open when the SOL arrived. A stake made after 21:40:57
UTC that day had no part in it. By noon UTC the next day, stakers had
claimed about 311 SOL from the vault. The rest waited there for its
owners.

Two cautions:

- The posts belong to their authors. They are quoted here as a record
  of what was said. This project's license does not cover them, and
  the project has not checked what they say beyond the three points
  above.
- One post names a website. This document does not link to it. Who
  runs that address today, this project has not checked.

## The Licenses in Plain Language

A license covers code: who may copy it, change it, and run it. It does
not cover tokens, and it does not decide who controls a program that
is already on the chain.

### Each Contract's License

| Program                   | Source                                                                                                | License                              | In short                                                          |
| ------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------- |
| SPL Token Staking         | [mithraiclabs/spl-token-staking](https://github.com/mithraiclabs/spl-token-staking)                   | Business Source License 1.1          | Source open to read; real use needs permission until 2027-11-13   |
| SPL Token                 | [solana-program/token](https://github.com/solana-program/token)                                       | Apache License 2.0                   | Open source; free for any use                                     |
| Associated Token Account  | [solana-program/associated-token-account](https://github.com/solana-program/associated-token-account) | Apache License 2.0                   | Open source; free for any use                                     |
| System and Compute Budget | [anza-xyz/agave](https://github.com/anza-xyz/agave)                                                   | Apache License 2.0                   | Open source; free for any use                                     |
| Metaplex Token Metadata   | [metaplex-foundation/mpl-token-metadata](https://github.com/metaplex-foundation/mpl-token-metadata)   | Metaplex NFT Open Source License 1.0 | Metaplex's own terms: Apache-style, with limits on changed copies |

### What the Business Source License Allows Today

The staking program's source carries one license file. It is the
Business Source License 1.1, with these settings:

| Setting              | What the file says                        |
| -------------------- | ----------------------------------------- |
| Licensor             | PsyOptions Inc.                           |
| Licensed Work        | SPL Token Staking, © 2023 PsyOptions Inc. |
| Additional Use Grant | None is written                           |
| Change Date          | 2027-11-13                                |
| Change License       | GNU General Public License v2.0 or later  |

The terms are the standard ones. Set beside the copy that the SPDX
license list keeps, they differ only in the shape of two quotation
marks.

Under them, anyone may today:

- read the source,
- copy it, change it, and build new work on it,
- pass copies on, with the license attached,
- run it for anything that is not production: study, testing,
  development.

**Production use is not allowed today.** The license does not define
the words. In plain use they mean running the code for real, as
opposed to trying it out. A licensor may write an Additional Use Grant
that allows some production use. This file has none. So until the
change, someone who wants to run their own copy for real must get a
commercial license from the licensor, or not run it.

The Business Source License is not an open source license. Its own
closing notice says so, and the Open Source Initiative has not approved
it.

### How It Becomes Open Source

The license changes itself. The second paragraph of its terms says:

> Effective on the Change Date, or the fourth anniversary of the first
> publicly available distribution of a specific version of the Licensed
> Work under this License, whichever comes first, the Licensor hereby
> grants you rights under the terms of the Change License, and the
> rights granted in the paragraph above terminate.

So two clocks run, and the first to ring counts:

1. **The Change Date** the licensor wrote: 2027-11-13.
2. **Four years** from the day a version was first given to the public
   under this license.

Four years is therefore the longest any version can wait. A licensor
may write a sooner Change Date. A later one changes nothing, because
the four years ring first.

For this program, the dates are:

| Event                                             | Date       |
| ------------------------------------------------- | ---------- |
| The source's first commit                         | 2023-08-23 |
| The license file is added, in one commit          | 2023-11-14 |
| The repository's newest commit on its main branch | 2024-04-18 |
| The Change Date in the file                       | 2027-11-13 |
| Four years after the license was added            | 2027-11-14 |

The license file has not been changed since it was added. The same
file, byte for byte, is on every branch and every tag of the
repository. No version can have been given out under it before it
existed. So no version's
fourth anniversary can fall before 2027-11-14, and the Change Date
comes first. **Every version published so far becomes available under
the GNU General Public License, version 2.0 or later, on 2027-11-13.**

That is four years, less a day, from the day the license was added. If
the source first reached the public later than that day, the change
comes sooner than four years after it did. The repository itself was
created on GitHub on 2024-01-29.

Three more points:

- **Nobody has to act.** The grant is already written into the
  license, and takes effect on the date by itself. MariaDB, which wrote
  the license, says in its FAQ that the code "automatically becomes
  available under the Change License".
- **The change is to open source, always.** A licensor who uses this
  license promises a Change License that is the GPL version 2.0 or
  later, or one compatible with it.
- **Each version has its own date.** The license applies to each
  version apart. A version published in the future may carry a later
  Change Date, though never more than four years after its own first
  release. What is already published keeps the date it was published
  with.

### What Free for Production Use Means

From 2027-11-13, the published source may be used under the GNU General
Public License. That license is open source: the Open Source Initiative
approves it. In plain words:

- **Running it is free.** The GPL says "The act of running the Program
  is not restricted". That includes production use, and commercial use.
  No fee is owed to anyone, and no permission is needed.
- **Passing it on has a condition.** Whoever hands on a copy, changed
  or not, must hand it on under the GPL, with its source. Publishing a
  program's compiled form on a public chain may well count as handing
  it on.
- **"Or later" is your choice.** You may follow version 2 of the GPL,
  or any later version.
- **There is no warranty**, as before.

### What the Change Does Not Do

- **It does not change the program on the chain.** The deployed
  program stays under its upgrade authority, whatever license the
  source carries.
- **It does not prove what is deployed.** The license covers the
  published source. Whether the deployed code is that source is a
  separate question, taken up
  [above](#the-published-source-and-the-deployed-program).
- **It does not affect staking.** The license matters to someone who
  wants to deploy a copy of the program of their own. Staking in this
  pool copies no code. It sends transactions to the program its makers
  deployed. In this project's reading, that needs no license from
  anyone, before the change or after it.

### The Token Itself

GOFURS has no contract of its own, so there is nothing of its own to
license. The token is a mint: 82 bytes of data inside the SPL Token
program. That program is under the Apache License 2.0. It is open
source, and free for production and commercial use today. Nothing
needs to change, and no date applies.

The same holds for sGOFURS and for wrapped SOL: each is a mint in the
same program.

A token's name, symbol and picture are another matter. GOFURS keeps
them in a record in the Metaplex Token Metadata program. The pool
authority's key may change that record. Metaplex's license covers
Metaplex's code, not what a token's maker stores with it. The record
names the symbol, GOFURS, and links to a picture. Neither the record
nor the picture carries a license. A name needs none to be written. A
picture is its maker's by default, so this project keeps no copy of it:
the install fetches it to your own computer.

A license says who may copy and run code. Holding, sending or staking a
token needs no code license from anyone.

### This App and the Licenses

This app is under the [Apache License 2.0](../LICENSE).

Its code was written for this project. It follows the staking
program's interface: the layout of its accounts, the form of its three
instructions, and its arithmetic, so that the app's previews match the
chain. It copies none of the program's source.

The program's makers also publish a JavaScript client,
`@mithraic-labs/token-staking`. Its package file says MIT, and its
repository's only license file is the one described above. This app
does not use it.

The staking program charges no fee: `deposit`, `claim_all` and
`withdraw` move only the stake and its rewards. A website may add a
transfer of its own to a transaction. This app adds none.

None of this is legal advice. It is one project's careful reading of
public documents. Someone who plans to deploy the program's code should
read the license itself, and ask a lawyer.

## Check It Yourself

- **Any address above**: open
  `https://solscan.io/account/` followed by the address. For example,
  [the staking program](https://solscan.io/account/STAKEGztX7S1MUHxcQHieZhELCntb9Ys9BgUbeEtMu1)
  and
  [the stake pool](https://solscan.io/account/3RW79ZnKub3CNHpnqtCBJVD3oxUU8gpstdXvhbq7QpqP).
- **The upgrade authority, and the slot of the newest upgrade**: with
  Solana's command-line tools, run
  `solana program show STAKEGztX7S1MUHxcQHieZhELCntb9Ys9BgUbeEtMu1`.
- **The staking program's license**: the file
  [LICENSE](https://github.com/mithraiclabs/spl-token-staking/blob/master/LICENSE)
  in its repository, and
  [that file's history](https://github.com/mithraiclabs/spl-token-staking/commits/master/LICENSE).
- **The Business Source License**: its
  [text](https://mariadb.com/bsl11/) and its
  [FAQ](https://mariadb.com/bsl-faq-adopting/) at MariaDB, and its
  [entry in the SPDX license list](https://spdx.org/licenses/BUSL-1.1.html).
- **The GNU General Public License, version 2**:
  [its text](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html)
  at the Free Software Foundation.
- **Verified builds**: OtterSec's registry, at
  `https://verify.osec.io/status/` followed by the program's address.
- **Live figures**: the app's pool panel and its Stats section.
