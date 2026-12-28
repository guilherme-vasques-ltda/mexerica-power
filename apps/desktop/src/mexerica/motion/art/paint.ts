// Pigments and type belong to the rendered film, independent of the UI theme.
export const cream = '#fff5d8'
export const ink = '#003f2b'
export const lime = '#e1ff6f'
export const serif = 'Georgia, "Times New Roman", serif'
export const sans = '"Arial Black", "Arial", sans-serif'
export const turn = Math.PI * 2
export type Context = CanvasRenderingContext2D
type Color = string | CanvasGradient
type Point = [number, number]

/** Bake expensive texture and curves once. No user content is kept in the layers. */
export function layer(width: number, height: number, draw: (c: Context) => void) {
  const surface = document.createElement('canvas')

  surface.width = width
  surface.height = height
  const ctx = surface.getContext('2d')

  if (!ctx) throw new Error('Canvas unavailable')
  draw(ctx)

  return surface
}

// A fixed seed makes the same flecks show up on the poster and on every frame.
export function textureSeed() {
  let seed = 7481

  return () => {
    seed = (16807 * seed) % 2147483647

    return seed / 2147483647
  }
}

export function gradient(c: Context, [x, y]: Point, [x2, y2]: Point, ...colors: string[]) {
  const g = c.createLinearGradient(x, y, x2, y2)

  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))

  return g
}

export function oval(
  c: Context,
  [x, y]: Point,
  [w, h]: Point,
  fill: Color,
  stroke?: [string, number],
) {
  c.beginPath()
  c.ellipse(x, y, w, h, 0, 0, turn)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.strokeStyle = stroke[0]
    c.lineWidth = stroke[1]
    c.stroke()
  }
}

export function path(c: Context, d: string, fill: Color | null, stroke?: string, width = 1) {
  const p = new Path2D(d)

  if (fill) {
    c.fillStyle = fill
    c.fill(p)
  }
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = width
    c.stroke(p)
  }

  return p
}

export function stamp(
  c: Context,
  img: HTMLCanvasElement,
  [x, y]: Point,
  angle: number,
  scale: number,
) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.scale(scale, scale)
  c.drawImage(img, -img.width / 2, -img.height / 2)
  c.restore()
}

export function spark(c: Context, [x, y]: Point, size: number, color: string) {
  c.save()
  c.translate(x, y)
  c.scale(size, size)
  path(c, 'M0 -1 Q.04 -.06 .83 0 Q.07 .02 0 1 Q-.04 .04 -.83 0 Q-.06 -.03 0 -1', color)
  c.restore()
}
