import React, { useState, useEffect } from "react";
import {
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  KeyRound,
  ArrowLeft,
  ChevronRight,
} from "lucide-react";
import { verifyPasswordResetCode, confirmPasswordReset } from "firebase/auth";
import { auth } from "../firebase";
import { reportError } from "../monitoring";

type ResetStatus = "verifying" | "ready" | "invalid" | "success";

export default function ResetPasswordPage() {
  const [status, setStatus] = useState<ResetStatus>("verifying");
  const [oobCode, setOobCode] = useState<string>("");
  const [accountEmail, setAccountEmail] = useState<string>("");
  const [invalidMessage, setInvalidMessage] = useState<string>("");

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const code = (params.get("oobCode") || "").trim();
    const mode = (params.get("mode") || "").trim();

    if (!code || (mode && mode !== "resetPassword")) {
      setInvalidMessage(
        "This password reset link is missing required details or is not a valid reset request."
      );
      setStatus("invalid");
      return;
    }

    setOobCode(code);
    setStatus("verifying");

    verifyPasswordResetCode(auth, code)
      .then((email) => {
        if (!active) return;
        setAccountEmail(email || "");
        setStatus("ready");
      })
      .catch((err: any) => {
        if (!active) return;
        const errCode = err?.code || "";
        if (errCode === "auth/expired-action-code") {
          setInvalidMessage(
            "This password reset link has expired. Please request a new reset link from the login page."
          );
        } else if (errCode === "auth/invalid-action-code") {
          setInvalidMessage(
            "This password reset link is invalid or has already been used. Please request a fresh link."
          );
        } else if (errCode === "auth/user-disabled") {
          setInvalidMessage(
            "This account has been disabled. Please contact your institute administrator."
          );
        } else {
          setInvalidMessage(
            "We could not verify this password reset link. Please request a new one and try again."
          );
          reportError(err, { area: "ui", operation: "verifyPasswordResetCode" });
        }
        setStatus("invalid");
      });

    return () => {
      active = false;
    };
  }, []);

  const handleGoToLogin = () => {
    window.location.assign("/");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (!newPassword || newPassword.length < 6) {
      setFormError("Password must be at least 6 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError("Passwords do not match. Please re-enter carefully.");
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      setNewPassword("");
      setConfirmPassword("");
      setStatus("success");
    } catch (err: any) {
      const errCode = err?.code || "";
      if (errCode === "auth/expired-action-code") {
        setInvalidMessage(
          "This password reset link expired before your password could be updated. Please request a new link."
        );
        setStatus("invalid");
      } else if (errCode === "auth/invalid-action-code") {
        setInvalidMessage(
          "This password reset link is invalid or was already used. Please request a new link."
        );
        setStatus("invalid");
      } else if (errCode === "auth/weak-password") {
        setFormError("Please choose a stronger password (at least 6 characters).");
      } else {
        setFormError("Unable to update your password right now. Please try again.");
        reportError(err, { area: "ui", operation: "confirmPasswordReset" });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-emerald-100 overflow-hidden">
        {/* Header Ribbon */}
        <div className="bg-emerald-gradient p-8 text-white relative">
          <div className="absolute top-4 right-4 bg-emerald-500/20 px-2.5 py-1 rounded text-[10px] tracking-widest uppercase font-mono font-bold text-emerald-100">
            Reset Password
          </div>
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-white/10 rounded-xl flex items-center justify-center text-3xl shadow-inner">
              🎓
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight">ClasSetu</h1>
              <p className="text-emerald-100 text-xs mt-1">Manage better, Teach better.</p>
            </div>
          </div>
        </div>

        {/* Card Body */}
        <div className="p-8">
          {status === "verifying" && (
            <div className="py-8 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center">
                <Loader2 className="w-6 h-6 text-emerald-600 animate-spin" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-800">Verifying Reset Link</h2>
                <p className="text-xs text-slate-500">
                  Please wait while we validate your secure password reset link...
                </p>
              </div>
            </div>
          )}

          {status === "invalid" && (
            <div className="space-y-6 text-center">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 border border-rose-100 flex items-center justify-center">
                <ShieldAlert className="w-7 h-7 text-rose-600" />
              </div>
              <div className="space-y-2">
                <h2 className="text-lg font-bold text-slate-900">
                  Invalid or Expired Link
                </h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {invalidMessage ||
                    "This password reset link is no longer valid. Please request a new reset email."}
                </p>
              </div>
              <button
                type="button"
                onClick={handleGoToLogin}
                className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Login
              </button>
            </div>
          )}

          {status === "ready" && (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-slate-900">Set a New Password</h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {accountEmail ? (
                    <>
                      Choose a new password for{" "}
                      <span className="font-semibold text-slate-700">{accountEmail}</span>.
                    </>
                  ) : (
                    "Enter and confirm your new password below."
                  )}
                </p>
              </div>

              {formError && (
                <div className="p-3.5 bg-rose-50 border-l-4 border-rose-500 rounded-r-lg text-rose-800 text-xs flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="reset-new-password"
                  className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2"
                >
                  New Password
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    id="reset-new-password"
                    type={showNewPassword ? "text" : "password"}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Minimum 6 characters"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (formError) setFormError("");
                    }}
                    className="w-full pl-10 pr-10 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all text-slate-800 placeholder-slate-400 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 focus:outline-none cursor-pointer"
                    aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    id="reset-confirm-password"
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Re-enter your new password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (formError) setFormError("");
                    }}
                    className="w-full pl-10 pr-10 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all text-slate-800 placeholder-slate-400 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 focus:outline-none cursor-pointer"
                    aria-label={
                      showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                    }
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5">
                  Must be at least 6 characters and match exactly.
                </p>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-emerald-gradient hover:bg-emerald-700 text-white font-semibold py-3 px-4 rounded-xl flex items-center justify-center gap-2 hover:shadow-lg hover:shadow-emerald-100 transition-all cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Updating Password...
                  </>
                ) : (
                  <>
                    Update Password
                    <ChevronRight className="w-5 h-5" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleGoToLogin}
                className="w-full text-xs font-semibold text-slate-500 hover:text-emerald-700 transition-colors cursor-pointer py-1"
              >
                Back to Login
              </button>
            </form>
          )}

          {status === "success" && (
            <div className="space-y-6 text-center">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7 text-emerald-600" />
              </div>
              <div className="space-y-2">
                <h2 className="text-lg font-bold text-slate-900">Password Updated</h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Your password has been reset successfully. You can now sign in to ClasSetu with
                  your new password.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGoToLogin}
                className="w-full bg-emerald-gradient hover:bg-emerald-700 text-white font-semibold py-3 px-4 rounded-xl flex items-center justify-center gap-2 hover:shadow-lg hover:shadow-emerald-100 transition-all cursor-pointer"
              >
                Go to Login
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-slate-50 p-4 border-t border-slate-100 text-center">
          <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1">
            <KeyRound className="w-3.5 h-3.5" /> Secured by Firebase Authentication.
          </p>
        </div>
      </div>
    </div>
  );
}
