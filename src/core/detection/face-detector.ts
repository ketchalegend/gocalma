import type { BoundingBox } from '../../types/domain';

/**
 * Check if an RGB pixel is within the range of human skin tones.
 * Covers light through dark skin using HSV-inspired heuristics.
 */
export function isSkinTone(r: number, g: number, b: number): boolean {
  if (r + g + b < 120 || r + g + b > 680) return false;
  if (r <= g || g <= b) return false;
  if (r - g < 15) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min > 150) return false;
  return true;
}

const GRID_SIZE = 16;
const MIN_PHOTO_CELLS = 6;
const MIN_DENSITY = 0.25;

/**
 * Scan pixel data for rectangular regions with high skin-tone density,
 * indicating photographs that may contain faces.
 */
export function findPhotoRegions(
  imageData: Uint8ClampedArray,
  width: number,
  height: number,
): BoundingBox[] {
  if (width < GRID_SIZE * 2 || height < GRID_SIZE * 2) return [];

  const cols = Math.floor(width / GRID_SIZE);
  const rows = Math.floor(height / GRID_SIZE);
  const skinGrid: boolean[][] = [];

  for (let row = 0; row < rows; row++) {
    skinGrid[row] = [];
    for (let col = 0; col < cols; col++) {
      let skinCount = 0;
      let total = 0;
      const startX = col * GRID_SIZE;
      const startY = row * GRID_SIZE;
      for (let y = startY; y < startY + GRID_SIZE && y < height; y++) {
        for (let x = startX; x < startX + GRID_SIZE && x < width; x++) {
          const idx = (y * width + x) * 4;
          total++;
          if (isSkinTone(imageData[idx], imageData[idx + 1], imageData[idx + 2])) {
            skinCount++;
          }
        }
      }
      skinGrid[row][col] = total > 0 && skinCount / total >= MIN_DENSITY;
    }
  }

  const visited: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));
  const regions: BoundingBox[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!skinGrid[row][col] || visited[row][col]) continue;

      const queue: [number, number][] = [[row, col]];
      visited[row][col] = true;
      let minR = row, maxR = row, minC = col, maxC = col;
      let cellCount = 0;

      while (queue.length > 0) {
        const [r, c] = queue.shift()!;
        cellCount++;
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c);

        for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited[nr][nc] && skinGrid[nr][nc]) {
            visited[nr][nc] = true;
            queue.push([nr, nc]);
          }
        }
      }

      if (cellCount >= MIN_PHOTO_CELLS) {
        regions.push({
          x: minC * GRID_SIZE,
          y: minR * GRID_SIZE,
          width: (maxC - minC + 1) * GRID_SIZE,
          height: (maxR - minR + 1) * GRID_SIZE,
        });
      }
    }
  }

  return regions;
}
