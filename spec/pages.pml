/*
 * Gofurs del Sol Staking Fun: the page's reads and actions in flight at
 * once: reads whose answers cross; a button clicked twice; news of a
 * transaction arriving two ways; a newer transaction taking an older
 * one's place; two browser tabs on one wallet; and the wallet changed
 * while a transaction is prepared.
 *
 * The code it follows: lib/ui/latest.ts (each ask counts itself, and
 * only the last asked for draws), app/staking/ui/tx-flow.ts (one action
 * at a time; which transaction the page follows; when it asks the wallet
 * to sign), and on the server lib/chain/tx-tracker.ts (wait) and
 * lib/staking/service.ts (overview takes the transaction's state before
 * it waits for the figures, so an overview's answer may hold older news
 * than the page already has).
 *
 * A step is one request's answer arriving, a click, or one run of the
 * server's code between two awaits. Answers arrive in any order.
 *
 * A run plays one of six scenes, which share nothing:
 *
 * 1. Three reads of the same thing (latestDrawn).
 * 2. Two clicks on an action's button (oneRequestPerClick).
 * 3. One transaction's news: the page waits for news after the version
 *    it shows, while an overview's answer brings the transaction's
 *    state too, and the transaction changes twice (txNeverOlder,
 *    noChangeMissed).
 * 4. The page follows one transaction and prepares another, while an
 *    overview's answer and news of the first are still on their way
 *    (followsNewest).
 * 5. Two tabs learn of one transaction: the tab that prepared it, and
 *    another (oneAutomaticPrompt).
 * 6. The wallet is changed while a transaction is prepared for it
 *    (signsOwnWallet).
 *
 * Each rule is needed. With COUNTED=0, a read draws whenever its answer
 * arrives, so an older answer draws over a newer one (latestDrawn,
 * followsNewest). With BUSY=0, an action's button stays live while its
 * request runs, and a second click sends it again (oneRequestPerClick).
 * With NEWER_ONLY=0, the page shows whatever state of a transaction
 * arrives last, an older one too (txNeverOlder). With WAIT_ONE_STEP=0,
 * the server compares the version and starts to wait in two steps, and a
 * change between them wakes no one (noChangeMissed). With
 * ASK_WITH_FOLLOW=0, the page does not ask for the overview again as it
 * takes up the transaction it prepared, so an overview asked before
 * brings back the one before it; with POLL_BOUND=0, late news of a
 * transaction the page no longer follows is drawn (followsNewest). With
 * OWN_ONLY=0, every tab asks the wallet to sign as soon as it learns of
 * a transaction (oneAutomaticPrompt). With EPOCH=0, a transaction
 * prepared for the wallet connected before is handed to the one
 * connected now (signsOwnWallet).
 *
 * Each property is a named LTL claim over a ghost flag that the step
 * breaking it sets. Check one by name:
 * npm run spec -- --model pages --property <name>.
 */

#ifndef COUNTED
#define COUNTED 1           /* 0: a read draws whenever its answer arrives */
#endif
#ifndef BUSY
#define BUSY 1              /* 0: an action's button stays live while its request runs */
#endif
#ifndef NEWER_ONLY
#define NEWER_ONLY 1        /* 0: the page shows whatever state of a transaction arrives last */
#endif
#ifndef WAIT_ONE_STEP
#define WAIT_ONE_STEP 1     /* 0: the server compares, then starts to wait, in two steps */
#endif
#ifndef ASK_WITH_FOLLOW
#define ASK_WITH_FOLLOW 1   /* 0: no new ask for the overview as a prepared transaction is taken up */
#endif
#ifndef POLL_BOUND
#define POLL_BOUND 1        /* 0: news of a transaction no longer followed is drawn */
#endif
#ifndef OWN_ONLY
#define OWN_ONLY 1          /* 0: every tab asks the wallet to sign what it learns of */
#endif
#ifndef EPOCH
#define EPOCH 1             /* 0: a prepared transaction is taken up whatever wallet is connected */
#endif

#define LASTV 3             /* a transaction's last version: it changes twice */

/* Scenes 1 and 4: reads */
byte asked = 0;             /* the page's count of reads asked for */
byte drawn = 0;             /* which one the page shows: its number */
bool stale = false;         /* ghost: the page drew an older one over a newer one */

/* Scene 2: an action's button */
bool busy = false;          /* the action's request runs */
bool sentOne = false;       /* ghost: a click sent the request */
bool twice = false;         /* ghost: a second click sent it again */

/* Scene 3: one transaction's news */
byte ver = 1;               /* the server's version of the transaction */
byte shown = 0;             /* the version the page shows; 0 for none yet */
bool parked = false;        /* the page's wait is held open on the server */
byte parkedAfter = 0;       /* the version that wait has */
byte pollGot = 0;           /* the wait's answer, on its way: its version */
bool regressed = false;     /* ghost: the page put an older state over a newer one */
bool missed = false;        /* ghost: a wait is held open though there is news */

/* Scene 4: which transaction the page follows */
byte newest = 1;            /* the server's latest transaction of the wallet */
byte following = 1;         /* the one the page follows */
bool wentBack = false;      /* ghost: the page took up an older one again */

/* Scene 5: two tabs */
bool prompted = false;      /* a tab asked the wallet to sign, unasked */
bool twoPrompts = false;    /* ghost: a second tab did too */

/* Scene 6: the wallet connected */
byte wallet = 1;
byte epoch = 0;             /* counts the wallet's changes */
bool wrongWallet = false;   /* ghost: a wallet was asked to sign another's transaction */

ltl latestDrawn         { [] !stale }
ltl oneRequestPerClick  { [] !twice }
ltl txNeverOlder        { [] !regressed }
ltl noChangeMissed      { [] !missed }
ltl followsNewest       { [] !wentBack }
ltl oneAutomaticPrompt  { [] !twoPrompts }
ltl signsOwnWallet      { [] !wrongWallet }

/* ── Scene 1: a read, numbered as it is asked for ─────────────────── */
proctype Read() {
  byte mine;
  atomic { asked++; mine = asked };
  atomic {                                      /* its answer arrives */
    if
    :: !COUNTED || mine == asked -> stale = stale || mine < drawn; drawn = mine
    :: else -> skip                             /* another was asked for since: it draws nothing */
    fi;
    mine = 0
  }
}

/* ── Scene 2: a click on an action's button ───────────────────────── */
proctype Click() {
  atomic {
    if
    :: BUSY && busy -> skip                     /* disabled: nothing is sent */
    :: else -> twice = twice || sentOne; sentOne = true; busy = true
    fi
  }
}

/* ── Scene 3: one transaction's news ──────────────────────────────── */

/* The page takes a state of the transaction it follows. */
inline apply(v) {
  if
  :: !NEWER_ONLY || v > shown -> regressed = regressed || v < shown; shown = v
  :: else -> skip
  fi
}

#define behind  (parked && ver > parkedAfter)

/* The page's wait for news: wait(id, after), again and again. */
proctype Poll() {
  byte after = 0;
  do
  :: after >= LASTV -> break                    /* done: nothing more can change */
  :: else ->
#if WAIT_ONE_STEP
     atomic {                                   /* compares, and waits, in one step */
       if
       :: ver > after -> pollGot = ver
       :: else -> parked = true; parkedAfter = after
       fi
     };
#else
     if
     :: atomic { ver > after -> pollGot = ver }
     :: atomic { ver <= after -> skip };        /* compares: nothing new */
        atomic { parked = true; parkedAfter = after; missed = missed || behind }
     fi;
#endif
     atomic {                                   /* the answer arrives; the page asks again */
       pollGot != 0 ->
       apply(pollGot);
       pollGot = 0;
       after = shown
     }
  od
}

/* An overview: the server takes the transaction's state, then reads the figures. */
proctype Overview() {
  byte taken;
  atomic { taken = ver };
  atomic { apply(taken); taken = 0 }            /* its answer arrives */
}

/* The transaction changes: changed() wakes whoever waits, in the same step. */
proctype News() {
  do
  :: ver >= LASTV -> break
  :: else ->
     atomic {
       ver++;
       if
       :: parked -> parked = false; parkedAfter = 0; pollGot = ver
       :: else -> skip
       fi;
       missed = missed || behind
     }
  od
}

/* ── Scene 4: a newer transaction ─────────────────────────────────── */

/* The page takes up a transaction. */
inline take(t) {
  wentBack = wentBack || t < following;
  following = t
}

/* An overview asked before the page prepared: it brings the wallet's latest. */
proctype OldOverview() {
  byte mine, taken;
  atomic { asked++; mine = asked };
  atomic { taken = newest };                    /* the server takes the state */
  atomic {                                      /* its answer arrives */
    if
    :: !COUNTED || mine == asked -> take(taken)
    :: else -> skip
    fi;
    mine = 0; taken = 0
  }
}

/* The page prepares a transaction: open() registers it, then its answer arrives. */
proctype Prepare() {
  atomic { newest = 2 };
  atomic {
    take(2);
    if
    :: ASK_WITH_FOLLOW -> asked++               /* asks for the overview again, in the same step */
    :: else -> skip
    fi
  }
}

/* News of the first transaction, still on its way as the page moves on. */
proctype OldNews() {
  atomic {
    if
    :: !POLL_BOUND || following == 1 -> take(1)
    :: else -> skip                             /* no longer followed: dropped */
    fi
  }
}

/* ── Scene 5: a tab learns of a transaction that waits for its signature ── */
proctype Learns(bool own) {
  atomic {
    if
    :: own || !OWN_ONLY -> twoPrompts = twoPrompts || prompted; prompted = true
    :: else -> skip                             /* it offers a button, and asks nothing */
    fi;
    own = false
  }
}

/* ── Scene 6: the wallet changes while a transaction is prepared ──── */
proctype PrepareFor() {
  byte w, e;
  atomic { w = wallet; e = epoch };             /* the click: prepare for the wallet connected */
  atomic {                                      /* the answer arrives */
    if
    :: !EPOCH || e == epoch -> wrongWallet = wrongWallet || w != wallet
    :: else -> skip                             /* another wallet since: declined, unsigned */
    fi;
    w = 0; e = 0
  }
}

proctype Switch() {
  atomic { wallet = 2; epoch++ }
}

init {
  atomic {
    if
    :: run Read(); run Read(); run Read()
    :: run Click(); run Click()
    :: run Poll(); run Overview(); run News()
    :: run OldOverview(); run Prepare(); run OldNews()
    :: run Learns(true); run Learns(false)
    :: run PrepareFor(); run Switch()
    fi
  }
}
