// Measured from the 3D pitch renders in ./scenes, then the middle column was spaced out so names stay readable. All numbers are percentages of the image.
// bounds: the pitch's left, top, right, bottom. home/away: each half's positions. full: one team over the whole pitch.
export const SCENES = {
  dusk: {
    ratio: 1.3333,
    bounds: [32.01, 40.97, 67.99, 85.33],
    home: { GK: [50, 81.78], LB: [40.8, 73.24], CB: [50, 75.3], RB: [59.2, 73.24], LM: [41.29, 66.4], CM: [50, 68.6], RM: [58.71, 66.4], ST: [50, 62.4] },
    away: { GK: [50, 42.2], LB: [57.36, 48], CB: [50, 46.9], RB: [42.64, 48], LM: [57.71, 53.3], CM: [50, 51.9], RM: [42.29, 53.3], ST: [50, 57.2] },
    full: { GK: [50, 77.51], LB: [41.19, 67.8], CB: [50, 69.24], RB: [58.81, 67.8], LM: [41.97, 56.99], CM: [50, 58.59], RM: [58.03, 56.99], ST: [50, 48.26] },
  },
  above: {
    ratio: 0.7727,
    bounds: [27.93, 29.28, 72.07, 73.88],
    home: { GK: [50, 71.02], LB: [38.03, 63.7], CB: [50, 65.3], RB: [61.97, 63.7], LM: [38.26, 57.37], CM: [50, 59.6], RM: [61.74, 57.37], ST: [50, 53.9] },
    away: { GK: [50, 31.2], LB: [61, 38], CB: [50, 36.8], RB: [39, 38], LM: [61.21, 43.7], CM: [50, 42.5], RM: [38.79, 43.7], ST: [50, 48.2] },
    full: { GK: [50, 67.44], LB: [38.22, 58.71], CB: [50, 60.05], RB: [61.78, 58.71], LM: [38.61, 47.9], CM: [50, 49.58], RM: [61.39, 47.9], ST: [50, 38.18] },
  },
};
