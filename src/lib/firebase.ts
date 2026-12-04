// src/lib/firebase.ts
import { initializeApp, getApps, type FirebaseOptions } from "firebase/app";
import { getAuth } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";

function resolveFirebaseConfig(): FirebaseOptions {
  const fromEnv: FirebaseOptions = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
  if (fromEnv.apiKey && fromEnv.projectId) {
    return fromEnv;
  }

  // Firebase App Hosting injects FIREBASE_WEBAPP_CONFIG automatically during build/runtime
  const webappConfigRaw = process.env.FIREBASE_WEBAPP_CONFIG;
  if (webappConfigRaw) {
    try {
      const parsed = JSON.parse(webappConfigRaw) as FirebaseOptions;
      if (parsed.apiKey && parsed.projectId) {
        return parsed;
      }
    } catch {
      // ignore malformed JSON and fall through to env config
    }
  }

  return fromEnv;
}

const firebaseConfig = resolveFirebaseConfig();

// Avoid re-initializing during HMR
const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);

// SSR-safe and HMR-safe Firestore initialization
function createFirestore(): Firestore {
  if (typeof window === "undefined") {
    return getFirestore(app);
  }
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    // Already initialized (e.g. Fast Refresh / HMR)
    return getFirestore(app);
  }
}

const db = createFirestore();
const auth = getAuth(app);

export { app, db, auth };
