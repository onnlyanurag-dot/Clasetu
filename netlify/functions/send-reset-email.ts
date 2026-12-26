import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { Resend } from "resend";

const RESET_PAGE_URL = "https://classetu.netlify.app/reset-password";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface NetlifyEvent {
  httpMethod?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
}

interface NetlifyResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

function jsonResponse(statusCode: number, payload: Record<string, unknown>): NetlifyResponse {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(payload),
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getFirebaseAdminApp(): App {
  const existing = getApps().find((a) => a.name === "reset-email-admin") || getApps()[0];
  if (existing) {
    return existing;
  }

  const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || "").trim();
  const privateKeyRaw = process.env.FIREBASE_PRIVATE_KEY || "";
  const privateKey = privateKeyRaw.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("Missing required Firebase Admin environment variables.");
  }

  return initializeApp(
    {
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
      projectId,
    },
    "reset-email-admin"
  );
}

function buildResetEmailHtml(resetLink: string, recipientEmail: string): string {
  const safeLink = escapeHtml(resetLink);
  const safeEmail = escapeHtml(recipientEmail);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Reset your ClasSetu password</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #d1fae5;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
            <tr>
              <td style="background:linear-gradient(135deg,#059669 0%,#047857 100%);padding:28px 32px;color:#ffffff;">
                <h1 style="margin:0;font-size:24px;font-weight:800;letter-spacing:-0.02em;">ClasSetu</h1>
                <p style="margin:6px 0 0;font-size:12px;color:#d1fae5;">Manage better, Teach better.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">Reset Your Password</h2>
                <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#475569;">
                  We received a request to reset the password for your ClasSetu account
                  (<strong style="color:#0f172a;">${safeEmail}</strong>).
                </p>
                <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#475569;">
                  Click the button below to choose a new password. This link is valid for a limited time and can only be used once.
                </p>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;">
                  <tr>
                    <td style="border-radius:12px;background-color:#059669;">
                      <a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">
                        Reset Password
                      </a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 8px;font-size:12px;color:#64748b;">
                  If the button does not work, copy and paste this link into your browser:
                </p>
                <p style="margin:0 0 24px;font-size:12px;line-height:1.5;word-break:break-all;color:#059669;">
                  <a href="${safeLink}" style="color:#059669;text-decoration:underline;">${safeLink}</a>
                </p>
                <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;" />
                <p style="margin:0;font-size:12px;line-height:1.5;color:#94a3b8;">
                  If you did not request a password reset, you can safely ignore this email. Your password will remain unchanged.
                </p>
              </td>
            </tr>
            <tr>
              <td style="background-color:#f8fafc;padding:16px 32px;border-top:1px solid #f1f5f9;text-align:center;">
                <p style="margin:0;font-size:11px;color:#94a3b8;">
                  &copy; ${new Date().getFullYear()} ClasSetu &bull; Secure Account Recovery
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export const handler = async (event: NetlifyEvent): Promise<NetlifyResponse> => {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed. Use POST." });
  }

  let parsedBody: { email?: unknown } = {};
  try {
    const rawBody = event.isBase64Encoded && event.body
      ? Buffer.from(event.body, "base64").toString("utf8")
      : (event.body || "{}");
    parsedBody = JSON.parse(rawBody);
  } catch {
    return jsonResponse(400, { error: "Invalid JSON request body." });
  }

  const email = typeof parsedBody.email === "string" ? parsedBody.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    return jsonResponse(400, { error: "Please provide a valid email address." });
  }

  const resendApiKey = (process.env.RESEND_API_KEY || "").trim();
  if (!resendApiKey) {
    console.error("[send-reset-email] RESEND_API_KEY is not configured.");
    return jsonResponse(500, { error: "Email service is not configured." });
  }

  try {
    const adminApp = getFirebaseAdminApp();
    const generatedLink = await getAuth(adminApp).generatePasswordResetLink(email, {
      url: RESET_PAGE_URL,
    });

    const oobCode = new URL(generatedLink).searchParams.get("oobCode");
    if (!oobCode) {
      throw new Error("Could not extract reset code from generated link.");
    }

    const customResetLink = `${RESET_PAGE_URL}?mode=resetPassword&oobCode=${encodeURIComponent(oobCode)}`;
    const resend = new Resend(resendApiKey);

    const { error: sendError } = await resend.emails.send({
      from: "ClasSetu <onboarding@resend.dev>",
      to: [email],
      subject: "Reset your ClasSetu password",
      html: buildResetEmailHtml(customResetLink, email),
      text: `Reset your ClasSetu password\n\nWe received a request to reset the password for ${email}.\n\nOpen this link to set a new password:\n${customResetLink}\n\nIf you did not request this, you can safely ignore this email.`,
    });

    if (sendError) {
      console.error("[send-reset-email] Resend API error:", sendError.message);
      return jsonResponse(500, { error: "Failed to send password reset email." });
    }

    return jsonResponse(200, { success: true });
  } catch (err: any) {
    // Never reveal whether an email exists in Firebase Auth (prevents email enumeration)
    if (err?.code === "auth/user-not-found") {
      return jsonResponse(200, { success: true });
    }
    console.error("[send-reset-email] Error:", err?.code || err?.message || "Unknown error");
    return jsonResponse(500, { error: "Unable to process password reset request right now." });
  }
};
