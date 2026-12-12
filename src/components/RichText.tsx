/** Renders story text. **Values** marked by the generator are shown as computed figures. */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className="num" title="Computed from CoinGecko data when this story was generated">
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}
export const plain = (s: string) => s.replace(/\*\*/g, '');
