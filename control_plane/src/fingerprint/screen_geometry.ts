import type { OsType, ScreenSpec } from "../config/profile_schema";

export interface ScreenGeometry {
  width: number;
  height: number;
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
}

export function resolveScreenGeometry(screen: ScreenSpec, os: OsType): ScreenGeometry {
  const width = Math.max(320, Math.trunc(screen.width));
  const height = Math.max(240, Math.trunc(screen.height));
  if (os === "macos") {
    const menuBar = Math.min(25, Math.floor(height / 4));
    const dock = 64;
    return {
      width,
      height,
      availLeft: 0,
      availTop: menuBar,
      availWidth: width,
      availHeight: Math.max(160, height - menuBar - dock),
    };
  }
  if (os === "linux") {
    const topBar = Math.min(27, Math.floor(height / 4));
    const dock = 40;
    return {
      width,
      height,
      availLeft: 0,
      availTop: topBar,
      availWidth: width,
      availHeight: Math.max(160, height - topBar - dock),
    };
  }
  return {
    width,
    height,
    availLeft: 0,
    availTop: 0,
    availWidth: width,
    availHeight: Math.max(160, height - 48),
  };
}
