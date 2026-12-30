import express from "express";
import path from "path";
import crypto from "crypto";
import dotenv from "dotenv";
import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getAuth, type Auth, type DecodedIdToken } from "firebase-admin/auth";
import { initializeFirestore, getFirestore, FieldValue, type Firestore } from "firebase-admin/firestore";
import rateLimit from "express-rate-limit";

dotenv.config();

const PORT = 3000;
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "class-setu-2b8e4";

function normalizePrivateKey(raw: string): string {
  let key = raw.trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, "\n");
}

// ==========================================
// 1. FIREBASE ADMIN SDK INITIALIZATION
// ==========================================
let adminApp: App;
let adminInitError: string | null = null;

function initFirebaseAdminApp(): App {
  const existing = getApps()[0];
  if (existing) {
    return existing;
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
      const projectId = String(sa.project_id || FIREBASE_PROJECT_ID).trim();
      if (!sa.client_email || !sa.private_key) {
        throw new Error("FIREBASE_SERVICE_ACCOUNT is missing client_email or private_key.");
      }
      const app = initializeApp({
        credential: cert({
          ...sa,
          projectId,
          privateKey: normalizePrivateKey(String(sa.private_key)),
        }),
        projectId,
      });
      console.log("[Firebase Admin] Initialized with FIREBASE_SERVICE_ACCOUNT credential");
      return app;
    } catch (e: any) {
      adminInitError = e?.message || "Failed parsing FIREBASE_SERVICE_ACCOUNT";
      console.error("[Firebase Admin] Failed parsing FIREBASE_SERVICE_ACCOUNT:", adminInitError);
      return initializeApp({ projectId: FIREBASE_PROJECT_ID });
    }
  }

  if (process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_CLIENT_EMAIL) {
    try {
      const app = initializeApp({
        credential: cert({
          projectId: FIREBASE_PROJECT_ID,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL.trim(),
          privateKey: normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY),
        }),
        projectId: FIREBASE_PROJECT_ID,
      });
      console.log("[Firebase Admin] Initialized with FIREBASE_CLIENT_EMAIL & FIREBASE_PRIVATE_KEY");
      return app;
    } catch (e: any) {
      adminInitError = e?.message || "Failed initializing Firebase Admin cert";
      console.error("[Firebase Admin] Failed initializing cert credentials:", adminInitError);
      return initializeApp({ projectId: FIREBASE_PROJECT_ID });
    }
  }

  console.log(`[Firebase Admin] Initialized with projectId: ${FIREBASE_PROJECT_ID}`);
  return initializeApp({ projectId: FIREBASE_PROJECT_ID });
}

function initAdminFirestore(app: App): Firestore {
  try {
    // preferRest avoids gRPC/proto cold-start failures in Netlify/Lambda serverless functions
    return initializeFirestore(app, { preferRest: true });
  } catch (e: any) {
    console.warn("[Firebase Admin] initializeFirestore fallback to getFirestore:", e?.message || e);
    return getFirestore(app);
  }
}

adminApp = initFirebaseAdminApp();
export const adminAuth: Auth = getAuth(adminApp);
export const firestore: Firestore = initAdminFirestore(adminApp);

// ==========================================
// 2. STRICT 6-LAYER SCHEMAS & INTERFACES
// ==========================================
export type AttendanceStatus = "Present" | "Absent" | "Late";

export interface AuthenticatedRequest extends express.Request {
  user?: DecodedIdToken;
  instituteId?: string;
  role?: "owner" | "teacher";
  assignedBatches?: string[];
}

export interface InstituteDoc {
  instituteId: string;
  name: string;
  phone: string;
  createdAt?: string;
  updatedAt?: string;
  billingModel?: string;
  isSmsEnabled?: boolean;
  isSubscribed?: boolean;
  isWhatsAppEnabled?: boolean;
  smsSent?: number;
  whatsappSent?: number;
}

export interface BatchDoc {
  id?: string;
  instituteId: string;
  name: string;
  timings: string;
  createdAt: string;
}

export interface TeacherDoc {
  id?: string;
  instituteId: string;
  name: string;
  email: string;
  assignedBatches: string[];
  createdAt?: string;
}

export interface StudentDoc {
  id?: string;
  instituteId: string;
  batchId: string | null;
  serialNo: number | string;
  name: string;
  parentMobile: string;
  status: "active" | "inactive" | "ACTIVE" | "ARCHIVED" | "READY_TO_TRANSFER";
  parentName?: string;
  grade?: string;
  schoolName?: string;
  feesAmount?: number;
  feesPlan?: "quarterly" | "half-yearly";
  admissionDate?: string;
  createdAt?: string;
  updatedAt?: string;
  deleted_status?: number;
  isDeleted?: boolean;
  deletedAt?: any;
}

export interface AttendanceDoc {
  id?: string;
  instituteId: string;
  batchId: string;
  studentId: string;
  date: string;
  status: AttendanceStatus;
}

export interface FeeDoc {
  id?: string;
  instituteId: string;
  studentId: string;
  amount: number;
  status: "Paid" | "Partially Paid" | "Unpaid";
  dueDate: string;
  paidAmount?: number;
  installmentNumber?: number;
  paymentDate?: string;
}

export interface NotificationLog {
  id: string;
  studentId: string;
  type: "absent_alert" | "fee_reminder" | "notice";
  recipientMobile: string;
  text: string;
  sentAt: string;
  status: "Sent" | "Blocked" | "Delivered" | "Failed";
  medium: "WhatsApp" | "SMS";
}

// ==========================================
// 3. WHATSAPP ENV CONFIG (NO HARDCODED IDS / TOKENS, NEVER IN FIRESTORE)
// ==========================================
function getWhatsAppEnvConfig() {
  return {
    accessToken: (process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_API_TOKEN || "").trim(),
    phoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim(),
    businessAccountId: (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || "").trim(),
    defaultTemplate: (process.env.WHATSAPP_DEFAULT_TEMPLATE || "hello_world").trim(),
    languageCode: (process.env.WHATSAPP_LANGUAGE_CODE || "en_US").trim(),
  };
}

// ==========================================
// 4. TOP-LEVEL 6-LAYER FIRESTORE HELPERS
// ==========================================
export const institutesCol = () => firestore.collection("institutes");
export const batchesCol = () => firestore.collection("batches");
export const teachersCol = () => firestore.collection("teachers");
export const studentsCol = () => firestore.collection("students");
export const attendanceCol = () => firestore.collection("attendance");
export const feesCol = () => firestore.collection("fees");
export const transferRequestsCol = () => firestore.collection("transfer_requests");

function isValidDocId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.trim().length > 0 &&
    id.trim().length <= 128 &&
    /^[A-Za-z0-9_-]+$/.test(id.trim())
  );
}

function getSafeClientIp(req: express.Request): string {
  const nfIp = req.headers["x-nf-client-connection-ip"];
  if (typeof nfIp === "string" && nfIp.trim()) return nfIp.trim();
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.ip || "unknown";
}

const transferLookupLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { ip: false, trustProxy: false, xForwardedForHeader: false, keyGeneratorIpFallback: false },
  keyGenerator: (req: AuthenticatedRequest) => {
    return req.instituteId || req.user?.uid || getSafeClientIp(req);
  },
  message: { error: "Too many transfer lookup attempts. Please wait a minute and try again." },
});

function generateId(prefix: string): string {
  const random = crypto.randomBytes(4).toString("hex").toUpperCase();
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${random}`;
}

function formatWhatsAppNumber(phone: string): string {
  let clean = (phone || "").replace(/\D/g, "");
  if (clean.length === 11 && clean.startsWith("0")) {
    clean = clean.substring(1);
  }
  if (clean.length === 10) {
    clean = "91" + clean;
  }
  return clean;
}

function maskMobile(phone: string): string {
  const clean = (phone || "").replace(/\D/g, "");
  if (clean.length <= 4) return "****";
  return `${"*".repeat(Math.max(0, clean.length - 4))}${clean.slice(-4)}`;
}

// Meta WhatsApp Cloud API dispatcher (reads credentials strictly from env)
async function sendMetaWhatsAppMessage(
  recipientPhone: string,
  options: {
    type?: "template" | "text";
    templateName?: string;
    languageCode?: string;
    parameters?: string[];
    textMessage?: string;
  }
) {
  const cfg = getWhatsAppEnvConfig();
  if (!cfg.accessToken || !cfg.phoneNumberId) {
    return {
      success: false,
      error: "WhatsApp Cloud API credentials are not configured in server environment variables / Secret Manager.",
      simulated: true,
    };
  }

  const cleanPhone = formatWhatsAppNumber(recipientPhone);
  if (cleanPhone.length < 10) {
    return {
      success: false,
      error: "Student parent mobile number in Firestore is missing or invalid.",
    };
  }

  const graphUrl = `https://graph.facebook.com/v21.0/${cfg.phoneNumberId}/messages`;

  const payload: any = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: cleanPhone,
  };

  if (options.type === "text" && options.textMessage) {
    payload.type = "text";
    payload.text = { preview_url: false, body: options.textMessage };
  } else {
    const tName = options.templateName || cfg.defaultTemplate || "hello_world";
    const lang = options.languageCode || cfg.languageCode || "en_US";
    payload.type = "template";
    payload.template = {
      name: tName,
      language: { code: lang },
    };

    if (tName !== "hello_world" && options.parameters && options.parameters.length > 0) {
      payload.template.components = [
        {
          type: "body",
          parameters: options.parameters.map((p) => ({
            type: "text",
            text: p,
          })),
        },
      ];
    }
  }

  try {
    const res = await fetch(graphUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.accessToken}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (res.ok && data.messages?.[0]?.id) {
      return {
        success: true,
        messageId: data.messages[0].id,
      };
    }

    return {
      success: false,
      error: data.error?.message || data.error?.error_data?.details || "Meta Cloud API request failed",
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Network error connecting to Meta Graph API",
    };
  }
}

function normalizeAttendanceStatus(raw: unknown): AttendanceStatus | null {
  if (typeof raw !== "string") return null;
  const val = raw.trim().toLowerCase();
  if (val === "present" || val === "p") return "Present";
  if (val === "absent" || val === "a") return "Absent";
  if (val === "late" || val === "l" || val === "leave") return "Late";
  return null;
}

function calculateInstallmentDueDates(admissionDateStr: string, feesPlan: "quarterly" | "half-yearly"): string[] {
  const parts = (admissionDateStr || new Date().toISOString().split("T")[0]).split("-");
  const admYear = parseInt(parts[0], 10) || new Date().getFullYear();
  const admMonth = parseInt(parts[1], 10) || new Date().getMonth() + 1;
  const admDay = parseInt(parts[2], 10) || new Date().getDate();
  const academicStartYear = admMonth < 4 ? admYear - 1 : admYear;
  const clampDay = (day: number, month: number) => Math.min(day, month === 11 ? 30 : 31);

  if (feesPlan === "quarterly") {
    return [
      `${academicStartYear}-05-${String(clampDay(admDay, 5)).padStart(2, "0")}`,
      `${academicStartYear}-08-${String(clampDay(admDay, 8)).padStart(2, "0")}`,
      `${academicStartYear}-11-${String(clampDay(admDay, 11)).padStart(2, "0")}`,
      `${academicStartYear + 1}-01-${String(clampDay(admDay, 1)).padStart(2, "0")}`,
    ];
  }
  return [
    `${academicStartYear}-05-${String(clampDay(admDay, 5)).padStart(2, "0")}`,
    `${academicStartYear}-11-${String(clampDay(admDay, 11)).padStart(2, "0")}`,
  ];
}

// Strict helper to verify student ownership & read parentMobile exclusively from Firestore
async function getScopedStudent(instituteId: string, studentId: string): Promise<StudentDoc | null> {
  if (!studentId || typeof studentId !== "string") return null;
  const snap = await studentsCol().doc(studentId.trim()).get();
  if (!snap.exists) return null;
  const data = snap.data() as StudentDoc;
  if (data.instituteId !== instituteId) return null;
  return { id: snap.id, ...data };
}

function csvEscape(val: unknown): string {
  const s = String(val ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

// ==========================================
// 5. INPUT VALIDATORS
// ==========================================
function validateStudentInput(body: any): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Request payload must be a JSON object"] };
  }
  if (!body.name || typeof body.name !== "string" || body.name.trim().length < 2) {
    errors.push("Student name is required (minimum 2 characters).");
  }
  const cleanMobile = (body.parentMobile ? String(body.parentMobile) : "").replace(/\D/g, "");
  if (!cleanMobile || cleanMobile.length < 10) {
    errors.push("Valid 10-digit parent mobile number is required.");
  }
  if (body.feesAmount !== undefined && (typeof body.feesAmount !== "number" || body.feesAmount < 0 || isNaN(body.feesAmount))) {
    errors.push("Fees amount must be a non-negative number.");
  }
  if (body.feesPlan && !["quarterly", "half-yearly"].includes(body.feesPlan)) {
    errors.push("Fees plan must be either 'quarterly' or 'half-yearly'.");
  }
  return { valid: errors.length === 0, errors };
}

function validateBatchInput(body: any): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Request payload must be a JSON object"] };
  }
  if (!body.name || typeof body.name !== "string" || body.name.trim().length < 2) {
    errors.push("Batch name is required (minimum 2 characters).");
  }
  return { valid: errors.length === 0, errors };
}

function validateAttendanceMarkInput(body: any): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Request payload must be a JSON object"] };
  }
  if (!body.date || typeof body.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    errors.push("Date must be in format YYYY-MM-DD.");
  }
  if (!body.records || !Array.isArray(body.records) || body.records.length === 0) {
    errors.push("Attendance records array cannot be empty.");
  }
  return { valid: errors.length === 0, errors };
}

function validateFeePaymentInput(body: any): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!body || typeof body !== "object") {
    return { valid: false, errors: ["Request payload must be a JSON object"] };
  }
  const feeId = body.feeId || body.installmentId;
  if (!feeId || typeof feeId !== "string") {
    errors.push("feeId (or installmentId) is required.");
  }
  if (body.amount !== undefined && (typeof body.amount !== "number" || body.amount <= 0 || isNaN(body.amount))) {
    errors.push("Payment amount must be greater than 0.");
  }
  return { valid: errors.length === 0, errors };
}

// ==========================================
// 6. RATE LIMITERS
// ==========================================
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { ip: false, trustProxy: false, xForwardedForHeader: false, keyGeneratorIpFallback: false },
  keyGenerator: (req: express.Request) => getSafeClientIp(req),
  message: { error: "Rate limit exceeded. Too many requests, please try again in 15 minutes." },
});

const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { ip: false, trustProxy: false, xForwardedForHeader: false, keyGeneratorIpFallback: false },
  keyGenerator: (req: express.Request) => getSafeClientIp(req),
  message: { error: "Too many requests to this sensitive endpoint. Please try again later." },
});

const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { ip: false, trustProxy: false, xForwardedForHeader: false, keyGeneratorIpFallback: false },
  keyGenerator: (req: express.Request) => getSafeClientIp(req),
  message: { error: "Rate limit exceeded for write operations. Please slow down." },
});

const MAX_BULK_WHATSAPP_BATCH = 50;

const whatsappLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { ip: false, trustProxy: false, xForwardedForHeader: false, keyGeneratorIpFallback: false },
  keyGenerator: (req: AuthenticatedRequest) => {
    return req.instituteId || req.user?.uid || getSafeClientIp(req);
  },
  message: { error: "WhatsApp rate limit exceeded for your institute. Please wait a minute before sending more alerts." },
});

// ==========================================
// 7. AUTHENTICATION & TENANT MIDDLEWARE
// ==========================================
export const authenticateFirebaseUser = async (
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "Unauthorized: Missing or invalid Authorization header. Expected 'Authorization: Bearer <firebase_id_token>'",
    });
  }

  const token = authHeader.substring(7).trim();
  if (!token) {
    return res.status(401).json({ error: "Unauthorized: Token missing in Bearer header" });
  }

  let decodedToken: DecodedIdToken;
  try {
    decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
  } catch (error: any) {
    console.error("[Auth Middleware] Firebase ID Token verification failed:", error?.code || error?.message || error);
    return res.status(401).json({
      error: "Unauthorized: Invalid or expired Firebase ID token",
      details: error?.code || "auth/invalid-token",
    });
  }

  try {
    const claimRole = String(decodedToken.role || "").trim().toLowerCase();
    if (claimRole === "teacher") {
      req.role = "teacher";
      req.instituteId = typeof decodedToken.instituteId === "string" ? decodedToken.instituteId : "";
      if (!req.instituteId) {
        return res.status(403).json({ error: "Forbidden: Teacher token missing instituteId claim." });
      }
      // Load assignedBatches for teacher
      const teacherDoc = await teachersCol().doc(decodedToken.uid).get();
      if (!teacherDoc.exists || teacherDoc.data()?.instituteId !== req.instituteId) {
        return res.status(403).json({ error: "Forbidden: Teacher profile not found or institute mismatch." });
      }
      req.assignedBatches = Array.isArray(teacherDoc.data()?.assignedBatches)
        ? teacherDoc.data()!.assignedBatches
        : [];
    } else {
      // Secondary safety check: even if custom claim is missing (e.g. client-side secondaryAuth creation),
      // never grant owner access to a UID registered in teachers/{uid}
      const teacherDoc = await teachersCol().doc(decodedToken.uid).get();
      if (teacherDoc.exists) {
        const tData = teacherDoc.data() || {};
        req.role = "teacher";
        req.instituteId = typeof tData.instituteId === "string" ? tData.instituteId : "";
        if (!req.instituteId) {
          return res.status(403).json({ error: "Forbidden: Teacher profile missing instituteId." });
        }
        req.assignedBatches = Array.isArray(tData.assignedBatches) ? tData.assignedBatches : [];
      } else {
        req.role = "owner";
        req.instituteId = decodedToken.uid;
      }
    }

    next();
  } catch (error: any) {
    console.error("[Auth Middleware] Role/profile Firestore lookup failed:", {
      uid: decodedToken.uid,
      code: error?.code,
      message: error?.message || String(error),
    });
    return res.status(503).json({
      error: "Unable to verify account profile right now. Please try again.",
      code: "AUTH_PROFILE_LOOKUP_ERROR",
    });
  }
};

const requireOwner = (
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) => {
  if (req.role !== "owner") {
    return res.status(403).json({ error: "Forbidden: This action is restricted to institute owners." });
  }
  next();
};

const requireActiveInstitute = async (
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) => {
  const instituteId = req.instituteId;
  if (!instituteId) {
    return res.status(403).json({ error: "Forbidden: Missing institute context." });
  }

  try {
    const instSnap = await institutesCol().doc(instituteId).get();
    if (!instSnap.exists) {
      return res.status(403).json({
        error: "Access denied. Institute profile not found.",
      });
    }

    const data = instSnap.data() || {};
    const rawStatus = typeof data.status === "string" ? data.status.trim().toLowerCase() : "";

    if (rawStatus === "suspended") {
      return res.status(403).json({
        error: "Institute account is suspended. Please contact support.",
      });
    }

    if (
      rawStatus === "inactive" ||
      rawStatus === "expired" ||
      data.isActive === false ||
      data.subscribed === false ||
      data.isSubscribed === false
    ) {
      return res.status(403).json({
        error: "Institute subscription is inactive or expired. Please renew to continue.",
      });
    }

    next();
  } catch (err: any) {
    console.error(`[ActiveInstitute Middleware] Failed to check institute ${instituteId}:`, err.message);
    return res.status(503).json({
      error: "Unable to verify institute subscription status. Please try again.",
    });
  }
};

// ==========================================
// 8. EXPRESS APP INITIALIZATION
// ==========================================
export async function createExpressApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "1mb" }));
  app.use(generalLimiter);

  // -------------------------------------------------------------
  // HEALTH CHECK (Only unauthenticated /api/* route)
  // -------------------------------------------------------------
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      service: "ClasSetu Multi-Tenant API",
      schema: "6-layer-strict",
      auth: "firebase-admin-enforced",
      persistence: "firestore-isolated",
    });
  });

  // Enforce Firebase ID Token verification on every remaining /api/* route
  app.use("/api", authenticateFirebaseUser);

  // -------------------------------------------------------------
  // LAYER 1: INSTITUTE PROFILE (institutes/{ownerUid})
  // Never stores whatsappConfig or accessToken
  // -------------------------------------------------------------
  app.get("/api/institute/settings", requireOwner, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    try {
      const docSnap = await institutesCol().doc(instituteId).get();
      if (docSnap.exists) {
        const data = docSnap.data() || {};
        return res.json({
          instituteId,
          name: data.name || "My Coaching Institute",
          phone: data.phone || "",
          status: data.status || "active",
          billingModel: data.billingModel || "PAY_AS_YOU_GO",
          isSmsEnabled: data.isSmsEnabled ?? true,
          isSubscribed: data.isSubscribed ?? true,
          isWhatsAppEnabled: data.isWhatsAppEnabled ?? true,
          smsSent: Number(data.smsSent || 0),
          whatsappSent: Number(data.whatsappSent || 0),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        });
      }
      return res.status(403).json({
        error: "Access denied. Please use an Institute Owner account (teachers should use the Teacher Portal).",
      });
    } catch (err: any) {
      console.error(`[Settings GET] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to retrieve institute profile" });
    }
  });

  // Enforce active/subscribed institute status on every remaining protected /api/* route
  app.use("/api", requireActiveInstitute);

  app.put("/api/institute/settings", requireOwner, writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const { name, phone } = req.body || {};
    try {
      // Strictly whitelist allowed fields — never write whatsappConfig or accessToken
      const updates: Partial<InstituteDoc> = {
        instituteId,
        name: String(name || "").trim() || "My Coaching Institute",
        phone: String(phone || "").trim(),
        updatedAt: new Date().toISOString(),
      };
      await institutesCol().doc(instituteId).set(updates, { merge: true });
      res.json({ success: true, settings: updates });
    } catch (err: any) {
      console.error(`[Settings PUT] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to update institute settings" });
    }
  });

  // -------------------------------------------------------------
  // LAYER 2: BATCHES (batches/{batchId})
  // -------------------------------------------------------------
  app.get("/api/batches", async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    try {
      let queryRef: FirebaseFirestore.Query = batchesCol().where("instituteId", "==", instituteId);
      const snapshot = await queryRef.get();
      let batches: BatchDoc[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<BatchDoc, "id">),
      }));
      if (req.role === "teacher") {
        const allowed = new Set(req.assignedBatches || []);
        batches = batches.filter((b) => b.id && allowed.has(b.id));
      }
      res.json(batches);
    } catch (err: any) {
      console.error(`[Batches GET] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to fetch batches" });
    }
  });

  app.post("/api/batches", requireOwner, writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const validation = validateBatchInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: "Validation failed", details: validation.errors });
    }
    try {
      // Never accept document IDs from client requests — always generate unique server-side auto-ID and use .create()
      const batchRef = batchesCol().doc();
      const batchId = batchRef.id;
      const timings =
        typeof req.body.timings === "string" && req.body.timings.trim()
          ? req.body.timings.trim()
          : `${req.body.startTime || "07:00 AM"} - ${req.body.endTime || "08:30 AM"}`;

      const newBatch: BatchDoc = {
        instituteId,
        name: req.body.name.trim(),
        timings,
        createdAt: new Date().toISOString(),
      };
      await batchRef.create(newBatch);
      res.status(201).json({ id: batchId, ...newBatch });
    } catch (err: any) {
      console.error(`[Batch POST] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to create batch" });
    }
  });

  app.put("/api/batches/:id", requireOwner, writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const batchId = req.params.id;
    const validation = validateBatchInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: "Validation failed", details: validation.errors });
    }
    try {
      const docRef = batchesCol().doc(batchId);
      const docSnap = await docRef.get();
      if (!docSnap.exists || docSnap.data()?.instituteId !== instituteId) {
        return res.status(404).json({ error: `Batch ${batchId} not found in this institute` });
      }
      const timings =
        typeof req.body.timings === "string" && req.body.timings.trim()
          ? req.body.timings.trim()
          : `${req.body.startTime || "07:00 AM"} - ${req.body.endTime || "08:30 AM"}`;
      const updates = {
        name: req.body.name.trim(),
        timings,
      };
      await docRef.update(updates);
      res.json({ id: batchId, ...docSnap.data(), ...updates });
    } catch (err: any) {
      console.error(`[Batch PUT] Error for ${instituteId}/${batchId}:`, err.message);
      res.status(500).json({ error: "Failed to update batch" });
    }
  });

  app.delete("/api/batches/:id", requireOwner, writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const batchId = req.params.id;
    try {
      const docRef = batchesCol().doc(batchId);
      const docSnap = await docRef.get();
      if (!docSnap.exists || docSnap.data()?.instituteId !== instituteId) {
        return res.status(404).json({ error: `Batch ${batchId} not found in this institute` });
      }
      await docRef.delete();

      const studentsInBatch = await studentsCol()
        .where("instituteId", "==", instituteId)
        .where("batchId", "==", batchId)
        .get();
      if (!studentsInBatch.empty) {
        const bw = firestore.batch();
        studentsInBatch.docs.forEach((d) => bw.update(d.ref, { batchId: null }));
        await bw.commit();
      }
      res.json({ success: true, message: `Batch ${batchId} deleted and students unassigned` });
    } catch (err: any) {
      console.error(`[Batch DELETE] Error for ${instituteId}/${batchId}:`, err.message);
      res.status(500).json({ error: "Failed to delete batch" });
    }
  });

  // -------------------------------------------------------------
  // LAYER 3: TEACHERS (teachers/{teacherUid}) — Admin SDK Auth UID, NO password field
  // -------------------------------------------------------------
  app.get("/api/teachers", requireOwner, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    try {
      const snap = await teachersCol().where("instituteId", "==", instituteId).get();
      const teachers: TeacherDoc[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          instituteId: data.instituteId,
          name: data.name || "",
          email: data.email || "",
          assignedBatches: Array.isArray(data.assignedBatches) ? data.assignedBatches : [],
          createdAt: data.createdAt || "",
        };
      });
      res.json(teachers);
    } catch (err: any) {
      console.error(`[Teachers GET] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to fetch teachers" });
    }
  });

  app.post("/api/teachers", requireOwner, sensitiveLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const rawName = String(req.body?.name || "").trim();
    const rawEmail = String(req.body?.email || "").trim().toLowerCase();
    const assignedBatches = Array.isArray(req.body?.assignedBatches)
      ? req.body.assignedBatches.filter((b: unknown): b is string => typeof b === "string" && b.trim().length > 0)
      : [];

    if (rawName.length < 2) {
      return res.status(400).json({ error: "Teacher name is required (minimum 2 characters)." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return res.status(400).json({ error: "A valid teacher email address is required." });
    }

    let createdUserUid: string | null = null;
    try {
      if (assignedBatches.length > 0) {
        const ownedBatchesSnap = await batchesCol().where("instituteId", "==", instituteId).get();
        const ownedBatchIds = new Set(ownedBatchesSnap.docs.map((d) => d.id));
        const hasForeignBatch = assignedBatches.some((bid: string) => !ownedBatchIds.has(bid));
        if (hasForeignBatch) {
          return res.status(400).json({ error: "One or more assigned batches do not belong to your institute." });
        }
      }

      // Never accept or store an admin-supplied plaintext password.
      // Create Auth user with an unexposed cryptographically random password; teacher sets real password via reset email.
      const randomPassword = crypto.randomBytes(24).toString("base64url");
      const userRecord = await adminAuth.createUser({
        email: rawEmail,
        password: randomPassword,
        displayName: rawName,
      });
      createdUserUid = userRecord.uid;

      await adminAuth.setCustomUserClaims(userRecord.uid, {
        role: "teacher",
        instituteId,
      });

      const teacherDoc: TeacherDoc & { role: "teacher" } = {
        instituteId,
        name: rawName,
        email: rawEmail,
        role: "teacher",
        assignedBatches,
        createdAt: new Date().toISOString(),
      };

      // Document ID is strictly the Firebase Auth UID; use .create() so existing docs cannot be overwritten
      await teachersCol().doc(userRecord.uid).create(teacherDoc);

      res.status(201).json({
        success: true,
        teacher: { id: userRecord.uid, ...teacherDoc },
        message: "Teacher account created with Auth UID and custom claims. Send password reset email so the teacher can set their password.",
      });
    } catch (err: any) {
      if (createdUserUid) {
        await adminAuth.deleteUser(createdUserUid).catch((cleanupErr) => {
          console.error(`[Teachers POST] Failed to roll back Auth user ${createdUserUid}:`, cleanupErr.message);
        });
      }
      console.error(`[Teachers POST] Error for ${instituteId}:`, err.code || err.message);
      if (err.code === "auth/email-already-exists") {
        return res.status(409).json({ error: "This email address is already registered in Firebase Authentication." });
      }
      res.status(500).json({ error: err.message || "Failed to create teacher account" });
    }
  });

  app.put("/api/teachers/:id", requireOwner, writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const teacherUid = req.params.id;
    try {
      const docRef = teachersCol().doc(teacherUid);
      const docSnap = await docRef.get();
      if (!docSnap.exists || docSnap.data()?.instituteId !== instituteId) {
        return res.status(404).json({ error: `Teacher ${teacherUid} not found in this institute` });
      }

      const updates: Partial<TeacherDoc> = {};
      if (typeof req.body?.name === "string" && req.body.name.trim().length >= 2) {
        updates.name = req.body.name.trim();
      }
      if (Array.isArray(req.body?.assignedBatches)) {
        const nextBatches = req.body.assignedBatches.filter(
          (b: unknown): b is string => typeof b === "string" && b.trim().length > 0
        );
        if (nextBatches.length > 0) {
          const ownedBatchesSnap = await batchesCol().where("instituteId", "==", instituteId).get();
          const ownedBatchIds = new Set(ownedBatchesSnap.docs.map((d) => d.id));
          if (nextBatches.some((bid: string) => !ownedBatchIds.has(bid))) {
            return res.status(400).json({ error: "One or more assigned batches do not belong to your institute." });
          }
        }
        updates.assignedBatches = nextBatches;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: "No valid fields to update." });
      }

      await docRef.update(updates);
      const updated = docSnap.data()!;
      res.json({
        success: true,
        teacher: {
          id: teacherUid,
          instituteId: updated.instituteId,
          name: updates.name ?? updated.name,
          email: updated.email,
          assignedBatches: updates.assignedBatches ?? updated.assignedBatches ?? [],
          createdAt: updated.createdAt,
        },
      });
    } catch (err: any) {
      console.error(`[Teachers PUT] Error for ${instituteId}/${teacherUid}:`, err.message);
      res.status(500).json({ error: "Failed to update teacher" });
    }
  });

  app.delete("/api/teachers/:id", requireOwner, sensitiveLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const teacherUid = req.params.id;
    try {
      const docRef = teachersCol().doc(teacherUid);
      const docSnap = await docRef.get();
      if (!docSnap.exists || docSnap.data()?.instituteId !== instituteId) {
        return res.status(404).json({ error: `Teacher ${teacherUid} not found in this institute` });
      }

      await docRef.delete();
      try {
        await adminAuth.deleteUser(teacherUid);
      } catch (authErr: any) {
        if (authErr.code !== "auth/user-not-found") {
          console.warn(`[Teachers DELETE] Could not delete Auth user ${teacherUid}:`, authErr.message);
        }
      }
      res.json({ success: true, message: "Teacher account and Auth record removed." });
    } catch (err: any) {
      console.error(`[Teachers DELETE] Error for ${instituteId}/${teacherUid}:`, err.message);
      res.status(500).json({ error: "Failed to delete teacher" });
    }
  });

  // -------------------------------------------------------------
  // LAYER 4: STUDENTS (students/{studentId})
  // -------------------------------------------------------------
  app.get("/api/students", async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    try {
      let queryRef: FirebaseFirestore.Query = studentsCol().where("instituteId", "==", instituteId);
      if (req.role === "teacher") {
        const assigned = req.assignedBatches || [];
        if (assigned.length === 0) return res.json([]);
        queryRef = queryRef.where("batchId", "in", assigned.slice(0, 30));
      }
      const snapshot = await queryRef.get();
      const students: StudentDoc[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StudentDoc, "id">),
        }))
        .filter((s) => s.isDeleted !== true && s.deleted_status !== 1);
      res.json(students);
    } catch (err: any) {
      console.error(`[Students GET] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to fetch students" });
    }
  });

  app.post("/api/students", requireOwner, writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const validation = validateStudentInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: "Validation failed", details: validation.errors });
    }

    try {
      const requestedBatchId =
        typeof req.body.batchId === "string" && req.body.batchId.trim() ? req.body.batchId.trim() : null;
      if (requestedBatchId) {
        const batchSnap = await batchesCol().doc(requestedBatchId).get();
        if (!batchSnap.exists || batchSnap.data()?.instituteId !== instituteId) {
          return res.status(400).json({ error: "Specified batch does not exist in your institute." });
        }
      }

      // Never accept document IDs from client requests — always generate unique server-side auto-ID and use .create()
      const studentRef = studentsCol().doc();
      const studentId = studentRef.id;
      const feesAmount = Number(req.body.feesAmount || 0);
      const feesPlan: "quarterly" | "half-yearly" = req.body.feesPlan === "half-yearly" ? "half-yearly" : "quarterly";
      const admissionDate = req.body.admissionDate || new Date().toISOString().split("T")[0];

      const existingCountSnap = await studentsCol().where("instituteId", "==", instituteId).get();
      const serialNo = req.body.serialNo ?? existingCountSnap.size + 1;

      const newStudent: StudentDoc = {
        instituteId,
        batchId: requestedBatchId,
        serialNo,
        name: req.body.name.trim(),
        parentMobile: String(req.body.parentMobile).trim(),
        status: "active",
        parentName: String(req.body.parentName || "").trim(),
        grade: String(req.body.class || req.body.grade || "Grade 10"),
        schoolName: String(req.body.schoolName || "").trim(),
        feesAmount,
        feesPlan,
        admissionDate,
        deleted_status: 0,
        isDeleted: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await studentRef.create(newStudent);

      if (feesAmount > 0) {
        const dueDates = calculateInstallmentDueDates(admissionDate, feesPlan);
        const count = dueDates.length;
        const baseAmount = Math.floor(feesAmount / count);
        const remainder = feesAmount - baseAmount * count;
        if (feesAmount > 0) {
          const bw = firestore.batch();
          for (let i = 0; i < count; i++) {
            const instAmount = i === count - 1 ? baseAmount + remainder : baseAmount;
            if (instAmount <= 0) continue;
            const feeRef = feesCol().doc();
            const feeDoc: FeeDoc = {
              instituteId,
              studentId,
              amount: instAmount,
              status: "Unpaid",
              dueDate: dueDates[i],
              paidAmount: 0,
              installmentNumber: i + 1,
            };
            bw.create(feeRef, feeDoc);
          }
          await bw.commit();
        }
      }

      res.status(201).json({ id: studentId, ...newStudent });
    } catch (err: any) {
      console.error(`[Student POST] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to create student" });
    }
  });

  app.put("/api/students/:id", requireOwner, writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const studentId = req.params.id;
    const validation = validateStudentInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: "Validation failed", details: validation.errors });
    }

    try {
      const docRef = studentsCol().doc(studentId);
      const docSnap = await docRef.get();
      if (!docSnap.exists || docSnap.data()?.instituteId !== instituteId) {
        return res.status(404).json({ error: `Student ${studentId} not found in this institute` });
      }

      const nextBatchId =
        req.body.batchId !== undefined && typeof req.body.batchId === "string" && req.body.batchId.trim()
          ? req.body.batchId.trim()
          : null;
      if (nextBatchId) {
        const batchSnap = await batchesCol().doc(nextBatchId).get();
        if (!batchSnap.exists || batchSnap.data()?.instituteId !== instituteId) {
          return res.status(400).json({ error: "Specified batch does not exist in your institute." });
        }
      }

      const updates: Partial<StudentDoc> = {
        name: req.body.name.trim(),
        parentMobile: String(req.body.parentMobile).trim(),
        parentName: String(req.body.parentName || "").trim(),
        grade: String(req.body.class || req.body.grade || "Grade 10"),
        schoolName: String(req.body.schoolName || "").trim(),
        batchId: nextBatchId,
        status: req.body.status || "active",
        updatedAt: new Date().toISOString(),
      };

      await docRef.update(updates);
      res.json({ id: studentId, ...docSnap.data(), ...updates });
    } catch (err: any) {
      console.error(`[Student PUT] Error for ${instituteId}/${studentId}:`, err.message);
      res.status(500).json({ error: "Failed to update student" });
    }
  });

  app.delete("/api/students/:id", requireOwner, writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const studentId = req.params.id;
    try {
      const docRef = studentsCol().doc(studentId);
      const docSnap = await docRef.get();
      if (!docSnap.exists || docSnap.data()?.instituteId !== instituteId) {
        return res.status(404).json({ error: `Student ${studentId} not found in this institute` });
      }

      // Soft delete so student disappears from active institute views but stays discoverable for transfers
      await docRef.update({
        isDeleted: true,
        deleted_status: 1,
        deletedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      res.json({ success: true, message: `Student ${studentId} archived and removed from active lists` });
    } catch (err: any) {
      console.error(`[Student DELETE] Error for ${instituteId}/${studentId}:`, err.message);
      res.status(500).json({ error: "Failed to remove student" });
    }
  });

  // -------------------------------------------------------------
  // LAYER 5: ATTENDANCE (attendance/{recordId})
  // Status strictly 'Present' | 'Absent' | 'Late'
  // -------------------------------------------------------------
  app.get("/api/attendance", async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    try {
      let queryRef: FirebaseFirestore.Query = attendanceCol().where("instituteId", "==", instituteId);
      if (req.role === "teacher") {
        const assigned = req.assignedBatches || [];
        if (assigned.length === 0) return res.json([]);
        queryRef = queryRef.where("batchId", "in", assigned.slice(0, 30));
      }
      const snapshot = await queryRef.get();
      const records: AttendanceDoc[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AttendanceDoc, "id">),
      }));
      res.json(records);
    } catch (err: any) {
      console.error(`[Attendance GET] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to fetch attendance records" });
    }
  });

  app.post("/api/attendance/mark", writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const validation = validateAttendanceMarkInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: "Validation failed", details: validation.errors });
    }

    const { date, records } = req.body;

    try {
      const bw = firestore.batch();
      const absentStudents: StudentDoc[] = [];
      let savedCount = 0;

      for (const rec of records) {
        const normalizedStatus = normalizeAttendanceStatus(rec?.status);
        if (!rec?.studentId || !normalizedStatus) continue;

        // Fetch authoritative student doc from Firestore and verify institute ownership
        const student = await getScopedStudent(instituteId, rec.studentId);
        if (!student || !student.id || student.instituteId !== instituteId) continue;

        // Never trust client-supplied batchId — strictly use the student's Firestore batchId
        const authoritativeBatchId = typeof student.batchId === "string" ? student.batchId.trim() : "";
        if (req.role === "teacher") {
          const assigned = req.assignedBatches || [];
          if (!authoritativeBatchId || !assigned.includes(authoritativeBatchId)) {
            continue;
          }
        }

        const recordId = `${instituteId}_${date}_${student.id}`;
        const attendanceDoc: AttendanceDoc = {
          instituteId,
          batchId: authoritativeBatchId,
          studentId: student.id,
          date,
          status: normalizedStatus,
        };
        bw.set(attendanceCol().doc(recordId), attendanceDoc);
        savedCount++;

        if (normalizedStatus === "Absent") {
          absentStudents.push(student);
        }
      }

      await bw.commit();

      // Dispatch WhatsApp alerts strictly to Firestore-stored parentMobile for Absent students (only when enabled)
      const dispatchedLogs: NotificationLog[] = [];
      const instSnap = await institutesCol().doc(instituteId).get();
      const whatsAppEnabled = instSnap.data()?.isWhatsAppEnabled !== false;
      if (whatsAppEnabled) {
        for (const student of absentStudents) {
          const mobile = student.parentMobile;
          if (!mobile || !student.id) continue;
          const msgText = `Absence Alert: Dear ${student.parentName || "Parent"}, ${student.name} was marked ABSENT today (${date}). Please contact institute management if unexpected.`;
          const waRes = await sendMetaWhatsAppMessage(mobile, {
            type: "template",
            templateName: getWhatsAppEnvConfig().defaultTemplate,
            languageCode: getWhatsAppEnvConfig().languageCode,
          });

          dispatchedLogs.push({
            id: generateId("LOG"),
            studentId: student.id,
            type: "absent_alert",
            recipientMobile: maskMobile(mobile),
            text: msgText,
            sentAt: new Date().toISOString(),
            status: waRes.success ? "Sent" : "Failed",
            medium: "WhatsApp",
          });
        }
      }

      if (dispatchedLogs.length > 0) {
        const sentCount = dispatchedLogs.filter((l) => l.status === "Sent").length;
        if (sentCount > 0) {
          await institutesCol().doc(instituteId).set(
            { whatsappSent: FieldValue.increment(sentCount), updatedAt: new Date().toISOString() },
            { merge: true }
          );
        }
      }

      res.json({
        success: true,
        message: `Marked attendance for ${savedCount} students.`,
        absentCount: absentStudents.length,
        dispatchedLogs,
      });
    } catch (err: any) {
      console.error(`[Attendance Mark POST] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to mark attendance" });
    }
  });

  // -------------------------------------------------------------
  // SECURED WHATSAPP ENDPOINTS (NO client-supplied parentMobile!)
  // Fetches student doc server-side scoped strictly to instituteId
  // -------------------------------------------------------------
  app.post("/api/absent/send-whatsapp", whatsappLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const { studentId, date, customMessage } = req.body || {};

    if (!studentId || typeof studentId !== "string") {
      return res.status(400).json({ error: "studentId is required. Client-supplied phone numbers are not accepted." });
    }

    try {
      const student = await getScopedStudent(instituteId, studentId);
      if (!student || !student.id) {
        return res.status(404).json({ error: "Student not found in your institute." });
      }

      if (req.role === "teacher" && (!student.batchId || !(req.assignedBatches || []).includes(student.batchId))) {
        return res.status(403).json({ error: "Forbidden: Student is not in your assigned batches." });
      }

      const parentMobile = student.parentMobile;
      if (!parentMobile) {
        return res.status(400).json({ error: "No parentMobile stored for this student in Firestore." });
      }

      const instSnap = await institutesCol().doc(instituteId).get();
      if (instSnap.data()?.isWhatsAppEnabled === false) {
        return res.status(403).json({
          success: false,
          error: "WhatsApp alerts are disabled for this institute by the administrator.",
        });
      }
      const instName = String(instSnap.data()?.name || "ClasSetu");
      const targetDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? date
        : new Date().toISOString().split("T")[0];

      const message =
        typeof customMessage === "string" && customMessage.trim()
          ? customMessage.trim()
          : `Absence Alert: Dear ${student.parentName || "Parent"}, ${student.name} was marked ABSENT on ${targetDate} at ${instName}.`;

      const cfg = getWhatsAppEnvConfig();
      const waRes = await sendMetaWhatsAppMessage(parentMobile, {
        type: "template",
        templateName: cfg.defaultTemplate,
        languageCode: cfg.languageCode,
      });

      if (waRes.success) {
        await institutesCol().doc(instituteId).set(
          { whatsappSent: FieldValue.increment(1), updatedAt: new Date().toISOString() },
          { merge: true }
        );
      }

      const logEntry: NotificationLog = {
        id: generateId("LOG"),
        studentId: student.id,
        type: "absent_alert",
        recipientMobile: maskMobile(parentMobile),
        text: message,
        sentAt: new Date().toISOString(),
        status: waRes.success ? "Sent" : "Failed",
        medium: "WhatsApp",
      };

      res.json({
        success: waRes.success,
        messageId: waRes.messageId,
        log: logEntry,
        error: waRes.error,
      });
    } catch (err: any) {
      console.error(`[Absent WhatsApp POST] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to send absent alert" });
    }
  });

  app.post("/api/absent/bulk-whatsapp", whatsappLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const rawStudentIds: unknown[] = Array.isArray(req.body?.studentIds)
      ? req.body.studentIds
      : Array.isArray(req.body?.records)
      ? req.body.records.map((r: any) => r?.studentId)
      : [];

    const studentIds = [...new Set(rawStudentIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))];
    if (studentIds.length === 0) {
      return res.status(400).json({ error: "studentIds array (or records with studentId) is required. Client-supplied phone numbers are not accepted." });
    }
    if (studentIds.length > MAX_BULK_WHATSAPP_BATCH) {
      return res.status(400).json({
        error: `Bulk WhatsApp batch limit exceeded. Maximum ${MAX_BULK_WHATSAPP_BATCH} students per request.`,
      });
    }

    const customMessageMap = new Map<string, string>();
    if (Array.isArray(req.body?.records)) {
      for (const r of req.body.records) {
        if (typeof r?.studentId === "string" && typeof r?.customMessage === "string" && r.customMessage.trim()) {
          customMessageMap.set(r.studentId, r.customMessage.trim());
        }
      }
    }

    try {
      const instSnap = await institutesCol().doc(instituteId).get();
      if (instSnap.data()?.isWhatsAppEnabled === false) {
        return res.status(403).json({
          success: false,
          error: "WhatsApp alerts are disabled for this institute by the administrator.",
        });
      }
      const instName = String(instSnap.data()?.name || "ClasSetu");
      const targetDate = typeof req.body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date)
        ? req.body.date
        : new Date().toISOString().split("T")[0];
      const cfg = getWhatsAppEnvConfig();

      const results: NotificationLog[] = [];
      let sentCount = 0;

      for (const sid of studentIds) {
        const student = await getScopedStudent(instituteId, sid);
        if (!student || !student.id || !student.parentMobile) continue;
        if (req.role === "teacher" && (!student.batchId || !(req.assignedBatches || []).includes(student.batchId))) {
          continue;
        }

        const msg =
          customMessageMap.get(student.id) ||
          `Absence Alert: Dear ${student.parentName || "Parent"}, ${student.name} was marked ABSENT on ${targetDate} at ${instName}.`;

        const waRes = await sendMetaWhatsAppMessage(student.parentMobile, {
          type: "template",
          templateName: cfg.defaultTemplate,
          languageCode: cfg.languageCode,
        });

        if (waRes.success) sentCount++;

        results.push({
          id: generateId("LOG"),
          studentId: student.id,
          type: "absent_alert",
          recipientMobile: maskMobile(student.parentMobile),
          text: msg,
          sentAt: new Date().toISOString(),
          status: waRes.success ? "Sent" : "Failed",
          medium: "WhatsApp",
        });
      }

      if (sentCount > 0) {
        await institutesCol().doc(instituteId).set(
          { whatsappSent: FieldValue.increment(sentCount), updatedAt: new Date().toISOString() },
          { merge: true }
        );
      }

      res.json({
        success: true,
        count: results.length,
        sentCount,
        logs: results,
      });
    } catch (err: any) {
      console.error(`[Bulk Absent WhatsApp POST] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to dispatch bulk absent alerts" });
    }
  });

  app.get("/api/attendance/analytics", async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    try {
      let queryRef: FirebaseFirestore.Query = attendanceCol().where("instituteId", "==", instituteId);
      if (req.role === "teacher") {
        const assigned = req.assignedBatches || [];
        if (assigned.length === 0) {
          return res.json({ totalRecords: 0, presentCount: 0, absentCount: 0, lateCount: 0, averageAttendanceRate: 100 });
        }
        queryRef = queryRef.where("batchId", "in", assigned.slice(0, 30));
      }
      const snapshot = await queryRef.get();
      const records = snapshot.docs.map((d) => d.data() as AttendanceDoc);
      const total = records.length;
      const present = records.filter((r) => r.status === "Present").length;
      const absent = records.filter((r) => r.status === "Absent").length;
      const late = records.filter((r) => r.status === "Late").length;
      const rate = total > 0 ? Math.round(((present + late) / total) * 100) : 100;

      res.json({
        totalRecords: total,
        presentCount: present,
        absentCount: absent,
        lateCount: late,
        averageAttendanceRate: rate,
      });
    } catch (err: any) {
      console.error(`[Attendance Analytics] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to compute attendance analytics" });
    }
  });

  // -------------------------------------------------------------
  // LAYER 6: FEES (fees/{feeId}) — amount > 0
  // -------------------------------------------------------------
  app.get("/api/fees/installments", requireOwner, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    try {
      const snapshot = await feesCol().where("instituteId", "==", instituteId).get();
      const fees: FeeDoc[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FeeDoc, "id">),
      }));
      res.json(fees);
    } catch (err: any) {
      console.error(`[Fees GET] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to fetch fees" });
    }
  });

  app.post("/api/fees/pay", requireOwner, writeLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const validation = validateFeePaymentInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: "Validation failed", details: validation.errors });
    }

    const feeId = String(req.body.feeId || req.body.installmentId);
    const { amount, paymentDate } = req.body;

    try {
      const docRef = feesCol().doc(feeId);
      const docSnap = await docRef.get();
      if (!docSnap.exists || docSnap.data()?.instituteId !== instituteId) {
        return res.status(404).json({ error: `Fee record ${feeId} not found in this institute` });
      }

      const fee = docSnap.data() as FeeDoc;
      const payAmount = Number(amount) || fee.amount;
      const newPaid = Math.min(fee.amount, (fee.paidAmount || 0) + payAmount);
      const newStatus: FeeDoc["status"] = newPaid >= fee.amount ? "Paid" : "Partially Paid";
      const pDate = paymentDate || new Date().toISOString().split("T")[0];

      await docRef.update({
        paidAmount: newPaid,
        status: newStatus,
        paymentDate: pDate,
      });

      res.json({
        success: true,
        installment: {
          id: feeId,
          ...fee,
          paidAmount: newPaid,
          status: newStatus,
          paymentDate: pDate,
        },
      });
    } catch (err: any) {
      console.error(`[Fee Pay POST] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to process fee payment" });
    }
  });

  app.post("/api/fees/reminder-trigger", requireOwner, whatsappLimiter, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const { studentId, feeId } = req.body || {};

    if (!studentId || typeof studentId !== "string") {
      return res.status(400).json({ error: "studentId is required. Client-supplied phone numbers are not accepted." });
    }

    try {
      const student = await getScopedStudent(instituteId, studentId);
      if (!student || !student.id) {
        return res.status(404).json({ error: "Student not found in your institute." });
      }
      if (!student.parentMobile) {
        return res.status(400).json({ error: "No parentMobile stored for this student in Firestore." });
      }

      let dueAmount = 0;
      let dueDate = "";
      if (feeId && typeof feeId === "string") {
        const feeSnap = await feesCol().doc(feeId).get();
        if (feeSnap.exists && feeSnap.data()?.instituteId === instituteId && feeSnap.data()?.studentId === student.id) {
          const feeData = feeSnap.data() as FeeDoc;
          dueAmount = Math.max(0, feeData.amount - (feeData.paidAmount || 0));
          dueDate = feeData.dueDate;
        }
      }

      const instSnap = await institutesCol().doc(instituteId).get();
      if (instSnap.data()?.isWhatsAppEnabled === false) {
        return res.status(403).json({
          success: false,
          error: "WhatsApp alerts are disabled for this institute by the administrator.",
        });
      }
      const instName = String(instSnap.data()?.name || "ClasSetu");
      const msg = dueAmount > 0
        ? `Fee Due Alert: Hello ${student.parentName || "Parent"}, ${student.name} has a pending fee installment of ₹${dueAmount}${dueDate ? ` due on ${dueDate}` : ""}. Please settle at ${instName}.`
        : `Fee Reminder: Hello ${student.parentName || "Parent"}, please check pending fee dues for ${student.name} at ${instName}.`;

      const cfg = getWhatsAppEnvConfig();
      const waRes = await sendMetaWhatsAppMessage(student.parentMobile, {
        type: "template",
        templateName: cfg.defaultTemplate,
        languageCode: cfg.languageCode,
      });

      if (waRes.success) {
        await institutesCol().doc(instituteId).set(
          { whatsappSent: FieldValue.increment(1), updatedAt: new Date().toISOString() },
          { merge: true }
        );
      }

      const logEntry: NotificationLog = {
        id: generateId("LOG"),
        studentId: student.id,
        type: "fee_reminder",
        recipientMobile: maskMobile(student.parentMobile),
        text: msg,
        sentAt: new Date().toISOString(),
        status: waRes.success ? "Sent" : "Failed",
        medium: "WhatsApp",
      };

      res.json({
        success: waRes.success,
        log: logEntry,
        messageId: waRes.messageId,
        error: waRes.error,
      });
    } catch (err: any) {
      console.error(`[Fee Reminder POST] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to send fee reminder" });
    }
  });

  // -------------------------------------------------------------
  // WHATSAPP CONFIGURATION (STRICTLY ENV-BASED, NO FIRESTORE SECRETS)
  // -------------------------------------------------------------
  app.get("/api/whatsapp/config", requireOwner, async (_req: AuthenticatedRequest, res) => {
    const cfg = getWhatsAppEnvConfig();
    const maskedToken = cfg.accessToken
      ? `${cfg.accessToken.substring(0, 4)}...${cfg.accessToken.slice(-4)}`
      : "";

    res.json({
      configured: Boolean(cfg.accessToken && cfg.phoneNumberId),
      source: "environment",
      maskedToken,
      phoneNumberId: cfg.phoneNumberId ? `${cfg.phoneNumberId.slice(0, 4)}...` : "",
      businessAccountId: cfg.businessAccountId ? `${cfg.businessAccountId.slice(0, 4)}...` : "",
      defaultTemplate: cfg.defaultTemplate,
      languageCode: cfg.languageCode,
    });
  });

  app.post("/api/whatsapp/config", requireOwner, sensitiveLimiter, (_req, res) => {
    res.status(400).json({
      error: "Storing WhatsApp credentials or access tokens in Firestore is disabled. Configure WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, and WHATSAPP_BUSINESS_ACCOUNT_ID via environment variables / Secret Manager.",
    });
  });

  // -------------------------------------------------------------
  // REPORTS DOWNLOAD (Scoped to req.instituteId)
  // -------------------------------------------------------------
  app.get("/api/reports/download", requireOwner, async (req: AuthenticatedRequest, res) => {
    const instituteId = req.instituteId!;
    const { type } = req.query;

    try {
      if (type === "students") {
        const snap = await studentsCol().where("instituteId", "==", instituteId).get();
        let csv = "ID,SerialNo,Name,Parent Mobile,Batch ID,Status\n";
        snap.docs.forEach((d) => {
          const s = d.data() as StudentDoc;
          if (s.isDeleted === true || s.deleted_status === 1) return;
          csv += [d.id, s.serialNo, s.name, s.parentMobile, s.batchId || "", s.status].map(csvEscape).join(",") + "\n";
        });
        res.setHeader("Content-Type", "text/csv");
        res.setHeader("Content-Disposition", 'attachment; filename="students.csv"');
        return res.send(csv);
      }

      const snap = await attendanceCol().where("instituteId", "==", instituteId).get();
      let csv = "Date,Batch ID,Student ID,Status\n";
      snap.docs.forEach((d) => {
        const r = d.data() as AttendanceDoc;
        csv += [r.date, r.batchId, r.studentId, r.status].map(csvEscape).join(",") + "\n";
      });
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", 'attachment; filename="attendance.csv"');
      return res.send(csv);
    } catch (err: any) {
      console.error(`[Reports Download] Error for ${instituteId}:`, err.message);
      res.status(500).json({ error: "Failed to generate report" });
    }
  });

  // -------------------------------------------------------------
  // CROSS-INSTITUTE STUDENT TRANSFERS (Admin SDK verified & atomic)
  // Keeps `students` strictly isolated to instituteId == request.auth.uid
  // -------------------------------------------------------------
  // Intentionally searches regardless of isDeleted / deleted_status so soft-deleted students remain transferable
  async function findStudentByTransferCode(rawCode: string) {
    const directSnap = await studentsCol().doc(rawCode).get();
    if (directSnap.exists) {
      return directSnap;
    }
    const bySerialSnap = await studentsCol().where("serialNo", "==", rawCode).limit(1).get();
    if (!bySerialSnap.empty) {
      return bySerialSnap.docs[0];
    }
    return null;
  }

  // Scoped lookup returning ONLY minimal non-sensitive fields
  app.post("/api/transfers/lookup", requireOwner, transferLookupLimiter, async (req: AuthenticatedRequest, res) => {
    const callerInstituteId = req.instituteId!;
    const rawCode = typeof req.body?.studentCode === "string" ? req.body.studentCode.trim() : "";

    if (!isValidDocId(rawCode)) {
      return res.status(400).json({ error: "Invalid student transfer code format." });
    }

    try {
      const studentSnap = await findStudentByTransferCode(rawCode);
      if (!studentSnap || !studentSnap.exists) {
        return res.status(404).json({ error: "No student record found for the provided code." });
      }

      const data = studentSnap.data() || {};
      const ownerInstituteId = typeof data.instituteId === "string" ? data.instituteId : "";
      let currentInstituteName = "Registered Institute";

      if (ownerInstituteId) {
        const instSnap = await institutesCol().doc(ownerInstituteId).get();
        if (instSnap.exists && typeof instSnap.data()?.name === "string" && instSnap.data()!.name.trim()) {
          currentInstituteName = instSnap.data()!.name.trim();
        }
      }

      return res.json({
        found: true,
        student: {
          id: studentSnap.id,
          serialNo: data.serialNo ?? studentSnap.id,
          name: typeof data.name === "string" ? data.name : "",
          grade: typeof data.grade === "string" && data.grade ? data.grade : (typeof data.gradeLevel === "string" ? data.gradeLevel : ""),
          currentInstituteName,
          isOwnedByCurrentInstitute: ownerInstituteId === callerInstituteId,
        },
      });
    } catch (err: any) {
      console.error(`[Transfer Lookup] Error for ${callerInstituteId}:`, {
        code: err?.code,
        message: err?.message || String(err),
      });
      return res.status(500).json({
        error: "Failed to look up student record.",
        code: "TRANSFER_LOOKUP_ERROR",
      });
    }
  });

  // Create a PENDING transfer request server-side (never exposes phone/ownerId to requester)
  app.post("/api/transfers/request", requireOwner, transferLookupLimiter, async (req: AuthenticatedRequest, res) => {
    const toInstituteId = req.instituteId!;
    const rawCode = typeof req.body?.studentCode === "string" ? req.body.studentCode.trim() : "";

    if (!isValidDocId(rawCode)) {
      return res.status(400).json({ error: "Invalid student transfer code format." });
    }

    try {
      const studentSnap = await findStudentByTransferCode(rawCode);
      if (!studentSnap || !studentSnap.exists) {
        return res.status(404).json({ error: "No student record found for the provided code." });
      }

      const studentData = studentSnap.data() || {};
      const fromInstituteId = typeof studentData.instituteId === "string" ? studentData.instituteId.trim() : "";
      if (!fromInstituteId) {
        return res.status(400).json({ error: "Student record has no valid owning institute." });
      }
      if (fromInstituteId === toInstituteId) {
        return res.status(409).json({ error: "This student is already enrolled in your institute." });
      }

      // Prevent duplicate pending requests from the same receiving institute
      const existingSnap = await transferRequestsCol()
        .where("student_code", "==", studentSnap.id)
        .where("to_institute_id", "==", toInstituteId)
        .get();

      const hasPending = existingSnap.docs.some((d) => {
        const st = String(d.data()?.request_status || d.data()?.status || "").toUpperCase();
        return st === "PENDING";
      });
      if (hasPending) {
        return res.status(409).json({ error: "A pending transfer request for this student already exists." });
      }

      const docRef = await transferRequestsCol().add({
        student_code: studentSnap.id,
        student_name: typeof studentData.name === "string" ? studentData.name : "",
        student_phone: typeof studentData.parentMobile === "string" ? studentData.parentMobile : "",
        from_institute_id: fromInstituteId,
        to_institute_id: toInstituteId,
        request_status: "PENDING",
        created_at: FieldValue.serverTimestamp(),
      });

      return res.status(201).json({
        success: true,
        requestId: docRef.id,
        status: "PENDING",
      });
    } catch (err: any) {
      console.error(`[Transfer Request] Error for ${toInstituteId}:`, {
        code: err?.code,
        message: err?.message || String(err),
      });
      return res.status(500).json({
        error: "Failed to submit transfer request.",
        code: "TRANSFER_REQUEST_ERROR",
      });
    }
  });

  // Atomically approve a pending transfer request via Firebase Admin SDK
  // Security: Only the student's current owning institute (from_institute_id) can release/approve the transfer
  app.post("/api/transfers/:requestId/approve", requireOwner, async (req: AuthenticatedRequest, res) => {
    const callerUid = req.instituteId!;
    const requestId = typeof req.params.requestId === "string" ? req.params.requestId.trim() : "";

    if (!isValidDocId(requestId)) {
      return res.status(400).json({ error: "Invalid transfer request ID." });
    }

    try {
      const result = await firestore.runTransaction(async (tx) => {
        const reqRef = transferRequestsCol().doc(requestId);
        const reqSnap = await tx.get(reqRef);

        if (!reqSnap.exists) {
          return { status: 404 as const, error: "Transfer request not found." };
        }

        const reqData = reqSnap.data() || {};
        const currentStatus = String(reqData.request_status || reqData.status || "").toUpperCase();
        if (currentStatus !== "PENDING") {
          return { status: 409 as const, error: `Transfer request is already ${currentStatus || "resolved"}.` };
        }

        const fromInstituteId = typeof reqData.from_institute_id === "string" ? reqData.from_institute_id.trim() : "";
        const toInstituteId = typeof reqData.to_institute_id === "string" ? reqData.to_institute_id.trim() : "";
        const studentId = typeof reqData.student_code === "string" ? reqData.student_code.trim() : "";

        if (!fromInstituteId || !toInstituteId || !isValidDocId(studentId)) {
          return { status: 400 as const, error: "Transfer request record is incomplete." };
        }

        // Only the source/owning institute may approve & release its own student
        if (fromInstituteId !== callerUid) {
          return {
            status: 403 as const,
            error: "Forbidden: Only the student's current institute can approve a pending transfer request.",
          };
        }

        const studentRef = studentsCol().doc(studentId);
        const studentSnap = await tx.get(studentRef);
        if (!studentSnap.exists) {
          return { status: 404 as const, error: "Target student record no longer exists." };
        }

        const studentData = studentSnap.data() || {};
        if (studentData.instituteId !== fromInstituteId) {
          return { status: 409 as const, error: "Student ownership has already changed." };
        }

        tx.update(studentRef, {
          instituteId: toInstituteId,
          batchId: null,
          deleted_status: 0,
          isDeleted: false,
          deletedAt: FieldValue.delete(),
          status: "active",
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.update(reqRef, {
          request_status: "APPROVED",
          resolved_at: FieldValue.serverTimestamp(),
        });

        return {
          status: 200 as const,
          studentId,
          requestId,
        };
      });

      if (result.status !== 200) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({
        success: true,
        requestId: result.requestId,
        studentId: result.studentId,
        status: "APPROVED",
      });
    } catch (err: any) {
      console.error(`[Transfer Approve] Error for ${callerUid} / ${requestId}:`, {
        code: err?.code,
        message: err?.message || String(err),
      });
      return res.status(500).json({
        error: "Failed to approve transfer request.",
        code: "TRANSFER_APPROVE_ERROR",
      });
    }
  });

  // Reject (source) or cancel (requester) a pending transfer request
  app.post("/api/transfers/:requestId/reject", requireOwner, async (req: AuthenticatedRequest, res) => {
    const callerUid = req.instituteId!;
    const requestId = typeof req.params.requestId === "string" ? req.params.requestId.trim() : "";

    if (!isValidDocId(requestId)) {
      return res.status(400).json({ error: "Invalid transfer request ID." });
    }

    try {
      const result = await firestore.runTransaction(async (tx) => {
        const reqRef = transferRequestsCol().doc(requestId);
        const reqSnap = await tx.get(reqRef);

        if (!reqSnap.exists) {
          return { status: 404 as const, error: "Transfer request not found." };
        }

        const reqData = reqSnap.data() || {};
        const currentStatus = String(reqData.request_status || reqData.status || "").toUpperCase();
        if (currentStatus !== "PENDING") {
          return { status: 409 as const, error: `Transfer request is already ${currentStatus || "resolved"}.` };
        }

        const fromInstituteId = typeof reqData.from_institute_id === "string" ? reqData.from_institute_id.trim() : "";
        const toInstituteId = typeof reqData.to_institute_id === "string" ? reqData.to_institute_id.trim() : "";
        if (fromInstituteId !== callerUid && toInstituteId !== callerUid) {
          return { status: 403 as const, error: "Forbidden: You are not authorized to modify this transfer request." };
        }

        tx.update(reqRef, {
          request_status: "REJECTED",
          resolved_at: FieldValue.serverTimestamp(),
        });

        return { status: 200 as const, requestId };
      });

      if (result.status !== 200) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({ success: true, requestId: result.requestId, status: "REJECTED" });
    } catch (err: any) {
      console.error(`[Transfer Reject] Error for ${callerUid} / ${requestId}:`, {
        code: err?.code,
        message: err?.message || String(err),
      });
      return res.status(500).json({
        error: "Failed to reject transfer request.",
        code: "TRANSFER_REJECT_ERROR",
      });
    }
  });

  // Global JSON error handler so API errors never leak HTML 500/502 pages
  app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = typeof err?.status === "number" ? err.status : (typeof err?.statusCode === "number" ? err.statusCode : 500);
    console.error(`[API Unhandled Error] ${req.method} ${req.path}:`, {
      status,
      code: err?.code,
      message: err?.message || String(err),
    });
    if (res.headersSent) {
      return;
    }
    res.status(status).json({
      error: status >= 500 ? "Internal server error." : (err?.message || "Bad request."),
      code: err?.code || "API_ERROR",
    });
  });

  return app;
}

// ==========================================
// 9. SERVER BOOTSTRAP (Dev & Production)
// ==========================================
async function startServer() {
  const isServerless =
    process.env.NETLIFY === "true" ||
    process.env.LAMBDA_TASK_ROOT !== undefined ||
    process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined;
  if (isServerless) {
    return;
  }

  const app = await createExpressApp();

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`ClasSetu secure server running on http://localhost:${PORT}`);
  });
}

startServer();
