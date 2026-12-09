export type PublicEnvironment =
  | "development"
  | "testing"
  | "staging"
  | "production";

export function getPublicEnvironment(): PublicEnvironment {
  const value = process.env.NEXT_PUBLIC_APP_ENV ?? "development";
  if (!["development", "testing", "staging", "production"].includes(value)) {
    throw new Error(
      "NEXT_PUBLIC_APP_ENV must be development, testing, staging or production",
    );
  }
  return value as PublicEnvironment;
}

export function getApiBaseUrl(): string {
  const value = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (!value) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("NEXT_PUBLIC_API_BASE_URL is required in production");
    }
    return "http://localhost:8000";
  }
  try {
    return new URL(value).origin;
  } catch {
    throw new Error("NEXT_PUBLIC_API_BASE_URL must be a valid URL");
  }
}
