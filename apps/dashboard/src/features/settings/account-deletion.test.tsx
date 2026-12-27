import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AccountDeletion } from "./account-deletion";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("does not submit a deletion request without explicit confirmation", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch");
  render(<AccountDeletion />);
  expect(
    screen.getByRole("button", { name: "Request account deletion" }),
  ).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Confirm account deletion"), {
    target: { value: "delete" },
  });
  expect(
    screen.getByRole("button", { name: "Request account deletion" }),
  ).toBeDisabled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("keeps the form and explains ownership protection when the API denies deletion", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      Response.json({ error: "ACCOUNT_OWNS_WORKSPACE" }, { status: 409 }),
    );
  render(<AccountDeletion />);
  fireEvent.change(screen.getByLabelText("Confirm account deletion"), {
    target: { value: "DELETE" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Request account deletion" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Transfer ownership",
  );
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/auth/account",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ confirmation: "DELETE" }),
    }),
  );
});

it("reports a pending request, not a completed upstream deletion", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      data: { logout_url: new URL("/", window.location.origin).href },
    }),
  );
  render(<AccountDeletion />);
  fireEvent.change(screen.getByLabelText("Confirm account deletion"), {
    target: { value: "DELETE" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Request account deletion" }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Upstream identity removal may still be pending",
  );
});
