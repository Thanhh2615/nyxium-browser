export type OsType = "windows" | "macos" | "linux";
export type CpuArch = "x64" | "arm64";

export interface TextVariationBucket {
  id: string;
  weight: number;
  fontHinting: string;
  subpixelRendering: string;
  clearTypeGamma?: number | undefined;
  clearTypeContrast?: number | undefined;
}

export interface ScreenSpec {
  width: number;
  height: number;
  colorDepth: number;
  deviceScaleFactor: number;
}
