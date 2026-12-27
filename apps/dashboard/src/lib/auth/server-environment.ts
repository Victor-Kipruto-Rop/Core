export type ServerEnvironment =
  | "development"
  | "testing"
  | "staging"
  | "production";

export function getServerEnvironment(): ServerEnvironment {
  // Never use a browser build label to decide whether server auth is required.
  const configured = process.env.APP_ENV;
  if (configured === undefined) {
    if (process.env.NODE_ENV === "production") return "production";
    if (process.env.NODE_ENV === "test") return "testing";
    return "development";
  }
  if (
    configured === "development" ||
    configured === "testing" ||
    configured === "staging" ||
    configured === "production"
  )
    return configured;
  throw new Error(
    "APP_ENV must be development, testing, staging or production",
  );
}
