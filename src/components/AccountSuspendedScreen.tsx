import React from "react";
import { ShieldAlert, Lock, Mail, LogOut, RefreshCw } from "lucide-react";

interface AccountSuspendedScreenProps {
  kind: "suspended" | "inactive";
  instituteName?: string;
  userEmail?: string;
  onSignOut: () => Promise<void> | void;
  supportEmail?: string;
  supportPhone?: string;
}

export default function AccountSuspendedScreen({
  kind,
  instituteName,
  userEmail,
  onSignOut,
  supportEmail = "adzentive@gmail.com",
  supportPhone,
}: AccountSuspendedScreenProps) {
  const isSuspended = kind === "suspended";

  const title = isSuspended ? "Account Suspended" : "Subscription Inactive";
  const description = isSuspended
    ? "Your institute account has been suspended by the administrator. Access to the dashboard, student records, and batch management is temporarily blocked."
    : "Your institute subscription is currently inactive. Access to the dashboard is paused until your subscription is reactivated by the administrator.";

  const mailSubject = encodeURIComponent(
    `${title} - ${instituteName || "ClasSetu Institute"}`
  );
  const mailBody = encodeURIComponent(
    `Hello ClasSetu Support,\n\nMy institute account (${instituteName || "N/A"}, email: ${userEmail || "N/A"}) is currently showing "${title}". Please help restore access.\n`
  );

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 sm:p-6 font-sans">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        {/* Top Accent Header */}
        <div
          className={`p-8 text-center text-white ${
            isSuspended
              ? "bg-gradient-to-br from-rose-600 to-rose-800"
              : "bg-gradient-to-br from-amber-600 to-orange-700"
          }`}
        >
          <div className="w-16 h-16 mx-auto rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25 flex items-center justify-center mb-4">
            {isSuspended ? (
              <ShieldAlert className="w-8 h-8 text-white" />
            ) : (
              <Lock className="w-8 h-8 text-white" />
            )}
          </div>
          <h1 className="font-display text-2xl font-black tracking-tight">
            {title}
          </h1>
          <p className="text-xs font-semibold uppercase tracking-widest text-white/80 mt-1.5">
            ClasSetu Institute Portal
          </p>
        </div>

        {/* Body */}
        <div className="p-6 sm:p-8 space-y-6">
          <p className="text-sm text-slate-600 leading-relaxed text-center">
            {description}
          </p>

          {(instituteName || userEmail) && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-1.5 text-xs">
              {instituteName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                    Institute
                  </span>
                  <span className="text-slate-800 font-bold truncate">
                    {instituteName}
                  </span>
                </div>
              )}
              {userEmail && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                    Account
                  </span>
                  <span className="text-slate-700 font-mono font-semibold truncate">
                    {userEmail}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Support Info */}
          <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4 text-center space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Need Assistance?
            </p>
            <p className="text-xs text-slate-700 font-semibold">
              {supportEmail}
              {supportPhone ? ` • ${supportPhone}` : ""}
            </p>
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-3">
            <a
              href={`mailto:${supportEmail}?subject=${mailSubject}&body=${mailBody}`}
              className={`w-full py-3 px-5 rounded-xl text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-md ${
                isSuspended
                  ? "bg-slate-900 hover:bg-slate-800"
                  : "bg-amber-600 hover:bg-amber-700"
              }`}
            >
              <Mail className="w-4 h-4" />
              Contact Support
            </a>

            <button
              type="button"
              onClick={onSignOut}
              className="w-full py-3 px-5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <LogOut className="w-4 h-4 text-slate-500" />
              Sign Out
            </button>
          </div>

          {/* Auto-unlock note */}
          <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400 font-medium pt-1">
            <RefreshCw className="w-3.5 h-3.5 text-emerald-500 animate-[spin_6s_linear_infinite]" />
            <span>Access unlocks automatically once reactivated</span>
          </div>
        </div>
      </div>
    </div>
  );
}
