import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getRemoteConfig, type RemoteConfig } from 'firebase/remote-config';

const firebaseConfig = {
  apiKey: 'AIzaSyAMyr_fetxDXIbr7qwrWLx0g-LMlyLbT8Q',
  authDomain: 'debug-7b4fb32f.firebaseapp.com',
  projectId: 'debug-7b4fb32f',
  storageBucket: 'debug-7b4fb32f.firebasestorage.app',
  messagingSenderId: '283837177039',
  appId: '1:283837177039:web:cd52849580a79509b3ebba',
  measurementId: 'G-981W9WDKNQ'
};

export function getFirebaseAppInstance(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseAppInstance());
}

export function getFirebaseDb(): Firestore {
  return getFirestore(getFirebaseAppInstance());
}

export function getFirebaseRemoteConfig(): RemoteConfig {
  const rc = getRemoteConfig(getFirebaseAppInstance());
  rc.settings.minimumFetchIntervalMillis = 60_000;
  return rc;
}
