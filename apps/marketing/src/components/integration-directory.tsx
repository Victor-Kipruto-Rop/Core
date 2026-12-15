"use client";

import { useMemo, useState } from "react";
import { ConnectorLogo } from "@/components/connector-logo";
import type { Integration } from "@/lib/integrations";

export type { Integration } from "@/lib/integrations";

export function IntegrationDirectory({
  integrations,
}: {
  integrations: Integration[];
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const categories = [
    "All",
    ...new Set(integrations.map((item) => item.category)),
  ];
  const visibleIntegrations = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return integrations.filter((item) => {
      const matchesCategory = category === "All" || item.category === category;
      const matchesQuery =
        !normalizedQuery ||
        `${item.name} ${item.category} ${item.description}`
          .toLowerCase()
          .includes(normalizedQuery);
      return matchesCategory && matchesQuery;
    });
  }, [category, integrations, query]);

  return (
    <section aria-label="Browse integrations" className="directory">
      <div className="directory-controls">
        <label className="search-label">
          <span>Search integrations</span>
          <input
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Try PostgreSQL or files"
            type="search"
            value={query}
          />
        </label>
        <label className="filter-label">
          <span>Category</span>
          <select
            onChange={(event) => setCategory(event.target.value)}
            value={category}
          >
            {categories.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
      </div>
      <p aria-live="polite" className="directory-count">
        {visibleIntegrations.length}{" "}
        {visibleIntegrations.length === 1 ? "integration" : "integrations"}
      </p>
      {visibleIntegrations.length > 0 ? (
        <ul className="integration-list">
          {visibleIntegrations.map((item) => (
            <li className="integration-row" key={item.name}>
              <ConnectorLogo name={item.name} />
              <span className="integration-copy">
                <strong>{item.name}</strong>
                <span>{item.description}</span>
              </span>
              <span className="integration-meta">
                <span>{item.category}</span>
                <span className="status-tag">{item.status}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty-state">
          No integrations match that search. Try another name or category.
        </p>
      )}
    </section>
  );
}
