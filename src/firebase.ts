import { initializeApp, getApps } from "firebase/app";
import { getAuth, User } from "firebase/auth";
import { getFirestore, doc, getDoc } from "firebase/firestore";
import { reportError } from "./monitoring";

const firebaseConfig = {
  apiKey: "AIzaSyDFy-odMg7g5XQ1SySv4PlfpVqsRDVr6GI",
  authDomain: "class-setu-2b8e4.firebaseapp.com",
  projectId: "class-setu-2b8e4",
  storageBucket: "class-setu-2b8e4.firebasestorage.app",
  messagingSenderId: "781299322193",
  appId: "1:781299322193:web:f2ad257aa52c3b60c91770"
};

// Initialize primary Firebase app
export const app = getApps().find((a) => a.name === "[DEFAULT]") || initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// Secondary Firebase app instance used strictly for creating teacher Auth accounts without affecting owner session
const secondaryApp =
  getApps().find((a) => a.name === "Secondary") ||
  initializeApp(firebaseConfig, "Secondary");
export const secondaryAuth = getAuth(secondaryApp);

const BLOCKED_PORTAL_ROLES = new Set(["teacher", "student", "parent"]);

export const INSTITUTE_OWNER_DENIAL_REASON =
  "Access denied. Please use an Institute Owner account (teachers should use the Teacher Portal).";

export const PASSWORD_RESET_ACTION_CODE_SETTINGS = {
  url: "https://classetu.netlify.app/reset-password",
  handleCodeInApp: true,
};

/**
 * Triggers a custom ClasSetu-branded password reset email via the Netlify serverless function.
 */
export async function requestPasswordResetEmail(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const res = await fetch("/.netlify/functions/send-reset-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: cleanEmail }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success !== true) {
    throw new Error(data?.error || "Failed to send password reset email.");
  }
}

export async function verifyInstituteAdminAccess(user: User): Promise<{ allowed: boolean; reason?: string }> {
  // 1. Check Firebase Auth custom claims
  try {
    const tokenResult = await user.getIdTokenResult();
    const claimRole = String(tokenResult.claims?.role || "").trim().toLowerCase();
    if (BLOCKED_PORTAL_ROLES.has(claimRole)) {
      return { allowed: false, reason: INSTITUTE_OWNER_DENIAL_REASON };
    }
  } catch (err) {
    console.warn("Unable to read custom token claims during role check:", err);
  }

  // 2. Deny if UID is registered as a Teacher sub-account
  try {
    const teacherByIdSnap = await getDoc(doc(db, "teachers", user.uid));
    if (teacherByIdSnap.exists()) {
      return { allowed: false, reason: INSTITUTE_OWNER_DENIAL_REASON };
    }
  } catch (err) {
    console.warn("Unable to check teachers/{uid} during role check:", err);
  }

  // 3. Strict Institute Owner check: institutes/{user.uid} MUST exist (fail closed)
  try {
    const instituteSnap = await getDoc(doc(db, "institutes", user.uid));
    if (!instituteSnap.exists()) {
      return { allowed: false, reason: INSTITUTE_OWNER_DENIAL_REASON };
    }
    return { allowed: true };
  } catch (err) {
    console.error("Failed to verify institutes/{uid} ownership document:", err);
    return { allowed: false, reason: INSTITUTE_OWNER_DENIAL_REASON };
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  reportError(error, {
    area: "firestore",
    operation: operationType,
    path,
  });
  // Keep app functional during temporary network blips or offline state
  return errInfo;
}
