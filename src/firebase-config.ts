// Paste your Firebase web app config here (Firebase console, Project settings, Your apps).
// These values are not secrets: they identify the project, and Firestore rules do the protecting.
// While apiKey is empty the app runs in local mode: no sign in, data kept in this browser only.
export const firebaseConfig = {
  apiKey: 'AIzaSyDLT2L_6LMk7hVYc-kUpNyjxh3XYYNOm3o',
  authDomain: 'kickstart-d403b.firebaseapp.com',
  projectId: 'kickstart-d403b',
  storageBucket: 'kickstart-d403b.firebasestorage.app',
  messagingSenderId: '224156736221',
  appId: '1:224156736221:web:c941539b81d5f559f71934',
};

// Adding ?local to the URL forces local mode (browser storage, no sign in). Handy for trying things out and for tests.
const forceLocal = typeof location !== 'undefined' && new URLSearchParams(location.search).has('local');

export const firebaseConfigured = firebaseConfig.apiKey !== '' && !forceLocal;
