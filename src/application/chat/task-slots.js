/**
 * Slots for the delegated tasks of one round (#1476): at most `size` run at
 * the same time, the others wait in the order they asked. A waiting task
 * that is stopped leaves the line without ever taking a slot.
 */
'use strict';

/**
 * @param {number} size
 */
function createTaskSlots(size) {
  const limit = Math.max(1, Math.floor(size));
  let busy = 0;
  /** @type {Array<() => void>} */
  const waiting = [];

  return {
    /** Takes a slot if one is free; false when the task has to wait. */
    tryTake() {
      if (busy >= limit) return false;
      busy += 1;
      return true;
    },
    /**
     * Waits for a slot. True once the task holds one, false when one of the
     * signals ended the wait first.
     *
     * @param {Array<AbortSignal | null | undefined>} signals
     * @returns {Promise<boolean>}
     */
    take(signals) {
      if (this.tryTake()) return Promise.resolve(true);
      const live = signals.filter((signal) => !!signal);
      if (live.some((signal) => signal.aborted)) return Promise.resolve(false);
      return new Promise((resolve) => {
        const stopWaiting = () => {
          const index = waiting.indexOf(grant);
          if (index >= 0) waiting.splice(index, 1);
          detach();
          resolve(false);
        };
        const detach = () => live.forEach((signal) => signal.removeEventListener('abort', stopWaiting));
        function grant() {
          detach();
          resolve(true);
        }
        live.forEach((signal) => signal.addEventListener('abort', stopWaiting, { once: true }));
        waiting.push(grant);
      });
    },
    /** Gives a slot back; the first task waiting gets it straight away. */
    give() {
      const next = waiting.shift();
      if (next) next();
      else busy = Math.max(0, busy - 1);
    },
  };
}

module.exports = { createTaskSlots };
