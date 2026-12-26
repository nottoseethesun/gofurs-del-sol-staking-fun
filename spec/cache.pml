/*
 * Gofurs del Sol Staking Fun: a slow read's kept value, under requests that
 * arrive at any moment, a transaction that changes what the chain holds
 * and then settles, and a read that fails.
 *
 * The code it follows: lib/cached.ts (get, forget, and a read's end) and
 * lib/staking/service.ts (the forgetting as a transaction settles, and
 * overview, which takes the transaction's state before it waits for the
 * figures).
 *
 * A step is what Node runs between two awaits: a request arriving, with
 * the plain code that decides what answers it; a read ending, with what
 * follows it in the same run; the chain changing; the transaction
 * settling. Time is not kept: a kept value that has run out is a value
 * not kept, which a forgetting gives too.
 *
 * A request is one step, and no process. What answers it is decided as
 * it arrives: the kept value, the read under way, or the read after
 * that one. So the model keeps no request. It keeps what the waiting
 * requests need of the read they wait for.
 *
 * The chain changes once: the wallet's transaction lands. A value is new
 * when its read began after that. A read sees the chain as it stood when
 * the read began, which is the worst case.
 *
 * Each rule is needed. With ONE_READ=0, a request that finds a read
 * under way starts another (oneRead). With AGES=0, a request takes what
 * is kept, or the read under way, whenever it began (freshReadAfterAsk,
 * forgottenNotServed). With KEEP_AGE=0, a value is kept under the age
 * its read ended in, so a read that began before a forgetting answers
 * requests after it (forgottenNotServed). With NEXT_AT_END=0, the read
 * the waiting requests share is chosen a step after the read under way
 * ends: a read another request began meanwhile is handed to a request
 * that asked after that read began (freshReadAfterAsk). With
 * CLEAR_ON_FAIL=0, a failed read still stands as the read under way, and
 * answers every later request with its error (failureForgotten). With
 * STATE_FIRST=0, overview takes the transaction's state after it has
 * waited for the figures, and with FORGET_AT_SETTLE=0 nothing is
 * forgotten as the transaction settles: either way a page is told the
 * transaction settled beside figures from before it
 * (settledWithItsFigures).
 *
 * Its sizes are the smallest that show each of those: four requests,
 * since the race NEXT_AT_END closes needs one to begin a read, one to
 * wait for the next, one to begin a read between the two, and one to
 * ask after that; and one failed read.
 *
 * Each property is a named LTL claim over a ghost flag that the step
 * breaking it sets. Check one by name:
 * npm run spec -- --model cache --property <name>.
 */

#ifndef ONE_READ
#define ONE_READ 1          /* 0: a request starts a read though one is under way */
#endif
#ifndef AGES
#define AGES 1              /* 0: what is kept, and the read under way, answer whenever they began */
#endif
#ifndef KEEP_AGE
#define KEEP_AGE 1          /* 0: a value is kept under the age its read ended in */
#endif
#ifndef NEXT_AT_END
#define NEXT_AT_END 1       /* 0: the waiting requests' read is chosen a step after the last one ends */
#endif
#ifndef CLEAR_ON_FAIL
#define CLEAR_ON_FAIL 1     /* 0: a failed read still stands as the read under way */
#endif
#ifndef STATE_FIRST
#define STATE_FIRST 1       /* 0: overview takes the transaction's state after the figures */
#endif
#ifndef FORGET_AT_SETTLE
#define FORGET_AT_SETTLE 1  /* 0: nothing is forgotten as the transaction settles */
#endif

/* Bounds on the environment; each may be set with -D. */
#ifndef NREQ
#define NREQ 4              /* requests */
#endif
#ifndef FAILS
#define FAILS 1             /* reads that fail */
#endif

/* The chain, and the tracker */
bool chain = false;         /* the transaction has changed what the chain holds */
bool settled = false;       /* the tracker says the transaction settled */

/* cached()'s state */
byte age = 0;               /* the present age: each forgetting starts one */
bool kept = false;          /* a value is kept */
byte keptAge = 0;
bool keptNew = false;       /* it was read after the chain changed */
bool running = false;       /* a read is under way */
byte runAge = 0;
bool runNew = false;        /* it began after the chain changed */
bool runBad = false;        /* with CLEAR_ON_FAIL=0: it failed, and still stands */
bool next = false;          /* requests wait for the read after the one under way */
bool handing = false;       /* with NEXT_AT_END=0: that read ended; theirs is yet to be chosen */

/* Ghosts: what the waiting requests need of their read */
bool forgotNew = false;     /* the last forgetting came after the chain changed */
bool nextFresh = false;     /* a fresh request among them asked after the change */
bool nextLater = false;     /* another among them asked after such a forgetting */
bool runWaited = false;     /* a request waits for the read under way */

/* Ghosts: what went wrong */
bool twoReads, staleFresh, servedForgotten, oldError, oldBesideSettled;

ltl oneRead               { [] !twoReads }
ltl freshReadAfterAsk     { [] !staleFresh }
ltl forgottenNotServed    { [] !servedForgotten }
ltl failureForgotten      { [] !oldError }
ltl settledWithItsFigures { [] !oldBesideSettled }

/* start(): the read belongs to the age it begins in. */
inline start() {
  running = true; runAge = age; runNew = chain; runWaited = true
}

/* A request is answered by a value, or joins a read: is that what it asked for? */
inline judge(isNew) {
  staleFresh = staleFresh || (fresh && needs && !isNew);
  servedForgotten = servedForgotten || (!fresh && needs && !isNew);
  oldBesideSettled = oldBesideSettled || (settled && !isNew)
}

/* The waiting requests are handed a read. */
inline judgeNext(isNew) {
  staleFresh = staleFresh || (nextFresh && !isNew);
  servedForgotten = servedForgotten || (nextLater && !isNew);
  nextFresh = false; nextLater = false
}

active proctype App() {
  byte sent = 0, fails = 0;
  bool fresh, needs, failed;
  do
  :: sent < NREQ ->                             /* get(fresh), as a request arrives */
     atomic {
       sent++;
       if
       :: fresh = true; age++; forgotNew = chain    /* a fresh request forgets, then asks */
       :: fresh = false
       fi;
       needs = (fresh -> chain : forgotNew);    /* it must be shown the change */
       if
       :: kept && (!AGES || keptAge == age) -> judge(keptNew)
       :: else ->
          if
          :: !running -> start()
#if !ONE_READ
          :: running -> twoReads = true         /* it starts a read of its own */
#endif
          :: running && (!AGES || runAge == age) ->
             oldError = oldError || runBad;
             runWaited = true;
#if STATE_FIRST
             judge(runNew)
#else
             staleFresh = staleFresh || (fresh && needs && !runNew);
             servedForgotten = servedForgotten || (!fresh && needs && !runNew)
#endif
          :: else ->                            /* a read under way, begun before the forgetting */
             next = true;
             nextFresh = nextFresh || (fresh && needs);
             nextLater = nextLater || (!fresh && needs)
          fi
       fi;
       fresh = false; needs = false
     }

  :: running && !runBad ->                      /* the read under way ends */
     atomic {
       if
       :: fails < FAILS -> fails++; failed = true
       :: failed = false
       fi;
       if
       :: failed && !CLEAR_ON_FAIL -> runBad = true
       :: else ->
          if
          :: !failed ->
             kept = true; keptAge = (KEEP_AGE -> runAge : age); keptNew = runNew;
             /* with STATE_FIRST=0, those who waited take the state now */
             oldBesideSettled = oldBesideSettled ||
               (!STATE_FIRST && runWaited && settled && !runNew)
          :: else -> skip                       /* its error goes to those who waited; nothing is kept */
          fi;
          running = false; runAge = 0; runNew = false; runWaited = false;
          if
          :: next && NEXT_AT_END -> next = false; start(); judgeNext(runNew)
          :: next && !NEXT_AT_END -> handing = true
          :: else -> skip
          fi
       fi;
       failed = false
     }

  :: handing ->                                 /* with NEXT_AT_END=0: a step later */
     atomic {
       handing = false; next = false;
       if
       :: running -> oldError = oldError || runBad; runWaited = true
       :: else -> start()
       fi;
       judgeNext(runNew)
     }

  :: !chain -> chain = true                     /* the transaction lands */

  :: chain && !settled ->                       /* the follower sees it: onSettled */
     atomic {
       settled = true;
       if
       :: FORGET_AT_SETTLE -> age++; forgotNew = true
       :: else -> skip
       fi
     }
  od
}
