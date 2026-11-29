interface FlowPinLogoProps {
  size?: number;
  showWordmark?: boolean;
}

export function FlowPinLogo({ size = 30, showWordmark = true }: FlowPinLogoProps) {
  return (
    <span className="lp-brand" style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem" }}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <rect width="36" height="36" rx="9" fill="#261E14" />
        <path
          d="M11.5 26.5V10.5M11.5 10.5H23.2L20.4 14.75L23.2 19H11.5"
          stroke="#FAF9F6"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="24.5" cy="24.5" r="3.2" fill="#F59E0B" />
      </svg>
      {showWordmark && <span>FlowPin</span>}
    </span>
  );
}
