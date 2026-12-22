import { initializeApp } from '@firebase/app';
import { getAuth, GithubAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from '@firebase/auth';

export function connect(config, notify) {
  const auth = getAuth(initializeApp(config));
  onAuthStateChanged(auth, notify, () => notify(null));
  return {
    login: () => signInWithPopup(auth, new GithubAuthProvider()),
    logout: () => signOut(auth)
  };
}
