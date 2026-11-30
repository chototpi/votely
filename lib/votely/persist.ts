// Only the non-authoritative wallet display cache remains local.
// Polls, votes and comments are always read from / written to the backend.
export type Slice = "wallet";

function storageKey(uid: string) {
  return `votely:${uid}:votely-wallet`;
}

export function clearLegacyPollCaches(uid: string) {
  // Remove only old Poll/Vote/Comment caches; Pi auth/session keys are untouched.
  window.localStorage.removeItem(`votely:${uid}:votely-votes`);
  window.localStorage.removeItem(`votely:${uid}:votely-polls`);
  window.localStorage.removeItem(`votely:${uid}:votely-comments`);
}

export async function loadSlices(uid: string): Promise<{ wallet: Record<string, unknown> | null }> {
  const raw = window.localStorage.getItem(storageKey(uid));
  if (!raw) return { wallet: null };
  try {
    const parsed: unknown = JSON.parse(raw);
    return { wallet: typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null };
  } catch {
    return { wallet: null };
  }
}

interface SaverOptions {
  uid: string;
  read: () => Record<string, unknown>;
  onFailure: () => void;
  onRecovered: () => void;
}

export function createSaver({ uid, read, onFailure, onRecovered }: SaverOptions) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  function flush() {
    try {
      window.localStorage.setItem(storageKey(uid), JSON.stringify(read()));
      onRecovered();
    } catch (error) {
      console.error("[Votely] Wallet cache save failed:", error);
      onFailure();
    }
  }
  return {
    mark() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; flush(); }, 500);
    },
    flushNow() { if (timer) clearTimeout(timer); timer = null; flush(); },
    dispose() { if (timer) clearTimeout(timer); timer = null; },
  };
}
