/*
 * Gofurs del Sol Staking Fun: which rpc services the app asks, as a
 * person sets it under Settings, in Network Connection and in History
 * Providers. It goes from the browser that keeps the setting, through
 * the request that brings it, to the server that goes by it, and back.
 *
 * The code it follows: in the browser, app/staking/ui/local-settings.ts
 * (along, set, clear, clearings), app/staking/ui/change-turns.ts (take,
 * end), app/staking/ui/provider-changes.ts (change, keepList, ended, and
 * what it does with an answer) and app/staking/ui/rpc-dialog.ts
 * (keepOrder). On the server, lib/chain/chain-orders.ts (use, trim,
 * raiseFloor, stopWaiting), lib/chain/past-lists.ts (use, stopWaiting),
 * lib/chain/tx-tracker.ts (signed), lib/rpc/answer-slot.ts, and what
 * lib/staking/service.ts does once a transaction has settled.
 *
 * A step is what a page or the server runs between two awaits, or one
 * act of the browser's, of a person's or of an rpc endpoint's.
 *
 * A run plays one of three scenes, which share nothing:
 *
 * 1. The list of history providers, in a tab. The tab asks the server
 *    for changes of the list, and stores what comes of each. The person
 *    can clear the settings meanwhile. Each open tab runs by itself, so
 *    one is enough (clearedIsGone, laterMoveHolds, failedGoesBack,
 *    changeAnswered).
 * 2. Two browsers, whose requests each bring the setting of the person
 *    before it: an order of the endpoints, or a list of history
 *    providers. The server opens each one that a request brings. It keeps
 *    the order used last. It lets a list go with the last request that
 *    brought it: as the work for that is done, or before, once the request
 *    has waited too long or its browser is gone. The server may stop at
 *    any moment (drawnAsSet, goneWithLast, noneCutShort, stopReachesAll).
 * 3. A transaction that is prepared through the endpoints in one order,
 *    and signed once the person has set another, whose first endpoint
 *    may be behind. Then a read in the first order (preparedIsKnown,
 *    readSinceLanding).
 *
 * Each rule is needed. With CLEAR_COUNTS=0, a change asked for before
 * the settings were cleared is stored after it (clearedIsGone). With
 * LATEST_STORES=0, the answer to a move that a newer one replaced is
 * stored, also after the newer one was (laterMoveHolds). With
 * GOES_BACK=0, a row whose move failed stays where it was put
 * (failedGoesBack). With READ_WAITS=0, a read of the list drops the
 * answer to a change under way; with ONE_WAITS=0, a second change that
 * waits for a move takes the place of the first; with MAKES_NEXT=0, one
 * that waits is dropped as the move fails; with TELLS_BOTH=0, what comes
 * of that one is said in place of why the move failed: each time a
 * change ends without a word (changeAnswered).
 *
 * With PER_REQUEST=0, the server goes by the setting that it was sent
 * last, by whomever; with ASKS_ANEW=0, the page draws an answer in the
 * order before the person's latest (drawnAsSet). With GOES_WITH_LAST=0,
 * a list stays on the server after every request that brought it
 * (goneWithLast). With WAITS_FOR_LAST=0, a list goes with the first of
 * its requests that is over; with LEAVES_ONCE=0, a request that was over
 * before its work counts as two: each time the reads of the other request
 * end under it (noneCutShort). With KEEPS_USED=0, the server lets go of
 * an order that a request still uses; with ENDS_LET_GO=0, reads go on
 * through a list that it let go; with STOPS_LATER=0, one that is opened
 * after the stop is not told of it: each time the stop does not reach
 * what goes on (stopReachesAll).
 *
 * With SIGN_RAISES=0, a signed transaction is checked by an endpoint
 * that has not got as far as the block it was prepared from, and finds
 * it expired (preparedIsKnown). With RAISES_ALL=0, a settled transaction
 * binds the reads of its own order alone, and with LANDING_SEEN=0, only
 * as far as other reads had got: a read after it can show the chain from
 * before it (readSinceLanding).
 *
 * Its sizes are the smallest that show each of those: a tab with one
 * change under way and one that waits; two requests, and beside the
 * server's own setting one list, or two orders with one of them kept; two
 * endpoints, and three slots. Which list is set shows no race, and is left
 * out. So is a list that the browser refuses to store: the tab goes by it
 * all the same.
 *
 * Each property is a named LTL statement over a ghost flag that the step
 * breaking it sets. Check one by name:
 * npm run spec -- --model settings --property <name>.
 */

#ifndef CLEAR_COUNTS
#define CLEAR_COUNTS 1      /* 0: a clearing does not turn down a change asked for before it */
#endif
#ifndef LATEST_STORES
#define LATEST_STORES 1     /* 0: the answer to a move that a newer one replaced is stored */
#endif
#ifndef GOES_BACK
#define GOES_BACK 1         /* 0: a row whose move failed stays where it was put */
#endif
#ifndef READ_WAITS
#define READ_WAITS 1        /* 0: a read of the list takes the place of a change under way */
#endif
#ifndef ONE_WAITS
#define ONE_WAITS 1         /* 0: another change can be asked for while one waits for a move */
#endif
#ifndef MAKES_NEXT
#define MAKES_NEXT 1        /* 0: what waits for a move is dropped when the move fails */
#endif
#ifndef TELLS_BOTH
#define TELLS_BOTH 1        /* 0: what comes of that change is said in place of why the move failed */
#endif
#ifndef PER_REQUEST
#define PER_REQUEST 1       /* 0: the server goes by the setting it was sent last */
#endif
#ifndef ASKS_ANEW
#define ASKS_ANEW 1         /* 0: the page does not ask again as the person changes a setting */
#endif
#ifndef GOES_WITH_LAST
#define GOES_WITH_LAST 1    /* 0: a list stays after the last request that brought it */
#endif
#ifndef WAITS_FOR_LAST
#define WAITS_FOR_LAST 1    /* 0: a list goes with the first of its requests that is over */
#endif
#ifndef LEAVES_ONCE
#define LEAVES_ONCE 1       /* 0: a request leaves its list as it is over, and again as its work ends */
#endif
#ifndef KEEPS_USED
#define KEEPS_USED 1        /* 0: the server lets go of an order that a request still uses */
#endif
#ifndef ENDS_LET_GO
#define ENDS_LET_GO 1       /* 0: reads go on through a list the server let go */
#endif
#ifndef STOPS_LATER
#define STOPS_LATER 1       /* 0: one opened after the stop is not told of it */
#endif
#ifndef SIGN_RAISES
#define SIGN_RAISES 1       /* 0: a signed transaction is checked however far its endpoint has got */
#endif
#ifndef RAISES_ALL
#define RAISES_ALL 1        /* 0: a settled transaction binds the reads of its own order alone */
#endif
#ifndef LANDING_SEEN
#define LANDING_SEEN 1      /* 0: the slot a transaction landed in does not count as seen */
#endif

/* Scene 1: the change of the list of history providers under way */
#define NONE     0
#define MOVE     1          /* a row moved: a new order, which the server works out at once */
#define CHECK    2          /* any other: the server may check a provider first, for seconds */

/* Scene 2: what the server has open: orders of the endpoints, or lists of providers */
#define SHIPPED  0          /* the server's own: always open */
#define LIST     1          /* a list that a person set */
#define FREE     3          /* there is no request, and no work for one */

bool lists = false;         /* the scene plays the lists; else the orders */
bool isOpen[3];             /* those that people set, by their numbers */
byte recent = 0;            /* which of the two orders was used last */
byte through[2] = FREE;     /* what the work for each browser's request goes through */
bool isOver[2];             /* the request is over before its work, which still goes on */
bool loose[2];              /* the work goes on through one that was let go meanwhile */
byte lastSent = 0;          /* PER_REQUEST=0: what the server was sent last */
bool ending = false;        /* the app stops */

/* Scene 3: a transaction, prepared in the order A and signed in the order B */
#define A        0
#define B        1

byte tip = 0;               /* the chain's newest slot */
byte at[2];                 /* the slot each order's endpoint has got to */
byte own[2];                /* the newest slot a read in each order was answered from */
byte seen = 0;              /* the newest of either */
byte lowest = 0;            /* the slot that no read in any order may go behind */
byte landed = 0;            /* the slot the transaction landed in; 0 before */
bool settled = false;       /* the app has said so */

/* Ghosts: what went wrong */
bool remains, turned, unmade, vanished, wrong, stays, cut, missed, unknown, stale;

ltl clearedIsGone     { [] !remains }
ltl laterMoveHolds    { [] !turned }
ltl failedGoesBack    { [] !unmade }
ltl changeAnswered    { [] !vanished }
ltl drawnAsSet        { [] !wrong }
ltl goneWithLast      { [] !stays }
ltl noneCutShort      { [] !cut }
ltl stopReachesAll    { [] !missed }
ltl preparedIsKnown   { [] !unknown }
ltl readSinceLanding  { [] !stale }

/* ── Scene 1: the list of history providers, in a tab ─────────────── */

/* A change begins. */
inline asks(what) { way = what; since = false }

/* end(): the change under way is over, and the one that waited begins. */
inline over(made) {
  way = NONE; since = false; moved = false;
  if
  :: next != 0 && (made || MAKES_NEXT) -> way = CHECK; since = next == 2; owed = !made
  :: next != 0 && !(made || MAKES_NEXT) -> vanished = true
  :: else -> vanished = vanished || (owed && !TELLS_BOTH); owed = false     /* told, of both */
  fi;
  next = 0
}

/* The change is not made, and the person is told so. */
inline fails() {
  if
  :: GOES_BACK -> moved = false
  :: else -> skip
  fi;
  unmade = unmade || moved;
  over(false)
}

proctype Dialog() {
  byte way = NONE;          /* the change under way */
  bool since = false;       /* the settings were cleared since it was asked for */
  byte next = 0;            /* another change waits for the move; 2 when `since` is so of it */
  bool owed = false;        /* why a move failed is told with what comes of the change after it */
  bool moved = false;       /* the dialog shows an order that is not made */
  bool older = false;       /* the answer to a move that a newer one replaced is on its way */
  bool passed = false;      /* ghost: a later change was stored meanwhile */
  do
  :: atomic {                                       /* the person moves a row */
       way == NONE || (way == MOVE && next == 0) ->
       if
       :: way == MOVE -> older = true               /* the answer to the one before still comes */
       :: skip                                      /* or its request is ended */
       fi;
       asks(MOVE); moved = true
     }

  :: atomic { way == NONE -> asks(CHECK) }          /* adds or removes a provider, or sets a key */

  :: atomic {                                       /* the same, while a move is under way */
       way == MOVE && (next == 0 || !ONE_WAITS) ->
       vanished = vanished || next != 0;
       next = 1
     }

  :: atomic {                                       /* the server made the change: keepList() */
       way != NONE ->
       if
       :: !(CLEAR_COUNTS && since) ->
          remains = remains || since;
          passed = older;
          over(true)
       :: else -> fails()
       fi
     }

  :: atomic { way != NONE -> fails() }              /* it refused it, or does not answer */

  :: atomic {                                       /* the answer to a move that was replaced */
       older ->
       turned = turned || (passed && !LATEST_STORES);
       older = false; passed = false
     }

  :: atomic {                                       /* the list is read again */
       !READ_WAITS && way != NONE -> vanished = true; over(true)
     }

  :: atomic {                                       /* the person clears the settings */
       way != NONE ->
       since = true;
       if
       :: next != 0 -> next = 2
       :: else -> skip
       fi
     }
  od
}

/* ── Scene 2: requests, and what the server opens for them ────────── */

/* A request that brought it is under way. */
#define uses(o)  ((through[0] == o && !loose[0] && !isOver[0]) || \
                  (through[1] == o && !loose[1] && !isOver[1]))

/* The work for a request is over. */
inline ends(r) { through[r] = FREE; isOver[r] = false; loose[r] = false }

/* What it means for a request that its order, or its list, is let go. */
inline losesHold(r, o) {
  if
  :: through[r] == o ->
     cut = cut || (lists && !isOver[r]);
     if
     :: lists && ENDS_LET_GO -> ends(r)             /* its reads end, and its work with them */
     :: else -> loose[r] = true
     fi
  :: else -> skip
  fi
}

inline letGo(o) { isOpen[o] = false; losesHold(0, o); losesHold(1, o) }

/* Finds the order or the list, or opens it: orderOf(), open(). */
inline takes(o) {
  if
  :: o != SHIPPED && !isOpen[o] ->
     isOpen[o] = true;
     missed = missed || (ending && !STOPS_LATER)
  :: else -> skip
  fi;
  through[me] = o;
  if
  :: !lists && o != SHIPPED -> recent = o
  :: else -> skip
  fi
}

/* trim(): of the orders, the one used longest ago goes first. */
inline trims() {
  if
  :: !lists && isOpen[1] && isOpen[2] ->
     if
     :: !uses(3 - recent) || !KEEPS_USED -> letGo(3 - recent)
     :: uses(3 - recent) && KEEPS_USED && !uses(recent) -> letGo(recent)
     :: else -> skip
     fi
  :: else -> skip
  fi
}

/* leave(): a request needs its list no more. The last one lets it go. */
inline leaves() {
  if
  :: GOES_WITH_LAST && (!uses(LIST) || !WAITS_FOR_LAST) -> letGo(LIST)
  :: else -> skip
  fi;
  stays = stays || (isOpen[LIST] && !uses(LIST))
}

/* A browser, and its request: how the services stand, or a read of the chain */
proctype Browser(byte me) {
  byte brought = SHIPPED;   /* the setting that the request brought */
  bool changed = false;     /* the person has set another since */
  do
  :: atomic {                                       /* it asks, and the server takes the request */
       through[me] == FREE ->
       if :: brought = SHIPPED :: brought = LIST :: !lists -> brought = 2 fi;
       lastSent = (PER_REQUEST -> SHIPPED : brought);
       takes(brought)
     }
  :: atomic { through[me] != FREE && !isOver[me] && !changed -> changed = true }
  :: atomic {                                       /* it waited too long, or its browser is gone */
       lists && through[me] == LIST && !isOver[me] ->
       isOver[me] = true; brought = SHIPPED; changed = false;
       leaves()
     }
  :: atomic {                                       /* the work is over, and the answer arrives */
       through[me] != FREE ->
       if
       :: isOver[me] || (ASKS_ANEW && changed) -> skip          /* nobody waits for it: not drawn */
       :: else ->
          wrong = wrong || changed ||
                  (PER_REQUEST -> through[me] : lastSent) != brought
       fi;
       brought = SHIPPED; changed = false;
       if
       :: lists && through[me] == LIST && !isOver[me] -> ends(me); leaves()
       :: lists && isOver[me] ->                    /* it has left its list already */
          ends(me);
          if
          :: !LEAVES_ONCE && uses(LIST) -> letGo(LIST)          /* taken for the other request */
          :: else -> skip
          fi
       :: else -> ends(me); trims()
       fi
     }
  od
}

/* stopWaiting(): each that is open is told, and so ends what goes on through it. */
proctype Stop() {
  atomic { ending = true; missed = missed || loose[0] || loose[1] }
}

/* ── Scene 3: a transaction, and a read in another order ──────────── */

#define atLeast(o)  (at[o] >= lowest && at[o] >= own[o])

/* A confirmed answer in an order. */
inline answers(o) {
  own[o] = at[o];
  if
  :: at[o] > seen -> seen = at[o]
  :: else -> skip
  fi
}

/* The endpoints get on, each at its own pace. */
proctype Endpoints() {
  do
  :: atomic { at[A] < tip -> at[A]++ }
  :: atomic { at[B] < tip -> at[B]++ }
  od
}

proctype Transaction() {
  byte from = 0;
  atomic { from = at[A]; answers(A) };              /* prepared, from a block that the endpoint has */
  atomic {                                          /* signed: the person has set another order */
    if
    :: SIGN_RAISES -> lowest = seen
    :: else -> skip
    fi
  };
  atomic { atLeast(B) -> unknown = at[B] < from; from = 0; answers(B) };  /* checked, and sent */
  atomic { tip = 2; landed = 2 };                   /* it lands in the next block */
  atomic {                                          /* an endpoint says so, and it settles */
    at[B] == landed ->
    if
    :: LANDING_SEEN -> seen = landed
    :: else -> skip
    fi;
    if
    :: RAISES_ALL -> lowest = seen
    :: else -> skip
    fi;
    settled = true
  }
}

/* The page reads again as it hears of it: here in the other order. */
proctype Reader() {
  atomic { settled && atLeast(A) -> stale = at[A] < landed }
}

init {
  atomic {
    if
    :: run Dialog()
    :: if :: lists = true :: skip fi;
       run Browser(0); run Browser(1); run Stop()
    :: tip = 1; run Endpoints(); run Transaction(); run Reader()
    fi
  }
}
