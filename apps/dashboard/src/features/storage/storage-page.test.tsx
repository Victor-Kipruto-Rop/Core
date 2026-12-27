import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectionFields } from "./storage-page";

afterEach(cleanup);

describe("storage connection form", () => {
  it("uses the provider selected during onboarding", () => {
    render(
      <ConnectionFields
        credentials={[]}
        initialProvider="cloudflare_r2"
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
        pending={false}
      />,
    );

    expect(screen.getByRole("combobox", { name: "Provider" })).toHaveValue(
      "cloudflare_r2",
    );
    expect(
      screen.getByRole("textbox", { name: "R2 account endpoint" }),
    ).toHaveValue("");
  });

  it("requires a scoped credential for R2 before submitting", async () => {
    const onSubmit = vi.fn();
    render(
      <ConnectionFields
        credentials={[]}
        onCancel={vi.fn()}
        onSubmit={onSubmit}
        pending={false}
      />,
    );

    fireEvent.change(screen.getByRole("combobox", { name: "Provider" }), {
      target: { value: "cloudflare_r2" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Connection name" }), {
      target: { value: "Test R2" },
    });
    fireEvent.change(
      screen.getByRole("textbox", { name: "R2 account endpoint" }),
      {
        target: { value: "https://account.r2.cloudflarestorage.com" },
      },
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Existing bucket" }), {
      target: { value: "test-bucket" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create connection" }));

    await waitFor(() =>
      expect(
        screen.getByText("Choose a scoped R2 credential."),
      ).toBeInTheDocument(),
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
