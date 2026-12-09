"use client";

import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Search,
} from "lucide-react";
import { useState } from "react";
import { EmptyState } from "./feedback";

export function DataTable<TData>({
  columns,
  data,
  searchPlaceholder = "Search",
  emptyTitle = "No matching records",
  emptyDescription = "Try adjusting your search or filters.",
  serverSearch,
  serverPagination,
}: {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  searchPlaceholder?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  serverSearch?: { value: string; onChange: (value: string) => void };
  serverPagination?: {
    page: number;
    pageSize: number;
    totalPages: number;
    totalItems: number;
    onPageChange: (page: number) => void;
  };
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [globalFilter, setGlobalFilter] = useState("");
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
  const [view, setView] = useState<"table" | "grid">("table");
  const searchValue = serverSearch?.value ?? globalFilter;
  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      columnVisibility,
      globalFilter: searchValue,
      pagination: serverPagination
        ? {
            pageIndex: serverPagination.page - 1,
            pageSize: serverPagination.pageSize,
          }
        : pagination,
    },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onGlobalFilterChange: (updater) => {
      const value =
        typeof updater === "function" ? updater(searchValue) : updater;
      if (serverSearch) serverSearch.onChange(value);
      else setGlobalFilter(value);
    },
    onPaginationChange: (updater) => {
      const current = serverPagination
        ? {
            pageIndex: serverPagination.page - 1,
            pageSize: serverPagination.pageSize,
          }
        : pagination;
      const next = typeof updater === "function" ? updater(current) : updater;
      if (serverPagination) serverPagination.onPageChange(next.pageIndex + 1);
      else setPagination(next);
    },
    enableSorting: !serverPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: serverSearch ? undefined : getFilteredRowModel(),
    getPaginationRowModel: serverPagination
      ? undefined
      : getPaginationRowModel(),
    manualFiltering: Boolean(serverSearch),
    manualPagination: Boolean(serverPagination),
    pageCount: serverPagination?.totalPages,
    initialState: { pagination: { pageSize: 10 } },
  });

  return (
    <div className="table-card">
      <div className="table-toolbar">
        <label className="search-field">
          <Search aria-hidden="true" size={16} />
          <span className="sr-only">Search table</span>
          <input
            onChange={(event) => table.setGlobalFilter(event.target.value)}
            placeholder={searchPlaceholder}
            value={searchValue}
          />
        </label>
        <div className="column-menu">
          <details>
            <summary className="button button-secondary button-small">
              Columns <ChevronDown aria-hidden="true" size={14} />
            </summary>
            <div className="column-menu-list">
              {table.getAllLeafColumns().map((column) => (
                <label key={column.id}>
                  <input
                    checked={column.getIsVisible()}
                    onChange={column.getToggleVisibilityHandler()}
                    type="checkbox"
                  />
                  {String(column.columnDef.header ?? column.id)}
                </label>
              ))}
            </div>
          </details>
        </div>
        <div
          className="table-view-toggle"
          role="group"
          aria-label="Resource view"
        >
          <button
            aria-label="Table view"
            aria-pressed={view === "table"}
            className="icon-button"
            onClick={() => setView("table")}
            type="button"
          >
            <List size={16} />
          </button>
          <button
            aria-label="Grid view"
            aria-pressed={view === "grid"}
            className="icon-button"
            onClick={() => setView("grid")}
            type="button"
          >
            <LayoutGrid size={16} />
          </button>
        </div>
      </div>
      {view === "table" ? (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => (
                    <th key={header.id} scope="col">
                      {header.isPlaceholder ? null : (
                        <button
                          className="table-heading"
                          disabled={!header.column.getCanSort()}
                          onClick={header.column.getToggleSortingHandler()}
                          type="button"
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                          {header.column.getIsSorted() && (
                            <span
                              aria-label={String(header.column.getIsSorted())}
                            >
                              {header.column.getIsSorted() === "desc"
                                ? "↓"
                                : "↑"}
                            </span>
                          )}
                        </button>
                      )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => {
                return (
                  <tr key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id}>
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {table.getRowModel().rows.length === 0 && (
            <EmptyState title={emptyTitle} description={emptyDescription} />
          )}
        </div>
      ) : (
        <div className="resource-grid">
          {table.getRowModel().rows.map((row) => (
            <article className="resource-card" key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <div className="resource-card-field" key={cell.id}>
                  <span>
                    {typeof cell.column.columnDef.header === "string"
                      ? cell.column.columnDef.header
                      : cell.column.id}
                  </span>
                  <div>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </div>
                </div>
              ))}
            </article>
          ))}
          {table.getRowModel().rows.length === 0 && (
            <EmptyState title={emptyTitle} description={emptyDescription} />
          )}
        </div>
      )}
      <div className="table-pagination">
        <span>
          {serverPagination
            ? `${serverPagination.totalItems.toLocaleString()} records · Page ${serverPagination.page} of ${serverPagination.totalPages}`
            : table.getFilteredRowModel().rows.length
              ? `Page ${table.getState().pagination.pageIndex + 1} of ${table.getPageCount()}`
              : "0 records"}
        </span>
        <div className="pagination-actions">
          <button
            aria-label="Previous page"
            className="icon-button"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
            type="button"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            aria-label="Next page"
            className="icon-button"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
            type="button"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
