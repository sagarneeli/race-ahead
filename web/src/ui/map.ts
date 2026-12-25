import type { RoadPoint } from "../scene/points";

/** Draws the track to fit a canvas, and gives back where a place falls on it. */
export function trackMap(canvas: HTMLCanvasElement, points: Pick<RoadPoint, "x" | "z">[], pad = 10) {
  // The road takes the color of the text around it, in either theme.
  const road = getComputedStyle(canvas).color;
  const scale = Math.min(devicePixelRatio, 2);
  const [w, h] = [canvas.clientWidth, canvas.clientHeight];
  canvas.width = w * scale;
  canvas.height = h * scale;
  const g = canvas.getContext("2d")!;
  const [xs, zs] = [points.map((p) => p.x), points.map((p) => p.z)];
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const fit = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (z1 - z0));
  const to = (x: number, z: number): [number, number] => [w / 2 + (x - (x0 + x1) / 2) * fit, h / 2 + (z - (z0 + z1) / 2) * fit];
  const path = new Path2D();
  points.forEach((p, i) => path[i ? "lineTo" : "moveTo"](...to(p.x, p.z)));
  path.closePath();
  const [a, b] = [to(points[0].x, points[0].z), to(points[2].x, points[2].z)];
  const draw = (dots: { x: number; z: number; color: string; mine: boolean }[] = []) => {
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, w, h);
    g.lineJoin = "round";
    if (dots.length) {
      // Keeps the line clear of whatever is behind the map.
      g.strokeStyle = "rgba(6, 9, 12, 0.55)";
      g.lineWidth = 7;
      g.stroke(path);
    }
    g.strokeStyle = road;
    g.lineWidth = 3;
    g.stroke(path);
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dy) || 1;
    g.strokeStyle = "#ff5a2e";
    g.beginPath();
    g.moveTo(a[0] - (dy / l) * 6, a[1] + (dx / l) * 6);
    g.lineTo(a[0] + (dy / l) * 6, a[1] - (dx / l) * 6);
    g.stroke();
    for (const d of dots.toSorted((p, q) => Number(p.mine) - Number(q.mine))) {
      g.beginPath();
      g.arc(...to(d.x, d.z), d.mine ? 5.5 : 3.5, 0, 6.3);
      g.fillStyle = d.color;
      g.fill();
      g.lineWidth = d.mine ? 2 : 1;
      g.strokeStyle = d.mine ? "#ffffff" : "rgba(6, 9, 12, 0.8)";
      g.stroke();
    }
  };
  draw();
  return draw;
}
