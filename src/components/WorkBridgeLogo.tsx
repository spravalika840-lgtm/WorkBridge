interface LogoProps {
  compact?: boolean;
  darkSurface?: boolean;
  className?: string;
}

export function WorkBridgeLogo({
  compact = false,
  darkSurface = true,
  className = '',
}: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 whitespace-nowrap ${className}`}>
      <svg
        width={compact ? 32 : 36}
        height={compact ? 32 : 36}
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="36"
          height="36"
          rx="9"
          fill={darkSurface ? '#17165F' : '#080B55'}
          stroke={darkSurface ? 'rgba(255,201,40,0.45)' : 'none'}
          strokeWidth="1.2"
        />
        <path
          d="M6.5 24.5C9.8 16.5 26.2 16.5 29.5 24.5"
          stroke="#FFC928"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M6.5 24.5H29.5"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="11.5" cy="14" r="2.4" fill="#FFFFFF" />
        <circle cx="24.5" cy="14" r="2.4" fill="#FFFFFF" />
        <circle cx="18" cy="10.8" r="2.9" fill="#FFC928" />
        <path
          d="M18 14.5V18.2M11.5 17.5V20.5M24.5 17.5V20.5"
          stroke="rgba(255,255,255,0.65)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      {!compact && (
        <span
          className={`font-display text-lg font-extrabold tracking-tight ${
            darkSurface ? 'text-white' : 'text-[#080B55]'
          }`}
        >
          Work<span className={darkSurface ? 'text-[#FFC928]' : 'text-[#17165F]'}>Bridge</span>
        </span>
      )}
    </span>
  );
}
