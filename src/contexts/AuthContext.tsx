"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";

interface UserData {
    credits: number;
    plan: string;
    totalChecks: number;
    singleChecksToday: number;
    bulkDomainsToday: number;
    lastResetDate: string; // YYYY-MM-DD format
}

interface AuthContextType {
    user: User | null;
    userData: UserData | null;
    loading: boolean;
    loginWithGoogle: () => Promise<void>;
    loginWithEmail: (email: string, pass: string) => Promise<void>;
    signupWithEmail: (email: string, pass: string, name: string) => Promise<void>;
    resetPassword: (email: string) => Promise<void>;
    logout: () => Promise<void>;
    canCheckSingle: () => boolean;
    canCheckBulk: (count: number) => boolean;
    remainingSingleChecks: () => number;
    remainingBulkDomains: () => number;
    isAdmin: boolean;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    userData: null,
    loading: true,
    loginWithGoogle: async () => { },
    loginWithEmail: async () => { },
    signupWithEmail: async () => { },
    resetPassword: async () => { },
    logout: async () => { },
    canCheckSingle: () => false,
    canCheckBulk: () => false,
    remainingSingleChecks: () => 0,
    remainingBulkDomains: () => 0,
    isAdmin: false,
});

// Firebase (auth + firestore) is heavy, so it is loaded lazily in a
// separate chunk instead of shipping in the initial bundle of every page.
type FirebaseModules = {
    auth: import("firebase/auth").Auth;
    db: import("firebase/firestore").Firestore;
    authFns: typeof import("firebase/auth");
    fsFns: typeof import("firebase/firestore");
};

let firebasePromise: Promise<FirebaseModules | null> | null = null;

function loadFirebase(): Promise<FirebaseModules | null> {
    if (!firebasePromise) {
        firebasePromise = (async () => {
            try {
                const [{ auth, db }, authFns, fsFns] = await Promise.all([
                    import("@/lib/firebase"),
                    import("firebase/auth"),
                    import("firebase/firestore"),
                ]);
                if (!auth) return null;
                return { auth, db, authFns, fsFns };
            } catch (error) {
                console.error("Firebase load error:", error);
                return null;
            }
        })();
    }
    return firebasePromise;
}

// True when this browser may already hold a Firebase session (persisted
// auth or a pending redirect sign-in). Guests with no hint never download
// the Firebase chunk on the landing page; it loads on first interaction
// or immediately when an auth action runs.
async function hasFirebaseSessionHint(): Promise<boolean> {
    try {
        for (const store of [window.localStorage, window.sessionStorage]) {
            for (let i = 0; i < store.length; i++) {
                const key = store.key(i);
                if (key && key.startsWith("firebase:")) return true;
            }
        }
        if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
            const dbs = await indexedDB.databases();
            if (dbs.some((db) => db.name === "firebaseLocalStorageDb")) return true;
        }
    } catch {
        return true; // On any doubt, behave as before and load Firebase.
    }
    return false;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [userData, setUserData] = useState<UserData | null>(null);
    const [loading, setLoading] = useState(true);
    const ensureStartedRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        let cancelled = false;
        let unsubscribeAuth: (() => void) | null = null;
        let unsubDoc: (() => void) | null = null;

        const start = async () => {
            const fb = await loadFirebase();
            if (cancelled) return;
            if (!fb) {
                setLoading(false);
                return;
            }

            const { auth, db } = fb;
            const { onAuthStateChanged } = fb.authFns;
            const { doc, getDoc, setDoc, onSnapshot } = fb.fsFns;

            unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
                // Clean up old listener if exists
                if (unsubDoc) {
                    unsubDoc();
                    unsubDoc = null;
                }

                setUser(firebaseUser);

                if (firebaseUser && db) {
                    const userDocRef = doc(db, "users", firebaseUser.uid);

                    try {
                        const userDoc = await getDoc(userDocRef);
                        const today = new Date().toISOString().split('T')[0];

                        if (!userDoc.exists()) {
                            // Create new user with all tracking fields
                            const initialData = {
                                credits: 10,
                                plan: "Free",
                                totalChecks: 0,
                                singleChecksToday: 0,
                                bulkDomainsToday: 0,
                                lastResetDate: today
                            };
                            await setDoc(userDocRef, initialData);
                            setUserData(initialData);
                        } else {
                            const data = userDoc.data() as UserData;

                            // Check if we need to reset daily limits
                            if (data.lastResetDate !== today) {
                                const resetData = {
                                    ...data,
                                    singleChecksToday: 0,
                                    bulkDomainsToday: 0,
                                    lastResetDate: today
                                };
                                await setDoc(userDocRef, resetData, { merge: true });
                                setUserData(resetData);
                            }
                        }

                        // Real-time listener for user data updates
                        unsubDoc = onSnapshot(userDocRef, (doc) => {
                            if (doc.exists()) {
                                setUserData(doc.data() as UserData);
                            }
                        });
                        setLoading(false);
                    } catch (error) {
                        console.error("Firestore error:", error);
                        setLoading(false);
                    }
                } else {
                    setUserData(null);
                    setLoading(false);
                }
            });
        };

        // Defer the Firebase chunk until the browser is idle so it does not
        // block first paint / hydration; bounded by a 2s timeout. On the
        // landing page, guests with no prior Firebase session skip the
        // chunk entirely until they first interact. Auth actions below
        // load it immediately on demand via ensureStarted().
        let started = false;
        const ensureStarted = () => {
            if (started) return;
            started = true;
            void start();
        };
        ensureStartedRef.current = ensureStarted;

        let idleId: number | undefined;
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        const scheduleIdleStart = () => {
            if ("requestIdleCallback" in window) {
                idleId = window.requestIdleCallback(ensureStarted, { timeout: 2000 });
            } else {
                timeoutId = setTimeout(ensureStarted, 0);
            }
        };

        const onFirstInteraction = () => ensureStarted();
        const interactionEvents: (keyof WindowEventMap)[] = ["pointerdown", "keydown", "touchstart"];

        void (async () => {
            const isLanding = window.location.pathname === "/";
            if (!isLanding || (await hasFirebaseSessionHint())) {
                if (!cancelled) scheduleIdleStart();
            } else if (!cancelled) {
                interactionEvents.forEach((event) =>
                    window.addEventListener(event, onFirstInteraction, { once: true, passive: true })
                );
                setLoading(false);
            }
        })();

        return () => {
            cancelled = true;
            if (idleId !== undefined && "cancelIdleCallback" in window) window.cancelIdleCallback(idleId);
            if (timeoutId !== undefined) clearTimeout(timeoutId);
            interactionEvents.forEach((event) => window.removeEventListener(event, onFirstInteraction));
            if (unsubscribeAuth) unsubscribeAuth();
            if (unsubDoc) unsubDoc();
        };
    }, []);

    const loginWithGoogle = async () => {
        ensureStartedRef.current?.();
        const fb = await loadFirebase();
        if (!fb) return;
        const { auth } = fb;
        const { GoogleAuthProvider, signInWithPopup, signInWithRedirect } = fb.authFns;
        try {
            const provider = new GoogleAuthProvider();
            await signInWithPopup(auth, provider);
        } catch (error: any) {
            console.error("Popup login failed, trying redirect...", error);
            if (error.code === 'auth/popup-blocked' || error.code === 'auth/cancelled-popup-request') {
                try {
                    const provider = new GoogleAuthProvider();
                    await signInWithRedirect(auth, provider);
                } catch (redirectError) {
                    console.error("Redirect login failed", redirectError);
                }
            }
        }
    };

    const loginWithEmail = async (email: string, pass: string) => {
        ensureStartedRef.current?.();
        const fb = await loadFirebase();
        if (!fb) return;
        await fb.authFns.signInWithEmailAndPassword(fb.auth, email, pass);
    };

    const signupWithEmail = async (email: string, pass: string, name: string) => {
        ensureStartedRef.current?.();
        const fb = await loadFirebase();
        if (!fb) return;
        const result = await fb.authFns.createUserWithEmailAndPassword(fb.auth, email, pass);
        if (result.user) {
            await fb.authFns.updateProfile(result.user, { displayName: name });
        }
    };

    const resetPassword = async (email: string) => {
        ensureStartedRef.current?.();
        const fb = await loadFirebase();
        if (!fb) return;
        await fb.authFns.sendPasswordResetEmail(fb.auth, email);
    }

    const logout = async () => {
        ensureStartedRef.current?.();
        const fb = await loadFirebase();
        if (!fb) return;
        try {
            await fb.authFns.signOut(fb.auth);
        } catch (error) {
            console.error("Logout failed", error);
        }
    };

    // Helper methods for rate limiting
    const canCheckSingle = () => {
        if (!user) return false; // Guests handled separately
        return true; // Authenticated users have unlimited single checks
    };

    const canCheckBulk = (count: number) => {
        if (!user || !userData) return false;
        const remaining = 50 - (userData.bulkDomainsToday || 0); // Limit updated to 50
        return remaining >= count;
    };

    const remainingSingleChecks = () => {
        return user ? Infinity : 0; // Unlimited for authenticated
    };

    const remainingBulkDomains = () => {
        if (!userData) return 0;
        return Math.max(0, 50 - (userData.bulkDomainsToday || 0));
    };

    return (
        <AuthContext.Provider value={{
            user,
            userData,
            loading,
            loginWithGoogle,
            loginWithEmail,
            signupWithEmail,
            resetPassword,
            logout,
            canCheckSingle,
            canCheckBulk,
            remainingSingleChecks,
            remainingBulkDomains,
            isAdmin: (user?.email || "").toLowerCase() === "hyspam6@gmail.com"
        }}>
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
