// World scale. One unit is 1% of the planet radius.
export const R = 100;
export const SIM_N = 64; // sim field resolution per cube face
export const FINE_N = 128; // terrain lookup resolution per cube face
export const HASH_N = 32; // spatial hash resolution per cube face
export const TICK_HZ = 10;
export const DT = 1 / TICK_HZ;
export const DAY_LEN = 90; // sim seconds
export const YEAR_DAYS = 16;
export const YEAR_LEN = DAY_LEN * YEAR_DAYS;
export const AXIAL_TILT = 0.41; // radians
export const CLOUD_ALT = 4.5;
export const ATM_TOP = 8;
export const WEATHER_EVERY = 50; // ticks between weather steps
export const SEASON_TEMP = 0.22; // seasonal swing at the poles
export const LAPSE = 0.07; // temperature drop per unit of elevation
