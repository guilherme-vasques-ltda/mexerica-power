/**
 * A key cap drawn inside a filled button. Its glyphs and its border take the button's own text
 * colour, so the cap reads on the fill in both themes (as well as the label beside it does) and
 * goes quiet with the button when that is disabled. Marked important: the cap's own colour
 * classes come later in the stylesheet and would otherwise win.
 */
export const KEY_ON_FILL = '!border-current !text-inherit'
