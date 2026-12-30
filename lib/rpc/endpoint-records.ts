/**
 * What the app knows of its rpc endpoints, whichever decider found it
 * out.
 *
 * Several rpc deciders can ask the same endpoints, each in an order of
 * its own (`lib/chain/chain-orders.ts`). What is so of an endpoint is so
 * for every one of them, and is kept here once:
 *
 * - the turns at it, paced by its limits (`lanes.ts`);
 * - the rest it asked for with a rate limit (`rests.ts`);
 * - the highest slot that its checks have read;
 * - what was found wrong with it when it was last asked;
 * - whether it serves another network;
 *
 * and the highest slot any of them has answered from. The clock that all
 * of these times are read from is here too.
 *
 * What a decider decides is its own, and is not here: which endpoint it
 * uses, how many of its requests failed, its hold, and the slot its
 * reads must not go behind. One endpoint is often a moment ahead of
 * another, and that is no fault of the other.
 *
 * Endpoints are named by their id, a hash of their URL
 * (`endpoint.ts`). So no record holds a key.
 *
 * An endpoint that a person named can say anything, such as a slot that
 * the network has yet to reach. So a list with one in it has records of
 * its own ({@link recordsBeside}), which go with the list.
 *
 * @module
 */
import type { SlotReading } from "./health.ts";
import { createLanes, type Lanes, type QueueClock } from "./lanes.ts";
import { createRests, type RestSettings, type Rests } from "./rests.ts";

/** How each endpoint was found to stand, by its id. */
export interface EndpointStanding {
  /**
   * What was found wrong with an endpoint when it was last checked, or
   * left: `null` for nothing. It has no entry before its first check.
   */
  readonly wrong: Map<string, string | null>;
  /** The genesis hash of each endpoint that serves another network. */
  readonly excluded: Map<string, string>;
}

/** What is known of the endpoints. */
export interface EndpointRecords {
  /** The clock and timers of whoever shares the records. */
  readonly clock: QueueClock;
  /** The turns at each endpoint. */
  readonly lanes: Lanes;
  /** The rest each endpoint asked for. */
  readonly rests: Rests;
  /** The highest slot each endpoint has shown a check, by its id. */
  readonly readings: Map<string, SlotReading>;
  /** How each endpoint was found to stand. */
  readonly standing: EndpointStanding;
  /** The highest slot seen in a confirmed answer; 0 before any. */
  readonly slotSeen: () => bigint;
  /** Notes the slot of a confirmed answer. */
  readonly sawSlot: (slot: bigint) => void;
}

/**
 * Begins the record of how endpoints stand.
 *
 * @returns The record, with nothing in it.
 */
export function newStanding(): EndpointStanding {
  return { wrong: new Map(), excluded: new Map() };
}

/**
 * Begins the records.
 *
 * @param clock - The clock and timers.
 * @param settings - How long an endpoint's rest is.
 * @returns The records, with nothing in them.
 */
export function createEndpointRecords(
  clock: QueueClock,
  settings: RestSettings,
): EndpointRecords {
  let seen = 0n;
  return {
    clock,
    lanes: createLanes(clock),
    rests: createRests(settings, clock.now),
    readings: new Map(),
    standing: newStanding(),
    slotSeen: () => seen,
    sawSlot: (slot) => {
      seen = slot > seen ? slot : seen;
    },
  };
}

/**
 * Begins the records of a list that has endpoints of a person's own. What
 * they say is noted here alone. Of the endpoints that others ask too, the
 * turns and the rests are shared with those others: an endpoint's limits
 * count the requests of this computer, whichever list they are made for.
 *
 * @param shared - The records of the others.
 * @param settings - How long an endpoint's rest is.
 * @param isShared - Tells by its id whether the others ask an endpoint
 *   too.
 * @returns The records, with nothing in them of the list's own.
 */
export function recordsBeside(
  shared: EndpointRecords,
  settings: RestSettings,
  isShared: (id: string) => boolean,
): EndpointRecords {
  const own = createEndpointRecords(shared.clock, settings);
  const of = (id: string): EndpointRecords => (isShared(id) ? shared : own);
  return {
    ...own,
    lanes: {
      acquire: async (ask) => of(ask.lane).lanes.acquire(ask),
      look: () => {
        shared.lanes.look();
        own.lanes.look();
      },
    },
    rests: {
      refused: (id, retryAfterMs, askedAt) => {
        of(id).rests.refused(id, retryAfterMs, askedAt);
      },
      answered: (id, askedAt) => {
        of(id).rests.answered(id, askedAt);
      },
      leftMs: (id) => of(id).rests.leftMs(id),
      long: (id) => of(id).rests.long(id),
    },
  };
}
