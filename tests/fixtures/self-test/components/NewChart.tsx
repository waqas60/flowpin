export function NewChart({ series }: { series: number[] }) {
  const total = series.reduce((sum, n) => sum + n, 0);
  return `<div data-chart-total="${total}">Chart</div>`;
}
