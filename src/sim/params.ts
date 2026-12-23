// Tunable ecosystem parameters. Values are balanced with scripts/balance.ts.
export const P = {
  // Energy
  EMAX_PER_MASS: 40,
  BASAL: 0.27, // per second at size 1, scales with size^1.5
  MOVE: 0.085, // * mass * v^2
  SENSE: 0.035, // * (range / 10)^2
  THERMAL: 2.2,
  THERMAL_WIDTH: 0.3, // temperature mismatch that costs THERMAL x basal // basal multiplier per (dT / 0.3)^2
  THERMAL_MAX: 3,
  WADE_COST: 2.0,
  SENESCENCE_START: 320,
  SENESCENCE_SPAN: 110,
  MAX_AGE: 1100,
  // Plants
  PLANT_E: 30, // energy per unit area at full density
  GROWTH: 0.045, // per second
  PLANT_SEED: 0.08,
  BITE: 2.0, // * mass per second
  BITE_HALF: 0.2,
  // Dry country grows coarse forage that suits big bodies; wet country grows soft forage that suits small ones.
  SIZE_NICHE: 1.2, // grazing loss per squared mismatch between the size gene and the local optimum
  // Impacts
  DUST_DARK: 0.8, // share of plant growth lost under a full veil of dust
  DUST_WILT: 0.008, // plants lost per second under the same
  DUST_MIN: 2.6, // minutes for the largest veil to clear
  // Meat
  MEAT_BITE: 3.5,
  MEAT_DECAY: 0.006,
  CARCASS: 0.4, // fraction of max energy left as carrion on death
  // Predation
  PRED_DIET: 0.35,
  PRED_SIZE: 0.85,
  ATTACK_COST: 0.35, // * mass
  ATTACK_COOLDOWN: 1.5,
  HANDLING: 8, // seconds spent on a kill before the next attack
  KILL_YIELD: 0.9,
  ATTACK_HUNGER: 0.95,
  COVER: 0.4, // how much dense vegetation protects prey
  COVER_FULL: 0.45, // plant density that gives full cover // only hunt below this energy fraction
  // Reproduction
  MATURITY: 18,
  INVEST: 0.42, // fraction of the child's max energy given at birth
  BIRTH_OVERHEAD: 1.12,
  MOTHER_COOLDOWN: 10,
  CARNIVORE_SLOWDOWN: 2.5, // extra breeding interval per unit of diet
  FATHER_COOLDOWN: 6,
  FATHER_MIN_ENERGY: 0.3,
  CLONE_FACTOR: 1.5,
  CLONE_MAX: 0.97,
  // Genome distance thresholds
  MATE_T: 0.12,
  SPLIT_T: 0.125,
  SPLIT_MIN: 20,
  SPLIT_FRACTION: 0.01,
  SPLIT_TIGHT: 0.66, // mean distance to own centroid must be below this fraction of the separation
  // Mutation
  GENE_SIGMA: 0.025,
  GENE_BIG: 0.01,
  WEIGHT_RATE: 0.06,
  WEIGHT_SIGMA: 0.06,
  WEIGHT_RESET: 0.002,
  // Movement
  TURN_MAX: 2.6, // rad per second
  WADE_DEPTH: 0.12,
  // Population
  START_FRACTION: 0.2,
  HUNTER_FRACTION: 0.06, // of the founders
  RAFT: 0.004, // chance a newborn is carried to other land nearby
  RAFT_MIN: 12,
  RAFT_MAX: 60,
  IMMIGRATION_FLOOR: 0.03, // fraction of capacity
};
