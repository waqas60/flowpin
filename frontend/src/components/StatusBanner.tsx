interface AlertProps {
  kind: "error" | "success" | "info";
  message: string;
}

export function StatusAlert({ kind, message }: AlertProps) {
  return <div className={`alert alert-${kind}`}>{message}</div>;
}

export function LoadingState({ label }: { label: string }) {
  return <p className="muted">{label}</p>;
}

export function EmptyState({ label }: { label: string }) {
  return <p className="empty-state">{label}</p>;
}
