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
  const inspection: Record<string, number[]> = {
    westReach: [-1048, 120, 509, -1, -0.31, -0.16, 77],
    westNeedle: [-1644, 64, 38, 1, -0.22, 0.08, 86],
    westGrove: [-1189, 73, -274, -1, -0.32, -0.55, 87],
    westTail: [-984, 81, -806, -1, -0.37, 0.5, 88],
    croft: [-1036, 121, 704, -0.77, -0.35, 1, 87],
    croftWall: [-1144, 83, 746, -0.49, -0.477, 1, 82],
    croftReef: [-1325, 35, 1029, 1, -0.14, -1, 82],
    iceSound: [-324, 155, -918, 0.33, -0.28, -1, 86],
    blueBerg: [-233, 11, -1066, 0.06, -0.115, -1, 76],
    blueKeel: [-239, -6, -1077, 0.17, 0.025, -1, 84],
    birdGate: [12, 24, 1035, -0.05, 0.014, 1, 85],
    birdBeach: [148, 58, 1091, -1, -0.37, 0.52, 88],
    birdFoot: [3, -1.7, 1123, -0.31, -0.061, 1, 92],
    signalRock: [1200, 26, -119, 0.2, -0.09, -1, 72],
    signalStep: [1235, 11, -153, -0.05, 0.23, -1, 74],
    outerNE: [1826, 61, -209, 0.2, -0.21, -1, 73],
    outerSE: [1668, 46, 220, 1, -0.16, -0.22, 71],
    outerBed: [1791, -26, 206, 1, -0.22, -0.18, 79],
    portCrest: [485, 132, -231, -1, -0.04, -0.41, 77],
    portHills: [604, 127, -299, -1, -0.31, 0.06, 81],
    redFace: [792, 84, 584, -1, -0.01, -0.49, 71],
    coveGold: [519, 4.3, 235, -1, -0.17, 0.15, 72],
    eastSteps: [1644, 59, 234, 1, -0.108, -0.185, 66],
    eastFoot: [1817, -148, 192, 1, -0.55, -0.055, 94],
    eastPillars: [1826, 68, -206, 0.14, -0.15, -1, 74],
    eastDeep: [1756, -141, -420, 1, -0.58, 0.01, 87],
    driftField: [-798, 251, -850, 1, -0.33, -0.32, 89],
    iceChannel: [472, 126, -998, -1, -0.28, -0.215, 83],
    iceDrift: [247, 117, -942, 0.34, -0.58, -1, 78],
    iceSkirt: [301, -12, -1068, 0.16, 0.02, -1, 86],
    westCroft: [-1071, 36.8, 890, -0.74, -0.29, 1, 81],
    wallEnd: [-1084, 27, 900, -0.26, -0.09, 1, 83],
    croftSlope: [-1106, 25, 844, -0.81, -0.14, 0.59, 85],
    pineLine: [686, 16, -218, -1, 0.186, -0.234, 72],
    crestLine: [477, 111, -228, -1, 0.045, -0.41, 79],
    bayLounge: [519, 4.25, 235, -1, -0.23, 0.26, 78],
    ringEast: [2820, 887, 38, -1, -0.46, 0, 84],
    ringNorth: [90, 1030, -2370, -0.035, -0.405, 1, 79],
    ringWest: [-2370, 945, 89, 1, -0.398, -0.03, 79],
    ringSouth: [29, 1050, 2405, 0, -0.426, -1, 78],
    portSky: [806, 90, -248, -1, -0.22, -0.12, 81],
    portRow: [579, 19, -229, -1, 0.015, -0.51, 78],
    portCafe: [540, 8.4, -260, -0.6, 0.21, -1, 88],
    portStair: [541, 8.1, -277.06, -1, 0.31, 0.006, 77],
    portAlley: [516, 15, -269, -0.03, -0.03, -1, 86],
    portUpper: [488, 23.16, -255, -0.14, -0.04, -1, 87],
    portBack: [401, 85, -284, 1, -0.59, -0.03, 87],
    portPines: [429, 137, -51, 0.42, -0.64, -1, 85],
    beaconDoor: [806, 32.42, -528, -0.015, 0.445, -1, 75],
    beaconCape: [837, 61, -486, -0.46, -0.135, -1, 81],
    beaconWalk: [753, 79, -549, 1, -0.61, -0.05, 86],
    pierHead: [880, 42, -506, -0.44, -0.29, -1, 80],
    jetty: [1210, 11, -608, -1, 0.067, -0.9, 79],
    fender: [1206, 4.1, -684, -1, 0.135, 0.18, 87],
    piles: [1196, -3.7, -681, -1, 0.16, 0.1, 89],
    pileBase: [1225, -38, -690, -1, 0.14, 0.11, 84],
    beaconSand: [842, 76, -373, -0.63, -0.26, -1, 79],
    portGold: [726, 22, -303, -1, 0.062, 0.19, 87],
    mesaFront: [476, 47, 396, 0.026, 0.113, -1, 89],
    mesaBack: [455, 47, 235, 0.29, 0.123, 1, 78],
    mesaRide: [477.6, 37.72, 369, 0.018, 0.296, -1, 90],
    mesaVault: [480.5, 37.55, 324.4, -0.32, 0.196, -1, 97],
    mesaExit: [469.5, 37.15, 290, -0.27, -0.033, -1, 86],
    mesaRail: [441, 39, 405.8, 1, 0.016, -0.18, 82],
    mesaWall: [482, 41, 337, -1, 0.69, -0.82, 85],
    coveSky: [667, 132, 175, -1, -0.694, -0.05, 88],
    coveArc: [593, 49, 239, -1, -0.6, -0.12, 86],
    coveSling: [541, 6.22, 251, -0.44, -0.041, 1, 82],
    coveShade: [527, 5.1, 260, 1, 0.09, 0.11, 91],
    coveGrove: [500, 5.7, 207, 0.4, 0.08, 1, 80],
    coveNorth: [575, 45, 138, -0.82, -0.28, -1, 88],
    tikiRoad: [424, 30.3, 166, 1, 0.048, -0.52, 89],
    tikiDeck: [434.8, 29.88, 162.7, 0.89, 0.002, -1, 92],
    tikiSea: [455, 34, 160, -1, -0.16, -0.18, 75],
    reefShelf: [555, 20, 209, -0.72, -0.95, 0.48, 79],
    reefFan: [557, -1.1, 236, -0.21, -0.03, 1, 85],
    reefDive: [528, -4.41, 140, -0.99, -0.014, 0.42, 84],
    ribWest: [-31, 64, 19, -1, 0.36, -0.83, 83],
    ribEast: [34, 62, -25, 1, 0.34, 0.93, 85],
    ribCabin: [-38, 37, 87, -0.1, 0.47, -1, 81],
    riverFall: [-13, 82, -137, 0.009, 0.102, -1, 72],
    plunge: [-12, 52, -204, -0.21, 0.099, -1, 78],
    cascadeSide: [7, 90, -245, -0.83, 0.16, -1, 83],
    riverBend: [14, 42, -105, -0.12, 0.02, 1, 78],
    towpathRide: [-18, 39, -21, -0.39, 0.04, 1, 78],
    underArch: [-6, 37, 42, 0.14, 1.16, -1, 90],
    springer: [27, 78, 23, 0.73, 0.43, -1, 78],
    bridgeRide: [-81, 106.65, 1.3, 1, 0.01, -0.16, 76],
    stoneGate: [-106, 108, 2, 1, -0.05, -0.23, 71],
    rightBank: [-14, 36, 23, 0.73, -0.21, -1, 81],
    cedarYard: [-37, 34.7, 91.2, -1, -0.105, -0.35, 80],
    cedarDoor: [-49, 33.91, 87.7, 1, -0.17, 0.08, 83],
    cedarPier: [-9, 33, 101, -1, -0.19, -0.76, 79],
    riverLane: [-3, 32, 169, -0.04, 0.141, -1, 81],
    netSteps: [35, 6, 710, 0.54, -0.04, -1, 76],
    logWalk: [35, 14, 650, 0.76, 0.058, -1, 80],
    hillWalk: [42, 35, 591, 0.34, -0.57, 1, 83],
    seaGrass: [-17, 3.55, 777, -1, -0.106, -0.62, 78],
    reedBar: [-12, 18, 799, -0.76, -0.47, -1, 77],
    rime: [195, 164.4, -478, -1, 0.53, 0.23, 82],
    rimeEast: [267, 165.2, -482, 1, 0.64, -0.35, 86],
    windowLight: [155, 164.3, -481, 1, 0.15, 0, 78],
    iceRidge: [230, 234, -292, 0.045, -0.255, -1, 71],
    backRidge: [210, 255, -622, 0.16, -0.46, 1, 80],
    iceStream: [-37, 163, -811, -0.19, -0.11, 1, 69],
    blueSteps: [-113, 194, -717, 0.68, -0.67, 1, 76],
    basinDepth: [-12, 361, -414, -0.03, -1, -0.094, 78],
    snowBank: [-78, 159.4, -416, -0.96, 0.08, 0.49, 77],
    snowEdge: [-102, 161, -400, -0.41, 0.025, 1, 77],
    bathView: [-204, 168, -455, 1, -0.205, 0.26, 76],
    lakeFir: [-179, 163.9, -447, 0.88, 0.01, 1, 74],
    cairn: [-153, 163, -459, -1, -0.08, -0.64, 74],
    twinPeaks: [-66, 229, -389, -0.01, -0.02, -1, 82],
    northFace: [-66, 235, -922, 0.035, -0.03, 1, 79],
    westSpur: [-235, 258, -741, 0.17, 0.03, 1, 78],
    eastSpur: [143, 292, -804, -0.44, -0.26, 1, 77],
    icefall: [-51, 142, -761, -0.22, 0.045, 1, 74],
    seracs: [-94, 213, -701, 0.4, -0.88, 1, 80],
    portRidge: [799, 112, -273, -1, 0, -0.28, 77],
    westArch: [128, 165, -481, 1, 0.11, 0.01, 78],
    nave: [164, 164.1, -481.5, 1, 0.124, 0.013, 79],
    firstEye: [178, 163.6, -483, 0.28, 1, 0.18, 92],
    iceRoad: [215, 163.7, -482, 1, 0.008, 0, 74],
    secondEye: [286, 164, -480, -0.47, 1, -0.12, 92],
    blueHall: [297, 164.1, -481, -1, 0.13, 0, 81],
    eastArch: [372, 164.6, -480, -1, 0.16, -0.06, 78],
    roof: [240, 297, -452, -0.075, -1, -0.295, 81],
    lakeSouth: [-21, 174, -350, 0.045, -0.035, -1, 80],
    lakeEast: [110, 175, -444, -1, -0.125, 0.1, 82],
    lakeNorth: [-34, 189, -538, 0.16, -0.2, 1, 82],
    lakeWest: [-151, 177, -419, 1, -0.1, -0.15, 80],
    hotSpring: [-208, 173, -462, 1, -0.44, 0.51, 77],
    snowRoad: [-275.34, 142.78, -398.93, 0.78, 0.03, -1, 75],
    snowBend: [-177.38, 160.8, -498.54, 1, 0.13, -0.86, 76],
    meltwater: [-4, 168, -378, 0, -0.33, 1, 78],
    headwall: [-34, 119, -272, 0.26, 0.28, -1, 76],
    millRoad: [-527.7, 67.36, 86.3, 0.28, 0.015, -1, 84],
    verge: [-507.7, 71.16, 63.9, -0.87, -0.15, -0.49, 78],
    roadGold: [-537.7, 65.48, 97.5, -0.18, -0.07, -1, 80],
    roadPink: [-497.7, 73.05, 52.8, -1, -0.16, 0.09, 82],
    roadEast: [-477.8, 76.81, 30.3, -0.84, -0.17, 1, 80],
    millVerge: [-424.2, 47.81, 361.2, -1, 0.02, -0.4, 81],
    hillRibbon: [-431.4, 90.72, -62.8, -1, -0.42, -0.04, 76],
    lowerBank: [-309, 80, 97, 1, -0.31, -0.41, 81],
    cherryRun: [-628.4, 48.49, 197.4, 0.89, 0.19, -1, 82],
    steepRoots: [-608, 51.59, 175.4, -0.69, -0.055, -1, 79],
    canopyRise: [-472, 177, 108, -0.5, -1, -0.77, 90],
    flowerFlight: [-491, 264, 165, -0.15, -1, -0.86, 90],
    roses: [-502, 67.04, -63, -0.39, -0.18, -1, 76],
    lavender: [-499, 68.89, -46, -1, -0.19, -0.39, 78],
    millGarden: [-525, 67.18, 87, 0.13, 0.09, -1, 76],
    northGarden: [-589, 50.86, -148, 1, 0.28, -0.29, 79],
    highGarden: [-352, 61.3, -32, -1, 0.09, 0.33, 79],
    southGarden: [-465, 51.74, 342, 0.97, -0.1, 0.3, 80],
    lowerGarden: [-506, 53.44, 268, 0.77, -0.11, -0.64, 80],
    eastGarden: [-325, 58.78, 51, -0.87, -0.1, -0.42, 79],
    gardenSky: [-633, 206, 171, 0.68, -0.68, -1, 86],
    cherryRide: [-609, 51.68, 179, 0.84, 0.22, -1, 79],
    cherryBark: [-609, 51.68, 179, 1, 0.17, -0.06, 82],
    mapleRide: [261, 66, 227, 0.85, 0.14, -1, 80],
    blackPines: [519, 125, -603, -1, -0.09, -0.4, 73],
    windbreak: [-342, 85, 117, 1, -0.26, -0.42, 80],
    riverbank: [6, 17, 749, -0.78, 0.15, -1, 84],
    surf: [-707, 16.31, 573, 0.47, 0.02, -1, 73],
    parasols: [-680, 10.17, 570, 0.48, -0.26, 1, 78],
    surfSky: [-749, 41, 605, 1, -0.47, -0.74, 84],
    hayloft: [-424, 37.91, 602, -0.22, 0.14, -1, 74],
    homestead: [-451, 45, 609, 0.87, -0.21, -1, 72],
    balloonSea: [-796, 122, 132, -1, -0.34, -0.31, 97],
    shelfSouth: [45, -4, 874, -0.4, -0.3, -1, 87],
    canyonDive: [7, -12, 917, -0.49, -0.46, 1, 88],
    fanDive: [-149, -8, 1154, 0.24, -0.43, 1, 93],
    rookDive: [3, -2.3, 1110, 0, -0.072, 1, 92],
    millDive: [-1001, -2.4, 1012, -0.77, -0.086, -1, 90],
    millBack: [-1252, -6, 1026, 0.74, -0.05, -1, 90],
    rookBack: [-34, -4, 1217, 0.46, -0.07, -1, 89],
    shelfWest: [-977, -9, 91, 1, -0.12, -0.33, 89],
    shelfNorth: [-307, -6, -865, 0.31, -0.18, 1, 95],
    shelfEast: [937, -6, 363, -1, -0.11, 0.2, 95],
    deepDive: [1732, -81, 553, -0.43, -0.32, 1, 93],
    upDive: [1002, -18, -660, 0.22, 1, 0.06, 95],
    launchDive: [1154, -11, -771, -0.22, -0.37, 1, 98],
    pilesDive: [1041, -7, -674, -0.52, -0.1, 1, 94],
    quayDive: [599, -2.3, -279, -1, -0.03, 0.23, 88],
    dockDive: [18, -1.2, 754, 0.3, -0.04, -1, 91],
    launchBack: [1097, -12, -602, 0.84, -0.26, -1, 94],
    quayBack: [573, -2.8, -233, -0.41, -0.12, -1, 89],
    southCliff: [-184, 28, 881, -0.57, 0.01, -1, 87],
    ranchCliff: [-482, 36, 804, 0.32, -0.08, -1, 93],
    westCliff: [-978, 22, 306, 1, 0.08, -0.7, 96],
    westBluff: [-1002, 39, -138, 1, 0.1, -0.43, 94],
    northWest: [-802, 47, -771, 0.84, 0.02, 1, 92],
    basalt: [-441, 55, -910, 0.61, 0.13, 1, 93],
    northCliff: [-36, 71, -948, 0.34, 0.08, 1, 97],
    northEast: [526, 52, -898, -0.26, 0.05, 1, 97],
    capeCliff: [963, 22, -476, -1, 0.08, -0.41, 91],
    eastCliff: [967, 32, -29, -1, 0.03, 0.07, 93],
    rustCliff: [899, 43, 522, -1, 0.02, -0.3, 95],
    redShelf: [593, 36, 804, -0.58, 0.04, -1, 94],
    southMouth: [89, 29, 888, 0.54, 0.01, -1, 92],
    yard: [-419, 48, 603, -0.57, -0.56, -1, 86],
    apiary: [-487, 74, 63, -0.05, -0.21, -1, 82],
    apiaryNorth: [-565, 66, -161, 1, -0.11, -0.57, 85],
    apiarySouth: [-349, 43, 381, -1, -0.14, -0.55, 84],
    lookout: [570, 100, -581, -1, 0.04, -0.52, 81],
    lowerFalls: [-11, 55, -210, -0.12, 0.63, -1, 87],
    weir: [-5, 118, -290, 0.02, 0.54, -1, 88],
    lakeLip: [-14, 175, -327, 0.22, -0.52, -1, 89],
    fromBridge: [-2, 111, -6, -0.04, 0.03, -1, 61],
    fromCabin: [-41, 36, 84, 0.11, 0.19, -1, 58],
    bend: [585, 145, -716, -0.38, -0.74, 1, 84],
    spillSide: [5, 73, -237, -0.73, 0.45, -1, 91],
  };
  const details: Record<string, number[]> = {
    ...inspection,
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
  // Step through the survey in capture order without reloading the island.
  const stops = Object.keys(inspection);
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
  let current = stops.indexOf(detail ?? '');
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.altKey || e.metaKey || e.ctrlKey || !['[', ']'].includes(e.key)) return;
      e.preventDefault();
      if (current < 0 && e.key === '[') current = 0;
      current = (current + (e.key === ']' ? 1 : -1) + stops.length) % stops.length;
      const name = stops[current];
      views[6] = details[name];
      go(6);
      const url = new URL(location.href);
      url.searchParams.set('detail', name);
      history.replaceState(history.state, '', url);
    },
    { signal },
  );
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
