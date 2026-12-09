import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "./data-table";

type Row = { name: string };

const columns = [{ accessorKey: "name", header: "Name" }];

afterEach(cleanup);

describe("DataTable", () => {
  it("filters local rows and exposes an announced empty state", () => {
    render(
      <DataTable<Row>
        columns={columns}
        data={[{ name: "Alpha" }, { name: "Beta" }]}
      />,
    );

    fireEvent.change(screen.getByRole("textbox", { name: "Search table" }), {
      target: { value: "Alpha" },
    });

    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: "Search table" }), {
      target: { value: "missing" },
    });
    expect(screen.getByText("No matching records")).toBeInTheDocument();
  });

  it("delegates server page changes without sorting a partial result set", () => {
    const onPageChange = vi.fn();
    render(
      <DataTable<Row>
        columns={columns}
        data={[{ name: "Current page row" }]}
        serverPagination={{
          page: 1,
          pageSize: 25,
          totalPages: 2,
          totalItems: 26,
          onPageChange,
        }}
      />,
    );

    const header = screen.getByRole("columnheader", { name: "Name" });
    expect(within(header).getByRole("button")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it("switches between table and grid views of the same rows", () => {
    render(<DataTable<Row> columns={columns} data={[{ name: "Alpha" }]} />);
    expect(screen.getByRole("table")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grid view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Table view" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
});
