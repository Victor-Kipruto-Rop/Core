import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BrandLogo, BrandWordmark } from "./brand-logo";

afterEach(cleanup);

describe("Core branding", () => {
  it("exposes the Core symbol with its accessible brand name", () => {
    render(<BrandLogo />);
    expect(screen.getByRole("img", { name: "Core" })).toBeInTheDocument();
  });

  it("exposes Core as the accessible wordmark", () => {
    render(<BrandWordmark />);
    expect(screen.getByRole("img", { name: "Core" })).toBeInTheDocument();
    expect(
      screen.getByText("Core", { selector: "span:not(.sr-only)" }),
    ).toBeVisible();
  });
});
