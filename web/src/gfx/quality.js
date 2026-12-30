/** Haze is a number of steps through the air, never none: it hides what is far off, and must hide it from everyone. */
export const QUALITY = {
  low: { scale: 0.7, samples: 0, haze: 8, shadow: 512 },
  laptop: { scale: 0.8, samples: 2, haze: 12, shadow: 512 },
  medium: { scale: 1, samples: 2, haze: 12, shadow: 1024 },
  high: { scale: 1.5, samples: 4, haze: 18, shadow: 1024 },
};
