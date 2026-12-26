export function isPayAsYouGoModel(_data?: any): boolean {
  return true;
}

export const formatGrade = (rawValue: string | undefined | null): string => {
  if (!rawValue) return "Grade 10"; // Default
  const matchNumbers = rawValue.match(/\d+/);
  const pureGradeNumber = matchNumbers ? matchNumbers[0] : "10";
  return `Grade ${pureGradeNumber}`;
};

export function getInstallmentDueDates(admissionDateStr: string, feesPlan: "quarterly" | "half-yearly"): string[] {
  const parts = (admissionDateStr || new Date().toISOString().split("T")[0]).split("-");
  const admYear = parseInt(parts[0], 10) || new Date().getFullYear();
  const admMonth = parseInt(parts[1], 10) || (new Date().getMonth() + 1);
  const admDay = parseInt(parts[2], 10) || new Date().getDate();

  // Academic year start year: ends in April of next year, so April (4) to Dec (12) is same year, Jan (1) to Mar (3) is prev year
  let academicStartYear = admYear;
  if (admMonth < 4) {
    academicStartYear = admYear - 1;
  }

  const dates: string[] = [];

  const clampDay = (day: number, month: number) => {
    let maxDays = 31;
    if (month === 11) maxDays = 30; // November
    return Math.min(day, maxDays);
  };

  if (feesPlan === "quarterly") {
    // 1st: May
    const d1 = `${academicStartYear}-05-${String(clampDay(admDay, 5)).padStart(2, "0")}`;
    // 2nd: August
    const d2 = `${academicStartYear}-08-${String(clampDay(admDay, 8)).padStart(2, "0")}`;
    // 3rd: November
    const d3 = `${academicStartYear}-11-${String(clampDay(admDay, 11)).padStart(2, "0")}`;
    // 4th: January of next year
    const d4 = `${academicStartYear + 1}-01-${String(clampDay(admDay, 1)).padStart(2, "0")}`;
    dates.push(d1, d2, d3, d4);
  } else {
    // Half-yearly
    // 1st: May
    const d1 = `${academicStartYear}-05-${String(clampDay(admDay, 5)).padStart(2, "0")}`;
    // 2nd: November
    const d2 = `${academicStartYear}-11-${String(clampDay(admDay, 11)).padStart(2, "0")}`;
    dates.push(d1, d2);
  }

  return dates;
}

import { auth } from "./firebase";
import { reportError } from "./monitoring";

export async function authFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const token = await auth.currentUser?.getIdToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  try {
    const response = await fetch(url, {
      ...options,
      headers,
    });
    if (response.status >= 500) {
      reportError(new Error(`API request failed (${response.status})`), {
        area: "api",
        operation: options.method || "GET",
        path: url.split("?")[0],
        statusCode: response.status,
      });
    }
    return response;
  } catch (err) {
    reportError(err, {
      area: "api",
      operation: options.method || "GET",
      path: url.split("?")[0],
    });
    throw err;
  }
}

/**
 * Neutralizes CSV formula injection (leading =, +, -, @, tab, CR) and quotes cell safely.
 */
export function safeCell(val: unknown): string {
  const s = String(val ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

/**
 * Strips leading spreadsheet formula trigger characters (=, +, -, @, tab, CR)
 * from imported CSV/Excel cell values before saving to Firestore.
 */
export function sanitizeImportedText(val: unknown): string {
  if (val === null || val === undefined) return "";
  let s = String(val).trim();
  while (/^[=+\-@\t\r]/.test(s)) {
    s = s.replace(/^[=+\-@\t\r]+/, "").trim();
  }
  return s;
}

/**
 * Escapes HTML special characters before interpolating into HTML strings.
 */
export function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

