import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const REQUIRED_SHEETS_WRITE_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
];

function scopeStringHasSheetsWrite(scopeStr: string | undefined | null): boolean {
  if (!scopeStr) return false;
  return scopeStr
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(REQUIRED_SHEETS_WRITE_SCOPE);
}

async function verifyTokenHasSheetsWriteScope(
  accessToken: string,
  reportedScope?: string | null
): Promise<boolean> {
  if (reportedScope && reportedScope.trim().length > 0) {
    return scopeStringHasSheetsWrite(reportedScope);
  }
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!res.ok) {
      return false;
    }
    const info = await res.json();
    return scopeStringHasSheetsWrite(info?.scope);
  } catch {
    // Do not falsely block sign-in if tokeninfo is unreachable; Sheets API will verify
    return true;
  }
}

export interface GoogleAuthSession {
  email: string;
  name: string;
  accessToken: string;
}

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'consent',
});

// In-memory cache for OAuth access token and profile (never persisted in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedUserEmail: string | null = null;
let cachedUserName: string | null = null;

type AuthListener = (session: GoogleAuthSession | null) => void;
const listeners = new Set<AuthListener>();

function notifyListeners() {
  const session: GoogleAuthSession | null =
    cachedAccessToken
      ? {
          email: cachedUserEmail || auth.currentUser?.email || 'Authenticated Google User',
          name: cachedUserName || auth.currentUser?.displayName || 'Google Workspace User',
          accessToken: cachedAccessToken,
        }
      : null;
  for (const listener of listeners) {
    listener(session);
  }
}

export const subscribeGoogleAuth = (listener: AuthListener): (() => void) => {
  listeners.add(listener);
  // Immediately invoke with current state
  listener(
    cachedAccessToken
      ? {
          email: cachedUserEmail || auth.currentUser?.email || 'Authenticated Google User',
          name: cachedUserName || auth.currentUser?.displayName || 'Google Workspace User',
          accessToken: cachedAccessToken,
        }
      : null
  );
  return () => {
    listeners.delete(listener);
  };
};

export const initAuth = (
  onAuthSuccess?: (user: { email: string | null; displayName: string | null }, token: string) => void,
  onAuthFailure?: () => void
) => {
  const unsubFirebase = onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      cachedUserEmail = user.email || cachedUserEmail;
      cachedUserName = user.displayName || cachedUserName;
      if (onAuthSuccess) {
        onAuthSuccess({ email: cachedUserEmail, displayName: cachedUserName }, cachedAccessToken);
      }
    }
  });

  const unsubLocal = subscribeGoogleAuth((session) => {
    if (session && session.accessToken) {
      if (onAuthSuccess) {
        onAuthSuccess({ email: session.email, displayName: session.name }, session.accessToken);
      }
    } else if (!session && onAuthFailure) {
      onAuthFailure();
    }
  });

  return () => {
    unsubFirebase();
    unsubLocal();
  };
};

// Dynamically load Google Identity Services (GIS) script for direct OAuth 2.0 Token Client fallback
let gisLoadPromise: Promise<void> | null = null;
function ensureGisLoaded(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if ((window as any).google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existingScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve());
      existingScript.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Identity Services script'));
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

async function signInWithGisTokenClient(): Promise<GoogleAuthSession> {
  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
  if (!clientId) {
    throw new Error('OAuth Client ID is not configured in firebase-applet-config.json.');
  }

  await ensureGisLoaded();
  const oauth2 = (window as any).google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services OAuth2 client is unavailable.');
  }

  return new Promise<GoogleAuthSession>((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: `${SCOPES.join(' ')} openid email profile`,
      prompt: 'consent',
      include_granted_scopes: true,
      callback: async (response: any) => {
        if (response?.error) {
          reject(new Error(response.error_description || response.error || 'Google OAuth authorization declined.'));
          return;
        }
        const token = response?.access_token;
        if (!token) {
          reject(new Error('No access token returned from Google OAuth.'));
          return;
        }

        const hasWriteScope = await verifyTokenHasSheetsWriteScope(token, response?.scope);
        if (!hasWriteScope) {
          cachedAccessToken = null;
          cachedUserEmail = null;
          cachedUserName = null;
          notifyListeners();
          reject(
            new Error(
              'Google Sheets edit permission was not granted. Click Sign in with Google again and check the box for "See, edit, create, and delete all your Google Sheets spreadsheets".'
            )
          );
          return;
        }

        let email = 'Authorized Google Workspace User';
        let name = 'Google Workspace Account';
        try {
          const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (userInfoRes.ok) {
            const info = await userInfoRes.json();
            email = info.email || email;
            name = info.name || email;
          }
        } catch {
          // Ignore userinfo fetch failure if token is valid for Sheets/Drive
        }

        cachedAccessToken = token;
        cachedUserEmail = email;
        cachedUserName = name;
        notifyListeners();
        resolve({ email, name, accessToken: token });
      },
      error_callback: (err: any) => {
        reject(new Error(err?.message || 'Google OAuth popup was closed or blocked by browser.'));
      },
    });

    tokenClient.requestAccessToken({ prompt: 'consent' });
  });
}

export const googleSignIn = async (): Promise<GoogleAuthSession | null> => {
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      return await signInWithGisTokenClient();
    }
    const hasWriteScope = await verifyTokenHasSheetsWriteScope(credential.accessToken);
    if (!hasWriteScope) {
      // Firebase returned a token without Google Sheets write scope — request consent directly via GIS
      return await signInWithGisTokenClient();
    }
    cachedAccessToken = credential.accessToken;
    cachedUserEmail = result.user.email || 'Authorized Google User';
    cachedUserName = result.user.displayName || cachedUserEmail;
    notifyListeners();
    return {
      email: cachedUserEmail,
      name: cachedUserName,
      accessToken: cachedAccessToken,
    };
  } catch (firebaseErr: any) {
    const code = String(firebaseErr?.code || '');
    const msg = String(firebaseErr?.message || '');
    // Do not open a second popup if the user explicitly closed/cancelled or GIS already rejected with a scope error
    if (
      msg.includes('Google Sheets edit permission was not granted') ||
      code.includes('cancelled') ||
      code === 'auth/popup-closed-by-user'
    ) {
      throw firebaseErr;
    }
    return await signInWithGisTokenClient();
  }
};

export const getAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const getGoogleUserEmail = (): string | null => {
  return cachedUserEmail || auth.currentUser?.email || null;
};

export const logoutGoogle = async (): Promise<void> => {
  try {
    await auth.signOut();
  } catch {
    // Ignore signOut errors
  }
  cachedAccessToken = null;
  cachedUserEmail = null;
  cachedUserName = null;
  notifyListeners();
};
