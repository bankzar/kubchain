// Both contexts share viewport coordinates. Weather and the far side of each
// attack go behind the arena characters. Only nearby water, debris and strikes
// use the foreground context.
const TAU = Math.PI * 2
const { sin, cos, min, max, pow, abs, atan2 } = Math
const clamp = value => min(1, max(0, value))
const ease = value => 1 - pow(1 - clamp(value), 3)
const smooth = value => {
  const t = clamp(value)
  return t * t * (3 - 2 * t)
}
const mix = (a, b, phase) => a + (b - a) * phase
const noise = seed => {
  const value = sin(seed * 78.233 + 1.319) * 43758.5453
  return value - Math.floor(value)
}

const meteors = [
  // Impact time, entry side, launch offset, impact offset, scale, foreground.
  [.30, -1, .46, -.54, .66, false], [.35, 1, .48, .59, .70, false],
  [.40, -1, .34, -.36, .96, false], [.45, 1, .43, .40, .91, false],
  [.47, -1, .48, .47, .57, false], [.49, 1, .46, -.49, .65, false],
  [.50, -1, .27, -.14, 1.18, true], [.55, 1, .21, .20, 1.14, true],
  [.58, 1, .24, -.02, 1.51, true], [.60, -1, .28, -.31, .78, true],
  [.62, 1, .37, -.47, .78, false], [.66, -1, .41, .48, .98, false],
  [.70, -1, .37, .22, .78, false], [.72, 1, .24, -.05, 1.28, true],
  [.75, -1, .31, .27, .76, false], [.79, 1, .43, .51, .73, false],
]

function load(name) {
  const image = new Image()
  image.src = new URL('./assets/art/effects/' + name + '.webp', import.meta.url).href
  return image
}

function sky(ctx, w, h, zenith, horizon, ground) {
  const wash = ctx.createLinearGradient(0, 0, 0, h)
  wash.addColorStop(0, zenith)
  wash.addColorStop(.59, horizon)
  wash.addColorStop(1, ground)
  ctx.fillStyle = wash
  ctx.fillRect(0, 0, w, h)
}

function glow(ctx, x, y, rx, ry, color, strength = 1) {
  if (rx < 1 || ry < 1) return
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(rx, ry)
  ctx.globalAlpha *= strength
  const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  fill.addColorStop(0, color)
  fill.addColorStop(1, 'transparent')
  ctx.fillStyle = fill
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

function stroke(ctx, color, width) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}

function mote(ctx, x, y, dx, dy, size) {
  ctx.moveTo(x, y - size)
  ctx.lineTo(x + dx, y + dy)
  ctx.lineTo(x - size, y + size)
  ctx.closePath()
}

function impactShock(ctx, { x, y, span }, cue, rim, core, weight = 1) {
  const age = cue / .26
  if (age < 0 || age >= 1) return
  const travel = ease(age), center = y + span * .075
  const radius = span * weight * (.09 + travel * .71)
  ctx.save()
  ctx.globalAlpha *= 1 - age
  const flash = max(0, 1 - age * 3.2)
  glow(ctx, x, center, radius * 1.08, radius * .81, rim, .76 * flash)
  glow(ctx, x, center, radius * .53, radius * .37, core, flash)
  ctx.beginPath()
  for (let i = 0; i < 32; i++) {
    const angle = i * 2.39996 + weight
    const reach = radius * (.19 + noise(i + 283) * .87)
    const start = reach * (.67 + noise(i + 77) * .18)
    const dx = cos(angle), dy = sin(angle) * .68
    ctx.moveTo(x + dx * start, center + dy * start)
    ctx.quadraticCurveTo(x + dx * reach * .85 - dy * 7, center + dy * reach * .84 + dx * 6,
      x + dx * reach, center + dy * reach)
  }
  stroke(ctx, '#160e1bbd', 6.2 * (1 - age * .72))
  stroke(ctx, rim, 3.8 * (1 - age * .72))
  stroke(ctx, core, 1.1 * (1 - age * .58))
  ctx.restore()
}

function stormRain(ctx, scene, phase) {
  const { w, h, x, y, span } = scene
  sky(ctx, w, h, '#061123ef', '#173353a3', '#0b2333c9')
  glow(ctx, x, y - span * .12, span * 1.18, h * .62, '#5485b58f')
  for (let layer = 0; layer < 2; layer++) {
    ctx.beginPath()
    for (let i = 0; i < (layer ? 116 : 164); i++) {
      const detail = noise(i + 221 + layer * 152)
      const fall = (noise(i + layer * 570) + phase * (.80 + detail * .77)) % 1
      const px = (w + 130) * noise(i + layer * 364 + 50) - fall * 108
      const py = fall * (h + 65) - 52
      const length = (layer ? 23 : 10) + detail * (layer ? 41 : 21)
      ctx.moveTo(px, py)
      ctx.lineTo(px - length * .26, py + length)
    }
    stroke(ctx, layer ? '#bbe5ffaa' : '#5f9cc69e', layer ? 1.3 : .78)
  }
}

function orbitWater(ctx, scene, t, cue, front, art) {
  const { x, y, span } = scene
  const bind = ease((t - .18) / .31)
  const burst = ease((cue - .038) / .29)
  const rx = span * (.34 + .1 * ease(t * 5) - .16 * bind + .46 * burst)
  const ry = span * (.12 + .05 * bind + .18 * burst)
  const head = -2.5 + t * TAU * 1.63
  const length = mix(.72, 5.94, ease(t * 3.9)) * (1 - burst * .62)
  const rings = 2
  for (let band = 0; band < rings; band++) {
    const centerY = y + span * mix(band ? -.18 : .23, .065, bind) + span * burst * (band ? -.16 : .30)
    const angle = head - band * 1.8
    const pos = a => [x + cos(a) * rx, centerY + sin(a) * ry - cos(a) * span * .075]
    const isNear = a => sin(a) > (band ? .46 : -.02)
    ctx.save()
    ctx.globalAlpha *= (band ? .85 : 1) * min(1, t * 10, (1 - t) * 4.2) * (1 - burst * .68)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    let drawing = false
    for (let i = 0; i <= 68; i++) {
      const a = angle - length * (1 - i / 68)
      if (isNear(a) !== front) { drawing = false; continue }
      const [px, py] = pos(a)
      if (drawing) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
      drawing = true
    }
    const volume = span * (.039 + .025 * bind) * (1 + burst * .34)
    stroke(ctx, '#10223dee', volume * 1.22)
    stroke(ctx, front ? '#227aaa' : '#164768', volume * .88)
    stroke(ctx, front ? '#7cc7e0' : '#4b92b5', volume * .30)
    for (let i = 10; i >= 0; i--) {
      const a = angle - length * i / 11
      if (isNear(a) !== front || !art.naturalWidth) continue
      const [px, py] = pos(a)
      const [nx, ny] = pos(a + .05)
      const width = span * (.34 + .18 * bind + .16 * burst) * (i === 0 ? 1.52 : .96 + noise(i + band * 17) * .37)
      const height = width * art.naturalHeight / art.naturalWidth
      ctx.save()
      ctx.translate(px, py)
      ctx.rotate(atan2(ny - py, nx - px))
      ctx.drawImage(art, -width * .50, -height * .55, width, height)
      ctx.restore()
    }
    ctx.restore()
  }
  if (!front || burst <= 0) return
  const force = min(1, (1 - t) * 6)
  ctx.save()
  ctx.globalAlpha *= force
  if (art.naturalWidth) for (const [i, a] of [-2.77, -.38, .32, 2.54].entries()) {
    const width = span * (.34 + .24 * noise(i + 97)) * (.70 + burst * .43)
    const height = width * art.naturalHeight / art.naturalWidth
    const r = span * (.14 + burst * (.47 + i * .054))
    ctx.save()
    ctx.globalAlpha *= min(1, burst * 2)
    ctx.translate(x + r * cos(a), y + span * .15 + r * sin(a) * .41)
    ctx.rotate(a)
    ctx.drawImage(art, -width * .61, -height * .51, width, height)
    ctx.restore()
  }
  for (let layer = 0; layer < 2; layer++) {
    ctx.beginPath()
    for (let i = 0; i < 46; i++) {
      const a = i * 2.4 + layer
      const r = span * (.14 + noise(i + layer * 70) * .84) * burst
      const px = x + r * cos(a), py = y + .22 * span + r * sin(a) * .50 + burst * burst * span * .14
      const length = (3 + i % 13) * force
      mote(ctx, px, py, length * cos(a), length * sin(a), 1 + i % 3)
    }
    ctx.fillStyle = layer ? '#f0fbfff5' : '#5fc9ead4'
    ctx.fill()
  }
  ctx.restore()
}

function waterJudgment(ctx, scene, cue, front, geyser, wave) {
  const age = cue / .42
  if (age < 0 || age >= 1) return
  const { x, floor, span, h } = scene
  const lift = ease(age * 4.6)
  const spread = ease(age * 1.72)
  ctx.save()
  ctx.globalAlpha *= min(1, .32 + age * 13) * (1 - age * age)
  if (!front) {
    const height = min(h * .93, span * 1.73) * (.24 + .76 * lift)
    const width = span * (.52 + lift * .40 + spread * .21)
    glow(ctx, x, floor - height * .47, width * .98, height * .66, '#277ecda6')
    glow(ctx, x, floor - height * .60, width * .36, height * .72, '#b8ebffb6', 1 - age * .65)
    if (geyser.naturalWidth) ctx.drawImage(geyser, x - width / 2, floor - height * .95, width, height)
    ctx.restore()
    return
  }
  glow(ctx, x, floor - span * .16, span * (.18 + spread * .69), span * .40, '#9de4ffcd', 1 - age * .85)
  if (wave.naturalWidth) {
    for (const [i, side] of [-1, 1, -1, 1].entries()) {
      const delay = i > 1 ? .12 : 0
      const roll = ease((age - delay) * 2.1)
      if (age < delay) continue
      const width = span * (.43 + roll * .65) * (i > 1 ? .68 : 1)
      const height = width * wave.naturalHeight / wave.naturalWidth * (1.28 - age * .28)
      ctx.save()
      ctx.translate(x + side * span * (.035 + roll * .58), floor - span * (.17 + .075 * (i > 1)))
      ctx.scale(side, 1)
      ctx.rotate(-.47 + roll * .51 - i * .022)
      ctx.drawImage(wave, -width * .60, -height * .72, width, height)
      ctx.restore()
    }
  }
  for (let layer = 0; layer < 2; layer++) {
    ctx.beginPath()
    for (let i = 0; i < 74; i++) {
      const theta = i * 2.4, length = (.17 + noise(i + 56 * layer) * 1.04) * span
      const px = x + cos(theta) * length * spread
      const py = floor - span * .08 - sin(age * Math.PI * .88) * (.19 + Math.abs(sin(theta)) * .88) * length
      mote(ctx, px, py, cos(theta) * (5 + i % 14), -4 - i % 17, 1.4 + i % 5 * .65)
    }
    ctx.fillStyle = layer ? '#f0fcffef' : '#47b5e6dc'
    ctx.fill()
  }
  ctx.restore()
}

function volcanicSky(ctx, scene, t) {
  const { w, h, x, floor, span } = scene
  sky(ctx, w, h, '#1f101af2', '#662c1eab', '#30120de4')
  glow(ctx, x, floor, span * 1.5, h * .50, '#e94d1a86')
  ctx.beginPath()
  for (let i = 0; i < 117; i++) {
    const px = w * noise(i + 31) + 44 * sin(t * 6 + i)
    const py = h * (1 - (noise(i + 456) + t * (.24 + noise(i) * .59)) % 1)
    const length = 3 + noise(i + 70) * 12
    mote(ctx, px, py, length * .68, -length, .5 + i % 3 * .51)
  }
  ctx.fillStyle = '#ffac5da6'
  ctx.fill()
}

function craterBurst(ctx, x, y, size, u, seed, blast, weight) {
  const reach = ease(u * 1.2)
  ctx.save()
  ctx.globalAlpha *= min(1, (1 - u) * 2.8)
  glow(ctx, x, y, size * (1.00 + reach * .83), size * (.35 + reach * .60), '#ff591ecc', 1 - u * .61)
  glow(ctx, x, y - size * .19, size * (.57 + reach * .35), size * (.53 + reach * .21), '#ffca61f8', 1 - u)
  if (blast.naturalWidth) {
    const width = size * (1.13 + reach * 1.36) * weight
    const height = width * blast.naturalHeight / blast.naturalWidth
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(seed % 3 === 0 ? -1 : 1, 1)
    ctx.globalAlpha *= min(1, u * 12)
    ctx.drawImage(blast, -width * .50, -height * .76, width, height)
    ctx.restore()
  }
  // Angular shards rise through a thickening cloud of dust and hot rock.
  for (let i = 0; i < 11; i++) {
    const px = x + (noise(i + seed) - .5) * size * 2.3 * reach
    const py = y - (size * .18 + noise(i + seed + 19) * size * .86) * reach
    glow(ctx, px, py, size * (.15 + noise(i + 39) * .19), size * .23, '#3d2017da', u * .79)
  }
  for (let layer = 0; layer < 2; layer++) {
    ctx.beginPath()
    for (let i = 0; i < 23; i++) {
      const a = -Math.PI * noise(i + seed + layer * 15)
      const distance = size * (.30 + noise(i + 39) * 1.49) * reach
      const px = x + cos(a) * distance, py = y + sin(a) * distance + u * u * size * .66
      mote(ctx, px, py, cos(a) * size * .12, sin(a) * size * .18, 1.4 + i % 4)
    }
    ctx.fillStyle = layer ? '#ffe8aa' : '#ee5427'
    ctx.fill()
  }
  ctx.restore()
}

function meteorVolley(ctx, scene, t, front, image, blast) {
  const { w, h, x, y, span, floor } = scene
  for (const [i, [impact, direction, launch, offset, mass, near]] of meteors.entries()) {
    if (near !== front) continue
    const u = (t - impact + .32) / .32
    if (u < 0 || u > 2.04) continue
    const size = span * .54 * mass
    const endX = x + span * offset, endY = front ? mix(y, floor, .45 + i % 3 * .21) : floor - span * .033
    if (u >= 1) {
      craterBurst(ctx, endX, endY, size, (u - 1) / 1.04, 172 + i * 40, blast, mass > 1.35 ? 1.18 : .84)
      continue
    }
    const startX = x + direction * min(w * launch, span * 1.2)
    const startY = max(-size * .16, endY - h * .70)
    const travel = pow(u, 1.40)
    const px = mix(startX, endX, travel), py = mix(startY, endY, travel)
    const heading = atan2(endY - startY, endX - startX)
    ctx.save()
    ctx.globalAlpha *= min(1, u * 7)
    ctx.translate(px, py)
    ctx.rotate(heading - Math.PI * .25)
    if (image.naturalWidth) {
      const spriteHeight = size * image.naturalHeight / image.naturalWidth
      ctx.drawImage(image, -size * .68, -spriteHeight * .68, size, spriteHeight)
    } else {
      glow(ctx, -size * .18, -size * .18, size * .47, size * .45, '#ff6619')
      glow(ctx, 0, 0, size * .26, size * .26, '#ffd480')
    }
    ctx.restore()
  }
}

function tornadoTrack({ x, span, w, h }, t, cue) {
  const approach = smooth((cue + .42) / .42)
  const exit = smooth((cue - .105) / .29)
  const heel = x + span * (mix(-.54, 0, approach) + .52 * exit)
  const growth = .74 + .26 * ease(t * 5)
  return {
    heel,
    height: min(h * .91, span * 1.56) * growth,
    width: min(w * 1.08, span * 1.56) * growth,
    drift: span * (.105 + .14 * exit),
  }
}

function tornadoBody(ctx, scene, t, cue, image) {
  const { w, h, x, floor, span } = scene
  sky(ctx, w, h, '#070c15f5', '#2c393995', '#1d231deb')
  const { heel, height, width, drift } = tornadoTrack(scene, t, cue)
  glow(ctx, mix(x, heel, .58), floor - span * .42, span * 1.13, h * .57, '#778f92aa')
  const top = floor - height
  if (image.naturalWidth) {
    ctx.save()
    const sourceHeight = image.naturalHeight, sourceWidth = image.naturalWidth
    const strip = sourceHeight / 20
    for (let i = 0; i < 20; i++) {
      const f = i / 20
      const lean = -(1 - f) * drift - span * .10 * sin(Math.PI * f)
      const shift = lean + sin(f * 6.7 + t * 16) * width * .047 * sin(Math.PI * f)
      const thickness = width * (1 + .046 * sin(t * 24 - f * 9))
      ctx.drawImage(image, 0, i * strip, sourceWidth, min(strip + 2, sourceHeight - i * strip),
        heel - thickness * .5 + shift, top + f * height, thickness, height / 20 + 1.3)
    }
    ctx.restore()
  }
  for (let i = 0; i < 11; i++) {
    const drift = (noise(i + 330) - .5) * span * 1.68 * ease(t * 4)
    const px = heel + drift + sin(i + t * 14) * span * .073
    const py = floor - (noise(i + 142) * .12 + .015) * span
    glow(ctx, px, py, span * (.20 + noise(i + 67) * .23), span * (.065 + noise(i) * .16), '#242829c9', .82)
  }
}

function tornadoDebris(ctx, scene, t, cue, image) {
  const { floor, span } = scene
  const { heel, height, drift } = tornadoTrack(scene, t, cue)
  const seize = ease(t * 5)
  ctx.save()
  ctx.globalAlpha *= 1 - smooth((cue - .06) / .22) * .74
  if (image.naturalWidth) {
    const from = image.naturalHeight * .77
    const edge = .11 * span * sin(t * 14)
    ctx.save()
    ctx.globalAlpha *= .59 * seize
    ctx.drawImage(image, 0, from, image.naturalWidth, image.naturalHeight - from,
      heel - span * .61 + edge, floor - span * .37, span * 1.29, span * .39)
    ctx.restore()
  }
  for (let layer = 0; layer < 3; layer++) {
    ctx.beginPath()
    for (let i = 0; i < 42; i++) {
      const lift = (noise(i + layer * 45) + t * 1.29) % 1
      const a = i * 2.4 + t * (26 - lift * 5) + layer * .7
      if (sin(a) < .03) continue
      const r = span * (.13 + lift * .47 + noise(i + 19) * .17) * seize
      const px = heel - lift * drift + r * cos(a)
      const py = floor + r * sin(a) * .14 - lift * height * .72
      const length = (3 + noise(i + 51) * 15) * (1 - lift * .56)
      mote(ctx, px, py, -length * sin(a), length * cos(a) * .35, 1.2 + i % 5 * .62)
    }
    ctx.fillStyle = ['#151918ed', '#534c3aea', '#b9b3a6bb'][layer]
    ctx.fill()
  }
  glow(ctx, heel, floor, span * .63, span * .11, '#3d392bc4', .62)
  ctx.restore()
}

function cycloneRupture(ctx, scene, t, cue, rubble, fault, front) {
  const age = cue / .37
  if (age < -.2 || age >= 1.15) return
  const { x, floor, span } = scene
  const { heel } = tornadoTrack(scene, t, cue)
  const spread = ease(age * 1.39)
  const flare = max(0, 1 - abs(age - .14) / .36)
  const crack = ease((cue + .071) / .16)
  const wake = mix(x, heel, .72) + span * spread * .21
  ctx.save()
  ctx.globalAlpha *= 1 - smooth((age - .50) / .65)
  if (!front) {
    glow(ctx, x, floor, span * (.27 + crack * .72), span * .24, '#080e12ec', crack)
    if (fault.naturalWidth) {
      const width = span * (.34 + crack * 1.42)
      const height = width * fault.naturalHeight / fault.naturalWidth * .78
      ctx.save()
      ctx.globalAlpha *= crack
      ctx.drawImage(fault, x - width / 2, floor - height * .62, width, height)
      ctx.restore()
    }
    if (age >= 0 && rubble.naturalWidth) {
      const width = span * (.75 + spread * 1.14)
      const height = span * (.28 + ease(age * 3.8) * .92)
      ctx.save()
      ctx.globalAlpha *= min(1, .17 + age * 9)
      ctx.drawImage(rubble, x - width * .53 + span * spread * .11, floor - height * .80, width, height)
      ctx.restore()
    }
    ctx.restore()
    return
  }
  if (age < 0) { ctx.restore(); return }
  glow(ctx, x, floor - span * .16, span * (.25 + spread * .67), span * .19, '#cfdbc7a1', flare * .84)
  if (rubble.naturalWidth) {
    const sourceTop = rubble.naturalHeight * .51
    const width = span * (.51 + spread * 1.21)
    const height = span * (.13 + spread * .32)
    ctx.save()
    ctx.globalAlpha *= .76 * min(1, age * 11)
    ctx.drawImage(rubble, 0, sourceTop, rubble.naturalWidth, rubble.naturalHeight - sourceTop,
      wake - width * .61, floor - height * .69, width, height)
    ctx.restore()
  }
  // Bring the near edge of the new fault back in front of the dust so the
  // cracked paving remains visible while the larger pieces lift behind it.
  if (fault.naturalWidth) {
    const from = .58
    const width = span * (.34 + crack * 1.42)
    const height = width * fault.naturalHeight / fault.naturalWidth * .78
    ctx.save()
    ctx.globalAlpha *= crack * .78
    ctx.drawImage(fault, 0, fault.naturalHeight * from, fault.naturalWidth, fault.naturalHeight * (1 - from),
      x - width * .50, floor + height * (from - .62), width, height * (1 - from))
    ctx.restore()
  }
  // Slabs tear out in the downdraft, lift into the rotating air and then fall.
  for (let i = 0; i < 67; i++) {
    const flight = (age - noise(i + 38) * .26) / .74
    if (flight <= 0 || flight >= 1.24) continue
    const angle = i * 2.39996 + flight * 1.77
    const radius = span * (.14 + noise(i + 59) * 1.12) * ease(flight)
    const px = x + radius * cos(angle) + span * flight * .33
    const py = floor + radius * sin(angle) * .16
      - span * (flight * (1.17 + noise(i + 71) * 1.29) - flight * flight * 1.38)
    const size = span * (.005 + noise(i + 118) * (i % 7 ? .024 : .058)) * (1.01 - age * .39)
    ctx.save()
    ctx.translate(px, py)
    ctx.rotate(i + age * (2 + i % 5))
    ctx.beginPath()
    ctx.moveTo(-size, -size * .19)
    ctx.lineTo(-size * .31, -size * .81)
    ctx.lineTo(size * .84, -size * .48)
    ctx.lineTo(size, size * .21)
    ctx.lineTo(size * .15, size * .72)
    ctx.closePath()
    ctx.fillStyle = i % 4 ? '#343b38f4' : '#9aa59ae5'
    ctx.fill()
    stroke(ctx, '#c9ceac8a', .9)
    ctx.restore()
  }
  for (let wave = 0; wave < 2; wave++) {
    const run = ease((age - wave * .19) * 1.58)
    const radius = span * (.12 + run * 1.19)
    if (!run) continue
    ctx.beginPath()
    for (let i = 0; i < 26; i++) {
      const a = i * Math.PI / 26
      const r = radius * (.84 + noise(i + wave * 180) * .18)
      const px = x + r * cos(a), py = floor + r * sin(a) * .23
      const trail = span * (.031 + noise(i + 220) * .11) * run
      ctx.moveTo(px - trail * .97, py - trail * .20)
      ctx.quadraticCurveTo(px - trail * .45, py + trail * .16, px, py)
    }
    stroke(ctx, '#d9e7d8c4', (1 - clamp(age)) * (wave ? 2.8 : 4.5) + .6)
  }
  ctx.restore()
}

function makeRayTexture(crimson = false) {
  // Keep a dark interior between the two hot edges, with a softer violet
  // corona around them. Fade both ends before compositing into the arena.
  const canvas = document.createElement('canvas')
  canvas.width = 96
  canvas.height = 220
  const ctx = canvas.getContext('2d')
  const pixels = ctx.createImageData(canvas.width, canvas.height)
  for (let ix = 0; ix < canvas.width; ix++) {
    const x = (ix / (canvas.width - 1)) * 2 - 1
    const sides = smooth((1 - Math.abs(x)) / .25)
    for (let iy = 0; iy < canvas.height; iy++) {
      const y = iy / (canvas.height - 1)
      const cap = smooth(y / .26) * smooth((1 - y) / .16)
      const shaft = .16 - y * .066
      const core = 1.64 * Math.exp(-pow(x / shaft, 4))
      const violet = (crimson ? .26 : .59) * Math.exp(-pow(x / .46, 2))
      const rim = shaft * 1.12 + .013 * sin(y * TAU * 3.3)
      const ember = (crimson ? 1.32 : .90) * (
        Math.exp(-pow((x + rim) / .052, 2)) +
        .82 * Math.exp(-pow((x - rim * .96) / .047, 2))
      )
      const soot = .37 * Math.exp(-pow(x / .65, 2))
      const weight = soot + violet + ember + core
      const i = (iy * canvas.width + ix) * 4
      pixels.data[i] = (10 * soot + 80 * violet + 244 * ember + 9 * core) / weight
      pixels.data[i + 1] = (2 * soot + 15 * violet + 24 * ember + 3 * core) / weight
      pixels.data[i + 2] = (19 * soot + 149 * violet + 57 * ember + 17 * core) / weight
      pixels.data[i + 3] = 255 * cap * sides * min(1, weight)
    }
  }
  ctx.putImageData(pixels, 0, 0)
  return canvas
}

function descendingLight(ctx, ray, top, stop, x, width, age, seed, main = false, crimson = false) {
  if (age < 0 || age >= 1 || stop <= top) return
  const arrive = ease(age / .21)
  const hot = min(1, .43 + age * 20, (1 - age) * 2.8)
  const end = mix(top, stop, arrive)
  const span = end - top
  if (span < 1) return
  ctx.save()
  ctx.globalAlpha *= hot
  ctx.drawImage(ray, x - width * 3, top, width * 6, span)
  const threads = [
    [crimson ? '#ff4a48c9' : '#be6de1ca', 1.35, 1.30],
    ['#b71d3bb8', 1.30, 2.86],
    ['#0d030ee0', 1.9, 4.48],
  ]
  for (const [layer, [color, thickness, spread]] of threads.entries()) {
    ctx.beginPath()
    for (let i = 0; i < (main ? 9 : 4); i++) {
      const id = i + layer * 39
      const px = x + (noise(seed + id * 91) - .5) * width * spread
      const py = top + span * (.13 + ((noise(seed + id * 19) + age * .34) % 1) * .59)
      const tail = span * (.035 + noise(seed + id * 43) * .19)
      ctx.moveTo(px, py)
      ctx.lineTo(px, py + tail * .67)
      ctx.moveTo(px, py + tail * .84)
      ctx.lineTo(px, py + tail)
    }
    stroke(ctx, color, main ? thickness : thickness * .62)
  }
  if (age > .055) {
    const shock = ease(age * 1.9)
    glow(ctx, x, end - width * .05, width * (2.5 + shock * 9.0), width * (1.2 + shock * 5.6),
      crimson ? '#a5102bdc' : '#572080d0', (1 - age) * .93)
    glow(ctx, x, end - width * .35, width * (2.3 + shock * 3.8), width * (1.1 + shock * 2.2),
      crimson ? '#ff483add' : '#ba51addb', (1 - age) * .91)
    ctx.beginPath()
    for (let i = 0; i < (main ? 30 : 9); i++) {
      const dx = (noise(i + seed * 17) - .5) * width * (6 + shock * 23)
      const height = width * (.3 + noise(i + 63) * (4 + shock * 10))
      const px = x + dx, py = end - height * sin(age * Math.PI * .93)
      mote(ctx, px, py, 0, -width * (.26 + noise(i + seed) * 2.4), main ? 1.8 : .81)
    }
    ctx.fillStyle = crimson ? '#f24e50ec' : '#d072badb'
    ctx.fill()
  }
  ctx.restore()
}

function violetStorm(ctx, { w, h, x, floor, span, area }, t, cue, clouds) {
  const charge = smooth((cue + .44) / .44)
  const thunder = max(0, 1 - Math.abs(cue - .027) / .19)
  const spread = max(span * 1.28, w * .61)
  const roof = area.top - min(h * .23, area.height * .43)
  const ceiling = min(w * 1.19, max(area.width * 1.51, w * .87))
  const shade = ctx.createLinearGradient(0, 0, 0, h)
  shade.addColorStop(0, '#0f071bcc')
  shade.addColorStop(.44, '#210a27a1')
  shade.addColorStop(.79, '#22071466')
  shade.addColorStop(1, '#10070eb3')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, w, h)
  glow(ctx, x, area.top, spread, h * .48, '#120d2ae9', .82)
  glow(ctx, x, floor - span * .12, spread, h * .52, '#4a1c56a8', .61 + thunder * .27)
  if (clouds.naturalWidth) {
    const height = min(h * .42, ceiling * clouds.naturalHeight / clouds.naturalWidth)
    ctx.save()
    ctx.globalAlpha *= .85
    ctx.drawImage(clouds, x - ceiling * .50 + (t - .39) * w * .063, roof, ceiling, height)
    const far = ceiling * .78
    ctx.globalAlpha *= .43
    ctx.translate(x, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(clouds, -far * .42 + (t - .57) * w * .079, roof + height * .24, far, height * .64)
    ctx.restore()
  }
  for (let i = 0; i < 6; i++) {
    const drift = sin(i * 2.8 + t * 2.6) * w * .075
    const px = x + (i - 2.5) * spread * .29 + drift
    const py = floor + span * (.06 + noise(i + 566) * .30)
    glow(ctx, px, py, spread * (.22 + noise(i + 6) * .13), span * .21, '#691d4e88', .50 + thunder * .35)
  }
  glow(ctx, x, area.top + span * .04, spread * .68, h * .38, '#562683a1', .30 + charge * .21 + thunder * .39)
  glow(ctx, x + span * .17, area.top + span * .23, spread * .64, h * .23, '#981a3491', thunder * .69)
  ctx.beginPath()
  for (let i = 0; i < 54; i++) {
    const u = (noise(i + 307) + t * (.19 + noise(i + 59) * .25)) % 1
    const px = x + (noise(i + 78) - .5) * spread * 1.93 + 20 * sin(i + t * 5)
    const py = floor + span * .26 - u * (floor - roof + span * .27)
    mote(ctx, px, py, (noise(i + 74) - .55) * 6, -3 - i % 7, .64 + i % 3 * .50)
  }
  ctx.fillStyle = '#ca667882'
  ctx.fill()
}

function infernoSky(ctx, rays, scene, cue) {
  const { floor, span, area } = scene
  for (let i = 0; i < 18; i++) {
    const delay = [-.22, -.12, -.035, .05, .145, .225][i % 6] + noise(i + 714) * .03
    const age = (cue - delay) / (.15 + noise(i + 692) * .16)
    if (age < 0 || age >= 1) continue
    const px = area.left + area.width * (.02 + .96 * (i + .37 + noise(i + 57) * .42) / 18)
    const top = area.top + span * (.024 + noise(i + 724) * .20)
    const stop = floor - span * noise(i + 976) * .23
    const width = max(1.6, span * (.009 + noise(i + 61) * .024))
    const crimson = i % 3 !== 0
    descendingLight(ctx, crimson ? rays.crimson : rays.violet, top, stop, px, width, age, i + 74, false, crimson)
  }
}

function infernoImpact(ctx, rays, scene, cue) {
  const { x, y, floor, span, area } = scene
  const columns = [[-.40, -.10, .037], [.39, -.071, .050], [0, 0, .082],
    [-.22, .074, .046], [.23, .126, .047], [-.06, .172, .041]]
  for (const [i, [offset, delay, thickness]] of columns.entries()) {
    const age = (cue - delay) / (i === 2 ? .29 : .19)
    if (age < 0 || age >= 1) continue
    const px = x + offset * span
    const stop = i === 2 ? mix(y, floor, .84) : floor - span * .045 * (i % 3)
    const top = area.top + span * (.015 + noise(i + 391) * .12)
    const crimson = i % 2 !== 0 || i === 4
    descendingLight(ctx, crimson ? rays.crimson : rays.violet, top, stop, px, max(3, span * thickness), age, 851 + i * 39, i === 2, crimson)
  }
  const age = cue / .42
  if (age < 0 || age >= 1) return
  const reach = ease(age * 3)
  ctx.save()
  ctx.globalAlpha *= 1 - age
  glow(ctx, x, floor, span * (.12 + reach * .69), span * (.14 + reach * .26), '#6c163be5', .87)
  for (let i = 0; i < 21; i++) {
    const a = i * 2.39996, distance = span * (.16 + .54 * noise(i + 51)) * reach
    const dx = cos(a) * distance, dy = sin(a) * distance * .27
    ctx.beginPath()
    ctx.moveTo(x, floor)
    ctx.lineTo(x + dx * .31, floor + dy * .65 - span * .018 * sin(i))
    ctx.lineTo(x + dx * .56, floor + dy * .68)
    ctx.lineTo(x + dx, floor + dy)
    stroke(ctx, '#21102ef0', 7)
    stroke(ctx, ['#872eb7e3', '#c32847dd', '#e25563cc'][i % 3], 1.4)
  }
  ctx.restore()
}

export function createSpiritBattleEffects(foreground, background) {
  const wave = load('naga-water')
  const geyser = load('naga-geyser')
  const volcanicBomb = load('garuda-lava')
  const explosion = load('garuda-impact')
  const funnel = load('ling-twister')
  const rubble = load('ling-quarry-updraft')
  const fault = load('ling-floor-fault')
  const clouds = load('erawan-storm')
  const rays = { violet: makeRayTexture(), crimson: makeRayTexture(true) }
  const scenes = {
    naga: [(ctx, s, t, hit) => { stormRain(ctx, s, t); orbitWater(ctx, s, t, hit, false, wave); waterJudgment(ctx, s, hit, false, geyser, wave) },
      (ctx, s, t, hit) => { orbitWater(ctx, s, t, hit, true, wave); waterJudgment(ctx, s, hit, true, geyser, wave) }],
    garuda: [(ctx, s, t) => { volcanicSky(ctx, s, t); meteorVolley(ctx, s, t, false, volcanicBomb, explosion) },
      (ctx, s, t, hit) => { meteorVolley(ctx, s, t, true, volcanicBomb, explosion); impactShock(ctx, s, hit, '#ff692f', '#fff3bf', 1.42) }],
    'suea-saming': [null, (ctx, s, _t, hit) => impactShock(ctx, s, hit, '#4af6af', '#ffd990', 1.08)],
    'ling-lom': [(ctx, s, t, hit) => { tornadoBody(ctx, s, t, hit, funnel); cycloneRupture(ctx, s, t, hit, rubble, fault, false) },
      (ctx, s, t, hit) => { tornadoDebris(ctx, s, t, hit, funnel); cycloneRupture(ctx, s, t, hit, rubble, fault, true) }],
    erawan: [(ctx, s, _t, hit) => infernoSky(ctx, rays, s, hit), (ctx, s, _t, hit) => infernoImpact(ctx, rays, s, hit)],
  }
  function paint(ctx, pass, scene, phase, alpha, impact, bounds) {
    ctx.save()
    if (bounds) {
      ctx.beginPath()
      ctx.rect(bounds.left, bounds.top, bounds.width, bounds.height)
      ctx.clip()
    }
    ctx.globalAlpha = alpha
    pass(ctx, scene, phase, impact)
    ctx.restore()
  }
  return {
    draw(cast, phase, w, h, opacity, impact, bounds) {
      const passes = scenes[cast.id]
      if (!passes) return false
      const area = bounds ?? { left: 0, top: 0, width: w, height: h }
      const span = min(area.width * .87, area.height * .93, h * .72, max(215, cast.unit * 190))
      const x = bounds ? area.left + area.width * .5 : cast.x
      const y = bounds ? area.top + area.height * .5 : cast.y
      const scene = { w, h, area, span, x, y, floor: min(area.top + area.height * .93, y + span * .42) }
      const weather = Boolean(background && passes[0])
      if (weather && cast.id === 'erawan') {
        // The arena canvas is below the boss and the controls. Extend only its
        // atmosphere to the scene edges; the rays still use the target clip.
        paint(background, (ctx, s, t, hit) => violetStorm(ctx, s, t, hit, clouds),
          scene, phase, opacity * smooth((phase + .21) / .32), impact)
      }
      if (phase <= 0) return weather
      if (weather) paint(background, passes[0], scene, phase, opacity * min(1, phase * 11), impact, bounds)
      paint(foreground, passes[1], scene, phase, opacity, impact, bounds)
      return weather
    },
  }
}
