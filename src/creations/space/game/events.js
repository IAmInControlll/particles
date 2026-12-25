// events.js - minimal bus. Commands and systems emit state facts;
// listeners react. Idempotent mission commands land on top of this when
// the contract/mission systems arrive (A07+).
export function createEvents() {
  const subs = {};
  return {
    on(type, fn) { (subs[type] || (subs[type] = [])).push(fn); },
    emit(type, payload) { for (const f of subs[type] || []) f(payload); },
  };
}
