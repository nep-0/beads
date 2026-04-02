const DEFAULT_PALETTE_FILE = "./MARD221_palette.json";

const defaultPalette = {
  name: "Fallback Palette",
  colors: [
    { name: "Black", hex: "#1c1c1c" },
    { name: "White", hex: "#f6f6f2" },
    { name: "Red", hex: "#c9352c" },
    { name: "Blue", hex: "#3c5db4" }
  ]
};

const state = {
  image: null,
  originalImage: null,
  optimizedImage: null,
  originalDataUrl: "",
  optimizedDataUrl: "",
  width: 64,
  height: 64,
  denoise: 2,
  maxColors: 32,
  palette: normalizePalette(defaultPalette),
  basePalette: normalizePalette(defaultPalette),
  symbols: [],
  grid: [],
  selectedColor: 0,
  cellSize: 14,
  brushSize: 1,
  exportOrder: "countDesc",
  generated: false,
  isDrawing: false,
  strokeChanged: false,
  history: [],
  historyIndex: -1
};

const refs = {
  imageInput: document.getElementById("imageInput"),
  patternWidth: document.getElementById("patternWidth"),
  patternHeight: document.getElementById("patternHeight"),
  denoise: document.getElementById("denoise"),
  paletteSize: document.getElementById("paletteSize"),
  generateBtn: document.getElementById("generateBtn"),
  fitBtn: document.getElementById("fitBtn"),
  paletteInput: document.getElementById("paletteInput"),
  exportPaletteBtn: document.getElementById("exportPaletteBtn"),
  exportBlueprintBtn: document.getElementById("exportBlueprintBtn"),
  importBlueprintInput: document.getElementById("importBlueprintInput"),
  exportImageBtn: document.getElementById("exportImageBtn"),
  exportOrder: document.getElementById("exportOrder"),
  metaProject: document.getElementById("metaProject"),
  metaArtist: document.getElementById("metaArtist"),
  metaPattern: document.getElementById("metaPattern"),
  metaDate: document.getElementById("metaDate"),
  sfApiKey: document.getElementById("sfApiKey"),
  sfPrompt: document.getElementById("sfPrompt"),
  optimizeImageBtn: document.getElementById("optimizeImageBtn"),
  downloadOptimizedBtn: document.getElementById("downloadOptimizedBtn"),
  originalPreview: document.getElementById("originalPreview"),
  optimizedPreview: document.getElementById("optimizedPreview"),
  brushSize: document.getElementById("brushSize"),
  brushSizeValue: document.getElementById("brushSizeValue"),
  undoBtn: document.getElementById("undoBtn"),
  redoBtn: document.getElementById("redoBtn"),
  status: document.getElementById("status"),
  canvas: document.getElementById("patternCanvas"),
  paletteList: document.getElementById("paletteList")
};

const ctx = refs.canvas.getContext("2d", { willReadFrequently: true });

init();

function init() {
  bindEvents();
  rebuildPaletteUI();
  updateBrushLabel();
  updateHistoryButtons();
  updateOptimizeButtons();
  drawEmptyCanvas();
  loadDefaultPalette();
}

function loadDefaultPalette() {
  fetch(DEFAULT_PALETTE_FILE)
    .then((response) => {
      if (!response.ok) {
        throw new Error("Palette file not found");
      }
      return response.json();
    })
    .then((paletteData) => {
      const importedPalette = normalizePalette(paletteData);
      if (state.generated && state.grid.length) {
        state.grid = remapGridToPalette(state.grid, state.palette.colors, importedPalette.colors);
        resetHistory(state.grid);
        renderBlueprint();
      }
      state.basePalette = importedPalette;
      state.palette = importedPalette;
      state.symbols = buildSymbols(state.palette.colors.length);
      state.selectedColor = 0;
      rebuildPaletteUI();
      setStatus(`Default palette loaded: ${state.palette.name}`);
    })
    .catch(() => {
      setStatus("Using fallback palette.");
    });
}

function bindEvents() {
  refs.imageInput.addEventListener("change", onImageSelected);
  refs.generateBtn.addEventListener("click", generateBlueprint);
  refs.fitBtn.addEventListener("click", fitToImageAspect);
  refs.paletteInput.addEventListener("change", onPaletteImported);
  refs.exportPaletteBtn.addEventListener("click", exportPalette);
  refs.exportBlueprintBtn.addEventListener("click", exportBlueprint);
  refs.importBlueprintInput.addEventListener("change", importBlueprint);
  refs.exportImageBtn.addEventListener("click", exportBlueprintImage);
  refs.optimizeImageBtn.addEventListener("click", optimizeSourceImage);
  refs.downloadOptimizedBtn.addEventListener("click", downloadOptimizedImage);
  refs.undoBtn.addEventListener("click", undo);
  refs.redoBtn.addEventListener("click", redo);

  refs.patternWidth.addEventListener("input", () => {
    state.width = toInt(refs.patternWidth.value, 64, 8, 300);
  });
  refs.patternHeight.addEventListener("input", () => {
    state.height = toInt(refs.patternHeight.value, 64, 8, 300);
  });
  refs.denoise.addEventListener("input", () => {
    state.denoise = toInt(refs.denoise.value, 2, 0, 5);
  });
  refs.paletteSize.addEventListener("input", () => {
    state.maxColors = toInt(refs.paletteSize.value, 32, 2, 256);
  });
  refs.brushSize.addEventListener("input", () => {
    state.brushSize = toInt(refs.brushSize.value, 1, 1, 9);
    updateBrushLabel();
  });
  refs.exportOrder.addEventListener("change", () => {
    state.exportOrder = refs.exportOrder.value;
  });

  refs.canvas.addEventListener("pointerdown", onCanvasPointerDown);
  refs.canvas.addEventListener("pointermove", onCanvasPointerMove);
  window.addEventListener("pointerup", onCanvasPointerUp);
  refs.canvas.addEventListener("contextmenu", (event) => event.preventDefault());
}

function drawEmptyCanvas() {
  refs.canvas.width = 640;
  refs.canvas.height = 640;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, refs.canvas.width, refs.canvas.height);
  drawGridLines(40, 40);
}

function onImageSelected(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = () => {
      state.image = image;
      state.originalImage = image;
      state.originalDataUrl = String(reader.result);
      refs.originalPreview.src = state.originalDataUrl;
      setStatus(`Loaded image: ${file.name} (${image.width}x${image.height})`);
      updateOptimizeButtons();
    };
    image.onerror = () => setStatus("Could not decode image file.");
    image.src = String(reader.result);
  };
  reader.onerror = () => setStatus("Could not read image file.");
  reader.readAsDataURL(file);
}

async function optimizeSourceImage() {
  if (!state.originalDataUrl) {
    setStatus("Load a source image first.");
    return;
  }

  const apiKey = refs.sfApiKey.value.trim();
  if (!apiKey) {
    setStatus("Enter SiliconFlow API key.");
    return;
  }

  const prompt = refs.sfPrompt.value.trim() || "Pixel art game small animated character sprite, only a few pixels, preserve main character, remove everything else.";

  refs.optimizeImageBtn.disabled = true;
  refs.optimizeImageBtn.classList.add("loading");
  setStatus("Optimizing source image...");

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 120000);

  try {
    const payload = {
      model: "Qwen/Qwen-Image-Edit",
      prompt,
      image: state.originalDataUrl,
      num_inference_steps: 20,
      cfg: 4.0
    };

    const response = await fetch("https://api.siliconflow.cn/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || `HTTP ${response.status}`);
    }

    const data = await response.json();
    const optimizedUrl = data?.images?.[0]?.url;
    if (!optimizedUrl) {
      throw new Error("No optimized image URL returned");
    }

    const optimizedDataUrl = await fetchImageAsDataUrl(optimizedUrl, 120000);
    state.optimizedDataUrl = optimizedDataUrl;
    refs.optimizedPreview.src = optimizedDataUrl;

    const optimizedImage = await loadImageFromDataUrl(optimizedDataUrl);
    state.optimizedImage = optimizedImage;
    state.image = optimizedImage;
    updateOptimizeButtons();
    setStatus("Optimization complete. Using optimized image as source.");
  } catch (error) {
    const message = error?.name === "AbortError" ? "Optimization timed out (2 minutes)." : "Optimization failed.";
    setStatus(message);
  } finally {
    clearTimeout(timeoutId);
    refs.optimizeImageBtn.classList.remove("loading");
    refs.optimizeImageBtn.disabled = false;
  }
}

function downloadOptimizedImage() {
  if (!state.optimizedDataUrl) {
    setStatus("No optimized image to download.");
    return;
  }
  downloadDataUrl(state.optimizedDataUrl, "optimized-source.png");
  setStatus("Optimized image downloaded.");
}

function updateOptimizeButtons() {
  refs.downloadOptimizedBtn.disabled = !state.optimizedDataUrl;
  if (!refs.optimizeImageBtn.classList.contains("loading")) {
    refs.optimizeImageBtn.disabled = !state.originalDataUrl;
  }
}

async function fetchImageAsDataUrl(url, timeoutMs) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const blob = await response.blob();
    return await blobToDataUrl(blob);
  } finally {
    clearTimeout(timeoutId);
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read blob"));
    reader.readAsDataURL(blob);
  });
}

function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to decode image"));
    image.src = dataUrl;
  });
}

function fitToImageAspect() {
  if (!state.image) {
    setStatus("Load an image before fitting aspect ratio.");
    return;
  }

  const target = state.width;
  const ratio = state.image.height / state.image.width;
  const newHeight = clamp(Math.round(target * ratio), 8, 300);
  state.height = newHeight;
  refs.patternHeight.value = String(newHeight);
  setStatus(`Aspect fit applied: ${target}x${newHeight}`);
}

function generateBlueprint() {
  if (!state.image) {
    setStatus("Load an image first.");
    return;
  }

  const width = toInt(refs.patternWidth.value, 64, 8, 300);
  const height = toInt(refs.patternHeight.value, 64, 8, 300);
  const denoiseRadius = toInt(refs.denoise.value, 2, 0, 5);
  const maxColors = toInt(refs.paletteSize.value, 32, 2, 256);

  state.width = width;
  state.height = height;
  state.denoise = denoiseRadius;
  state.maxColors = maxColors;

  const pixels = sampleImage(state.image, width, height);
  const denoised = denoisePixels(pixels, width, height, denoiseRadius);
  const limitedColors = selectPaletteSubset(denoised, state.basePalette.colors, maxColors);
  state.palette = {
    name: state.basePalette.name,
    colors: limitedColors
  };

  const mapped = mapToPalette(denoised, state.palette.colors);
  state.grid = mapped;
  state.symbols = buildSymbols(state.palette.colors.length);
  state.generated = true;
  state.selectedColor = 0;

  resetHistory(state.grid);
  rebuildPaletteUI();
  fitCanvasToPattern();
  renderBlueprint();
  setStatus(`Blueprint generated: ${width}x${height}, ${state.palette.colors.length} colors`);
}

function sampleImage(image, width, height) {
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = width;
  tempCanvas.height = height;
  const tempCtx = tempCanvas.getContext("2d", { willReadFrequently: true });

  tempCtx.imageSmoothingEnabled = true;
  tempCtx.drawImage(image, 0, 0, width, height);

  const imageData = tempCtx.getImageData(0, 0, width, height);
  return imageData.data;
}

function denoisePixels(raw, width, height, radius) {
  if (radius <= 0) {
    return new Uint8ClampedArray(raw);
  }

  let current = new Uint8ClampedArray(raw);
  for (let pass = 0; pass < radius; pass += 1) {
    current = medianPass(current, width, height);
  }
  return current;
}

function medianPass(source, width, height) {
  const output = new Uint8ClampedArray(source.length);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const neighborhoodR = [];
      const neighborhoodG = [];
      const neighborhoodB = [];

      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          const nx = clamp(x + ox, 0, width - 1);
          const ny = clamp(y + oy, 0, height - 1);
          const idx = (ny * width + nx) * 4;
          neighborhoodR.push(source[idx]);
          neighborhoodG.push(source[idx + 1]);
          neighborhoodB.push(source[idx + 2]);
        }
      }

      neighborhoodR.sort((a, b) => a - b);
      neighborhoodG.sort((a, b) => a - b);
      neighborhoodB.sort((a, b) => a - b);

      const outIndex = (y * width + x) * 4;
      output[outIndex] = neighborhoodR[4];
      output[outIndex + 1] = neighborhoodG[4];
      output[outIndex + 2] = neighborhoodB[4];
      output[outIndex + 3] = source[outIndex + 3];
    }
  }

  return output;
}

function selectPaletteSubset(pixels, paletteColors, maxColors) {
  if (!paletteColors.length) {
    return [];
  }

  const uniqueLimit = clamp(maxColors, 1, paletteColors.length);
  const targetClusters = Math.min(uniqueLimit, 12);
  const samples = samplePixelRgbArray(pixels);
  const centers = kMeansRgb(samples, targetClusters, 8);

  const chosenIndices = [];
  const used = new Set();

  for (const center of centers) {
    let bestIndex = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < paletteColors.length; i += 1) {
      if (used.has(i)) {
        continue;
      }
      const rgb = hexToRgb(paletteColors[i].hex);
      const d = colorDistance(center, rgb);
      if (d < bestDistance) {
        bestDistance = d;
        bestIndex = i;
      }
    }
    if (bestIndex >= 0) {
      used.add(bestIndex);
      chosenIndices.push(bestIndex);
      if (chosenIndices.length >= uniqueLimit) {
        break;
      }
    }
  }

  const usageCounts = estimatePaletteUsage(pixels, paletteColors);
  const sortedByUse = [...usageCounts.entries()].sort((a, b) => b[1] - a[1]);
  for (const [index] of sortedByUse) {
    if (chosenIndices.length >= uniqueLimit) {
      break;
    }
    if (!used.has(index)) {
      used.add(index);
      chosenIndices.push(index);
    }
  }

  return chosenIndices.map((index) => paletteColors[index]);
}

function samplePixelRgbArray(pixels) {
  const out = [];
  const maxSamples = 4000;
  const total = pixels.length / 4;
  const step = Math.max(1, Math.floor(total / maxSamples));
  for (let i = 0; i < total; i += step) {
    const idx = i * 4;
    out.push([pixels[idx], pixels[idx + 1], pixels[idx + 2]]);
  }
  return out;
}

function kMeansRgb(samples, k, iterations) {
  if (!samples.length) {
    return [];
  }

  const centers = [];
  const seedStep = Math.max(1, Math.floor(samples.length / k));
  for (let i = 0; i < k; i += 1) {
    centers.push(samples[Math.min(i * seedStep, samples.length - 1)].slice());
  }

  for (let iter = 0; iter < iterations; iter += 1) {
    const sums = centers.map(() => [0, 0, 0, 0]);

    for (const sample of samples) {
      let best = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let c = 0; c < centers.length; c += 1) {
        const d = colorDistance(sample, centers[c]);
        if (d < bestDist) {
          best = c;
          bestDist = d;
        }
      }
      sums[best][0] += sample[0];
      sums[best][1] += sample[1];
      sums[best][2] += sample[2];
      sums[best][3] += 1;
    }

    for (let c = 0; c < centers.length; c += 1) {
      const count = sums[c][3];
      if (!count) {
        continue;
      }
      centers[c][0] = Math.round(sums[c][0] / count);
      centers[c][1] = Math.round(sums[c][1] / count);
      centers[c][2] = Math.round(sums[c][2] / count);
    }
  }

  return centers;
}

function estimatePaletteUsage(pixels, paletteColors) {
  const counts = new Map();
  for (let i = 0; i < paletteColors.length; i += 1) {
    counts.set(i, 0);
  }

  for (let i = 0; i < pixels.length; i += 4) {
    const source = [pixels[i], pixels[i + 1], pixels[i + 2]];
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let p = 0; p < paletteColors.length; p += 1) {
      const rgb = hexToRgb(paletteColors[p].hex);
      const d = colorDistance(source, rgb);
      if (d < bestDistance) {
        best = p;
        bestDistance = d;
      }
    }
    counts.set(best, (counts.get(best) || 0) + 1);
  }

  return counts;
}

function mapToPalette(pixels, palette) {
  const mapped = [];

  for (let i = 0; i < pixels.length; i += 4) {
    const color = [pixels[i], pixels[i + 1], pixels[i + 2]];
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let p = 0; p < palette.length; p += 1) {
      const rgb = hexToRgb(palette[p].hex);
      const d = colorDistance(color, rgb);
      if (d < bestDistance) {
        bestDistance = d;
        bestIndex = p;
      }
    }

    mapped.push(bestIndex);
  }

  return mapped;
}

function renderBlueprint() {
  if (!state.generated || !state.grid.length) {
    drawEmptyCanvas();
    return;
  }

  const { width, height, cellSize } = state;
  ctx.clearRect(0, 0, refs.canvas.width, refs.canvas.height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, refs.canvas.width, refs.canvas.height);

  ctx.imageSmoothingEnabled = false;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const colorIndex = state.grid[index];
      const color = state.palette.colors[colorIndex] || { name: "Unknown", hex: "#000000" };

      const px = x * cellSize;
      const py = y * cellSize;

      ctx.fillStyle = color.hex;
      ctx.fillRect(px, py, cellSize, cellSize);

      const fullName = color.name || "Unknown";
      const fontSize = Math.max(8, Math.floor(cellSize * 0.38));
      ctx.font = `600 ${fontSize}px Inter, Segoe UI, Arial, sans-serif`;
      ctx.fillStyle = readableTextColor(color.hex);
      ctx.fillText(fullName, px + cellSize / 2, py + cellSize / 2 + 0.5);
    }
  }

  drawGridLines(cellSize, cellSize);
}

function drawGridLines(stepX, stepY) {
  const w = refs.canvas.width;
  const h = refs.canvas.height;

  ctx.save();

  for (let x = 0; x <= w; x += stepX) {
    const bead = Math.round(x / stepX);
    const isTen = bead % 10 === 0;
    const isFive = !isTen && bead % 5 === 0;
    ctx.strokeStyle = isTen ? "rgba(20, 20, 20, 0.7)" : isFive ? "rgba(24, 24, 24, 0.45)" : "rgba(30, 30, 30, 0.25)";
    ctx.lineWidth = isTen ? 2.5 : isFive ? 1.75 : 1;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }

  for (let y = 0; y <= h; y += stepY) {
    const bead = Math.round(y / stepY);
    const isTen = bead % 10 === 0;
    const isFive = !isTen && bead % 5 === 0;
    ctx.strokeStyle = isTen ? "rgba(20, 20, 20, 0.7)" : isFive ? "rgba(24, 24, 24, 0.45)" : "rgba(30, 30, 30, 0.25)";
    ctx.lineWidth = isTen ? 2.5 : isFive ? 1.75 : 1;
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }

  ctx.restore();
}

function fitCanvasToPattern() {
  const maxDimension = 1800;
  const maxNameLength = state.palette.colors.reduce((max, color) => Math.max(max, (color.name || "").length), 0);
  const minCellForText = clamp(Math.ceil(maxNameLength * 6 + 8), 12, 32);
  const baseCell = Math.floor(maxDimension / Math.max(state.width, state.height));
  state.cellSize = clamp(Math.max(baseCell, minCellForText), minCellForText, 40);

  refs.canvas.width = state.width * state.cellSize;
  refs.canvas.height = state.height * state.cellSize;
}

function onCanvasPointerDown(event) {
  if (!state.generated) {
    return;
  }
  state.isDrawing = true;
  state.strokeChanged = false;
  refs.canvas.setPointerCapture(event.pointerId);
  applyBrushAtEvent(event);
}

function onCanvasPointerMove(event) {
  if (!state.generated || !state.isDrawing) {
    return;
  }
  applyBrushAtEvent(event);
}

function onCanvasPointerUp(event) {
  if (!state.isDrawing) {
    return;
  }
  state.isDrawing = false;
  if (refs.canvas.hasPointerCapture(event.pointerId)) {
    refs.canvas.releasePointerCapture(event.pointerId);
  }
  if (state.strokeChanged) {
    pushHistorySnapshot(state.grid);
  }
  state.strokeChanged = false;
}

function applyBrushAtEvent(event) {
  const point = getGridPointFromEvent(event);
  if (!point) {
    return;
  }
  const changed = paintAt(point.x, point.y, state.selectedColor, state.brushSize);
  if (changed) {
    state.strokeChanged = true;
    renderBlueprint();
  }
}

function getGridPointFromEvent(event) {
  const rect = refs.canvas.getBoundingClientRect();
  const sx = refs.canvas.width / rect.width;
  const sy = refs.canvas.height / rect.height;
  const x = Math.floor(((event.clientX - rect.left) * sx) / state.cellSize);
  const y = Math.floor(((event.clientY - rect.top) * sy) / state.cellSize);

  if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
    return null;
  }
  return { x, y };
}

function paintAt(centerX, centerY, colorIndex, brushSize) {
  const radius = Math.floor(brushSize / 2);
  let changed = false;

  for (let y = centerY - radius; y <= centerY + radius; y += 1) {
    for (let x = centerX - radius; x <= centerX + radius; x += 1) {
      if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
        continue;
      }
      const idx = y * state.width + x;
      if (state.grid[idx] !== colorIndex) {
        state.grid[idx] = colorIndex;
        changed = true;
      }
    }
  }

  return changed;
}

function rebuildPaletteUI() {
  refs.paletteList.innerHTML = "";

  state.palette.colors.forEach((color, index) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `palette-item${index === state.selectedColor ? " active" : ""}`;
    item.setAttribute("aria-label", `${color.name} ${color.hex}`);
    item.addEventListener("click", () => {
      state.selectedColor = index;
      highlightSelectedColor();
    });

    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = color.hex;

    const label = document.createElement("span");
    label.textContent = color.name;

    item.appendChild(swatch);
    item.appendChild(label);
    refs.paletteList.appendChild(item);
  });

  highlightSelectedColor();
}

function highlightSelectedColor() {
  if (!state.palette.colors.length) {
    state.selectedColor = 0;
    return;
  }
  state.selectedColor = clamp(state.selectedColor, 0, state.palette.colors.length - 1);
  const items = refs.paletteList.querySelectorAll(".palette-item");
  items.forEach((item, index) => {
    item.classList.toggle("active", index === state.selectedColor);
  });
}

function updateBrushLabel() {
  refs.brushSizeValue.value = `${state.brushSize} x ${state.brushSize}`;
}

function resetHistory(grid) {
  const snapshot = grid.slice();
  state.history = [snapshot];
  state.historyIndex = 0;
  updateHistoryButtons();
}

function pushHistorySnapshot(grid) {
  const snapshot = grid.slice();
  const current = state.history[state.historyIndex];
  if (current && arraysEqual(current, snapshot)) {
    return;
  }
  state.history = state.history.slice(0, state.historyIndex + 1);
  state.history.push(snapshot);
  if (state.history.length > 100) {
    state.history.shift();
  }
  state.historyIndex = state.history.length - 1;
  updateHistoryButtons();
}

function undo() {
  if (state.historyIndex <= 0) {
    return;
  }
  state.historyIndex -= 1;
  state.grid = state.history[state.historyIndex].slice();
  renderBlueprint();
  updateHistoryButtons();
  setStatus("Undo applied.");
}

function redo() {
  if (state.historyIndex >= state.history.length - 1) {
    return;
  }
  state.historyIndex += 1;
  state.grid = state.history[state.historyIndex].slice();
  renderBlueprint();
  updateHistoryButtons();
  setStatus("Redo applied.");
}

function updateHistoryButtons() {
  refs.undoBtn.disabled = state.historyIndex <= 0;
  refs.redoBtn.disabled = state.historyIndex >= state.history.length - 1 || state.historyIndex < 0;
}

function arraysEqual(left, right) {
  if (left.length !== right.length) {
    return false;
  }
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) {
      return false;
    }
  }
  return true;
}

function exportPalette() {
  const data = JSON.stringify(state.palette, null, 2);
  downloadTextFile(data, "palette.json", "application/json");
  setStatus("Palette exported.");
}

function onPaletteImported(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      const importedPalette = normalizePalette(parsed);
      if (state.generated && state.grid.length) {
        state.grid = remapGridToPalette(state.grid, state.palette.colors, importedPalette.colors);
      }
      state.palette = importedPalette;
      state.basePalette = importedPalette;
      state.symbols = buildSymbols(state.palette.colors.length);
      rebuildPaletteUI();
      if (state.generated && state.grid.length) {
        resetHistory(state.grid);
        renderBlueprint();
      }
      setStatus(`Palette imported (${state.palette.colors.length} colors).`);
    } catch {
      setStatus("Invalid palette JSON.");
    }
  };
  reader.readAsText(file);
}

function remapGridToPalette(grid, fromPaletteColors, toPaletteColors) {
  if (!toPaletteColors.length) {
    return new Array(grid.length).fill(0);
  }

  const oldColors = fromPaletteColors.map((color) => hexToRgb(color.hex));
  const newColors = toPaletteColors.map((color) => hexToRgb(color.hex));

  return grid.map((index) => {
    const src = oldColors[index] || [0, 0, 0];
    let best = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < newColors.length; i += 1) {
      const d = colorDistance(src, newColors[i]);
      if (d < bestDist) {
        best = i;
        bestDist = d;
      }
    }
    return best;
  });
}

function exportBlueprint() {
  if (!state.generated) {
    setStatus("Generate a blueprint first.");
    return;
  }

  const data = {
    version: 1,
    width: state.width,
    height: state.height,
    denoise: state.denoise,
    maxColors: state.maxColors,
    metadata: getExportMetadata(),
    palette: state.palette,
    symbols: state.symbols,
    grid: state.grid
  };

  downloadTextFile(JSON.stringify(data, null, 2), "blueprint.json", "application/json");
  setStatus("Blueprint exported.");
}

function importBlueprint(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      validateBlueprint(data);

      state.width = toInt(data.width, 64, 8, 300);
      state.height = toInt(data.height, 64, 8, 300);
      state.denoise = toInt(data.denoise, 2, 0, 5);
      state.maxColors = toInt(data.maxColors, 32, 2, 256);
      state.palette = normalizePalette(data.palette || defaultPalette);
      state.basePalette = state.palette;
      state.grid = Array.isArray(data.grid) ? data.grid.map((n) => Number(n) || 0) : [];
      state.symbols = Array.isArray(data.symbols) ? data.symbols : buildSymbols(state.palette.colors.length);
      state.selectedColor = 0;
      state.generated = true;

      refs.patternWidth.value = String(state.width);
      refs.patternHeight.value = String(state.height);
      refs.denoise.value = String(state.denoise);
      refs.paletteSize.value = String(state.maxColors);
      applyMetadataFields(data.metadata);

      fitCanvasToPattern();
      resetHistory(state.grid);
      rebuildPaletteUI();
      renderBlueprint();
      setStatus("Blueprint imported.");
    } catch {
      setStatus("Invalid blueprint JSON.");
    }
  };
  reader.readAsText(file);
}

function validateBlueprint(data) {
  if (!data || typeof data !== "object") {
    throw new Error("Invalid data");
  }
  if (!Number.isFinite(Number(data.width)) || !Number.isFinite(Number(data.height))) {
    throw new Error("Invalid dimensions");
  }
  if (!Array.isArray(data.grid)) {
    throw new Error("Missing grid");
  }
}

function exportBlueprintImage() {
  if (!state.generated) {
    setStatus("Generate a blueprint first.");
    return;
  }

  const metadata = getExportMetadata();

  const usage = sortColorUsage(
    buildColorUsage(state.grid, state.palette.colors),
    state.exportOrder,
    state.basePalette.colors
  );
  const totalBeads = state.grid.length;
  const scale = 4;
  const padding = 24;
  const rowHeight = 24;

  const metadataEntries = Object.entries(metadata).filter(([, value]) => String(value).trim() !== "");
  const metadataTitleBlock = metadataEntries.length ? 30 + metadataEntries.length * 20 : 0;
  const titleBlock = 96 + metadataTitleBlock;

  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");
  measureCtx.font = "14px Inter, Segoe UI, Arial, sans-serif";
  const longestEntry = usage.reduce((max, entry) => {
    const text = `${entry.name} (${entry.hex}) - ${entry.count}`;
    return Math.max(max, measureCtx.measureText(text).width);
  }, 0);
  const longestMetadata = metadataEntries.reduce((max, [key, value]) => {
    const text = `${key}: ${value}`;
    return Math.max(max, measureCtx.measureText(text).width);
  }, 0);

  const legendWidth = Math.max(460, Math.ceil(Math.max(longestEntry, longestMetadata) + padding * 2 + 36));
  const contentHeight = padding * 2 + titleBlock + usage.length * rowHeight;
  const baseOutWidth = refs.canvas.width + legendWidth;
  const baseOutHeight = Math.max(refs.canvas.height, contentHeight);

  const outputCanvas = document.createElement("canvas");
  outputCanvas.width = baseOutWidth * scale;
  outputCanvas.height = baseOutHeight * scale;
  const outCtx = outputCanvas.getContext("2d");
  outCtx.scale(scale, scale);

  outCtx.fillStyle = "#ffffff";
  outCtx.fillRect(0, 0, baseOutWidth, baseOutHeight);
  outCtx.drawImage(refs.canvas, 0, 0);

  outCtx.fillStyle = "#f2f4f8";
  outCtx.fillRect(refs.canvas.width, 0, legendWidth, baseOutHeight);

  outCtx.fillStyle = "#111111";
  outCtx.font = "700 22px Inter, Segoe UI, Arial, sans-serif";
  outCtx.textAlign = "left";
  outCtx.textBaseline = "top";
  outCtx.fillText("Color Usage", refs.canvas.width + padding, padding);

  outCtx.font = "600 15px Inter, Segoe UI, Arial, sans-serif";
  outCtx.fillText(`Palette: ${state.palette.name}`, refs.canvas.width + padding, padding + 34);
  outCtx.fillText(`Total beads: ${totalBeads}`, refs.canvas.width + padding, padding + 56);

  let metadataY = padding + 82;
  if (metadataEntries.length) {
    outCtx.font = "700 14px Inter, Segoe UI, Arial, sans-serif";
    outCtx.fillText("Metadata", refs.canvas.width + padding, metadataY);
    metadataY += 20;
    outCtx.font = "14px Inter, Segoe UI, Arial, sans-serif";
    metadataEntries.forEach(([key, value]) => {
      outCtx.fillText(`${key}: ${value}`, refs.canvas.width + padding, metadataY);
      metadataY += 20;
    });
  }

  outCtx.font = "14px Inter, Segoe UI, Arial, sans-serif";
  usage.forEach((entry, index) => {
    const y = padding + titleBlock + index * rowHeight;
    outCtx.fillStyle = entry.hex;
    outCtx.fillRect(refs.canvas.width + padding, y + 3, 16, 16);
    outCtx.strokeStyle = "#333333";
    outCtx.strokeRect(refs.canvas.width + padding, y + 3, 16, 16);

    outCtx.fillStyle = "#121212";
    const text = `${entry.name} (${entry.hex}) - ${entry.count}`;
    outCtx.fillText(text, refs.canvas.width + padding + 24, y + 3);
  });

  outputCanvas.toBlob((blob) => {
    if (!blob) {
      setStatus("Could not export image.");
      return;
    }
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "blueprint.png";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setStatus("Blueprint PNG exported.");
  }, "image/png");
}

function getExportMetadata() {
  return {
    Project: refs.metaProject.value.trim(),
    Artist: refs.metaArtist.value.trim(),
    Pattern: refs.metaPattern.value.trim(),
    Date: refs.metaDate.value.trim()
  };
}

function applyMetadataFields(metadata) {
  const source = metadata && typeof metadata === "object" ? metadata : {};
  refs.metaProject.value = String(source.Project || "");
  refs.metaArtist.value = String(source.Artist || "");
  refs.metaPattern.value = String(source.Pattern || "");
  refs.metaDate.value = String(source.Date || "");
}

function sortColorUsage(usage, mode, basePaletteColors) {
  if (mode === "countAsc") {
    return [...usage].sort((a, b) => a.count - b.count);
  }
  if (mode === "palette") {
    const baseOrder = new Map();
    basePaletteColors.forEach((color, index) => {
      baseOrder.set(`${color.name}|${color.hex}`, index);
    });
    return [...usage].sort((a, b) => {
      const ai = baseOrder.get(`${a.name}|${a.hex}`);
      const bi = baseOrder.get(`${b.name}|${b.hex}`);
      return (ai ?? Number.MAX_SAFE_INTEGER) - (bi ?? Number.MAX_SAFE_INTEGER);
    });
  }
  if (mode === "name") {
    return [...usage].sort((a, b) => a.name.localeCompare(b.name));
  }
  return [...usage].sort((a, b) => b.count - a.count);
}

function buildColorUsage(grid, paletteColors) {
  const counts = new Map();
  for (const index of grid) {
    counts.set(index, (counts.get(index) || 0) + 1);
  }

  return [...counts.entries()].map(([index, count]) => {
    const color = paletteColors[index] || { name: `Color ${index}`, hex: "#000000" };
    return {
      index,
      count,
      name: color.name,
      hex: color.hex
    };
  });
}

function normalizePalette(input) {
  const colors = Array.isArray(input?.colors) ? input.colors : [];
  const cleaned = colors
    .map((color, index) => ({
      name: typeof color?.name === "string" && color.name.trim() ? color.name.trim() : `Color ${index + 1}`,
      hex: normalizeHex(color?.hex)
    }))
    .filter((color) => Boolean(color.hex));

  if (!cleaned.length) {
    return normalizePalette(defaultPalette);
  }

  return {
    name: typeof input?.name === "string" && input.name.trim() ? input.name.trim() : "Palette",
    colors: cleaned
  };
}

function normalizeHex(value) {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().toLowerCase();
  const short = /^#([0-9a-f]{3})$/i;
  const long = /^#([0-9a-f]{6})$/i;

  if (short.test(normalized)) {
    const [, parts] = normalized.match(short);
    return `#${parts[0]}${parts[0]}${parts[1]}${parts[1]}${parts[2]}${parts[2]}`;
  }

  if (long.test(normalized)) {
    return normalized;
  }

  return null;
}

function buildSymbols(count) {
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz@$%&*+=?!";
  const result = [];
  for (let i = 0; i < count; i += 1) {
    result.push(chars[i] || `#${i}`);
  }
  return result;
}

function colorDistance(a, b) {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr * 0.8 + dg * dg * 1.2 + db * db * 1.0;
}

function hexToRgb(hex) {
  const clean = normalizeHex(hex) || "#000000";
  const int = Number.parseInt(clean.slice(1), 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
}

function rgbToHex(r, g, b) {
  const toHex = (v) => v.toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function quantizeChannel(value) {
  return Math.round(value / 16) * 16;
}

function readableTextColor(hex) {
  const [r, g, b] = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "#121212" : "#f4f4f4";
}

function setStatus(message) {
  refs.status.textContent = message;
}

function toInt(value, fallback, min, max) {
  const n = Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return clamp(n, min, max);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function downloadTextFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function downloadDataUrl(dataUrl, filename) {
  const anchor = document.createElement("a");
  anchor.href = dataUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
