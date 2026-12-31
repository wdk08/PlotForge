import { recordFor, repository } from './storage.js';

export function autosave(initialRecord, onState, store = repository, delay = 320, maxDelay = 4000) {
  let revision = initialRecord.revision, pending, writing, timer, deadline, failed = false;
  function schedule() {
    clearTimeout(timer);
    deadline ??= setTimeout(() => flush().catch(() => {}), maxDelay);
    timer = setTimeout(() => flush().catch(() => {}), delay);
  }
  function queue(project) {
    pending = project;
    onState(failed ? 'Save failed' : 'Unsaved changes', failed || undefined);
    schedule();
  }
  function flush() {
    clearTimeout(timer);
    clearTimeout(deadline);
    deadline = undefined;
    if (writing) return writing;
    if (!pending) return Promise.resolve();
    writing = (async () => {
      try {
        onState('Saving…');
        while (pending) {
          const project = pending;
          pending = undefined;
          try { revision = (await store.put(recordFor(project), revision)).revision; }
          catch (error) { pending ??= project; throw error; }
        }
        failed = false;
        onState('Saved');
      } catch (error) {
        failed = error;
        onState('Save failed', error);
        throw error;
      }
    })().finally(() => { writing = undefined; });
    return writing;
  }
  return { queue, flush, adopt(record) { if (writing || pending) throw new Error('Save local edits before applying cloud changes.'); revision = record.revision; failed = false; onState('Saved'); }, get revision() { return revision; }, get dirty() { return Boolean(writing || pending); } };
}
