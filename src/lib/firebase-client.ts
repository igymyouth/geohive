import { initializeApp, getApps } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut as firebaseSignOut,
} from "firebase/auth";

// Dedicated Firebase Auth project for GeoHive (keeps igymweb's API key & rules isolated)
const firebaseConfig = {
  apiKey: "AIzaSyCBSpv0siDJgjSqLlORpFJYNVCCRBgMk34",
  authDomain: "igym-geohive.firebaseapp.com",
  projectId: "igym-geohive",
  storageBucket: "igym-geohive.firebasestorage.app",
  messagingSenderId: "756651957772",
  appId: "1:756651957772:web:fc5e5df21cf29142c5d829",
};

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export async function signInWithGoogleAndExchange(): Promise<{ ok: boolean; error?: string }> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const cred = await signInWithPopup(auth, provider);
  const idToken = await cred.user.getIdToken(true);
  return exchangeSessionToken(idToken);
}

export async function signInWithEmailAndExchange(
  email: string,
  password: string,
): Promise<{ ok: boolean; error?: string }> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  if (!cred.user.emailVerified) {
    await firebaseSignOut(auth);
    return {
      ok: false,
      error: "Please verify your email address before signing in to GeoHive.",
    };
  }
  const idToken = await cred.user.getIdToken(true);
  return exchangeSessionToken(idToken);
}

export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

async function exchangeSessionToken(idToken: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken }),
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    return { ok: false, error: data.error || `Sign-in rejected (${res.status})` };
  }
  return { ok: true };
}

export async function signOutGeoHive(): Promise<void> {
  await Promise.allSettled([
    firebaseSignOut(auth),
    fetch("/api/auth/logout", { method: "POST" }),
  ]);
}
