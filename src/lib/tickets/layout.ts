/** Cutting positions for the current Cinemas NOS ticket layout (A4, top-down points). */
export const NOS_LAYOUT = {
  /** The ticket sits in the left half of the A4 page. */
  width: 297,
  header: [0, 210] as const,
  footer: [640, 760] as const,
  seatBlockHeight: 210,
  /** Top of the seat text block = baseline − size × this (measured on real tickets: 12.9 / 12). */
  ascentRatio: 1.075,
  /** Cut 5 pt above the text block top so the black "Fila" bar is included. */
  seatMargin: 5,
  /** Pages shorter than the footer end are not original tickets (e.g. our own output). */
  minPageHeight: 760,
};

/** Height of one cut ticket page: header + seat block + footer. */
export const TICKET_HEIGHT =
  NOS_LAYOUT.header[1] -
  NOS_LAYOUT.header[0] +
  NOS_LAYOUT.seatBlockHeight +
  NOS_LAYOUT.footer[1] -
  NOS_LAYOUT.footer[0];
