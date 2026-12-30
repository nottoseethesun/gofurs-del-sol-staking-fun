/*
 * Gofurs del Sol Staking Fun: the stored history, one of the four values
 * that the page keeps in its browser, each under a key of its own. Here
 * it is under two tabs that store it and delete it at any moment. Each
 * tab runs by itself: the storage is all that the two have in common.
 *
 * The code it follows: app/staking/ui/kept-past.ts (allow, keep, forget)
 * and lib/ui/browser-store.ts (read, write, clear).
 *
 * A step is what a page runs between two awaits, or one act of the
 * browser's. The page waits once: for the app's answer to a read of the
 * past, which brings along what is worth storing. It asks whether or not
 * it may store. It is allowed to store, asks, deletes what is stored, and
 * is opened again at any moment, any number of times.
 *
 * A browser can run each tab in a process with a copy of the storage of
 * its own. So a page may be shown the old value for a moment after the
 * other tab changed it, and may write in that moment.
 *
 * A reading of the chain's past is a number: 1 is older than 2. The
 * stored value holds several pasts, each kept by the same rule, so one
 * stands for them all. The app may give either reading: one that was
 * started again can hold an older one than the storage does. A write
 * that the browser refuses changes nothing, and is left out. So is the
 * dialog that shows what is stored, since no write goes by it.
 *
 * Each rule is needed. With ASKS_FIRST=0, the page stores before the
 * person has let it (consentFirst). With CHECK_AT_WRITE=0, it looks at
 * whether it may store only as it asks the app, and a deletion made
 * while it waits does not stop the write (stoppedStays). With
 * READ_AT_WRITE=0, it stores over what it last knew, without reading the
 * storage again, and so over what the other tab has stored since
 * (newerStays).
 *
 * By design, a deletion stops only the page that it was made in. Another
 * open tab can store the history again.
 *
 * What no rule of the page's closes: two writes that cross. A page can
 * put an older reading over a newer one that its browser does not show
 * it yet. So newerStays speaks of what a page can see. It costs the next
 * visit a longer read, and nothing else.
 *
 * Its size is two pages, one that stores while the other does. Nothing
 * is counted, so a search covers any number of reads, deletions and
 * openings.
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

/* Whether a page may store */
#define WAITS    0          /* the person has not let it yet */
#define STORES   1
#define STOPPED  2          /* the person deleted the stored history in it */

byte stored = 0;            /* the reading the browser holds; 0 for none */

/* Ghosts: what went wrong */
bool early, late, older;

ltl consentFirst  { [] !early }
ltl stoppedStays  { [] !late }
ltl newerStays    { [] !older }

#define may    (leave == STORES || (!ASKS_FIRST && leave == WAITS))

/* A tab, and the page open in it */
proctype Page() {
  byte leave = WAITS;
  byte held = stored;       /* what the storage held when it last read or wrote it */
  byte sees = stored;       /* what the browser shows it of the storage */
  byte answer = 0;          /* the app's answer on its way: the reading it gives */
  do
  :: atomic { leave == WAITS -> leave = STORES }    /* allow(): the person lets it */

  :: atomic {                                       /* it asks the app for the past */
       answer == 0 && (may || CHECK_AT_WRITE) ->
       if :: answer = 1 :: answer = 2 fi
     }

  :: atomic {                                       /* keep(): the answer arrives */
       answer != 0 ->
       if
       :: (may || !CHECK_AT_WRITE) && READ_AT_WRITE -> held = sees
       :: else -> skip
       fi;
       if
       :: (may || !CHECK_AT_WRITE) && answer > held ->
          early = early || leave == WAITS;
          late = late || leave == STOPPED;
          older = older || answer < sees;
          stored = answer; held = answer; sees = answer
       :: else -> skip
       fi;
       answer = 0
     }

  :: atomic {                                       /* forget(): the person deletes it */
       sees != 0 ->
       stored = 0; held = 0; sees = 0; leave = STOPPED
     }

  :: atomic { sees != stored -> sees = stored }     /* the browser shows it the other page's change */

  :: atomic {                                       /* the page is reloaded, or opened again */
       leave != WAITS ->
       leave = WAITS; held = stored; sees = stored; answer = 0
     }
  od
}

init {
  atomic {
    if
    :: stored = 1                                   /* an earlier visit stored a history */
    :: skip
    fi;
    run Page(); run Page()
  }
}
