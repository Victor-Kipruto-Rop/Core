import { EmptyState } from "./feedback";

export type BarChartPoint = {
  label: string;
  value: number;
};

export function BarChart({
  title,
  description,
  points,
  formatValue = (value) => value.toLocaleString(),
}: {
  title: string;
  description?: string;
  points: BarChartPoint[];
  formatValue?: (value: number) => string;
}) {
  if (points.length === 0) {
    return (
      <section className="chart-card" aria-label={title}>
        <h3>{title}</h3>
        {description && <p>{description}</p>}
        <EmptyState
          title="No chart data"
          description="Chart values will appear when the API provides them."
        />
      </section>
    );
  }

  const maxValue = Math.max(1, ...points.map((point) => point.value));

  return (
    <figure className="chart-card">
      <figcaption>
        <h3>{title}</h3>
        {description && <p>{description}</p>}
      </figcaption>
      <div
        aria-label={`${title}: ${points.map((point) => `${point.label}, ${formatValue(point.value)}`).join("; ")}`}
        className="bar-chart"
        role="img"
      >
        {points.map((point, index) => (
          <div className="bar-chart-column" key={`${point.label}-${index}`}>
            <span className="bar-chart-value">{formatValue(point.value)}</span>
            <div className="bar-chart-track">
              <span
                className="bar-chart-fill"
                style={{
                  height: `${Math.max(0, (point.value / maxValue) * 100)}%`,
                }}
              />
            </div>
            <span className="bar-chart-label">{point.label}</span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>{title} data</caption>
        <thead>
          <tr>
            <th scope="col">Category</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point, index) => (
            <tr key={`${point.label}-${index}`}>
              <th scope="row">{point.label}</th>
              <td>{formatValue(point.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
