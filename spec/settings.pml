/*
 * Gofurs del Sol Staking Fun: which rpc services the app asks, as a
 * person sets it under Settings, in Network Connection and in History
 * Providers. It goes from the browser that keeps the setting, through
 * the request that brings it, to the server that goes by it, and back.
 *
 * The code it follows: in the browser, app/staking/ui/local-settings.ts
 * (along, set, replaceList, clear, and the news of a clearing),
 * app/staking/ui/change-turns.ts (take, end),
 * app/staking/ui/providers-dialog.ts (change, keepList, and what it does
 * with an answer) and app/staking/ui/rpc-dialog.ts (keepOrder). On the
 * server, lib/chain/chain-orders.ts (use, trim, raiseFloor, stopWaiting),
 * lib/chain/past-lists.ts (use, makeRoomFor, stopWaiting),
 * lib/chain/tx-tracker.ts (signed), lib/rpc/answer-slot.ts, and what
 * lib/staking/service.ts does once a transaction has settled.
 *
 * A step is what a page or the server runs between two awaits, or one
 * act of the browser's, of a person's or of an rpc endpoint's.
 *
 * A run plays one of three scenes, which share nothing:
 *
 * 1. The list of history providers, in two tabs of a browser. One tab
 *    asks the server for changes of the list, stores what comes of each,
 *    and clears the settings. The other sets and clears them too. What
 *    it does reaches the first late, and in two steps, as in
 *    stored-history.pml: the browser shows it, and then tells of a
 *    clearing (otherTabStays, clearedIsGone, laterMoveHolds,
 *    failedGoesBack, changeAnswered).
 * 2. Two browsers, whose requests each bring the setting of the person
 *    before it: an order of the endpoints, or a list of history
 *    providers. The server opens each one that a request brings, keeps
 *    the one used last, and may stop at any moment (drawnAsSet,
 *    stopReachesAll).
 * 3. A transaction that is prepared through the endpoints in one order,
 *    and signed once the person has set another, whose first endpoint
 *    may be behind. Then a read in the first order (preparedIsKnown,
 *    readSinceLanding).
 *
 * Each rule is needed. With OVER_SAME=0, a changed list is stored over
 * one that the other tab set meanwhile (otherTabStays). With
 * CLEAR_COUNTS=0, a change asked for before a clearing is stored after
 * it, and with TAKES_BACK=0, one that was stored as the clearing
 * crossed it stays (clearedIsGone). With LATEST_STORES=0, the answer to
 * a move that a newer one replaced is stored, and the newer one is then
 * turned down for it (laterMoveHolds). With GOES_BACK=0, a row whose
 * move failed stays where it was put (failedGoesBack). With
 * READ_WAITS=0, a read of the list drops the answer to a change under
 * way; with ONE_WAITS=0, a second change that waits for a move takes the
 * place of the first; with MAKES_NEXT=0, one that waits is dropped as
 * the move fails: each time without a word (changeAnswered).
 *
 * With PER_REQUEST=0, the server goes by the setting that it was sent
 * last, by whomever; with ASKS_ANEW=0, the page draws an answer in the
 * order before the person's latest (drawnAsSet). With KEEPS_USED=0, the
 * server lets go of an order that a request still uses; with
 * ENDS_LET_GO=0, reads go on through a list that it let go; with
 * STOPS_LATER=0, one that is opened after the stop is not told of it:
 * each time the stop does not reach what goes on (stopReachesAll).
 *
 * With SIGN_RAISES=0, a signed transaction is checked by an endpoint
 * that has not got as far as the block it was prepared from, and finds
 * it expired (preparedIsKnown). With RAISES_ALL=0, a settled transaction
 * binds the reads of its own order alone, and with LANDING_SEEN=0, only
 * as far as other reads had got: a read after it can show the chain from
 * before it (readSinceLanding).
 *
 * What no rule of the app's can close: two writes that cross. The
 * browser holds all the settings as one value, so a tab can store a
 * change over another tab's that its browser does not show it yet. So
 * otherTabStays speaks of what a tab can see. A read of the past that
 * was on its way as the list was changed can also reach the server after
 * the change, and open the list before it once more, for that read.
 *
 * Its sizes are the smallest that show each of those: two tabs, one of
 * them with one change under way and one that waits; two requests, two
 * settings beside the server's own, and one of them kept; two endpoints,
 * and three slots. A list is only set or not, since two lists show no
 * race that one does not. A write that the browser refuses is left out.
 *
 * Each property is a named LTL claim over a ghost flag that the step
 * breaking it sets. Check one by name:
 * npm run spec -- --model settings --property <name>.
 */

#ifndef OVER_SAME
#define OVER_SAME 1         /* 0: a changed list is stored whatever list is set by then */
#endif
#ifndef CLEAR_COUNTS
#define CLEAR_COUNTS 1      /* 0: a clearing does not turn down a change asked for before it */
#endif
#ifndef TAKES_BACK
#define TAKES_BACK 1        /* 0: what a tab stored before it heard of a clearing stays */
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
#ifndef PER_REQUEST
#define PER_REQUEST 1       /* 0: the server goes by the setting it was sent last */
#endif
#ifndef ASKS_ANEW
#define ASKS_ANEW 1         /* 0: the page does not ask again as the person changes a setting */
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

/* Scene 1: what the browser stores of the settings */
#define NOTHING  0
#define OTHERS   1          /* another setting, and no list of history providers */
#define LIST     2          /* a list of history providers, with or without another setting */

/* The change of the list under way */
#define NONE     0
#define MOVE     1          /* a row moved: a new order, which the server works out at once */
#define CHECK    2          /* any other: the server may check a provider first, for seconds */

/* A clearing in the other tab that this one has not heard of */
#define COMING   1          /* the browser still shows it the old value */
#define SHOWN    2          /* it is shown the clearing; the news is still to come */

byte stored = NOTHING;      /* what the browser holds */
byte news = NONE;           /* NONE, COMING or SHOWN */
bool before = false;        /* ghost: a clearing came after the change under way was asked for */
bool nextBefore = false;    /* ghost: and after the one that waits was */
bool old = false;           /* ghost: what is stored is from before the last clearing */

/* Scene 2: what the server keeps open: orders of the endpoints, or lists of providers */
#define SHIPPED  0          /* the server's own: always open */
#define ENDED    3          /* the request's read was ended, with a word to try again */
#define FREE     4          /* there is no request */

bool lists = false;         /* the scene plays the lists; else the orders */
bool isOpen[3];             /* the two that people set, by their numbers */
byte recent = 0;            /* which of the two was used last */
byte through[2] = FREE;     /* what each browser's request is answered through */
bool loose[2];              /* it was let go meanwhile */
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
bool undone, remains, turned, unmade, vanished, wrong, missed, unknown, stale;

ltl otherTabStays     { [] !undone }
ltl clearedIsGone     { [] !remains }
ltl laterMoveHolds    { [] !turned }
ltl failedGoesBack    { [] !unmade }
ltl changeAnswered    { [] !vanished }
ltl drawnAsSet        { [] !wrong }
ltl stopReachesAll    { [] !missed }
ltl preparedIsKnown   { [] !unknown }
ltl readSinceLanding  { [] !stale }

/* ── Scene 1: the list of history providers, in a tab ─────────────── */

#define listed(v)  ((v) == LIST)

/* The tab is shown the storage as it is now, or as it has just made it. */
inline shown() {
  if
  :: news == COMING -> news = SHOWN
  :: else -> skip
  fi
}

/* A change begins: its request brings the list that is set. */
inline asks(what) { way = what; from = listed(sees); since = false; before = false }

/* end(): the change under way is over, and the one that waited begins. */
inline over(made) {
  way = NONE; from = false; since = false; before = false; self = false; moved = false;
  if
  :: next != 0 && (made || MAKES_NEXT) ->
     way = CHECK; from = listed(sees); since = next == 2; before = nextBefore
  :: next != 0 && !(made || MAKES_NEXT) -> vanished = true
  :: else -> skip
  fi;
  next = 0; nextBefore = false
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

/* The browser stores the list that came of the change. */
inline store() {
  undone = undone || listed(sees) != from;
  old = before || news == COMING;
  stored = LIST; sees = LIST; mine = true; shown();
  remains = remains || (old && news == NONE)
}

proctype Dialog() {
  byte sees = stored;       /* what the browser shows the tab of the storage */
  bool mine = false;        /* that is the tab's own last write */
  byte way = NONE;          /* the change under way */
  bool from = false;        /* whether a list was set as it was asked for */
  bool since = false;       /* the tab has cleared the settings since, or heard of it */
  byte next = 0;            /* another change waits for the move; 2 when `since` is so of it */
  bool moved = false;       /* the dialog shows an order that is not made */
  bool older = false;       /* a move was replaced as its answer came in */
  bool self = false;        /* ghost: that answer was stored */
  do
  :: atomic {                                       /* the person moves a row */
       way == NONE || (way == MOVE && next == 0) ->
       if
       :: way == MOVE -> older = true               /* the answer is in already */
       :: skip                                      /* or its request is ended */
       fi;
       asks(MOVE); moved = true
     }

  :: atomic { way == NONE -> asks(CHECK) }          /* adds or removes a provider, or sets a key */

  :: atomic {                                       /* the same, while a move is under way */
       way == MOVE && (next == 0 || !ONE_WAITS) ->
       vanished = vanished || next != 0;
       next = 1; nextBefore = false
     }

  :: atomic {                                       /* the server made the change: keepList() */
       way != NONE ->
       if
       :: (!OVER_SAME || listed(sees) == from) && !(CLEAR_COUNTS && since) ->
          store(); over(true)
       :: else -> turned = turned || self; fails()
       fi
     }

  :: atomic { way != NONE -> fails() }              /* it refused it, or does not answer */

  :: atomic {                                       /* the answer to a move that was replaced */
       older ->
       older = false;
       if
       :: !LATEST_STORES && way != NONE && listed(sees) == from && !since ->
          store(); self = true
       :: else -> skip
       fi
     }

  :: atomic {                                       /* the list is read again */
       !READ_WAITS && way != NONE -> vanished = true; over(true)
     }

  :: atomic { sees == NOTHING -> stored = OTHERS; sees = OTHERS; mine = true; old = false }
                                                    /* the person sets something else */

  :: atomic {                                       /* the person clears the settings */
       sees != NOTHING ->
       stored = NOTHING; sees = NOTHING; mine = false; old = false; shown();
       since = way != NONE; before = way != NONE;
       if
       :: next != 0 -> next = 2; nextBefore = true
       :: else -> skip
       fi
     }

  :: atomic {                                       /* the browser shows it the other tab's change */
       sees != stored || news == COMING -> sees = stored; mine = false; shown()
     }

  :: atomic {                                       /* the news of the other tab's clearing */
       news == SHOWN ->
       news = NONE; since = way != NONE;
       if
       :: next != 0 -> next = 2
       :: else -> skip
       fi;
       if
       :: TAKES_BACK && mine -> stored = NOTHING; sees = NOTHING; mine = false; old = false
       :: else -> skip
       fi;
       remains = remains || old
     }
  od
}

/* Another tab of the browser: it acts again once its last news is heard. */
proctype OtherTab() {
  do
  :: atomic { news == NONE && stored != LIST -> stored = LIST }
  :: atomic {
       news == NONE && stored != NOTHING ->
       stored = NOTHING; news = COMING; old = false; before = true; nextBefore = true
     }
  od
}

/* ── Scene 2: requests, and what the server opens for them ────────── */

#define uses(o)  ((through[0] == o && !loose[0]) || (through[1] == o && !loose[1]))

/* What it means for a request that its order, or its list, is let go. */
inline losesHold(r, o) {
  if
  :: through[r] == o && lists && ENDS_LET_GO -> through[r] = ENDED; loose[r] = false
  :: through[r] == o && !(lists && ENDS_LET_GO) -> loose[r] = true
  :: else -> skip
  fi
}

inline letGo(o) { isOpen[o] = false; losesHold(0, o); losesHold(1, o) }

/* Finds the order or the list, or opens it: orderOf(), open(). */
inline takes(o) {
  if
  :: o != SHIPPED && !isOpen[o] ->
     isOpen[o] = true;
     missed = missed || (ending && !STOPS_LATER);
     if
     :: lists && isOpen[3 - o] -> letGo(3 - o)      /* makeRoomFor() */
     :: else -> skip
     fi
  :: else -> skip
  fi;
  through[me] = o; loose[me] = false;
  if
  :: o != SHIPPED -> recent = o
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

/* A browser, and its request: how the services stand, or a read of the chain */
proctype Browser(byte me) {
  byte brought = SHIPPED;   /* the setting that the request brought */
  bool changed = false;     /* the person has set another since */
  do
  :: atomic {                                       /* it asks, and the server takes the request */
       through[me] == FREE ->
       if :: brought = SHIPPED :: brought = 1 :: brought = 2 fi;
       lastSent = brought;
       takes(brought)
     }
  :: atomic { through[me] != FREE && !changed -> changed = true }
  :: atomic {                                       /* the work is over, and the answer arrives */
       through[me] != FREE ->
       if
       :: ASKS_ANEW && changed -> skip              /* the page has asked again: not drawn */
       :: through[me] == ENDED && !(ASKS_ANEW && changed) -> skip
       :: else ->
          wrong = wrong || changed ||
                  (PER_REQUEST -> through[me] : lastSent) != brought
       fi;
       through[me] = FREE; loose[me] = false; brought = SHIPPED; changed = false;
       trims()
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
    :: if :: stored = OTHERS :: stored = LIST :: skip fi;
       run Dialog(); run OtherTab()
    :: if :: lists = true :: skip fi;
       run Browser(0); run Browser(1); run Stop()
    :: tip = 1; run Endpoints(); run Transaction(); run Reader()
    fi
  }
}
