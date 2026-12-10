import {
  Box,
  FolderOpen,
  Layers,
  Grid2X2,
  Images,
  PanelRight,
  Search,
  Star,
  X,
  type LucideIcon,
} from "lucide-react";

const glyphs = {
  box: Box,
  folder: FolderOpen,
  layers: Layers,
  grid: Grid2X2,
  images: Images,
  details: PanelRight,
  search: Search,
  star: Star,
  close: X,
} satisfies Record<string, LucideIcon>;

export function Icon({
  name,
  size = 16,
}: {
  name: keyof typeof glyphs;
  size?: 16 | 20 | 24;
}) {
  const Glyph = glyphs[name];
  return <Glyph size={size} strokeWidth={1.5} aria-hidden="true" />;
}
