/** Plain RGBA image; browser ImageData satisfies it, and so do test buffers. */
export interface RGBA { data: Uint8ClampedArray; width: number; height: number }

export const makeImage = (width: number, height: number): RGBA =>
  ({ data: new Uint8ClampedArray(width * height * 4), width, height });
