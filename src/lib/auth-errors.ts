type AuthFailure = {
  message: string;
  code?: string | null | undefined;
  status?: number | undefined;
};

export function safeAuthError(error: AuthFailure, action: "signin" | "signup" | "reset") {
  const detail = `${error.code ?? ""} ${error.message}`.toLowerCase();
  if (
    error.status === 429 ||
    /rate.?limit|too many requests|over_request_rate_limit/.test(detail)
  ) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (/weak_password|password.*(weak|short)/.test(detail)) {
    return "Choose a stronger password with at least 8 characters.";
  }
  if (/email_not_confirmed|email not confirmed/.test(detail)) {
    return "Please confirm your email before signing in.";
  }
  if (action === "signin") return "Invalid email or password.";
  if (action === "signup") {
    return "Could not create the account with those details. Please check the form or sign in if you already have an account.";
  }
  return "Could not complete the password reset. Please check your new password and try again.";
}
