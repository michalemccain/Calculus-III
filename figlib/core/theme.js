/* Internal re-exports; the theme reader itself lives in ../theme.js (single source). */
import { cssColorToRgb } from '../theme.js';
export { readTheme, themeForCtx, cssColorToRgb, stopsColormap, rgbToHex } from '../theme.js';
export const hexToRgb = cssColorToRgb;
export { rgbToHex as rgbStr } from '../theme.js';
