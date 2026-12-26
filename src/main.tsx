import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import * as Sentry from "@sentry/react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import App from "./App.tsx";
import ResetPasswordPage from "./components/ResetPasswordPage.tsx";
import { initSentry } from "./monitoring.ts";
import "./index.css";

initSentry();

const normalizedPath = window.location.pathname.replace(/\/+$/, "") || "/";
const isResetPasswordRoute = normalizedPath === "/reset-password";

function CrashFallback() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="bg-white border border-slate-200 rounded-3xl shadow-xl max-w-md w-full p-8 text-center space-y-5">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 border border-rose-100 flex items-center justify-center">
          <AlertTriangle className="w-7 h-7 text-rose-600" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-extrabold text-slate-900">
            Something went wrong
          </h1>
          <p className="text-sm text-slate-500 leading-relaxed">
            An unexpected error occurred while loading ClasSetu. Please reload the app to continue.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex items-center justify-center gap-2 w-full py-3 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition-colors cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          Reload App
        </button>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Sentry.ErrorBoundary fallback={<CrashFallback />}>
      {isResetPasswordRoute ? <ResetPasswordPage /> : <App />}
    </Sentry.ErrorBoundary>
  </StrictMode>
);
