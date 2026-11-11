// Paste your Firebase web app config here (Firebase console, Project settings, Your apps).
// These values are not secrets: they identify the project, and Firestore rules do the protecting.
// While apiKey is empty the app runs in local mode: no sign in, data kept in this browser only.
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

export const firebaseConfigured = firebaseConfig.apiKey !== '';
