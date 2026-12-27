import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProcessingRunForm } from "./processing-page";

afterEach(cleanup);

describe("ProcessingRunForm", () => {
  it("requires a name and submits valid JSON arrays", () => {
    const onSubmit = vi.fn();
    render(
      <ProcessingRunForm
        pending={false}
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Run processing" }),
    ).toBeDisabled();

    fireEvent.change(
      screen.getByRole("textbox", { name: "Run and dataset name" }),
      {
        target: { value: "Customer quality" },
      },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Load synthetic sample" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Run processing" }));

    expect(onSubmit).toHaveBeenCalledWith({
      name: "Customer quality",
      records: [
        { email: "valid@example.com", age: 25 },
        { email: "bad-email", age: -4 },
      ],
      operations: [{ op: "cast", column: "age", to: "integer" }],
      rules: [
        { column: "email", rule: "email" },
        { column: "age", rule: "min", value: 0 },
      ],
    });
  });

  it("shows a local validation error for invalid JSON", () => {
    render(
      <ProcessingRunForm
        pending={false}
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Run and dataset name" }),
      {
        target: { value: "Invalid input" },
      },
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Input records JSON" }),
      { target: { value: "not-json" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Run processing" }));

    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
  it("leaves processing empty until records are provided and rejects non-object rows", () => {
    const onSubmit = vi.fn();
    render(
      <ProcessingRunForm
        pending={false}
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    );
    const rows = screen.getByRole("textbox", { name: "Input records JSON" });
    expect(rows).toHaveValue("[]");
    fireEvent.change(
      screen.getByRole("textbox", { name: "Run and dataset name" }),
      { target: { value: "Go live validation" } },
    );
    fireEvent.change(rows, { target: { value: '["not an object"]' } });
    fireEvent.click(screen.getByRole("button", { name: "Run processing" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "must be a JSON object",
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
