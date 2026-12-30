/** Panel dimensions are CSS pixels, never drawing units. */
export const LAYERS_COLLAPSED_WIDTH=44;
export const LAYERS_MIN_EXPANDED_WIDTH=120;
export const LAYERS_MAX_WIDTH=420;
export function layersPanelMaxWidth(viewportWidth:number):number {
  return Math.max(LAYERS_COLLAPSED_WIDTH,Math.min(LAYERS_MAX_WIDTH,Math.floor(viewportWidth*.42)));
}
export function defaultLayersPanelWidth(viewportWidth:number):number {
  return viewportWidth<=620?145:viewportWidth<=800?184:Math.min(232,Math.max(196,Math.round(viewportWidth*.17)));
}
export function expandedLayersPanelWidth(preferred:number|null,viewportWidth:number):number {
  const max=layersPanelMaxWidth(viewportWidth);
  return Math.min(max,Math.max(LAYERS_MIN_EXPANDED_WIDTH,Math.round(preferred??defaultLayersPanelWidth(viewportWidth))));
}
/** The compact strip is a discrete state; avoid squeezing unusable layer controls. */
export function resizedLayersPanelWidth(requested:number,viewportWidth:number):number {
  if(requested<=(LAYERS_COLLAPSED_WIDTH+LAYERS_MIN_EXPANDED_WIDTH)/2)return LAYERS_COLLAPSED_WIDTH;
  return expandedLayersPanelWidth(requested,viewportWidth);
}
