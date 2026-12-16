import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { SearchIcon } from './ui';

interface SearchResult {
  // "sat" is the API's (ord-compatible) name for a boost.
  type: 'block' | 'tx' | 'address' | 'inscription' | 'sat' | 'rune' | 'explore' | 'none';
  id: string;
}

export function routeFor(r: SearchResult): string | null {
  switch (r.type) {
    case 'block': return `/block/${r.id}`;
    case 'tx': return `/tx/${r.id}`;
    case 'address': return `/address/${r.id}`;
    case 'inscription': return `/inscription/${r.id}`;
    case 'sat': return `/boost/${r.id}`;
    case 'rune': return `/rune/${r.id}`;
    case 'explore': return `/explore?q=${encodeURIComponent(r.id)}`;
    default: return null;
  }
}

export function SearchBar({ big = false, autoFocus = false }: { big?: boolean; autoFocus?: boolean }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const navigate = useNavigate();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = q.trim();
    if (!query) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<SearchResult>(`/search?q=${encodeURIComponent(query)}`);
      const to = routeFor(r);
      if (to) {
        navigate(to);
        setQ('');
      } else setMsg('Nothing found for that search.');
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={`search ${big ? 'big' : ''}`} onSubmit={submit} role="search" style={{ flexDirection: 'column' }}>
      <div style={{ position: 'relative', display: 'flex' }}>
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setMsg(null);
          }}
          placeholder="Search txid, address, block, inscription, -611, or any word"
          aria-label="Search"
          autoFocus={autoFocus}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <button type="submit" aria-label="Search" disabled={busy}>
          <SearchIcon />
        </button>
      </div>
      {msg && <div className="small red" style={{ marginTop: 6 }}>{msg}</div>}
    </form>
  );
}
