/*
 * Gofurs del Sol Staking Fun: the stored history, the one value the
 * page keeps in its browser, under two tabs that store it and delete it
 * at any moment.
 *
 * The code it follows: app/staking/ui/kept-past.ts (allow, keep, take,
 * readAgain, facts, forget, hearDeletion) and lib/ui/browser-store.ts
 * (read, write, clear, onCleared).
 *
 * A step is what a page runs between two awaits, or one act of the
 * browser's. The page waits once: for the app's answer to what is worth
 * storing. It is allowed to store, asks, looks at what is stored,
 * deletes it, and is opened again at any moment, any number of times.
 *
 * What a tab does reaches the other late, and in two steps. A browser
 * can run each tab in a process with a copy of the storage of its own.
 * So a page may be shown the old value for a moment after the other tab
 * changed it, and may write in that moment. The browser's news of a
 * deletion, its storage event, comes later still. A page hears only of
 * the deletions made while it is open.
 *
 * A reading of the chain's past is a number: 1 is older than 2. The
 * stored value holds several pasts, each kept by the same rule, so one
 * stands for them all. The app may give either reading: one that was
 * started again can hold an older one than the storage does. A write
 * that the browser refuses changes nothing, and is left out.
 *
 * Each rule is needed. With ASKS_FIRST=0, the page stores before the
 * person has let it (consentFirst). With CHECK_AT_WRITE=0, it looks at
 * whether it may store only as it asks the app, and a deletion made or
 * heard of while it waits does not stop the write (stoppedStays,
 * goneNotPutBack, deletedIsGone). With READ_AT_WRITE=0, it stores over
 * what it last knew, without reading the storage again (newerStays,
 * goneNotPutBack). With EMPTY_STOPS=0, a stored history found gone, with
 * no news of it yet, does not stop it (goneNotPutBack). With
 * HELD_ONLY=0, an empty storage counts as a deletion to a page that
 * never found anything there, so the first visit stores nothing
 * (stopNeedsDeletion). With TAKES_BACK=0, a write that crossed a
 * deletion stays, though every page says that the history was deleted
 * (deletedIsGone). With STOP_ENDS=0, a page opened again is still
 * stopped (stopNeedsDeletion).
 *
 * What no rule of the page's can close: two writes that cross. A page
 * can put an older reading over a newer one that its browser does not
 * show it yet. So newerStays speaks of what a page can see. It costs the
 * next visit a longer read, and nothing else.
 *
 * Its size is two pages, one that deletes while the other stores.
 * Nothing is counted, so a search covers any number of reads, deletions
 * and openings.
 *
 * Each property is a named LTL claim over a ghost flag that the step
 * breaking it sets. Check one by name:
 * npm run spec -- --model stored-history --property <name>.
 */

#ifndef ASKS_FIRST
#define ASKS_FIRST 1        /* 0: the page stores before the person lets it */
#endif
#ifndef CHECK_AT_WRITE
#define CHECK_AT_WRITE 1    /* 0: whether it may store is looked at only as it asks the app */
#endif
#ifndef READ_AT_WRITE
#define READ_AT_WRITE 1     /* 0: it stores over what it last knew, and does not read again */
#endif
#ifndef EMPTY_STOPS
#define EMPTY_STOPS 1       /* 0: a stored history found gone does not stop it */
#endif
#ifndef HELD_ONLY
#define HELD_ONLY 1         /* 0: an empty storage always counts as a deletion */
#endif
#ifndef TAKES_BACK
#define TAKES_BACK 1        /* 0: what it wrote before it heard of a deletion stays */
#endif
#ifndef STOP_ENDS
#define STOP_ENDS 1         /* 0: a page opened again is still stopped */
#endif

/* Whether a page may store */
#define WAITS    0          /* the person has not let it yet */
#define STORES   1
#define STOPPED  2          /* the stored history was deleted */

/* A deletion of the other page's that a page has not heard of */
#define NONE     0
#define COMING   1          /* the browser still shows it the old value */
#define SHOWN    2          /* it is shown the deletion; the news is still to come */

byte stored = 0;            /* the reading the browser holds; 0 for none */
byte news[2];               /* for each page: NONE, COMING or SHOWN */

bool unopened = false;      /* ghost: no page was opened since the last deletion */

/* Ghosts: what went wrong */
bool early, late, older, putBack, remains, needless;

ltl consentFirst      { [] !early }
ltl stoppedStays      { [] !late }
ltl newerStays        { [] !older }
ltl goneNotPutBack    { [] !putBack }
ltl deletedIsGone     { [] !remains }
ltl stopNeedsDeletion { [] !needless }

#define other  (1 - me)
#define may    (leave == STORES || (!ASKS_FIRST && leave == WAITS))

/* The page is shown the storage as it is now, or as it has just made it. */
inline shown() {
  if
  :: news[me] == COMING -> news[me] = SHOWN
  :: else -> skip
  fi
}

/* The page removes the stored value: the other page is to hear of it. */
inline remove() {
  if
  :: stored != 0 -> stored = 0; news[other] = COMING; unopened = true
  :: else -> skip                               /* gone already: there is no news */
  fi;
  sees = 0; mine = false; shown()
}

/* stopKeeping() */
inline stop() { leave = STOPPED; held = 0 }

/* readAgain() */
inline readAgain() {
  if
  :: EMPTY_STOPS && sees == 0 && (held != 0 || !HELD_ONLY) ->
     needless = needless || (leave != STOPPED && news[me] == NONE);
     stop()
  :: else -> held = sees
  fi
}

/* A tab, and the page open in it */
proctype Page(byte me) {
  byte leave = WAITS;
  byte held = stored;       /* what the storage held when it last read or wrote it */
  byte sees = stored;       /* what the browser shows it of the storage */
  bool mine = false;        /* that is its own last write */
  byte answer = 0;          /* the app's answer on its way: the reading it gives */
  bool had = false;
  do
  :: atomic { leave == WAITS -> leave = STORES }    /* allow(): the person lets it */

  :: atomic {                                       /* keep(): a read ended, so it asks the app */
       answer == 0 && may ->
       if :: answer = 1 :: answer = 2 fi
     }

  :: atomic {                                       /* take(): the answer arrives */
       answer != 0 ->
       had = held != 0;
       if
       :: READ_AT_WRITE -> readAgain()
       :: else -> skip
       fi;
       if
       :: (may || !CHECK_AT_WRITE) && answer > held ->
          early = early || leave == WAITS;
          late = late || leave == STOPPED;
          older = older || answer < sees;
          putBack = putBack || (had && sees == 0);
          stored = answer; held = answer; sees = answer; mine = true; shown()
       :: else -> skip
       fi;
       answer = 0; had = false
     }

  :: atomic { sees != held -> readAgain() }         /* facts(): the person looks at what is stored */

  :: atomic { sees != 0 -> remove(); stop() }       /* forget(): the person deletes it */

  :: atomic {                                       /* the browser shows it the other page's change */
       sees != stored || news[me] == COMING ->
       sees = stored; mine = false; shown()
     }

  :: atomic {                                       /* hearDeletion(): the news arrives */
       news[me] == SHOWN ->
       news[me] = NONE;
       if
       :: TAKES_BACK && mine -> remove()
       :: else -> skip
       fi;
       stop();
       remains = remains || (unopened && news[other] == NONE && stored != 0)
     }

  :: atomic {                                       /* the page is reloaded, or opened again */
       true ->
       if
       :: STOP_ENDS || leave != STOPPED -> leave = WAITS
       :: else -> needless = true
       fi;
       held = stored; sees = stored; mine = false; answer = 0;
       news[me] = NONE; unopened = false
     }
  od
}

init {
  atomic {
    if
    :: stored = 1                                   /* an earlier visit stored a history */
    :: skip
    fi;
    run Page(0); run Page(1)
  }
}
