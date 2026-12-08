import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { TeachingModeKey } from './types';

export interface BatchDraft {
  paths: string[];
  request: string;
  mode: TeachingModeKey;
}

interface Snapshot {
  revision: number;
  draft: BatchDraft | null;
}

interface Entry {
  revision: number;
  draft: BatchDraft | null;
  ready: boolean;
  dirty: boolean;
  sent: boolean;
  writing?: Promise<void>;
  conflict?: Snapshot;
  error?: boolean;
}

type Tool = <T>(name: string, args: Record<string, unknown>) => Promise<T | null>;

function remember(root: string, entry: Entry) {
  try {
    const key = `studyjourney-batch:${root}`;
    if (entry.dirty) {
      localStorage.setItem(key, JSON.stringify({ revision: entry.revision, draft: entry.draft, sent: entry.sent }));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Some MCP app sandboxes do not allow browser storage. SQLite is authoritative.
  }
}

function newEntry(root: string): Entry {
  try {
    const cached = localStorage.getItem(`studyjourney-batch:${root}`);
    if (cached) {
      const { revision, draft, sent } = JSON.parse(cached) as Snapshot & { sent?: boolean };
      return { revision, draft, sent: Boolean(sent), ready: false, dirty: true };
    }
  } catch {
    // Recovery is also available from the last acknowledged SQLite write.
  }
  return { revision: 0, draft: null, ready: false, dirty: false, sent: false };
}

export function useBatchDraft(root: string, connected: boolean, callTool: Tool) {
  const entries = useRef(new Map<string, Entry>());
  const [, redraw] = useReducer((count: number) => count + 1, 0);

  const save = useCallback((key: string, entry: Entry): Promise<void> => {
    if (entry.writing) return entry.writing;
    if (!entry.dirty || !entry.ready || entry.conflict) return Promise.resolve();
    entry.error = false;
    const write = async () => {
      while (entry.dirty && !entry.conflict) {
        const draft = entry.draft;
        const res = await callTool<Snapshot & { saved: boolean }>('app_save_batch_draft', {
          root: key,
          revision: entry.revision,
          draft,
        });
        if (!res) throw new Error('未收到保存结果');
        if (!res.saved) {
          if (entry.sent && draft === null && entry.draft === null) {
            // An edit in another client took place after the send. Retain that edit.
            Object.assign(entry, res, { dirty: false, sent: false });
          } else {
            entry.conflict = res;
          }
        } else {
          entry.revision = res.revision;
          entry.dirty = entry.draft !== draft;
          if (!entry.dirty) entry.sent = false;
        }
        remember(key, entry);
      }
    };
    entry.writing = write().catch(() => { entry.error = true; }).finally(() => {
      entry.writing = undefined;
      redraw();
    });
    redraw();
    return entry.writing;
  }, [callTool]);

  const load = useCallback(async (key: string, entry: Entry) => {
    if (entry.writing) return;
    try {
      const res = await callTool<Snapshot>('app_get_batch_draft', { root: key });
      if (!res) throw new Error('未收到草稿');
      if (entry.writing || (entry.ready && res.revision <= entry.revision)) return;
      entry.ready = true;
      entry.error = false;
      if (!entry.dirty) {
        Object.assign(entry, res);
      } else if (res.revision !== entry.revision) {
        if (entry.sent) {
          Object.assign(entry, res, { dirty: false, sent: false });
          remember(key, entry);
        } else {
          entry.conflict = res;
        }
      } else {
        void save(key, entry);
      }
    } catch {
      if (!entry.ready) entry.error = true;
    }
    redraw();
  }, [callTool, save]);

  useEffect(() => {
    if (!root || !connected) return;
    const entry = entries.current.get(root) ?? newEntry(root);
    entries.current.set(root, entry);
    redraw();
    void load(root, entry);
    const poll = window.setInterval(() => {
      if (!document.hidden) void load(root, entry);
    }, 3000);
    return () => window.clearInterval(poll);
  }, [root, connected, load]);

  const entry = entries.current.get(root);
  const update = (draft: BatchDraft) => {
    if (!entry?.ready) return;
    entry.draft = draft;
    entry.dirty = true;
    entry.sent = false;
    remember(root, entry);
    redraw();
    void save(root, entry);
  };

  return {
    draft: entry?.draft ?? null,
    ready: Boolean(entry?.ready),
    status: !entry ? 'loading' : entry.conflict ? 'conflict' : entry.error ? 'error'
      : !entry.ready ? 'loading' : entry.dirty ? 'saving' : 'saved',
    update,
    retry: () => {
      if (!entry) return;
      if (entry.ready) void save(root, entry);
      else void load(root, entry);
    },
    resolve: (keepLocal: boolean) => {
      if (!entry?.conflict) return;
      const remote = entry.conflict;
      entry.conflict = undefined;
      entry.revision = remote.revision;
      if (!keepLocal) {
        entry.draft = remote.draft;
        entry.dirty = false;
      }
      remember(root, entry);
      redraw();
      if (keepLocal) void save(root, entry);
    },
    flush: async () => {
      if (!entry?.ready) return null;
      const draft = entry.draft;
      await save(root, entry);
      return entry.dirty || entry.draft !== draft ? null : entry.revision;
    },
    clear: (sentRevision?: number) => {
      if (!entry?.ready) return;
      if (sentRevision !== undefined && (entry.revision !== sentRevision || entry.dirty)) return;
      entry.draft = null;
      entry.dirty = true;
      entry.sent = sentRevision !== undefined;
      remember(root, entry);
      redraw();
      void save(root, entry);
    },
  } as const;
}
