export type ServerEnvironment =
  | "development"
  | "testing"
  | "staging"
  | "production";

function isServerEnvironment(value: string): value is ServerEnvironment {
  return (
    value === "development" ||
    value === "testing" ||
    value === "staging" ||
    value === "production"
  );
}

export function getServerEnvironment(): ServerEnvironment {
  const configuredEnvironment =
    process.env.APP_ENV ?? process.env.NEXT_PUBLIC_APP_ENV;
  if (configuredEnvironment !== undefined) {
    if (!isServerEnvironment(configuredEnvironment)) {
      throw new Error(
        "APP_ENV must be development, testing, staging or production",
      );
    }
    return configuredEnvironment;
  }

  return process.env.NODE_ENV === "production" ? "production" : "development";
}
