export function grayscaleFromRGBA(data) {
  const gray = new Uint8Array(Math.floor(data.length / 4));
  for (let i = 0, j = 0; i + 2 < data.length; i += 4, j += 1) {
    gray[j] = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) | 0;
  }
  return gray;
}

export function absDiff(a, b) {
  const n = Math.min(a.length, b.length);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) out[i] = Math.abs(a[i] - b[i]);
  return out;
}

export function meanAbs(diff) {
  if (!diff.length) return 0;
  let total = 0;
  for (let i = 0; i < diff.length; i += 1) total += diff[i];
  return total / diff.length;
}

export function gridMeans(diff, width, height, cols = 3, rows = 3) {
  const means = new Array(cols * rows).fill(0);
  const cellW = Math.floor(width / cols);
  const cellH = Math.floor(height / rows);
  if (cellW < 1 || cellH < 1) return means;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      let total = 0;
      let count = 0;
      const x0 = col * cellW;
      const y0 = row * cellH;
      for (let y = y0; y < y0 + cellH; y += 1) {
        const offset = y * width;
        for (let x = x0; x < x0 + cellW; x += 1) {
          total += diff[offset + x] || 0;
          count += 1;
        }
      }
      means[row * cols + col] = count ? total / count : 0;
    }
  }
  return means;
}

export function poseMatches(means, pose) {
  const tl = means[0] || 0;
  const tc = means[1] || 0;
  const tr = means[2] || 0;
  const mc = means[4] || 0;
  const bl = means[6] || 0;
  const bc = means[7] || 0;
  const br = means[8] || 0;
  if (pose === 'hands-up') {
    return tl > 14 && tr > 14 && tl + tr > bc * 1.4 + 8;
  }
  if (pose === 'peekaboo') {
    return tc > 16 && mc > 12 && tc + mc > (bl + br) * 0.8 + 10;
  }
  return false;
}

export function stepEnergy(energy, meanAbsDiff, options = {}) {
  const goal = options.goal > 0 ? options.goal : 80;
  const decay = options.decay ?? 0.15;
  const gain = options.gain ?? 1.15;
  const norm = Math.min(1, Math.max(0, meanAbsDiff) / 28);
  const next = Math.max(0, energy + norm * gain - decay);
  return { energy: next, progress: Math.min(1, next / goal) };
}

export function averageGray(frames) {
  if (!frames.length) return new Uint8Array();
  const out = new Float64Array(frames[0].length);
  for (const frame of frames) {
    for (let i = 0; i < out.length; i += 1) out[i] += frame[i] || 0;
  }
  const gray = new Uint8Array(out.length);
  const divisor = frames.length;
  for (let i = 0; i < out.length; i += 1) gray[i] = Math.round(out[i] / divisor);
  return gray;
}
