import { BrowserWindow } from 'electron'

/** The bar and the browser of the corner take the keyboard without bringing Mexerica forward. */
export const appHasKeyboard = () => BrowserWindow.getFocusedWindow() !== null
