/** The first iOS whose form sheets float clear of the screen's bottom edge. */
const FLOATING_SHEET_IOS = 26;

/**
 * Bottom padding for a `fitToContents` sheet body.
 *
 * Such a sheet is sized by the system from its content. From iOS 26 the sheet
 * floats inside the screen and the system already extends it past the content
 * by the home-indicator inset, so adding the inset here as well left a blank
 * band of roughly twice that height under the last control. Earlier iOS and
 * Android attach the sheet to the bottom edge and add nothing, so there the
 * body still has to clear the indicator itself.
 */
export function fitSheetBottomPadding(opts: {
  os: string;
  osVersion: string | number;
  base: number;
  insetBottom: number;
}): number {
  const floats = opts.os === "ios" && Number.parseInt(String(opts.osVersion), 10) >= FLOATING_SHEET_IOS;
  return floats ? opts.base : opts.base + opts.insetBottom;
}
