/** The BeeLine hex-and-route mark, as on the original app's header. */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg className="brand-mark" style={{ width: size, height: size }} viewBox="0 0 64 64" aria-hidden="true">
      <path className="hex-fill" d="M32 5 56 18.8v27.7L32 60 8 46.5V18.8L32 5Z" />
      <path className="hex-stroke" d="M32 5 56 18.8v27.7L32 60 8 46.5V18.8L32 5Z" />
      <path className="route-stroke" d="M20 41.8 42 22.2" />
      <path className="route-head" d="M32.3 19.8 42 22.2 39.6 32" />
      <circle className="route-dot" cx="21.2" cy="41.8" r="3" />
    </svg>
  );
}

export function AuthHeader({ subtitle }: { subtitle: string }) {
  return (
    <div className="row" style={{ marginBottom: 6 }}>
      <BrandMark size={40} />
      <div>
        <div className="brand-word">BeeLine</div>
        <div className="muted small">{subtitle}</div>
      </div>
    </div>
  );
}
