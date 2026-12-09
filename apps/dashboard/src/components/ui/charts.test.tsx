import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BarChart } from "./charts";

afterEach(cleanup);

describe("BarChart", () => {
  it("provides an accessible data table for real chart values", () => {
    render(
      <BarChart
        title="Dataset records"
        points={[
          { label: "Customers", value: 42 },
          { label: "Orders", value: 21 },
        ]}
      />,
    );

    expect(
      screen.getByRole("img", {
        name: "Dataset records: Customers, 42; Orders, 21",
      }),
    ).toBeInTheDocument();
    const dataTable = screen.getByRole("table", {
      name: "Dataset records data",
    });
    expect(
      within(dataTable).getByRole("row", { name: "Customers 42" }),
    ).toBeInTheDocument();
  });

  it("does not render a fabricated chart when there are no values", () => {
    render(<BarChart title="Pipeline history" points={[]} />);

    expect(screen.getByText("No chart data")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
