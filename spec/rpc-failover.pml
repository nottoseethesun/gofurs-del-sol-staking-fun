/*
 * Gofurs del Sol Staking Fun: the rpc decider's choice of endpoint, under
 * requests that fail at the same time, health checks with any result,
 * and a sticky window or a hold that runs out at any moment.
 *
 * The code it follows: lib/rpc/selection.ts (current, reportFailure,
 * move, holdUnlessHealthy, tryReturn) and lib/rpc/rpc-decider.ts (send,
 * failed).
 *
 * What is atomic: what Node runs between two awaits. Each health check
 * and each attempt is one step, with the plain code that follows it.
 * Time is not kept: a sticky window or a hold may run out at any moment.
 *
 * A decider's endpoint list is fixed, so the model has no list change:
 * each order of the endpoints that is in use has a decider of its own
 * (lib/chain/chain-orders.ts), and so has each list of the past's
 * providers (lib/chain/past-lists.ts). The model stands for any of them.
 * An endpoint set aside for serving another network is not modeled
 * either: it leaves the list for good, which gives a shorter list.
 * Sending a method to an endpoint that serves it is plain code with no
 * step of its own, and is tested, not modeled.
 *
 * The decider makes one decision at a time. While the return checks the
 * first endpoint, a failure starts no move, though requests go on as
 * usual (MOVE_WAITS). While a move runs, no return starts
 * (RETURN_WAITS). With either switched off, the two overlap
 * (oneDecision). Then the return can switch back to the first endpoint,
 * which passed its check, just before the move holds every request: a
 * hold while an endpoint is known to answer (holdOnlyAllDown).
 *
 * During the hold a failure starts no move (HOLD_WAITS). Every new
 * request waits then, but one that was sent just before the hold began
 * can still fail in it. A move it started could put another endpoint in
 * use, and the list would not start over from the first one once the
 * hold is over (holdStartsOver).
 *
 * That concurrent failures start one move at most needs no search: as in
 * the code, a move starts only while none is in flight, and only from
 * the endpoint in use, in the same step that checks both.
 *
 * Its sizes are the smallest that still show the race of a move and the
 * return, were either of its two rules left out: three endpoints, as in
 * the shipped lists; two requests of two attempts each, since the race
 * needs one failure to move off the first endpoint and another to move
 * off the second; four health changes, since the first endpoint must go
 * down, the other two after it, and the first come back; and one sticky
 * window running out, which starts the return. The race of a failure
 * and the hold fits in them: it needs two requests that fail at once,
 * and four health changes, since every endpoint must go down, and one
 * come back during the hold.
 *
 * Each process sets the values it no longer needs back to their start,
 * in the steps it takes anyway. A finished process keeps its values in
 * every state until each process started after it has ended, so values
 * left over would split states that are otherwise the same.
 *
 * Each property is a named LTL claim over a ghost flag that the step
 * breaking it sets. Check one by name:
 * npm run spec -- --model rpc-failover --property <name>.
 */

#ifndef MOVE_WAITS
#define MOVE_WAITS 1        /* 0: a failure starts a move while the return checks */
#endif
#ifndef RETURN_WAITS
#define RETURN_WAITS 1      /* 0: the return starts while a move runs */
#endif
#ifndef HOLD_WAITS
#define HOLD_WAITS 1        /* 0: a failure starts a move during the hold */
#endif

/* The endpoints, numbered in list order: 0 is the first. */
#define NE     3
#define FIRST  0

#define UNCHECKED 0
#define PASSED    1
#define FAILED    2

/* Bounds on the environment; each may be set with -D. */
#ifndef NREQ
#define NREQ   2            /* requests, each retried as the decider retries it */
#endif
#ifndef TRIES
#define TRIES  2            /* attempts each request makes, in the model */
#endif
#ifndef FLIPS
#define FLIPS  4            /* endpoints going down or coming back */
#endif
#ifndef LAPSES
#define LAPSES 1            /* a sticky window or a hold running out */
#endif

/* The endpoints */
bool healthy[NE];
byte lastHealth[NE];        /* each endpoint's latest check */
bool oos[NE];               /* out of service by its failure rate */

/* Selection's state */
byte inUse = FIRST;         /* the endpoint in use */
bool moving = false;        /* the one move in flight */
bool returning = false;     /* the background check of the first endpoint */
bool sticky = false;        /* a sticky window is set */
bool lapsed = false;        /* the clock is past it */
bool restart = false;       /* start over from the first once it lapses */
bool held = false;          /* every request is held */

/* holding(): the hold is not over yet. */
#define holding (restart && !lapsed)

/* A hold now would be false: an endpoint passed its latest check, whoever made it. */
#define anyPassed \
  (lastHealth[0] == PASSED || lastHealth[1] == PASSED || lastHealth[2] == PASSED)

/* Ghosts */
bool falseHold;             /* every request was held though an endpoint had passed */
bool overlap;               /* a move and the return ran at once */
bool overtaken;             /* an endpoint was put in use during the hold */

ltl holdOnlyAllDown { [] !falseHold }
ltl oneDecision     { [] !overlap }
ltl holdStartsOver  { [] !overtaken }

/* use(): the sticky window starts unless the endpoint is the first. */
inline use(e) {
  overtaken = overtaken || held;
  inUse = e;
  sticky = (e != FIRST); lapsed = false; restart = false
}

/* A health check: getGenesisHash, getHealth and getSlot, as one step. */
inline check(e) {
  lastHealth[e] = (healthy[e] -> PASSED : FAILED)
}

/* A move's values, back to their start as it ends. */
#define MOVE_DONE c = 0; i = 0; from = 0

/* move(from): the endpoints after it, then those before, each checked in turn. */
proctype Move(byte from) {
  byte c, i = 1;
  do
  :: i >= NE -> break
  :: else ->
     c = (from + i) % NE;
     atomic {
       check(c);
       if
       :: lastHealth[c] == PASSED ->
          use(c); oos[from] = false; moving = false; MOVE_DONE; goto done
       :: else -> skip
       fi
     };
     i++
  od;
  /* holdUnlessHealthy(from) */
  atomic {
    check(from);
    if
    :: lastHealth[from] == PASSED -> oos[from] = false
    :: else ->
       oos[0] = false; oos[1] = false; oos[2] = false;
       falseHold = falseHold || anyPassed;
       held = true; sticky = true; lapsed = false; restart = true
    fi;
    moving = false;
    MOVE_DONE
  };
done:
  skip
}

/* tryReturn(): back to the first endpoint, if it passes and nothing moved meanwhile. */
proctype TryReturn(byte from) {
  atomic {
    check(FIRST);
    if
    :: inUse == from && lastHealth[FIRST] == PASSED -> use(FIRST)
    :: inUse == from && lastHealth[FIRST] != PASSED -> sticky = true; lapsed = false
    :: else -> skip                             /* moved meanwhile: that move decides */
    fi;
    returning = false;
    from = 0
  }
}

/* send(): one request, attempt after attempt. */
proctype Request() {
  byte e, tries = 0;
  do
  :: tries >= TRIES -> break
  :: else ->
     atomic {                                   /* pick(): current() */
       if
       :: sticky && lapsed && inUse != FIRST && restart -> use(FIRST)
       :: sticky && lapsed && inUse != FIRST && !restart && !returning &&
          (!RETURN_WAITS || !moving) ->         /* no return while a move runs */
          overlap = overlap || moving;
          returning = true; run TryReturn(inUse)
       :: else -> skip
       fi;
       e = inUse
     };
     !held;                                     /* the queue's turn, after any hold */
     atomic {                                   /* one attempt, sent to e */
       if
       :: healthy[e] -> tries = TRIES; e = 0    /* ok: answered */
       :: !healthy[e] -> skip
       fi
     };
     if
     :: tries < TRIES ->                        /* a fault: counted, then reported */
        atomic {
          if
          :: oos[e] = true
          :: skip
          fi;
          if
          :: e == inUse && oos[e] && !moving &&
             (!MOVE_WAITS || !returning) &&     /* no move while the return checks */
             (!HOLD_WAITS || !holding) ->       /* no move during the hold */
             overlap = overlap || returning;
             moving = true; run Move(e)
          :: else -> skip
          fi;
          e = 0
        };
        !moving;                                /* reportFailure resolves once a move settles */
        tries++
     :: else -> skip
     fi
  od
}

/* Everything outside the decider: the endpoints, and the clock. */
proctype Env() {
  byte flips = 0, lapses = 0, sent = 0, j;
  do
  :: sent < NREQ -> atomic { sent++; run Request() }
  :: flips < FLIPS ->
     atomic {
       if
       :: j = 0
       :: j = 1
       :: j = 2
       fi;
       healthy[j] = !healthy[j]; flips++; j = 0
     }
  :: lapses < LAPSES && (sticky || held) ->
     atomic { lapses++; lapsed = true; held = false }
  :: true -> break
  od
}

init {
  atomic {
    /* start(): every endpoint was checked, and the first one passed. */
    healthy[0] = true; healthy[1] = true; healthy[2] = true;
    lastHealth[0] = PASSED; lastHealth[1] = PASSED; lastHealth[2] = PASSED;
    run Env()
  }
}
