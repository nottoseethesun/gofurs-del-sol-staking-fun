/**
 * Tests of how the page opens a dialog, learns which of its buttons
 * closed it, and reads again what an open one shows (`openDialog`,
 * `askDialog` and `whileOpen` of `app/staking/ui/dialogs.ts`).
 *
 * A dialog's buttons each carry a `value`. Pressing one closes the
 * dialog, and the value becomes the dialog's answer. A dialog closed
 * any other way, as by Escape, answers with the empty text. The page
 * reads the answer when the dialog closes, and then clears it, so
 * that the next closing starts afresh.
 *
 * Each function takes the dialog it works on. So a stand-in takes
 * the place of the browser's `<dialog>` here: it opens as a modal,
 * refuses to be opened twice as the browser does, and says that it
 * closed through Node's own `EventTarget`. No page exists, and
 * loading the module starts nothing.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { askDialog, openDialog, whileOpen } from "../app/staking/ui/dialogs.ts";
import { fakeClock } from "./helpers/fake-clock.ts";
import { whileWindow } from "./helpers/ui-navigator.ts";

/** A dialog on no page, and what a test does to it and asks of it. */
interface StandIn {
  /** The dialog, as the page's code takes it. */
  readonly dialog: HTMLDialogElement;
  /** How many times it was opened as a modal. */
  readonly shown: () => number;
  /**
   * Closes it: with a value as a press of the button that carries the
   * value does, and with none as Escape does.
   */
  readonly close: (value?: string) => void;
}

/** What a read says while the dialog it waits for is still open. */
const STILL_OPEN = "the dialog is still open";

/**
 * Makes a dialog on no page.
 *
 * @param open - Whether it is open from the start.
 * @returns The dialog, with the test's handles on it.
 */
function standIn(open = false): StandIn {
  const events = new EventTarget();
  let shown = 0;
  const made = {
    open,
    returnValue: "",
    addEventListener: events.addEventListener.bind(events),
    showModal: (): void => {
      if (made.open) {
        /*- The browser throws this at a dialog that is open already. */
        throw new DOMException("The dialog is open.", "InvalidStateError");
      }
      made.open = true;
      shown += 1;
    },
  };
  return {
    dialog: made as unknown as HTMLDialogElement,
    shown: () => shown,
    close: (value) => {
      if (value !== undefined) {
        made.returnValue = value;
      }
      made.open = false;
      events.dispatchEvent(new Event("close"));
    },
  };
}

describe("the dialogs module", () => {
  test("loads where no page exists: loading it starts nothing", () => {
    assert.equal("document" in globalThis, false);
    assert.equal(typeof openDialog, "function");
    assert.equal(typeof askDialog, "function");
  });
});

describe("openDialog", () => {
  test("opens a closed dialog as a modal", () => {
    const made = standIn();
    openDialog(made.dialog);
    assert.equal(made.dialog.open, true);
    assert.equal(made.shown(), 1);
  });

  test("leaves an open dialog as it is, which the browser would refuse to open again", () => {
    const made = standIn(true);
    openDialog(made.dialog);
    assert.equal(made.shown(), 0);
    assert.equal(made.dialog.open, true);
  });

  test("opens a dialog once, however often it is asked to", () => {
    const made = standIn();
    openDialog(made.dialog);
    openDialog(made.dialog);
    assert.equal(made.shown(), 1);
  });

  test("opens a dialog again once it was closed", () => {
    const made = standIn();
    openDialog(made.dialog);
    made.close("close");
    openDialog(made.dialog);
    assert.equal(made.shown(), 2);
    assert.equal(made.dialog.open, true);
  });
});

describe("askDialog", () => {
  test("opens the dialog, and answers only once it is closed", async () => {
    const made = standIn();
    const asked = askDialog(made.dialog);
    assert.equal(made.dialog.open, true);
    assert.equal(await Promise.race([asked, STILL_OPEN]), STILL_OPEN);
    made.close("accept");
    assert.equal(await asked, "accept");
  });

  test("answers with the value of the button that closed the dialog", async () => {
    for (const value of ["accept", "exit", "go", "back"]) {
      const made = standIn();
      const asked = askDialog(made.dialog);
      made.close(value);
      assert.equal(await asked, value);
    }
  });

  test("answers with the empty text when the dialog is dismissed another way, as by Escape", async () => {
    const made = standIn();
    const asked = askDialog(made.dialog);
    made.close();
    assert.equal(await asked, "");
  });

  test("clears the answer once it is read, so that the next closing starts afresh", async () => {
    const made = standIn();
    const first = askDialog(made.dialog);
    made.close("accept");
    assert.equal(await first, "accept");
    assert.equal(made.dialog.returnValue, "");
    const second = askDialog(made.dialog);
    made.close();
    assert.equal(await second, "", "Escape was read as the last button");
  });

  test("answers each ask with its own closing, and an earlier ask hears no later one", async () => {
    const made = standIn();
    const first = askDialog(made.dialog);
    made.close("stay");
    assert.equal(await first, "stay");
    const second = askDialog(made.dialog);
    made.close("back");
    assert.equal(await second, "back");
    assert.equal(made.shown(), 2);
  });

  test("asks a dialog that is open already without opening it again", async () => {
    const made = standIn(true);
    const asked = askDialog(made.dialog);
    assert.equal(made.shown(), 0);
    made.close("close");
    assert.equal(await asked, "close");
  });
});

describe("whileOpen", () => {
  /**
   * Runs work in a window whose timers a test moves.
   *
   * @param work - The work, given the way to let time pass.
   */
  const timed = async (
    work: (pass: (ms: number) => Promise<void>) => Promise<void>,
  ): Promise<void> => {
    const { clock, advance } = fakeClock();
    await whileWindow(
      { setTimeout: clock.setTimer, clearTimeout: clock.clearTimer },
      () => work(advance),
    );
  };

  test("reads again some seconds after the last read, until the dialog is closed", () =>
    timed(async (pass) => {
      const made = standIn(true);
      let reads = 0;
      const again = whileOpen(made.dialog, () => {
        reads += 1;
        again.arm();
      });
      await pass(60_000);
      assert.equal(reads, 0, "nothing is read before it is armed");
      again.arm();
      await pass(2_999);
      assert.equal(reads, 0);
      await pass(1);
      assert.equal(reads, 1);
      await pass(6_000);
      assert.equal(reads, 3);
      /*- The read that is due by then is dropped. */
      made.close();
      await pass(60_000);
      assert.equal(reads, 3);
    }));

  test("has one read on its way at most, and none once it is disarmed", () =>
    timed(async (pass) => {
      const made = standIn(true);
      let reads = 0;
      const again = whileOpen(made.dialog, () => {
        reads += 1;
      });
      again.arm();
      await pass(1_000);
      again.arm();
      await pass(2_999);
      assert.equal(reads, 0);
      await pass(1);
      assert.equal(reads, 1);
      again.arm();
      again.disarm();
      again.disarm();
      await pass(60_000);
      assert.equal(reads, 1);
    }));

  test("arms no read while the dialog is closed", () =>
    timed(async (pass) => {
      const made = standIn();
      let reads = 0;
      const again = whileOpen(made.dialog, () => {
        reads += 1;
      });
      again.arm();
      await pass(60_000);
      assert.equal(reads, 0);
    }));
});
