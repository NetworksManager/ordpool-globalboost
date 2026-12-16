/** Live data from the API websocket: latest blocks and the mempool summary. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, wsUrl, type Block, type MempoolSummary, type MempoolTx } from './api';

interface LiveState {
  blocks: Block[];
  mempool: MempoolSummary | null;
  recent: MempoolTx[];
  connected: boolean;
  /** Increases every time a new block arrives; pages use it to refresh. */
  blockTick: number;
  /**
   * Increases when a news inscription or OP_RETURN message enters the mempool, when a
   * block arrives, and on every fallback poll; the live feed reloads on it.
   */
  feedTick: number;
}

const LiveContext = createContext<LiveState>({ blocks: [], mempool: null, recent: [], connected: false, blockTick: 0, feedTick: 0 });

export function LiveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LiveState>({ blocks: [], mempool: null, recent: [], connected: false, blockTick: 0, feedTick: 0 });

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let retry = 1000;
    let poll: ReturnType<typeof setInterval> | null = null;

    // Fallback while the socket is down: poll the REST endpoints.
    const pollOnce = async () => {
      try {
        const [blocks, mempool, recent] = await Promise.all([
          api<Block[]>('/blocks?limit=8'),
          api<MempoolSummary>('/mempool'),
          api<MempoolTx[]>('/mempool/recent'),
        ]);
        setState((s) => ({
          ...s,
          blocks,
          mempool,
          recent,
          blockTick: s.blocks[0]?.height !== blocks[0]?.height ? s.blockTick + 1 : s.blockTick,
          feedTick: s.feedTick + 1,
        }));
      } catch {
        /* keep last data */
      }
    };

    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(wsUrl());
      } catch {
        setTimeout(connect, retry);
        return;
      }
      ws.onopen = () => {
        retry = 1000;
        if (poll) clearInterval(poll);
        poll = null;
        setState((s) => ({ ...s, connected: true }));
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'blocks') {
          setState((s) => {
            const changed = s.blocks.length > 0 && s.blocks[0]?.hash !== msg.blocks[0]?.hash;
            return { ...s, blocks: msg.blocks, blockTick: changed ? s.blockTick + 1 : s.blockTick, feedTick: changed ? s.feedTick + 1 : s.feedTick };
          });
        } else if (msg.type === 'feed') {
          setState((s) => ({ ...s, feedTick: s.feedTick + 1 }));
        } else if (msg.type === 'mempool') {
          setState((s) => ({ ...s, mempool: msg.mempool, recent: msg.recent ?? s.recent }));
        }
      };
      ws.onclose = () => {
        setState((s) => ({ ...s, connected: false }));
        if (!poll) {
          void pollOnce();
          poll = setInterval(pollOnce, 10_000);
        }
        if (!closed) setTimeout(connect, retry);
        retry = Math.min(retry * 2, 30_000);
      };
    };

    void pollOnce();
    connect();
    return () => {
      closed = true;
      if (poll) clearInterval(poll);
      ws?.close();
    };
  }, []);

  return <LiveContext.Provider value={state}>{children}</LiveContext.Provider>;
}

export const useLive = () => useContext(LiveContext);
