import * as T from 'three';

export function parseViews(data: unknown): number[][] {
  if (
    !Array.isArray(data) ||
    data.length !== 6 ||
    !data.every(
      (row) =>
        Array.isArray(row) &&
        row.length === 7 &&
        row.every(Number.isFinite) &&
        row[6] > 0 &&
        row[6] < 175,
    )
  )
    throw new Error('验收机位数据无效');
  return data;
}

export function flight(
  root: HTMLElement,
  canvas: HTMLCanvasElement,
  camera: T.PerspectiveCamera,
  views: number[][],
  signal: AbortSignal,
) {
  let tracking = '';
  const keys = new Set<string>();
  const move = new T.Vector3();
  const buttons = root.querySelectorAll('button[data-view]');
  let horizontal = 60;
  camera.rotation.order = 'YXZ';
  function resize() {
    camera.fov = T.MathUtils.radToDeg(
      2 *
        Math.atan(Math.tan(T.MathUtils.degToRad(horizontal / 2)) / Math.min(16 / 9, camera.aspect)),
    );
    camera.updateProjectionMatrix();
  }
  function go(index: number) {
    tracking = '';
    const [x, y, z, a, b, c, fov] = views[index];
    camera.position.set(x, y, z);
    camera.lookAt(x + a, y + b, z + c);
    horizontal = fov;
    resize();
    buttons.forEach((el, i) => {
      el.setAttribute('aria-pressed', String(index === i));
    });
  }
  buttons.forEach((el, i) => {
    el.addEventListener('click', () => go(i), { signal });
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      if (/^[1-6]$/.test(e.key)) go(Number(e.key) - 1);
      tracking = '';
      keys.add(e.code);
    },
    { signal },
  );
  window.addEventListener('keyup', (e) => keys.delete(e.code), { signal });
  window.addEventListener('blur', () => keys.clear(), { signal });
  canvas.addEventListener('pointerdown', (e) => canvas.setPointerCapture(e.pointerId), { signal });
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!canvas.hasPointerCapture(e.pointerId)) return;
      tracking = '';
      camera.rotation.y -= e.movementX * 0.003;
      camera.rotation.x = T.MathUtils.clamp(camera.rotation.x - e.movementY * 0.003, -1.55, 1.55);
    },
    { signal },
  );
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      tracking = '';
      camera.translateZ(T.MathUtils.clamp(e.deltaY * 0.06, -24, 24));
    },
    { signal, passive: false },
  );
  for (const el of root.querySelectorAll<HTMLElement>('[data-move]')) {
    const code = el.dataset.move ?? '';
    el.addEventListener(
      'pointerdown',
      (e) => {
        el.setPointerCapture(e.pointerId);
        tracking = '';
        keys.add(code);
      },
      { signal },
    );
    el.addEventListener('lostpointercapture', () => keys.delete(code), { signal });
  }
  // Detail checks share the flight controller without changing the six Blender cameras.
  const details: Record<string, number[]> = {
    wool: [-426.3, 36.03, 596.8, -0.73, -0.21, -1, 63],
    antler: [344, 26.27, 43, 1, -0.16, -1, 69],
    egret: [-46.24, 1.1, 765.5, 0.18, -0.11, -1, 54],
    sheep: [-426, 37.11, 600.3, -0.16, -0.284, -1, 78],
    flock: [-426, 39.5, 606, -0.06, -0.29, -1, 80],
    stag: [348, 27.32, 51, -0.06, -0.191, -1, 72],
    kits: [-181.7, 163.83, -430.4, 0, -0.135, -1, 66],
    mates: [33, 5.71, 719, 1, -0.123, -0.46, 64],
    marina: [636.3, 7.25, -200, -1, -0.122, 0.18, 63],
    heron: [-52, 1.39, 765, 1, -0.128, -0.7, 74],
    blossom: [-614, 51.25, 182, 1, -0.035, -1, 76],
    meadow: [-498, 66.94, -72.37, 0, -0.32, -1, 66],
    gullWatch: [706, 35, -296, -1, -0.09, 0.33, 64],
    lowGulls: [706, 35, -296, -1, -0.09, 0.33, 68],
    whale: [-510, 7.4, 1195, -0.68, -0.11, -1, 65],
    fluke: [-496, 9, 1177, -1, -0.17, -0.7, 59],
    pod: [-76, 5, 826, -1, -0.18, -0.56, 61],
    trout: [-8.89, 25.65, 142, 0, -0.163, -1, 65],
    gulls: [0, 24, 0, 1, 0, 0, 59],
    eagle: [0, 324, 0, 1, 0, 0, 50],
    rookery: [97, 108, 1102, -1, -0.27, 0.6, 80],
    portGulls: [752, 89, -264, -1, -0.2, -0.16, 82],
    arrival: [0, 12, 0, 1, 0, 0, 78],
    ferry: [0, 12, 0, 1, 0, 0, 58],
    wake: [0, 12, 0, 1, 0, 0, 70],
    cargo: [0, 12, 0, 1, 0, 0, 64],
    skylark: [0, 12, 0, 1, 0, 0, 56],
    sails: [816, 30, -278, -1, -0.26, -0.05, 83],
    tug: [935, 7, -367, -1, -0.16, 0.72, 66],
    seine: [-844, 8, 621, 1, -0.19, -0.81, 65],
    dory: [102, 7, 874, -1, -0.16, -1, 65],
    estuary: [-9, 5, 790, 0.4, -0.05, -1, 86],
    delta: [55, 60, 817, -0.54, -0.48, -1, 88],
    ranch: [-470, 64, 657, 0.6, -0.31, -1, 87],
    snowback: [-201, 286, -850, 0.1, -0.28, 1, 83],
    summit: [430, 366, 511, 0.04, -1, -0.05, 94],
    zenith: [0, 3320, -48, 0, -1, -0.001, 87],
    spaLow: [-198, 162.8, -460, 1, 0.028, 0.62, 79],
    spaReverse: [-166, 166, -441, -1, -0.14, -0.56, 86],
    iceFoot: [364, 163.4, -475, -1, 0.09, -0.22, 84],
    iceBack: [330, 164, -481, 1, -0.012, 0.08, 83],
    ravine: [-65, 218, -780, -0.01, -0.55, 1, 88],
    spring: [-207, 172, -463, 1, -0.33, 0.54, 82],
    cliff: [-26, 66, 165, 1, 0.04, -0.25, 94],
    terrace: [620, 144, -651, -0.5, -0.48, 0.78, 89],
    shack: [-39, 39, 98, -0.55, -0.21, -1, 75],
    lagoon: [492, 45, 90, -0.4, -0.33, 1, 87],
    umbrellas: [-719, 12, 608, 0.45, -0.29, -1, 85],
    w1: views[0],
    w5: views[4],
    w6: views[5],
    southLoop: [5, 97, 1433, 0.03, -0.22, -1, 59],
    rose: [1550, 143, 1120, -0.9, -0.21, -1, 63],
    glacierSea: [-315, 152, -1795, 0.55, -0.22, 1, 68],
    ring: [50, 1540, 2780, -0.02, -0.66, -1, 76],
    millSea: [-844, 127, 636, -1, -0.29, 0.73, 75],
    crown: [-10, 145, -1087, -0.46, -0.28, -1, 82],
    twins: [1018, 116, 591, 1, -0.28, 0.91, 76],
    bird: [17, 21, 1034, -0.11, 0, 1, 72],
    beacon: [1098, 39, -305, 1, -0.2, 0.48, 73],
    sail: [1044, 33, 48, 1, -0.16, 0.29, 67],
    stacks: [-1064, 81, -320, -1, -0.19, -0.42, 76],
    outlet: [-5, 13, 653, 0.025, -0.015, 1, 61],
    northwest: [-670, 362, -1050, -0.83, -0.47, 0.93, 82],
    hamlet: [-1032, 64, 756, -1, -0.19, 0.84, 85],
    lee: [-1385, 134, 1100, 0.94, -0.41, -1, 82],
    fault: [-689, 231, -827, 0.97, -0.29, -0.85, 93],
    lagoonArc: [795, 332, 549, 0.44, -0.56, 1, 98],
    meadowPier: [-942, 71, 698, -1, -0.22, 0.78, 83],
    outerSea: [32, 3020, -50, 0, -1, -0.001, 133],
    westSea: [-698, 39, 523, -1, -0.066, 0.63, 94],
    channel: [681, 33, -243, 1, -0.025, -0.23, 101],
    cape: [803, 63, -509, 0.89, -0.12, -0.39, 103],
    baySea: [819, 52, 548, 1, -0.07, 0.71, 85],
    shop: [566, 9, -205, -1, -0.02, -0.3, 81],
    steps: [33, 9, 688, 0.52, -0.4, 1, 78],
    lane: [556, 8, -249, -0.32, -0.06, -1, 85],
    fish: [22, 7, 727, 1, -0.13, -0.67, 76],
    spit: [-3, 39, 814, -0.65, -0.7, -1, 86],
    dock: [18, 11, 766, 0.31, -0.31, -1, 85],
    bar: [463, 37, 182, -1, -0.39, -1, 85],
    lipClose: [23, 168, -332, -1, -0.43, -0.78, 85],
    eastCrest: [157, 279, -828, -0.5, -0.21, 1, 81],
    quayN: [710, 8, -421, -1, -0.083, -0.28, 88],
    quayS: [710, 8, -135, -1, -0.12, 0.33, 88],
    north: [58, 1070, -2135, -0.025, -0.45, 0.895, 58],
    mouth: [69, 74, 706, -0.17, -0.32, -1, 82],
    bridge: [118, 111, 0, -1, -0.08, 0, 89],
    pierNorth: [748, 21, -436, -1, -0.29, 0.22, 88],
    pierSouth: [725, 12, -126, -1, -0.15, -0.23, 90],
    quay: [709, 31, -265, -1, -0.075, 0, 83],
    pass: [584, 90, -565, 0.37, -0.235, 0.82, 95],
    tower: [862, 77, -492, -0.66, -0.27, -0.84, 79],
    launch: [1196, 86, -737, -0.52, -0.44, 0.8, 82],
    lake: [57, 211, -531, -0.27, -0.41, 1, 79],
    spill: [-75, 190, -317, 0.77, -0.33, -0.55, 82],
    exit: [125, 168, -481, 1, 0.067, 0, 84],
    entry: [371, 169, -481, -1, 0.046, 0, 82],
    crystal: [241, 165, -481, 1, 0.054, 0, 79],
    reverse: [455, 53, 251, 0.28, 0.05, 1, 85],
    grove: [-617.35, 51.6, 185.52, -0.76, -0.095, 0.82, 79],
    orchard: [-640, 68, 275, 0.56, -0.2, -1, 80],
    viaduct: [36, 56, -112, -0.23, 0.15, 1, 85],
    rail: [895, 39, -564, 1, 0.09, -0.4, 88],
    farm: [-558, 91, 126, 0.25, -0.3, -1, 85],
    beach: [-731, 46, 689, 0.07, -0.36, -1, 81],
    autumn: [147, 104, 358, 0.72, -0.3, -0.76, 89],
    cabin: [-29, 35.8, 105, -0.63, 0.012, -0.77, 72],
    falls: [-10, 66, -178, 0.14, 0.41, -1, 77],
    ridge: [238, 288, -359, 0.08, -0.62, -1, 82],
    pier: [610, 18, -200, -0.65, -0.34, -0.72, 78],
  };
  const detail = new URLSearchParams(location.search).get('detail');
  if (detail && Object.hasOwn(details, detail)) {
    views.push(details[detail]);
    go(views.length - 1);
    if (
      ['gullWatch', 'eagle', 'gulls', 'arrival', 'ferry', 'cargo', 'skylark', 'wake'].includes(
        detail,
      )
    )
      tracking = detail;
  } else go(0);
  const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
  return {
    resize,
    follow: () => tracking,
    step(dt: number) {
      if (!keys.size) return;
      move.set(axis('KeyD', 'KeyA'), 0, axis('KeyS', 'KeyW')).applyQuaternion(camera.quaternion);
      move.y += axis('KeyE', 'KeyQ');
      camera.position.addScaledVector(move.normalize(), dt * (keys.has('ShiftLeft') ? 180 : 24));
    },
  };
}
