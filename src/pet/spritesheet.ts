// Apply the old fringe mask once per cell. Treat pixels beyond the cell as
// transparent so that adjacent frames can never affect each other's edges.
export function trimFrameEdges(data: Uint8ClampedArray, width: number, height: number): boolean {
  const mask = new Uint8Array(width * height);
  const stride = width * 4;
  let hasContent = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const a = p * 4 + 3;
      if (data[a] <= 12) continue;
      hasContent = true;
      if (!x || !y || x === width - 1 || y === height - 1) continue;
      mask[p] = Math.min(
        data[a - stride - 4], data[a - stride], data[a - stride + 4],
        data[a - 4], data[a], data[a + 4],
        data[a + stride - 4], data[a + stride], data[a + stride + 4],
      );
    }
  }
  if (!hasContent) return false;

  // Approximate the SVG's sigma 0.5 blur and alpha slope 10, intercept -5.
  // The outer ring of the eroded mask is already zero.
  for (let p = 0; p < mask.length; p++) {
    const a = p * 4 + 3;
    if (!data[a]) continue;
    if (!mask[p]) {
      data[a] = 0;
      continue;
    }
    const sides = mask[p - 1] + mask[p + 1] + mask[p - width] + mask[p + width];
    const corners = mask[p - width - 1] + mask[p - width + 1] + mask[p + width - 1] + mask[p + width + 1];
    const blurred = mask[p] * 0.62 + sides * 0.084 + corners * 0.011;
    data[a] *= Math.max(0, Math.min(1, 10 * blurred / 255 - 5));
  }
  return true;
}

interface Grid {
  cellWidth: number;
  cellHeight: number;
  columns: number;
}

export async function prepareSpritesheet(url: string, grid: Grid) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = url;
  try {
    await image.decode();
  } catch {
    // Some asset protocols allow display but not cross-origin pixel access.
    image.removeAttribute("crossorigin");
    image.src = url;
    await image.decode();
  }

  const { cellWidth, cellHeight } = grid;
  const rows = Math.floor(image.naturalHeight / cellHeight);
  const columns = Math.min(grid.columns, Math.floor(image.naturalWidth / cellWidth));
  const counts: number[] = [];
  const original = { url, rows, counts };

  // Only this load-time pass touches pixels. The live sprite remains a CSS background.
  const canvas = document.createElement("canvas");
  try {
    if (!columns || !rows || image.naturalWidth * image.naturalHeight > 16_777_216) return original;
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return original;
    ctx.drawImage(image, 0, 0);
    for (let row = 0; row < rows; row++) {
      counts[row] = 0;
      for (let col = 0; col < columns; col++) {
        const x = col * cellWidth;
        const y = row * cellHeight;
        const frame = ctx.getImageData(x, y, cellWidth, cellHeight);
        if (trimFrameEdges(frame.data, cellWidth, cellHeight)) {
          counts[row] = col + 1;
          ctx.putImageData(frame, x, y);
        }
      }
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
    if (blob) return { url: URL.createObjectURL(blob), rows, counts };
  } catch (err) {
    console.warn("Using the original spritesheet without edge cleanup:", err);
  } finally {
    canvas.width = canvas.height = 0;
  }
  return original;
}
