import type {
  FirebaseBridge,
  FirebaseAuth,
  FirebaseUser,
  DocumentSnapshot,
} from './firebase';
declare global {
  interface Window {
    godfieldLocalServer?: boolean;
  }
}
interface Identity {
  uid: string;
  token: string;
}
/** Adapts the existing Firebase surface to the local server's HTTP/SSE API. */
export function createLocalBridge(onReconnect?: () => void): FirebaseBridge {
  let identity: Identity | null = null;
  try {
    identity = JSON.parse(
      localStorage.getItem('godfield.local.identity') ?? 'null',
    );
  } catch {
    /* First sign-in replaces invalid saved data. */
  }

  const signIn = (next: Identity) => {
    identity = next;
    localStorage.setItem('godfield.local.identity', JSON.stringify(next));
  };
  const getCurrentUser = (): FirebaseUser | null =>
    identity
      ? {
          uid: identity.uid,
          getIdToken: async () => identity!.token,
        }
      : null;
  const authentication: FirebaseAuth = {
    get currentUser() {
      return getCurrentUser();
    },
    authStateReady: async () => {
      if (!identity) {
        return;
      }
      const response = await fetch('/api/doc?path=status/user_count', {
        headers: {
          Authorization: `Bearer ${identity.token}`,
        },
      });
      if (response.status === 403) {
        identity = null;
        localStorage.removeItem('godfield.local.identity');
      } else if (!response.ok) {
        throw new Error('Local session validation failed');
      }
    },
  };
  const createDocumentSnapshot = (value: unknown): DocumentSnapshot => ({
    data: () => value ?? {},
  });
  return {
    initializeApp: () => ({}),
    getAuth: () => authentication,
    getFirestore: () => ({}),
    signInAnonymously: async () => {
      if (!identity) {
        const response = await fetch('/api/auth', {
          method: 'POST',
        });
        if (!response.ok) {
          throw new Error('Local sign-in failed');
        }
        signIn((await response.json()) as Identity);
      }
      return getCurrentUser();
    },
    signInWithToken: async (token) => {
      const response = await fetch('/api/auth', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        throw new Error('The server does not know this account');
      }
      const { uid } = (await response.json()) as { uid: string };
      signIn({ uid, token });
    },
    deleteUser: async () => {
      const response = await fetch('/api/auth', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${identity?.token}`,
        },
      });
      if (!response.ok) {
        throw new Error('Local account deletion failed');
      }
      identity = null;
      localStorage.removeItem('godfield.local.identity');
    },
    doc: (_database, path) => path,
    getDoc: async (reference) => {
      const response = await fetch(
        `/api/doc?path=${encodeURIComponent(String(reference))}`,
        {
          headers: {
            Authorization: `Bearer ${identity?.token}`,
          },
        },
      );
      if (!response.ok) {
        throw new Error('Local document read failed');
      }
      return createDocumentSnapshot(await response.json());
    },
    onSnapshot: (reference, callback) => {
      const path = String(reference);
      let current: EventSource | undefined, next: EventSource | undefined;
      let last: string | undefined;
      let isInterrupted = false;
      let retry: ReturnType<typeof setTimeout> | undefined;
      const open = () => {
        next?.close();
        const source = next = new EventSource(
          `/api/watch?path=${encodeURIComponent(path)}&token=${encodeURIComponent(identity?.token ?? '')}`,
        );
        source.onmessage = ({ data }) => {
          // Every connection starts with the document, which may be the same as before.
          if (data === last) return;
          last = data;
          callback(createDocumentSnapshot(JSON.parse(data)));
        };
        source.onopen = () => {
          if (source === next) {
            current?.close();
            current = source;
            next = undefined;
          }
          if (isInterrupted) onReconnect?.();
          isInterrupted = false;
        };
        source.onerror = () => {
          isInterrupted = true;
          // Browsers give up on some errors, for example those of a proxy while the server starts again,
          // or of a chat until the player is back in the room.
          if (source.readyState !== 2) return;
          clearTimeout(retry);
          retry = setTimeout(open, 3000);
        };
        // The server drops players whose page does not do this. The old connection stays until the new
        // one is open, so that no update is missed.
        source.addEventListener('reopen', open);
      };
      open();
      return () => {
        clearTimeout(retry);
        current?.close();
        next?.close();
      };
    },
  };
}
