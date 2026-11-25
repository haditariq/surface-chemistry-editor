import type { Shape } from '../catalog/catalog';
import type { TemplateNode as Node, Vec } from '../model/types';

export function TemplateNodeView({ node, shape, scale, toScreen }: {
  node: Node; shape: Shape | undefined; scale: number; toScreen(p: Vec): Vec;
}) {
  const [cx, cy] = toScreen([node.x, node.y]);
  const w = node.w * scale;
  const h = node.h * scale;
  if (!shape) return <rect data-node={node.id} x={cx - w / 2} y={cy - h / 2} width={w} height={h} fill="#eee" stroke="#999" />;
  return <image data-node={node.id} href={shape.url} x={cx - w / 2} y={cy - h / 2} width={w} height={h} preserveAspectRatio="none" />;
}
