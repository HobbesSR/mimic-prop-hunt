// Pressure suits. All parts face -z. The origin of each piece is its moving joint.
import { Mesher, paint, DARK, RUBBER, STEEL, YELLOW, SUITS, miningPick, powerCore, scanner, sprayer } from './models.js';

const seal = paint(0.024, 0.028, 0.036, { rough: 0.85, metal: 0.05 });
const tape = paint(0.83, 0.78, 0.61, { rough: 0.33, glow: 0.055 });
const lens = paint(0.014, 0.047, 0.061, { rough: 0.09, metal: 0.72 });
const glint = paint(0.28, 0.52, 0.61, { rough: 0.16, metal: 0.6 });
const brass = paint(0.48, 0.27, 0.075, { metal: 0.7, rough: 0.35 });
const gauge = paint(0.2, 0.95, 0.66, { glow: 0.7 });
const lamp = paint(1, 0.95, 0.76, { glow: 5.5 });

function helmet(m, enamel, trim) {
  // Recess the smoked faceplate between a deep hard-hat brim and a chin guard.
  m.loft([[-0.02, 0, 0], [0, 0.144, 0.14], [0.06, 0.177, 0.165], [0.24, 0.19, 0.179], [0.31, 0.145, 0.147], [0.34, 0, 0]], enamel, 16);
  m.loft([[0.035, 0, 0, -0.09], [0.044, 0.132, 0.1, -0.095], [0.085, 0.18, 0.127, -0.087],
    [0.225, 0.191, 0.137, -0.087], [0.266, 0.164, 0.11, -0.086], [0.27, 0, 0]], seal, 16);
  m.loft([[0.069, 0.125, 0.1, -0.102], [0.094, 0.16, 0.133, -0.101], [0.194, 0.175, 0.136, -0.101],
    [0.237, 0.154, 0.115, -0.101], [0.242, 0, 0, -0.1]], lens, 20, 0.88);
  m.loft([[0.181, 0.173, 0.137, -0.103], [0.197, 0.176, 0.137, -0.103]], glint, 20, 0.88);
  m.loft([[0.015, 0.136, 0.14, -0.03], [0.033, 0.175, 0.181, -0.03], [0.067, 0.173, 0.182, -0.03],
    [0.078, 0.149, 0.166, -0.03]], trim, 16);
  m.box(0, 0.015, -0.206, 0.124, 0.068, 0.043, DARK, 0.012);
  for (const y of [0.031, 0.047, 0.063]) m.box(0, y, -0.23, 0.082, 0.006, 0.006, seal, 0.001);

  m.loft([[0.229, 0.18, 0.177], [0.242, 0.22, 0.228, -0.025], [0.267, 0.22, 0.228, -0.025],
    [0.283, 0.198, 0.195], [0.334, 0.168, 0.16], [0.369, 0.097, 0.108], [0.379, 0, 0]], enamel, 16);
  m.loft([[0.231, 0.2, 0.21, -0.025], [0.24, 0.221, 0.229, -0.025]], DARK, 16);
  m.box(0, 0.318, 0, 0.073, 0.071, 0.314, trim, 0.03);
  m.box(0, 0.12, 0.175, 0.127, 0.046, 0.013, trim, 0.005);
  m.box(0, 0.13, 0.182, 0.089, 0.026, 0.01, tape, 0.003);
  for (const side of [-1, 1]) {
    m.at(side * 0.157, 0.13, 0.012, (q) => {
      q.can(0, 0, 0, 0.087, 0.059, seal, 12);
      q.can(0, 0.051, 0, 0.071, 0.026, trim, 12, 0.008);
      q.can(0, 0.072, 0, 0.042, 0.008, STEEL, 10, 0.003);
    }, 0, 0, -side * Math.PI / 2);
  }
  m.at(0, 0.29, -0.164, (q) => {
    q.can(0, 0, 0, 0.06, 0.098, DARK, 12);
    q.can(0, 0.088, 0, 0.054, 0.018, brass, 12, 0.006);
    q.can(0, 0.101, 0, 0.042, 0.012, lamp, 12, 0.004);
  }, -Math.PI / 2);
}

function jacket(m, cloth, trim, enamel) {
  m.loft([[-0.092, 0, 0], [-0.067, 0.19, 0.126], [0.05, 0.195, 0.139], [0.11, 0.183, 0.144],
    [0.28, 0.217, 0.151], [0.415, 0.236, 0.156], [0.482, 0.232, 0.129], [0.529, 0.147, 0.12], [0.531, 0, 0]], cloth);
  m.can(0, 0.488, 0, 0.16, 0.082, seal, 16);
  m.can(0, 0.518, 0, 0.168, 0.023, STEEL, 16, 0.005);
  m.loft([[0.003, 0.205, 0.136], [0.019, 0.217, 0.156], [0.092, 0.217, 0.156], [0.106, 0.19, 0.14]], seal);
  m.box(0, 0.019, -0.157, 0.108, 0.07, 0.023, brass, 0.009);
  m.box(0, 0.031, -0.17, 0.072, 0.045, 0.008, DARK, 0.003);

  // Shoulder straps, reflective bars, belt pouches and a chest-mounted regulator.
  for (const side of [-1, 1]) {
    m.at(side * 0.123, 0.086, -0.128, (q) => {
      q.box(0, 0, 0, 0.064, 0.406, 0.044, seal, 0.009);
      q.box(0, 0.198, -0.022, 0.075, 0.062, 0.018, STEEL, 0.006);
      q.box(0, 0.294, -0.023, 0.05, 0.076, 0.008, tape, 0.002);
    }, -0.025, 0, -side * 0.092);
    m.box(side * 0.191, -0.01, -0.065, 0.112, 0.142, 0.14, trim, 0.018);
    m.box(side * 0.191, 0.07, -0.067, 0.117, 0.051, 0.148, DARK, 0.01);
  }
  m.box(0, 0.214, -0.148, 0.23, 0.172, 0.068, trim, 0.017);
  m.box(0, 0.253, -0.189, 0.177, 0.091, 0.022, seal, 0.009);
  for (const x of [-0.052, -0.029, -0.006]) m.box(x, 0.275, -0.201, 0.011, 0.043, 0.006, gauge, 0.002);
  m.box(0.051, 0.269, -0.201, 0.045, 0.055, 0.009, YELLOW, 0.004);

  // Twin breathing cylinders and an enamel spine make a recognisable back.
  m.box(0, 0.052, 0.172, 0.367, 0.467, 0.171, DARK, 0.035);
  m.box(0, 0.092, 0.26, 0.109, 0.405, 0.118, enamel, 0.026);
  for (const side of [-1, 1]) {
    const x = side * 0.126;
    m.can(x, 0.118, 0.27, 0.072, 0.345, STEEL, 12, 0.026);
    m.can(x, 0.451, 0.27, 0.039, 0.047, brass, 10, 0.009);
    for (const y of [0.163, 0.36]) m.lathe(x, y, 0.27, [[0.075, 0], [0.075, 0.04]], seal, 12);
    m.pipe([x, 0.498, 0.27], [x, 0.555, 0.102], 0.02, RUBBER);
    m.at(side * 0.04, 0.282, 0.319, (q) => q.box(0, 0, 0, 0.021, 0.059, 0.01, tape, 0.003), 0, 0, side * 0.76);
  }
  m.box(0, 0.412, 0.319, 0.072, 0.024, 0.009, gauge, 0.004);
}

const suits = new Map();

/** Matching workers share the same set of rigid parts, even across rounds. */
export function minerParts(suit) {
  if (suits.has(suit)) return suits.get(suit);
  const { color } = SUITS[suit];
  const cloth = paint(...color, { metal: 0.04, rough: 0.82 });
  const trim = paint(...color.map((x) => x * 0.41), { metal: 0.13, rough: 0.7 });
  const enamel = paint(...color, { metal: 0.26, rough: 0.28 });
  const part = (draw) => { const m = new Mesher(); draw(m); return m.build(); };
  const parts = {
    torso: part((m) => jacket(m, cloth, trim, enamel)),
    head: part((m) => helmet(m, enamel, trim)),
    upperArm: part((m) => {
      m.can(0, -0.29, 0, 0.082, 0.296, cloth, 10, 0.034);
      m.loft([[-0.115, 0.091, 0.098], [-0.025, 0.101, 0.113], [0.052, 0.086, 0.093], [0.091, 0.043, 0.052], [0.095, 0, 0]], trim, 10);
      m.lathe(0, -0.174, 0, [[0.083, 0], [0.084, 0.032]], tape, 10);
      m.can(0, -0.335, 0, 0.073, 0.087, seal, 10);
    }),
    forearm: part((m) => {
      m.loft([[-0.26, 0.049, 0.057], [-0.206, 0.071, 0.071], [-0.073, 0.081, 0.086], [-0.025, 0.056, 0.064]], cloth, 10);
      m.can(0, -0.247, 0, 0.078, 0.078, trim, 10, 0.01);
      m.box(0, -0.362, -0.009, 0.121, 0.149, 0.154, seal, 0.038);
      m.box(0, -0.337, -0.074, 0.113, 0.071, 0.052, RUBBER, 0.022);
    }),
    thigh: part((m) => {
      m.loft([[-0.349, 0.075, 0.088], [-0.297, 0.087, 0.096], [-0.112, 0.099, 0.12], [0, 0.102, 0.111], [0.038, 0, 0]], cloth, 10);
      m.loft([[-0.262, 0.093, 0.106], [-0.224, 0.096, 0.108]], trim, 10);
      m.can(0, -0.43, 0, 0.091, 0.112, seal, 10, 0.026);
    }),
    shin: part((m) => {
      m.loft([[-0.343, 0.07, 0.088], [-0.195, 0.085, 0.099], [-0.08, 0.091, 0.103], [0, 0.059, 0.076]], cloth, 10);
      m.box(0, -0.076, -0.086, 0.151, 0.153, 0.069, trim, 0.028);
      m.box(0, -0.042, -0.12, 0.102, 0.088, 0.018, DARK, 0.008);
      m.loft([[-0.245, 0.086, 0.101], [-0.208, 0.088, 0.102]], tape, 10);
      m.can(0, -0.383, 0, 0.099, 0.121, seal, 10);
    }),
    boot: part((m) => {
      m.box(0, -0.125, -0.042, 0.192, 0.054, 0.31, seal, 0.02);
      m.box(0, -0.092, -0.043, 0.18, 0.139, 0.297, RUBBER, 0.042);
      m.box(0, -0.077, -0.144, 0.177, 0.089, 0.105, DARK, 0.023);
    }),
    core: powerCore(),
    sprayer: sprayer(false),
    pick: miningPick(false),
    scanner: scanner(false),
  };
  suits.set(suit, parts);
  return parts;
}
