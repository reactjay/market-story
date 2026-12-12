// A story is plain data: every sentence, figure and table is computed from CoinGecko responses.
// Text uses **double asterisks** to mark computed values so the reader can see what came from data.

export type Unit = 'pct' | 'usd' | 'count' | 'index' | 'ratio';

export type BarRow = { label: string; value: number; note?: string; color?: string; highlight?: boolean; image?: string };
export type Series = { name: string; color: string; points: [number, number][]; highlight?: boolean; dashed?: boolean };
export type Point = { x: number; y: number; label: string; r?: number; color?: string; highlight?: boolean };

export type Figure =
  | { kind: 'bars'; id: string; title: string; caption: string; unit: Unit; rows: BarRow[]; signed?: boolean; max?: number }
  | { kind: 'lines'; id: string; title: string; caption: string; unit: Unit; series: Series[]; log?: boolean; baseline?: number; band?: { from: number; to: number; label: string }; marks?: { t: number; label: string }[] }
  | { kind: 'histogram'; id: string; title: string; caption: string; unit: Unit; bins: { label: string; count: number; color?: string }[] }
  | { kind: 'scatter'; id: string; title: string; caption: string; points: Point[]; x: Axis; y: Axis; quadrants?: { x: number; y: number } }
  | { kind: 'waffle'; id: string; title: string; caption: string; parts: { label: string; count: number; color: string; note?: string }[] };

export type Axis = { label: string; unit: Unit | 'date'; log?: boolean; min?: number; max?: number };

export type Block =
  | { type: 'p'; text: string; lead?: boolean }
  | { type: 'h'; text: string }
  | { type: 'fig'; fig: Figure }
  | { type: 'pull'; value: string; text: string }
  | { type: 'compare'; title: string; items: { label: string; value: string; sub?: string; tone?: 'up' | 'down' | 'flat' }[] };

export type Column = { key: string; label: string; fmt?: 'usd' | 'pct' | 'num' | 'date' | 'text'; align?: 'left' | 'right' };

export type SourceCall = { endpoint: string; calls: number };

export type Story = {
  topic: string;
  params: Record<string, string>;
  generatedAt: number;
  kicker: string;
  headline: string;
  dek: string;
  keyStats: { label: string; value: string; tone?: 'up' | 'down' }[];
  body: Block[];
  observations: { text: string; fig?: string }[];
  method: string[];
  caveats: string[];
  sources: SourceCall[];
  table: { title: string; columns: Column[]; rows: Record<string, string | number | null>[] };
  share: { value: string; label: string; fig: string };
};

export type Ctx = {
  log: (msg: string) => void;
  cg: <T = any>(path: string, params?: Record<string, string | number | undefined>) => Promise<T>;
  api: <T = any>(path: string) => Promise<T>;
};

export type ParamDef = { key: string; label: string; options: { value: string; label: string }[]; default: string } | { key: string; label: string; input: 'address'; placeholder: string; default: string };

export type Topic = {
  id: string;
  number: string;
  kicker: string;
  question: string;
  blurb: string;
  data: string[];
  params: ParamDef[];
  run: (params: Record<string, string>, ctx: Ctx) => Promise<Story>;
};
