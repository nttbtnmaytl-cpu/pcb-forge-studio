/**
 * PCB Forge Studio - Footprint, Netlist & Grid A* Router Engine
 * وحدة مستقلة لحساب بصمات القطع بالمليمتر، بناء الشبكات، وتوجيه المسارات بدون تشابك.
 */
(function (global) {
  'use strict';

  // بصمات قياسية بالمليمتر (mm) مع إحداثيات الوسادات والثقوب
  const FOOTPRINTS = {
    'AXIAL-0.4': {
      pitchMM: 10.16,
      padRadiusMM: 1.05,
      drillRadiusMM: 0.45,
      pads: [
        { pin: 0, x: -5.08, y: 0 },
        { pin: 1, x: 5.08, y: 0 }
      ]
    },
    'AXIAL-0.6': {
      pitchMM: 15.24,
      padRadiusMM: 1.15,
      drillRadiusMM: 0.5,
      pads: [
        { pin: 0, x: -7.62, y: 0 },
        { pin: 1, x: 7.62, y: 0 }
      ]
    },
    'RADIAL-2.54': {
      pitchMM: 2.54,
      padRadiusMM: 1.0,
      drillRadiusMM: 0.42,
      pads: [
        { pin: 0, x: -1.27, y: 0 },
        { pin: 1, x: 1.27, y: 0 }
      ]
    },
    'RADIAL-5.08': {
      pitchMM: 5.08,
      padRadiusMM: 1.25,
      drillRadiusMM: 0.55,
      pads: [
        { pin: 0, x: -2.54, y: 0 },
        { pin: 1, x: 2.54, y: 0 }
      ]
    },
    'TO-92': {
      pitchMM: 2.54,
      padRadiusMM: 0.95,
      drillRadiusMM: 0.4,
      pads: [
        { pin: 0, x: -2.54, y: 1.27 },
        { pin: 1, x: 0, y: -1.27 },
        { pin: 2, x: 2.54, y: 1.27 }
      ]
    },
    'TO-220': {
      pitchMM: 2.54,
      padRadiusMM: 1.25,
      drillRadiusMM: 0.55,
      pads: [
        { pin: 0, x: -2.54, y: 0 },
        { pin: 1, x: 0, y: 0 },
        { pin: 2, x: 2.54, y: 0 }
      ]
    },
    'DIP-8': {
      pitchMM: 2.54,
      padRadiusMM: 0.95,
      drillRadiusMM: 0.42,
      pads: buildDipPads(8, 7.62)
    },
    'DIP-16': {
      pitchMM: 2.54,
      padRadiusMM: 0.95,
      drillRadiusMM: 0.42,
      pads: buildDipPads(16, 7.62)
    },
    'DIP-28': {
      pitchMM: 2.54,
      padRadiusMM: 0.95,
      drillRadiusMM: 0.42,
      pads: buildDipPads(28, 15.24)
    }
  };

  function buildDipPads(pinCount, rowSpanMM) {
    const half = Math.floor(pinCount / 2);
    const pitch = 2.54;
    const startY = -((half - 1) * pitch) / 2;
    const pads = [];
    for (let i = 0; i < half; i++) {
      pads.push({ pin: i, x: -rowSpanMM / 2, y: startY + i * pitch });
    }
    for (let i = 0; i < half; i++) {
      pads.push({ pin: half + i, x: rowSpanMM / 2, y: startY + (half - 1 - i) * pitch });
    }
    return pads;
  }

  function getFootprint(footprintName, pinCount) {
    if (FOOTPRINTS[footprintName]) return FOOTPRINTS[footprintName];
    const count = Math.max(2, pinCount || 2);
    if (count === 1) {
      return {
        pitchMM: 2.54,
        padRadiusMM: 1.15,
        drillRadiusMM: 0.5,
        pads: [{ pin: 0, x: 0, y: 0 }]
      };
    }
    if (count === 2) return FOOTPRINTS['AXIAL-0.4'];
    if (count === 3) return FOOTPRINTS['TO-92'];
    const evenCount = count % 2 === 0 ? count : count + 1;
    const span = evenCount >= 24 ? 15.24 : 7.62;
    return {
      pitchMM: 2.54,
      padRadiusMM: 0.95,
      drillRadiusMM: 0.42,
      pads: buildDipPads(evenCount, span)
    };
  }

  function rotatePointMM(x, y, rotDeg) {
    const rad = ((rotDeg || 0) % 360) * (Math.PI / 180);
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return { x: x * c - y * s, y: x * s + y * c };
  }

  function getPartPadsMM(part) {
    const fp = getFootprint(part.footprint, (part.pins && part.pins.length) || 2);
    const cx = typeof part.pcbXMM === 'number' ? part.pcbXMM : 20;
    const cy = typeof part.pcbYMM === 'number' ? part.pcbYMM : 20;
    const rot = part.pcbRot || 0;
    return fp.pads.map((pad, idx) => {
      const r = rotatePointMM(pad.x, pad.y, rot);
      return {
        pin: idx,
        x: cx + r.x,
        y: cy + r.y,
        padRadiusMM: fp.padRadiusMM,
        drillRadiusMM: fp.drillRadiusMM
      };
    });
  }

  // بناء Netlist من الأسلاك (Wires)
  function buildNetlist(wires) {
    const parent = new Map();
    const find = (k) => {
      if (!parent.has(k)) parent.set(k, k);
      if (parent.get(k) !== k) parent.set(k, find(parent.get(k)));
      return parent.get(k);
    };
    const union = (a, b) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(ra, rb);
    };

    const nodes = new Set();
    (wires || []).forEach((w) => {
      if (!w || !w.from || !w.to) return;
      const a = `${w.from.partId}.${w.from.pinIdx}`;
      const b = `${w.to.partId}.${w.to.pinIdx}`;
      nodes.add(a);
      nodes.add(b);
      union(a, b);
    });

    const groups = new Map();
    nodes.forEach((n) => {
      const root = find(n);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(n);
    });

    const nets = [];
    let idx = 1;
    groups.forEach((pins) => {
      if (pins.length >= 2) {
        nets.push({ name: `NET_${idx++}`, pins });
      }
    });
    return nets;
  }

  // توزيع أولي للقطع داخل حدود اللوحة بالمليمتر مع مراعاة التباعد
  function autoPlaceBoardMM(parts, boardMM) {
    const margin = 12;
    const usableW = Math.max(20, (boardMM.w || 100) - margin * 2);
    const cellW = 24;
    const cellH = 24;
    const cols = Math.max(1, Math.floor(usableW / cellW));

    parts.forEach((part, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      part.pcbXMM = margin + cellW / 2 + col * cellW;
      part.pcbYMM = margin + cellH / 2 + row * cellH;
      part.pcbRot = part.rot || 0;
    });
  }

  // خوارزمية A* على شبكة PCB (1.27mm) لتفادي المسارات والوسادات وتقليل التشابك
  function routePCBGridAStar(parts, wires, boardMM, options) {
    const opts = options || {};
    const stepMM = opts.stepMM || 1.27;
    const layers = opts.layers || 1;
    const clearanceCells = opts.clearanceCells || 1;

    const cols = Math.max(10, Math.ceil((boardMM.w || 100) / stepMM));
    const rows = Math.max(10, Math.ceil((boardMM.h || 80) / stepMM));

    const blockedL1 = new Uint8Array(cols * rows);
    const blockedL2 = new Uint8Array(cols * rows);

    const toCell = (mm) => Math.max(0, Math.min(cols - 1, Math.round(mm / stepMM)));
    const toRow = (mm) => Math.max(0, Math.min(rows - 1, Math.round(mm / stepMM)));
    const idxOf = (c, r) => r * cols + c;

    // حجز مناطق الوسادات في كل الطبقات
    const padLookup = new Map();
    parts.forEach((part) => {
      const pads = getPartPadsMM(part);
      pads.forEach((pad) => {
        padLookup.set(`${part.id}.${pad.pin}`, pad);
        const c0 = toCell(pad.x);
        const r0 = toRow(pad.y);
        for (let dc = -clearanceCells; dc <= clearanceCells; dc++) {
          for (let dr = -clearanceCells; dr <= clearanceCells; dr++) {
            const c = c0 + dc;
            const r = r0 + dr;
            if (c >= 0 && c < cols && r >= 0 && r < rows) {
              const id = idxOf(c, r);
              blockedL1[id] = 1;
              blockedL2[id] = 1;
            }
          }
        }
      });
    });

    function runAStar(startC, startR, goalC, goalR, grid) {
      const startIdx = idxOf(startC, startR);
      const goalIdx = idxOf(goalC, goalR);
      if (startIdx === goalIdx) return [{ x: startC * stepMM, y: startR * stepMM }];

      const open = [startIdx];
      const cameFrom = new Int32Array(cols * rows).fill(-1);
      const gScore = new Float32Array(cols * rows).fill(Infinity);
      const fScore = new Float32Array(cols * rows).fill(Infinity);
      const inOpen = new Uint8Array(cols * rows);

      gScore[startIdx] = 0;
      fScore[startIdx] = Math.abs(goalC - startC) + Math.abs(goalR - startR);
      inOpen[startIdx] = 1;

      const dirs = [
        [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
        [1, 1, 1.45], [1, -1, 1.45], [-1, 1, 1.45], [-1, -1, 1.45]
      ];

      let guard = 0;
      while (open.length > 0 && guard++ < 12000) {
        let bestPos = 0;
        for (let i = 1; i < open.length; i++) {
          if (fScore[open[i]] < fScore[open[bestPos]]) bestPos = i;
        }
        const current = open[bestPos];
        open.splice(bestPos, 1);
        inOpen[current] = 0;

        if (current === goalIdx) {
          const path = [];
          let cur = current;
          while (cur !== -1) {
            const c = cur % cols;
            const r = Math.floor(cur / cols);
            path.push({ x: c * stepMM, y: r * stepMM });
            cur = cameFrom[cur];
          }
          path.reverse();
          return path;
        }

        const cc = current % cols;
        const cr = Math.floor(current / cols);

        for (let d = 0; d < dirs.length; d++) {
          const nc = cc + dirs[d][0];
          const nr = cr + dirs[d][1];
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          const nIdx = idxOf(nc, nr);
          const isEndpoint = nIdx === startIdx || nIdx === goalIdx;
          if (!isEndpoint && grid[nIdx]) continue;

          const tentative = gScore[current] + dirs[d][2];
          if (tentative < gScore[nIdx]) {
            cameFrom[nIdx] = current;
            gScore[nIdx] = tentative;
            fScore[nIdx] = tentative + (Math.abs(goalC - nc) + Math.abs(goalR - nr));
            if (!inOpen[nIdx]) {
              open.push(nIdx);
              inOpen[nIdx] = 1;
            }
          }
        }
      }
      return null;
    }

    function markPathBlocked(path, grid) {
      for (let i = 0; i < path.length; i++) {
        const c = toCell(path[i].x);
        const r = toRow(path[i].y);
        for (let dc = -clearanceCells; dc <= clearanceCells; dc++) {
          for (let dr = -clearanceCells; dr <= clearanceCells; dr++) {
            const nc = c + dc;
            const nr = r + dr;
            if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) {
              grid[idxOf(nc, nr)] = 1;
            }
          }
        }
      }
    }

    const nets = buildNetlist(wires);
    const traces = [];
    const vias = [];
    const unrouted = [];

    nets.forEach((net) => {
      for (let i = 0; i < net.pins.length - 1; i++) {
        const padA = padLookup.get(net.pins[i]);
        const padB = padLookup.get(net.pins[i + 1]);
        if (!padA || !padB) continue;

        const sc = toCell(padA.x), sr = toRow(padA.y);
        const gc = toCell(padB.x), gr = toRow(padB.y);

        let path = runAStar(sc, sr, gc, gr, blockedL1);
        let layer = 1;

        if (!path && layers >= 2) {
          path = runAStar(sc, sr, gc, gr, blockedL2);
          layer = 2;
          if (path) {
            vias.push({ x: padA.x, y: padA.y, net: net.name });
            vias.push({ x: padB.x, y: padB.y, net: net.name });
          }
        }

        if (path) {
          markPathBlocked(path, layer === 1 ? blockedL1 : blockedL2);
          traces.push({ net: net.name, layer, pointsMM: path });
        } else {
          unrouted.push({ net: net.name, from: net.pins[i], to: net.pins[i + 1] });
        }
      }
    });

    return { nets, traces, vias, unrouted, stepMM };
  }

  global.PCBForgeRouter = {
    FOOTPRINTS,
    getFootprint,
    getPartPadsMM,
    buildNetlist,
    autoPlaceBoardMM,
    routePCBGridAStar
  };
})(typeof window !== 'undefined' ? window : globalThis);
