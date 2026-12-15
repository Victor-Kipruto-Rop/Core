"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";

export function FoundationReadiness() {
  const query = useQuery({
    queryKey: ["foundation-readiness"],
    queryFn: ({ signal }) => api.readiness(signal),
    retry: false,
    refetchInterval: 30_000,
  });

  if (query.isPending) {
    return <p role="status">Checking platform dependencies…</p>;
  }

  if (query.isError) {
    return (
      <section
        aria-label="Platform readiness"
        className="inline-alert error-alert"
        role="alert"
      >
        <p>Platform readiness could not be checked.</p>
        <button
          className="button button-secondary"
          onClick={() => void query.refetch()}
          type="button"
        >
          Retry readiness check
        </button>
      </section>
    );
  }

  const degraded = query.data.status !== "ready";
  return (
    <section
      aria-label="Platform readiness"
      className={degraded ? "inline-alert error-alert" : "inline-alert"}
      role={degraded ? "alert" : "status"}
    >
      <p>
        {degraded
          ? "Platform dependencies are degraded."
          : "Platform dependencies are healthy."}
      </p>
      {degraded && (
        <ul>
          {query.data.dependencies
            .filter((dependency) => dependency.status !== "healthy")
            .map((dependency) => (
              <li key={dependency.name}>
                {dependency.name}: {dependency.detail ?? dependency.status}
              </li>
            ))}
        </ul>
      )}
      <button
        className="button button-secondary"
        onClick={() => void query.refetch()}
        type="button"
      >
        Retry readiness check
      </button>
    </section>
  );
}
