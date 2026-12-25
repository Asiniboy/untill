/** Calibrated against wife1.jpg (1206×1152) and eyes.jpg (1718×804).
 * Coordinates always refer to the ORIGINAL image, never the viewport or a resized crop.
 */
export type Point = [number, number];
export type EyeContour = {
  upper: Point[];
  lower: Point[];
  pupil: Point;
  brow: Point[];
};
export const faceCalibration = {
  crop: { x: 0, y: 0, width: 1, height: 1 },
  eyeAnchor: { x: 0.588, y: 0.214 },
  chin: [0.62, 0.477] as Point,
  faceBoundary: [
    [0.48, 0.052],
    [0.64, 0.029],
    [0.755, 0.1],
    [0.802, 0.22],
    [0.798, 0.325],
    [0.74, 0.435],
    [0.638, 0.478],
    [0.52, 0.463],
    [0.427, 0.391],
    [0.371, 0.265],
    [0.38, 0.147],
  ] as Point[],
  hair: [
    [
      [0.21, 0],
      [0.72, 0],
      [0.818, 0.074],
      [0.88, 0.295],
      [0.864, 0.474],
      [0.805, 0.49],
      [0.766, 0.36],
      [0.756, 0.167],
      [0.655, 0.04],
      [0.46, 0.064],
      [0.402, 0.175],
      [0.354, 0.326],
      [0.412, 0.455],
      [0.51, 0.723],
      [0.548, 1],
      [0.359, 1],
      [0.318, 0.68],
      [0.195, 0.513],
      [0.158, 0.278],
    ] as Point[],
  ],
  contours: {
    eyes: [
      {
        upper: [
          [0.04, 0.549],
          [0.09, 0.455],
          [0.17, 0.414],
          [0.24, 0.489],
          [0.303, 0.664],
        ],
        lower: [
          [0.04, 0.549],
          [0.1, 0.65],
          [0.19, 0.684],
          [0.26, 0.681],
          [0.303, 0.664],
        ],
        pupil: [0.181, 0.546],
        brow: [
          [0.014, 0.161],
          [0.086, 0.071],
          [0.168, 0.074],
          [0.253, 0.194],
          [0.312, 0.283],
        ],
      },
      {
        upper: [
          [0.575, 0.681],
          [0.636, 0.594],
          [0.731, 0.548],
          [0.827, 0.598],
          [0.892, 0.756],
        ],
        lower: [
          [0.575, 0.681],
          [0.64, 0.755],
          [0.74, 0.787],
          [0.842, 0.804],
          [0.892, 0.756],
        ],
        pupil: [0.743, 0.659],
        brow: [
          [0.576, 0.283],
          [0.666, 0.217],
          [0.769, 0.224],
          [0.87, 0.292],
          [0.962, 0.425],
        ],
      },
    ] as EyeContour[],
    portrait: [
      {
        upper: [
          [0.397, 0.247],
          [0.419, 0.225],
          [0.456, 0.215],
          [0.484, 0.22],
          [0.505, 0.235],
        ],
        lower: [
          [0.397, 0.247],
          [0.427, 0.261],
          [0.462, 0.259],
          [0.49, 0.247],
          [0.505, 0.235],
        ],
        pupil: [0.455, 0.239],
        brow: [
          [0.38, 0.193],
          [0.421, 0.177],
          [0.465, 0.176],
          [0.493, 0.188],
        ],
      },
      {
        upper: [
          [0.604, 0.199],
          [0.63, 0.169],
          [0.665, 0.159],
          [0.697, 0.16],
          [0.721, 0.172],
        ],
        lower: [
          [0.604, 0.199],
          [0.636, 0.203],
          [0.674, 0.195],
          [0.702, 0.181],
          [0.721, 0.172],
        ],
        pupil: [0.662, 0.185],
        brow: [
          [0.593, 0.143],
          [0.642, 0.117],
          [0.69, 0.11],
          [0.724, 0.124],
        ],
      },
    ] as EyeContour[],
  },
};

/** Image-to-image registration measured from these two actual files (NCC .9906).
 * This is exclusively for Scene 5 alignment; Scene 4 always contains wife1.jpg in full.
 */
export const portraitRegistration = {
  x: 0.0984375,
  y: 0.004694835680751174,
  width: 0.90625,
  height: 0.6502697778712073,
  correlation: 0.9906082064443937,
};
const originalContours = faceCalibration.contours.portrait;
const remap = (p: Point): Point => [
  (p[0] - portraitRegistration.x) / portraitRegistration.width,
  (p[1] - portraitRegistration.y) / portraitRegistration.height,
];
export const originalPortraitContours = originalContours;
// Independently inspected on wife1.jpg. Registration is not precise enough for lids.
faceCalibration.contours.portrait = [
  {
    upper: [[.330,.376],[.354,.351],[.389,.337],[.425,.341],[.455,.363]],
    lower: [[.330,.376],[.357,.395],[.400,.388],[.431,.376],[.455,.363]],
    pupil: [.393,.365],
    brow: [[.322,.287],[.363,.267],[.407,.270],[.454,.298]],
  },
  {
    upper: [[.571,.304],[.600,.274],[.640,.252],[.677,.252],[.704,.270]],
    lower: [[.571,.304],[.611,.317],[.651,.303],[.682,.286],[.704,.270]],
    pupil: [.637,.286],
    brow: [[.560,.220],[.610,.182],[.660,.175],[.697,.194]],
  },
];
faceCalibration.hair = faceCalibration.hair.map((polygon) =>
  polygon.map(remap),
);
faceCalibration.faceBoundary = faceCalibration.faceBoundary.map(remap);
