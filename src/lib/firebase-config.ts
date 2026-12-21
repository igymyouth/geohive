// Shared Firebase Auth web config for the dedicated igym-geohive project.
// The web API key is public (it ships in browser bundles); authorization is
// always enforced server-side via ID-token verification and the D1 roster.
export const FIREBASE_WEB_API_KEY = "AIzaSyCBSpv0siDJgjSqLlORpFJYNVCCRBgMk34";

export const FIREBASE_AUTH_CONFIG = {
  apiKey: FIREBASE_WEB_API_KEY,
  authDomain: "igym-geohive.firebaseapp.com",
  projectId: "igym-geohive",
  storageBucket: "igym-geohive.firebasestorage.app",
  messagingSenderId: "756651957772",
  appId: "1:756651957772:web:fc5e5df21cf29142c5d829",
};
