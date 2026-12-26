/*
 * Gofurs del Sol Staking Fun: one wallet's transactions, as the app's server
 * tracks them: prepared from two browser tabs at once, signed or
 * declined in the wallet, the signed bytes posted twice, and settled by
 * the chain.
 *
 * The code it follows: lib/staking/service.ts (prepare: its first
 * check, then the chain reads and the build, then open) and
 * lib/chain/tx-tracker.ts (open, signed, declined, and onSettled, which
 * the follower calls).
 *
 * A step is what Node runs between two awaits. prepare is two steps: its
 * first check, and open, with the chain reads and the build between
 * them. signed, declined and the follower's settling are one step each.
 *
 * A transaction is waiting (awaiting-signature), sending, settled
 * (landed, failed or expired: the model tells none of the three apart),
 * declined or replaced. The last three are its end.
 *
 * Each rule is needed. With OPEN_CHECKS=0, open registers a transaction
 * without looking for one on its way, so only prepare's first check
 * stands, and a signature that arrives during the build puts two on
 * their way (oneOnItsWay). With REPLACES=0, open leaves the wallet's
 * waiting transaction as it is, so both can be signed (oneOnItsWay,
 * latestKnowsSending). With SIGN_WAITING=0, signed takes a transaction
 * in any state, a replaced one too (endedStays, latestKnowsSending).
 * With DECLINE_WAITING=0, a late "declined" ends a transaction that is
 * on its way (declineSparesSent), or one that has ended (endedStays).
 * With SAME_ONCE=0, the signed bytes arriving again start a second
 * follower (oneFollower).
 *
 * Its sizes are the smallest that show each of those: two tabs, each
 * preparing one transaction, whose signed bytes are posted twice, and
 * which is declined once, at any moment after it is prepared.
 *
 * Each property is a named LTL claim over a ghost flag that the step
 * breaking it sets. Check one by name:
 * npm run spec -- --model transaction --property <name>.
 */

#ifndef OPEN_CHECKS
#define OPEN_CHECKS 1       /* 0: open registers without looking for one on its way */
#endif
#ifndef REPLACES
#define REPLACES 1          /* 0: open leaves the wallet's waiting transaction as it is */
#endif
#ifndef SIGN_WAITING
#define SIGN_WAITING 1      /* 0: signed takes a transaction in any state */
#endif
#ifndef DECLINE_WAITING
#define DECLINE_WAITING 1   /* 0: declined ends a transaction in any state */
#endif
#ifndef SAME_ONCE
#define SAME_ONCE 1         /* 0: the same signed bytes again start another follower */
#endif

#define NT       2          /* transactions: one from each tab */
#define NO       255

#define NONE     0
#define WAITING  1          /* awaiting-signature */
#define SENDING  2
#define SETTLED  3          /* landed, failed or expired */
#define DECLINED 4
#define REPLACED 5

byte state[NT];
byte latest = NO;           /* latestOf: the wallet's latest transaction */
bool followed[NT];          /* ghost: a follower was started for it */

#define ended(i)  (state[i] == SETTLED || state[i] == DECLINED || state[i] == REPLACED)
#define onItsWay  (latest != NO && state[latest] == SENDING)
#define other(i)  (1 - i)

/* Ghosts: what went wrong */
bool twoSending, endedChanged, undone, twoFollowers, unseen;

ltl oneOnItsWay        { [] !twoSending }
ltl endedStays         { [] !endedChanged }
ltl declineSparesSent  { [] !undone }
ltl oneFollower        { [] !twoFollowers }
ltl latestKnowsSending { [] !unseen }

/* The follower: it settles the transaction once, while it is sending. */
proctype Follower(byte i) {
  atomic {
    if
    :: state[i] == SENDING -> state[i] = SETTLED
    :: else -> skip
    fi;
    i = 0
  }
}

/* start(): one follower for a transaction. */
inline follow(i) {
  twoFollowers = twoFollowers || followed[i];
  followed[i] = true;
  run Follower(i)
}

/* signed(): the page posts the bytes the wallet signed. */
proctype Signed(byte i) {
  atomic {
    if
    :: state[i] == WAITING || !SIGN_WAITING ->
       endedChanged = endedChanged || ended(i);
       twoSending = twoSending || state[other(i)] == SENDING;
       unseen = unseen || latest != i;
       state[i] = SENDING;
       follow(i)
    :: else ->
       if
       :: !SAME_ONCE && followed[i] -> follow(i)
       :: else -> skip                          /* the same answer, or a refusal */
       fi
    fi;
    i = 0
  }
}

/* declined(): the page posts that the person said no in the wallet. */
proctype Declined(byte i) {
  atomic {
    if
    :: state[i] == WAITING -> state[i] = DECLINED
    :: state[i] != WAITING && !DECLINE_WAITING ->
       undone = undone || state[i] == SENDING;
       endedChanged = endedChanged || ended(i);
       state[i] = DECLINED
    :: else -> skip
    fi;
    i = 0
  }
}

/* A tab: prepare(), then whatever the wallet and the page send. */
proctype Tab(byte me) {
  if                                            /* prepare's first check */
  :: atomic { onItsWay -> me = 0; goto refused }
  :: atomic { !onItsWay -> skip }
  fi;
  atomic {                                      /* open(), after the chain reads and the build */
    if
    :: OPEN_CHECKS && onItsWay -> me = 0; goto refused
    :: else ->
       if
       :: REPLACES && latest != NO && state[latest] == WAITING ->
          state[latest] = REPLACED
       :: else -> skip
       fi;
       state[me] = WAITING; latest = me;
       run Signed(me); run Signed(me); run Declined(me);
       me = 0
    fi
  };
refused:
  skip
}

init {
  atomic { run Tab(0); run Tab(1) }
}
