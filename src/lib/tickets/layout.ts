/**
 * Cutting measurements for Cinemas NOS ticket PDFs (A4, top-down points).
 *
 * NOS prints a header (logo, cinema, film, room/time/date) on the first page only, then one
 * block per seat (an optional "type  price" line, the black "Fila/Lugar" bar, barcode, QR),
 * then a footer on the last page. How many seats fit on a page, and whether each seat repeats
 * its type line, varies between purchases, so every band is measured from the text.
 */
export const NOS_LAYOUT = {
  /** The ticket sits in the left half of the A4 page. */
  width: 297,
  /** Height of the seat block from the top of its "Fila" bar (bar, barcode, QR). */
  seatBlockHeight: 210,
  /** Top of a text block = baseline − size × this (measured on real tickets: 12.9 / 12). */
  ascentRatio: 1.075,
  /** Cut this far above a text block top, so the black "Fila" bar is included. */
  seatMargin: 5,
  /** Footer band: from this far above the first footer baseline… */
  footerAbove: 16.2,
  /** …to this far below the last one (includes the black "Conserve" bar). */
  footerBelow: 10.4,
  /** Pages narrower than this are not original tickets (e.g. our own cut output). */
  minPageWidth: 500,
};
