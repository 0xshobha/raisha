export function Desk({ passed }: { passed: boolean }) {
  return (
    <div className="studio">
      <div className="sun"></div>
      <picture>
        <source media="(prefers-reduced-motion: no-preference)" srcSet="/hello.webp" />
        <img src="/courier.webp" alt="" width="560" height="560" />
      </picture>
      <span className="spark">✦</span>
      <span className="spark second">✦</span>
      <div className="receipt">
        <b>Delivery estimate</b>
        <strong>1,800 min</strong>
        <em>30 min</em>
      </div>
      <span className="sticker">{passed ? '7 checks passed' : 'On hold'}</span>
    </div>
  );
}
