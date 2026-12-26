/**
 * What the app knows of its rpc endpoints, whichever decider found it
 * out.
 *
 * Several rpc deciders can ask the same endpoints, each in an order of
 * its own (`lib/chain/chain-orders.ts`). What is so of an endpoint is so
 * for every one of them, and is kept here once:
 *
 * - the turns at it, paced by its limits (`lanes.ts`);
 * - the wait it asked for with a rate limit;
 * - its slot at its last check;
 * - what was found wrong with it when it was last asked;
 * - whether it serves another network;
 *
 * and the highest slot any of them has answered from.
 *
 * What a decider decides is its own, and is not here: which endpoint it
 * uses, how many of its requests failed, its hold, and the slot its
 * reads must not go behind. One endpoint is often a moment ahead of
 * another, and that is no fault of the other.
 *
 * Endpoints are named by their id, a hash of their URL
 * (`endpoint.ts`). So no record holds a key.
 *
 * @module
 */
import type { SlotReading } from "./health.ts";
import { createLanes, type Lanes, type QueueClock } from "./lanes.ts";

/** The wait an endpoint asked for with a rate limit. */
export interface Penalty {
  /** The refusals in a row, each after the wait of the one before. */
  readonly streak: number;
  /** When the wait is over, in the clock's milliseconds. */
  readonly until: number;
}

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
  /** The turns at each endpoint. */
  readonly lanes: Lanes;
  /** The wait each endpoint asked for, by its id. */
  readonly penalties: Map<string, Penalty>;
  /** Each endpoint's slot at its last check, by its id. */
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
 * @param clock - The clock and timers of the lanes.
 * @returns The records, with nothing in them.
 */
export function createEndpointRecords(clock: QueueClock): EndpointRecords {
  let seen = 0n;
  return {
    lanes: createLanes(clock),
    penalties: new Map(),
    readings: new Map(),
    standing: newStanding(),
    slotSeen: () => seen,
    sawSlot: (slot) => {
      seen = slot > seen ? slot : seen;
    },
  };
}
