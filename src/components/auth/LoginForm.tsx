"use client";

import { reportError } from "@/lib/report-error";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  login,
  signup,
  verifySignupOtp,
  resendSignupOtp,
  signInWithGoogle,
} from "@/app/actions/auth";
import { BrandMark } from "@/components/BrandMark";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { OtpInput, OTP_LENGTH } from "@/components/auth/OtpInput";
import { useToast } from "@/components/ui/Toast";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { TextField } from "@/components/ui/TextField";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Loader2 } from "lucide-react";
import { AUTH_EMAIL_TIP, AUTH_PASSWORD_TIP } from "@/constants/tooltips";
import { MAX_AUTH_EMAIL, MAX_AUTH_PASSWORD } from "@/lib/constants";

const PENDING_OTP_EMAIL_KEY = "sb_pending_otp_email";

function readPendingOtpEmail(): string | null {
  try {
    return sessionStorage.getItem(PENDING_OTP_EMAIL_KEY);
  } catch {
    return null;
  }
}

function savePendingOtpEmail(email: string): void {
  try {
    sessionStorage.setItem(PENDING_OTP_EMAIL_KEY, email);
  } catch {}
}

function clearPendingOtpEmail(): void {
  try {
    sessionStorage.removeItem(PENDING_OTP_EMAIL_KEY);
  } catch {}
}

export function LoginForm({
  returnUrl,
  initialError,
}: {
  returnUrl: string;
  initialError?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pendingAction, setPendingAction] = useState<"signin" | "register" | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showDomainRequest, setShowDomainRequest] = useState(
    initialError === "email-domain-not-allowed",
  );
  const [authStep, setAuthStep] = useState<"form" | "otp">("form");
  const [otpError, setOtpError] = useState<string | null>(null);

  // Restore OTP step if the page reloads mid-verification (same tab).
  useEffect(() => {
    const pending = readPendingOtpEmail();
    if (pending && authStep === "form") {
      setEmail(pending);
      setAuthStep("otp");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // `?error=` is a one-time notice delivered by a redirect (e.g. layout.tsx
  // sends deleted accounts to /login?error=account-deleted-by-admin). Strip it
  // after the first render so refreshing no longer re-shows a stale "account
  // deleted" banner once an admin has recovered the account.
  useEffect(() => {
    if (!initialError || typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("error")) return;
    url.searchParams.delete("error");
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [initialError]);

  const submitOtp = async (codeToVerify: string) => {
    if (codeToVerify.length !== OTP_LENGTH || pendingAction !== null) return;
    setPendingAction("register");
    setOtpError(null);
    const result = await verifySignupOtp(email, codeToVerify);
    if (!result.success) {
      setOtpError(result.error || "Invalid verification code.");
      setPendingAction(null);
      return;
    }
    clearPendingOtpEmail();
    toast("Account verified!", "success");
    router.push(result.redirect ?? returnUrl);
  };

  const handleResend = async () => {
    if (pendingAction !== null) return;
    setPendingAction("register");
    setOtpError(null);
    const result = await resendSignupOtp(email);
    setPendingAction(null);
    if (!result.success) setOtpError(result.error);
    else toast(result.message || "A new 6-digit code has been sent.", "success");
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-2 sm:mx-0 sm:mt-0 sm:p-6">
      <div className="sb-surface w-full max-w-md space-y-6 p-4 sm:p-8 md:p-10">
        <div className="text-center">
          <div className="mx-auto mb-4 inline-flex rounded-full border border-blue-200 bg-blue-50 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.24em] text-blue-700 dark:border-blue-400/20 dark:bg-blue-400/10 dark:text-blue-200">
            Sign In
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
            Welcome to <BrandMark className="inline-flex items-center gap-1" />
          </h1>
          <p className="mt-2 text-slate-600 dark:text-slate-400">
            Sign in to your account or register a new one
          </p>
        </div>

        {initialError === "email-domain-not-allowed" && (
          <p
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
          >
            This email domain is not approved for ScholarBase yet. Use the
            request option below to ask us to review your institution.
          </p>
        )}

        {initialError === "institution-verification-login-required" && (
          <p
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
          >
            Please sign in to complete your institutional email verification.
          </p>
        )}

        {initialError === "account-deleted" && (
          <p
            role="alert"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300"
          >
            This account has been deleted. You have been signed out.
          </p>
        )}

        {initialError === "account-deleted-by-admin" && (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
          >
            Your account has been deleted. Contact an administrator for more
            information.
          </p>
        )}

        {initialError === "account-recovery-expired" && (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
          >
            This account’s 30-day recovery period has expired. Please contact
            support if you need help.
          </p>
        )}

        <form
          action={async () => {
            // Choosing a different auth method abandons any pending signup OTP.
            clearPendingOtpEmail();
            setPendingAction("signin");
            const result = await signInWithGoogle(returnUrl);
            if (!result.success) {
              toast(result.error, "error");
              setPendingAction(null);
            } else if (result.url) {
              window.location.assign(result.url);
            }
          }}
        >
          <button className="sb-button-soft w-full gap-2" disabled={pendingAction !== null}>
            {pendingAction === "signin" ? (
              <>
                <Loader2 className="animate-spin h-5 w-5" />
                Signing in...
              </>
            ) : (
              <>
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                Continue with Google
              </>
            )}
          </button>
        </form>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-200 dark:border-slate-800" />
          </div>
          <div className="relative flex justify-center text-sm">
            <span className="bg-white px-2 text-slate-500 dark:bg-slate-950 dark:text-slate-400">
              Or continue with email
            </span>
          </div>
        </div>

        {authStep === "otp" ? (
          <OtpInput
            email={email}
            title="Enter the code"
            subtitle="sent to"
            submitLabel="Verify & Activate Account"
            verifyingLabel="Verifying..."
            backLabel="← Change email"
            busy={pendingAction !== null}
            error={otpError}
            onVerify={submitOtp}
            onResend={handleResend}
            onBack={() => {
              // Remove the restore marker as well as leaving the step, or a
              // refresh reopens OTP for the email the user just abandoned.
              clearPendingOtpEmail();
              setAuthStep("form");
              setOtpError(null);
            }}
          />
        ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const submitter = event.nativeEvent.submitter as HTMLButtonElement | null;
            const action = submitter?.value === "register" ? "register" : "signin";
            // Signing in, or retrying signup with another address, abandons any
            // previous OTP flow. A successful signup re-saves the new address.
            clearPendingOtpEmail();
            setPendingAction(action);

            if (action === "register") {
              let result;
              try {
                result = await signup(new FormData(event.currentTarget));
              } catch (err) {
                reportError("[register] signup threw:", err);
                toast("Something went wrong. Please try again.", "error");
                setPendingAction(null);
                return;
              }
              if (!result.success) {
                toast(result.error, "error");
                setShowDomainRequest(result.code === "EMAIL_DOMAIN_NOT_ALLOWED");
                setPendingAction(null);
                return;
              }
              setShowDomainRequest(false);
              savePendingOtpEmail(email);
              toast(
                result.message || "A verification code has been sent to your email.",
                "success",
              );
              setOtpError(null);
              setAuthStep("otp");
              setPendingAction(null);
              return;
            }

            const result = await login(new FormData(event.currentTarget));
            if (!result.success) {
              toast(result.error, "error");
              setPendingAction(null);
              return;
            }
            setShowDomainRequest(false);
            toast(result.message || "Signed in successfully!", "success");
            if (result.redirect) router.push(result.redirect);
            else setPendingAction(null);
          }}
        >
          <input type="hidden" name="callbackUrl" value={returnUrl} />

          <TextField
            id="email"
            name="email"
            label="Email"
            tip={AUTH_EMAIL_TIP}
            type="email"
            placeholder="scholar@university.edu"
            required
            maxLength={MAX_AUTH_EMAIL}
            value={email}
            onValueChange={setEmail}
          />

           <div>
              <FieldLabel htmlFor="password" tip={AUTH_PASSWORD_TIP}>
                Password
              </FieldLabel>
             <PasswordInput
               id="password"
               name="password"
               placeholder="••••••••"
               required
               minLength={8}
               maxLength={MAX_AUTH_PASSWORD}
               value={password}
               onChange={(e) => setPassword(e.target.value)}
             />
           </div>

          <div className="flex gap-4 mt-2">
            <button
              type="submit"
              value="signin"
              className="sb-button-primary w-full"
              disabled={pendingAction !== null}
            >
              {pendingAction === "signin" ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="animate-spin h-4 w-4" />
                  Signing in...
                </span>
              ) : (
                "Sign In"
              )}
            </button>
            <button
              type="submit"
              value="register"
              className="sb-button-primary w-full"
              disabled={pendingAction !== null}
            >
              {pendingAction === "register" ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="animate-spin h-4 w-4" />
                  Registering...
                </span>
              ) : (
                "Register"
              )}
            </button>
          </div>
        </form>
        )}

        {showDomainRequest && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-sm dark:border-blue-900/50 dark:bg-blue-950/20">
            <p className="text-slate-700 dark:text-slate-300">
              Is this an institutional or research-lab email?
            </p>
            <Link prefetch={false}
              href={
                email.trim()
                  ? `/request-institution?email=${encodeURIComponent(email.trim())}`
                  : "/request-institution"
              }
              className="mt-2 inline-block font-semibold text-blue-700 hover:underline dark:text-blue-300"
            >
              Request institution access
            </Link>
          </div>
        )}
        {!showDomainRequest && (
          <p className="text-center text-sm text-slate-600 dark:text-slate-400">
            Institution not listed?{" "}
            <Link prefetch={false}
              href={
                email.trim()
                  ? `/request-institution?email=${encodeURIComponent(email.trim())}`
                  : "/request-institution"
              }
              className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              Request access
            </Link>
          </p>
        )}

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-200 dark:border-slate-800" />
          </div>
          <div className="relative flex justify-center text-sm">
            <span className="bg-white px-2 text-slate-500 dark:bg-slate-950 dark:text-slate-400">
              Set or Reset Password
            </span>
          </div>
        </div>

        <p className="text-center text-sm text-slate-600 dark:text-slate-400">
          Forgot your password? Or want to set a password for your account
          continued with Google? Enter your email to get a 6-digit recovery code.
        </p>

        <ForgotPasswordForm callbackUrl={returnUrl} />
      </div>
    </main>
  );
}
