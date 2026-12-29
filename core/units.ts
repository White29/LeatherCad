/** CSS pixels per centimetre used by the persisted stroke widths. */
export const PIXELS_PER_CM = 96 / 2.54;
/** Version-1 .lcad thickness remains in historical CSS pixels; the UI uses mm. */
export const DEFAULT_STROKE_THICKNESS_MM = 0.4;
export function strokeThicknessFromMm(mm:number):number {return mm/10*PIXELS_PER_CM;}
export function strokeThicknessCm(stored:number):number {return stored/PIXELS_PER_CM;}
export function displayStrokeThicknessMm(stored:number):number {
  const mm=strokeThicknessCm(stored)*10;
  return Number(mm.toFixed(3)) || Number(mm.toPrecision(3));
}
export const DEFAULT_STROKE_THICKNESS = strokeThicknessFromMm(DEFAULT_STROKE_THICKNESS_MM);
export const DEFAULT_CONTOUR_THICKNESS_MM = 0.2;
export const DEFAULT_CONTOUR_THICKNESS = strokeThicknessFromMm(DEFAULT_CONTOUR_THICKNESS_MM);
