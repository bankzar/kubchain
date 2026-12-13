import { icon } from './yantra-svg.js'

const motion = matchMedia('(prefers-reduced-motion: reduce)')
const art = {
  'tua-mom': './assets/art/summon-tua-mom.png',
  'kwai-thanu': './assets/art/summon-kwai-thanu.png',
  'suea-saming': './assets/art/spirit-suea-saming.png'
}
function sprite(path) {
  const img = new Image()
  img.src = path
  return img
}

const TAU = Math.PI * 2
const { sin, cos, min, max, pow } = Math
const gold = '#ffbe39', ivory = '#fff5cb', violet = '#a575ff', ink = '#11091e'
const scarlet = '#ff2541', flame = '#ff6617', jade = '#29ffc2', silver = '#d4f5ff'
const clamp = t => min(1, max(0, t))
const out = t => 1 - pow(1 - clamp(t), 3)
const noise = n => (sin(n * 78.233) * 43758.5453 % 1 + 1) % 1

// Duration in ms, normalized impact cue, target displacement in CSS pixels.
const cues = new Map([
  ['phaeng-kasin', [1020, .24, 2]],
  ['kro-maha-ut', [820, .14, 5]],
  ['plook-khong', [780, .37, 8]],
  ['mon-ngao-sakot', [980, .32, 5]],
  ['khluen-song-phop', [1050, .46, 9]],
  ['an-choen-phithak', [930, .36, 6]],
  ['tua-mom', [1450, .54, 15]],
  ['kwai-thanu', [1550, .59, 16]],
  ['naga', [1100, .27, 2]],
  ['garuda', [970, .24, 6]],
  ['suea-saming', [1120, .52, 9]],
  ['ling-lom', [840, .22, 3]],
  ['erawan', [1120, .28, 12]],
  ['boss-strike', [650, .18, 11]],
  ['boss-parry', [630, .09, 6]]
])

export function createEffects(canvas) {
  const c = canvas.getContext('2d')
  if (!c) return () => {}
  const sprites = new Map(Object.entries(art).map(([id, path]) => [id, sprite(path)]))
  const fallback = sprite('data:image/svg+xml,' + encodeURIComponent(icon('compass')
    .replace('<svg','<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"')
    .replace('currentColor','#F5C451')))
  const petal = new Path2D('M0 -18 Q-22 -51 0 -86 Q22 -51 0 -18Z M0 -40 L-4 -55 0 -71 4 -55Z')
  const finial = new Path2D('M-9 -86 Q0 -90 0 -108 Q0 -90 9 -86 L0 -79Z M0 -93 V-84')
  const feather = new Path2D('M0 0 Q25 -18 99 -4 L76 0 L81 2 Q31 13 0 0Z M0 0 L83 -3')
  const queue = []
  let w, h, frame, timer, last = -Infinity

  // Local coordinates use a ward radius of 100. Keep the opacity envelope
  // outside individual passes so even clipped portraits fade with their cast.
  function stroke(color, width = 1, path) {
    c.strokeStyle = color
    c.lineWidth = width
    if (path) c.stroke(path)
    else c.stroke()
  }
  function ring(r, color, width = 1, ry = r, y = 0, start = 0, span = TAU) {
    c.beginPath()
    c.ellipse(0, y, r, ry, 0, start, start + span)
    stroke(color, width)
  }
  function glow(x, y, radius, color, strength = 1) {
    const g = c.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, color)
    g.addColorStop(1, 'transparent')
    c.save()
    c.globalAlpha *= strength
    c.fillStyle = g
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    c.restore()
  }
  function flare(r, points, color, angle = 0) {
    c.beginPath()
    for (let i = 0; i < points * 2; i++) {
      const a = angle + i * Math.PI / points
      const d = r * (i % 2 ? .065 : i % 4 ? .42 : 1)
      c.lineTo(d * cos(a), d * sin(a))
    }
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  function wheel(scale, angle, color, count = 12) {
    c.save()
    c.scale(scale, scale)
    c.rotate(angle)
    ring(88, color, 2)
    ring(94, color)
    ring(43, ivory)
    c.fillStyle = '#ffa32628'
    for (let i = 0; i < count; i++) {
      c.rotate(TAU / count)
      c.fill(petal)
      stroke(color, 1.2, petal)
      stroke(ivory, 1, finial)
    }
    c.rotate(-angle * 2)
    c.setLineDash([1, 3, 7, 3])
    ring(76, ivory, 2)
    ring(36, color, 3)
    c.restore()
  }
  function bolt(x, y, dx, dy, color, seed) {
    c.beginPath()
    c.moveTo(x, y)
    for (let i = 1; i <= 14; i++) {
      const j = i === 14 ? 0 : (noise(i + seed) - .5) * .13
      c.lineTo(x + dx * i / 14 - dy * j, y + dy * i / 14 + dx * j)
    }
    stroke(color, 4)
    stroke(ivory, 1)
  }
  function pillar(x, height, width, color) {
    const g = c.createLinearGradient(x - width, 0, x + width, 0)
    for (const [offset, tint] of [[0,'transparent'], [.39,color], [.5,ivory], [.61,color], [1,'transparent']])
      g.addColorStop(offset, tint)
    c.fillStyle = g
    c.fillRect(x - width, -height, width * 2, height + 35)
    glow(x, 28, width * 2, color)
  }
  function waves(t, color, flat = 1, y = 0) {
    for (let i = 0; i < 3; i++) {
      const u = t - i * .12
      if (u <= 0 || u >= .74) continue
      const r = 18 + 148 * out(u / .74)
      ring(r, color, 5 * (.74 - u), r * flat, y)
      ring(r - 5, ivory, .9 * (.74 - u), (r - 5) * flat, y)
    }
  }
  function sparks(t, count, color, rising = false) {
    if (t <= 0 || t >= 1) return
    if (queue.length > 3) count = Math.ceil(count / 2)
    c.save()
    c.globalAlpha *= 1 - t * t
    c.beginPath()
    for (let i = 0; i < count; i++) {
      const a = i * 2.4, d = 40 + noise(i) * 145
      const r = d * out(t), len = (2 + i % 11) * (1 - t)
      const x = rising ? sin(a) * 78 + 8 * cos(t * 8 + i) : r * cos(a)
      const y = rising ? 72 - d * t * 1.55 : r * sin(a) + 54 * t * t
      c.moveTo(x, y)
      c.lineTo(x + (rising ? 0 : len * cos(a)), y + (rising ? -len : len * sin(a)))
    }
    stroke(color, 1.6)
    c.restore()
  }

  function domeMesh() {
    // Spherical projection bends and foreshortens the outer honeycomb.
    const mesh = new Path2D()
    for (let row = -4; row <= 4; row++) for (let col = -4; col <= 4; col++) {
      const x = (col + row % 2 / 2) * 26, y = row * 22.5
      if (Math.hypot(x, y) > 106) continue
      for (let j = 0; j < 6; j++) {
        const a = TAU * j / 6, px = x + 15 * sin(a), py = y + 15 * cos(a)
        const z = 1.28 - (px * px + py * py) / 29000
        if (j) mesh.lineTo(px * z, py * z)
        else mesh.moveTo(px * z, py * z)
      }
      mesh.closePath()
    }
    return mesh
  }
  const dome = domeMesh()
  function shield(t) {
    const snap = .1 + out(t / .16) * .86 + .13 * sin(clamp(t / .23) * Math.PI)
    c.save()
    c.scale(snap, snap)
    glow(0, 0, 108, '#4faeff', .44)
    c.fillStyle = '#447bff22'
    c.fill(dome)
    stroke(silver, .85, dome)
    wheel(.45, -t, gold, 6)
    ring(96, gold, 3)
    for (let i = 0; i < 6; i++) {
      c.rotate(TAU / 6)
      ring(104, ivory, 2, 104, 0, t * 4, .78)
      c.save()
      c.rotate(t * 4)
      stroke(gold, 2, finial)
      c.restore()
    }
    c.restore()
    waves(t - .14, gold)
  }
  function claws(t, length, edge, core, crossed = false) {
    for (let i = 0; i < 3; i++) {
      const u = (t - i * (crossed ? .14 : .065)) / .54
      if (u < 0 || u >= 1) continue
      c.save()
      c.globalCompositeOperation = 'source-over'
      c.globalAlpha *= min(1, (1 - u) * 2)
      c.rotate(crossed ? [.81, 2.45, .17][i] : .86 + i * .055)
      c.translate(0, (i - 1) * 17)
      const sweep = out(u * 3)
      const end = length * (2 * sweep - 1)
      const mid = (end - length) / 2
      c.beginPath()
      c.moveTo(-length, 0)
      c.quadraticCurveTo(mid, -25 * sweep, end, 3)
      c.quadraticCurveTo(mid, -4 * sweep, -length, 0)
      c.fillStyle = ink
      stroke(ink, 8)
      c.fill()
      stroke(edge, 4)
      stroke(core, 1.4)
      c.globalCompositeOperation = 'lighter'
      glow(end, 3, 24, edge)
      c.restore()
    }
  }
  function bind(t, f) {
    const pull = out(t / .34)
    c.save()
    c.globalCompositeOperation = 'source-over'
    glow(0, 0, 126, '#10021f')
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      c.save()
      const x = (sx < 0 ? -f.x : w - f.x) / f.unit
      const y = (sy < 0 ? -f.y : h - f.y) / f.unit
      c.translate(x, y)
      c.rotate(Math.atan2(-y, -x))
      const length = Math.hypot(x,y) * pull
      c.beginPath()
      for (let i = 0; i <= 32; i++) {
        const u = i / 32
        c.lineTo(length * u, sin(u * 11 - t * 15) * sin(u * Math.PI) * (65 - pull * 57))
      }
      stroke(ink, 8)
      stroke(scarlet, 3)
      stroke('#ff9a74', .85)
      c.beginPath()
      for (let d = 0; d < length; d += 12) {
        const py = 9 + 5 * sin(d / 60 + t * 9)
        c.moveTo(d + 8, py)
        c.ellipse(d, py, 8, d % 24 ? 2 : 5, 0, 0, TAU)
      }
      stroke(ink, 5)
      stroke('#9263ac', 1)
      c.restore()
    }
    c.restore()
    for (let i = 0; i < 3; i++)
      ring(62 + 10 * sin(t * 17), violet, 4, 67, 0, t * 5 + i * TAU / 3, 1.73)
    ring(115 - pull * 70, scarlet, 2)
  }
  function realms(t, f) {
    const u = clamp(t / f.hit)
    if (u < 1) for (const side of [-1, 1]) {
      const color = side < 0 ? gold : violet
      let x, y
      c.beginPath()
      for (let i = 0; i <= 40; i++) {
        const v = u - .52 * (1 - i / 40)
        const a = v * 7.4
        x = side * (1 - v) * cos(a) * max(155, w / f.unit * .5)
        y = side * (1 - v) * sin(a) * 126
        c.lineTo(x, y)
      }
      stroke(color, 9)
      stroke(ivory, 2)
      glow(x, y, 39, color)
      glow(x, y, 13, ivory)
    }
    const blast = (t - f.hit) / (1 - f.hit)
    if (blast >= 0) {
      waves(blast, violet)
      waves(blast, gold, .34)
      flare(160 * (1 - blast), 12, ivory, blast * .3)
      glow(0, 0, 128, violet, 1 - blast)
    }
  }
  function wings(t, height) {
    const spread = out(t * 4)
    for (const side of [-1, 1]) {
      c.save()
      c.scale(side * spread, spread)
      c.rotate(.18 - spread * .43)
      for (let i = 0; i < 10; i++) {
        c.save()
        c.rotate(i * .096 - .47)
        c.scale(1.72 - i * .095, .84)
        c.fillStyle = '#ff85274d'
        c.fill(feather)
        stroke(i % 2 ? gold : ivory, 1.35, feather)
        c.restore()
      }
      c.restore()
      if (t > .15 && t < .48) bolt(side * 146, -height, -side * 91, height - 33, gold, Math.floor(t * 18))
    }
    for (let i = 0; i < 15; i++) {
      c.save()
      c.translate(138 * sin(i * 9) + 12 * sin(t * 7 + i), -110 + (i * 47 + t * 172) % 224)
      c.rotate(i + t * 4)
      c.scale(.19, .29)
      stroke(gold, 4, feather)
      c.restore()
    }
    glow(0, 0, 74, gold)
  }
  function vortex(t, serpent) {
    const n = serpent ? 5 : 11
    for (let i = 0; i < n; i++) {
      const u = (t * (serpent ? .92 : 1.8) + i / n) % 1
      const y = 93 - 196 * u, r = serpent ? 72 + 18 * sin(u * 9) : 32 + 89 * u
      const a = t * (serpent ? 8 : 22) + i * 2.3
      c.save()
      c.globalAlpha *= sin(u * Math.PI)
      if (serpent) {
        glow(0, y, r, '#00cba6', .23)
        ring(r, '#136e69', 10, 30, y, a, 5)
        ring(r, jade, 2, 34, y, a, 5)
        c.setLineDash([2, 5])
        ring(r, gold, 3, 30, y, a, 5)
        c.setLineDash([])
        glow(r * cos(a), y + 30 * sin(a), 17, jade)
      } else {
        c.rotate(-.26)
        ring(r, i % 3 ? jade : gold, 3, r * .34, y, a, 3.9)
        ring(r + 6, ivory, 1, r * .34, y, a, 2)
      }
      c.restore()
    }
    waves(t, serpent ? jade : gold, .21, 63)
  }
  function arrows(t, height) {
    for (let i = 0; i < 16; i++) {
      const u = (t - .32 - i * .023) / .17
      if (u < 0 || u >= 2) continue
      const x = (noise(i + 3) - .5) * 165, y = (noise(i + 30) - .3) * 95
      c.save()
      c.translate(x, y)
      if (u < 1) {
        c.rotate(.38 + .13 * sin(i))
        c.translate(0, -(height + 130) * (1 - u * u))
        c.beginPath()
        c.moveTo(0, -121)
        c.lineTo(0, 0)
        stroke(flame, 6)
        stroke(ivory, 1.7)
        c.beginPath()
        c.moveTo(-8, -22)
        c.lineTo(0, 3)
        c.lineTo(8, -22)
        c.lineTo(0, -16)
        c.fillStyle = gold
        c.fill()
        glow(0, 0, 17, flame)
      } else {
        c.globalAlpha *= 2 - u
        glow(0, 0, 43, flame)
        flare(31 * (2 - u), 8, ivory, i)
        ring(40 * out(u - 1), gold, 2)
      }
      c.restore()
    }
  }
  function caption(text, x, y, size, limit) {
    c.font = size + 'px Chonburi, "Noto Serif Thai", Tahoma, serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineJoin = 'round'
    c.strokeStyle = ink
    c.lineWidth = size * .19
    c.strokeText(text, x, y, limit)
    c.fillStyle = ivory
    c.fillText(text, x, y, limit)
  }
  function cutIn(f, t) {
    const u = t / .56
    if (u >= 1) return
    const bull = f.id === 'kwai-thanu', tiger = f.id === 'suea-saming'
    const s = min(w, h), open = min(out(u * 6), out((1 - u) * 6))
    const half = s * (tiger ? .24 : .31) * open
    const slope = min(.105, h / w * .22)
    const accent = bull ? scarlet : tiger ? jade : violet
    c.save()
    c.translate(w / 2, h / 2)
    c.transform(1, -slope, 0, 1, 0, 0)
    const sky = c.createLinearGradient(0, -half, 0, half)
    sky.addColorStop(0, ink)
    sky.addColorStop(.62, bull ? '#a61b13' : tiger ? '#005449' : '#452276')
    sky.addColorStop(.86, bull ? '#ff8831' : ink)
    sky.addColorStop(1, ink)
    c.fillStyle = sky
    c.fillRect(-w / 2, -half, w, half * 2)
    for (const sign of [-1, 1]) {
      c.fillStyle = gold
      c.fillRect(-w / 2, sign * half, w, 2)
      c.fillStyle = accent
      c.fillRect(-w / 2, sign * (half + 5), w, 3)
    }
    c.beginPath()
    c.rect(-w / 2, -half, w, half * 2)
    c.clip()
    c.globalCompositeOperation = 'screen'
    c.beginPath()
    for (let i = 0; i < 48; i++) {
      const x = w * (.5 - (noise(i) + u * (1 + i % 3)) % 1)
      const y = half * (noise(i + 83) * 2 - 1)
      c.moveTo(x, y)
      c.lineTo(x + w * .22 * noise(i + 18), y)
    }
    stroke(bull ? '#ffb53c88' : '#e5c2ff55', 1.4)
    c.transform(1, slope, 0, 1, 0, 0)
    glow(0, 0, s * .38, accent, .55)
    if (!bull && !tiger) wheel(s * .0047, u * 1.9, gold, 16)
    const pic = sprites.get(f.id)
    const image = pic.naturalWidth ? pic : fallback
    const d = s * (.63 + u * .19)
    const x = w * ((bull ? .54 : .14) * (u - .5) - .48 * pow(1 - u, 8))
    if (image.naturalWidth) c.drawImage(image, x - d / 2, -d * .48, d, d)
    c.globalCompositeOperation = 'source-over'
    caption(f.label, 0, half * .71, max(24, s * .061), w * .85)
    c.restore()
  }
  function drawMove(f, t) {
    const height = f.y / f.unit + 15
    const impact = t - f.hit
    switch (f.id) {
      case 'phaeng-kasin':
        pillar(0, height * out(t * 3), 36 * sin(Math.PI * t), gold)
        wheel(out(t * 3) * 1.04, t * 1.6, gold)
        wheel(.57 * out(t * 3), -t * 2, ivory, 8)
        glow(0, 0, 57, gold)
        sparks(t, 48, gold, true)
        break
      case 'kro-maha-ut':
        shield(t)
        break
      case 'plook-khong':
        c.save()
        c.globalCompositeOperation = 'source-over'
        c.fillStyle = ink
        for (let i = 0; i < 34; i++) {
          const d = out(t * 2.4) * (27 + noise(i) * 90)
          c.beginPath()
          c.ellipse(d * cos(i), d * sin(i), (1 - t) * (6 + i % 17), 1 + i % 5, i, 0, TAU)
          c.fill()
        }
        c.restore()
        claws(t, 142, scarlet, gold, true)
        sparks(t, 51, flame)
        break
      case 'mon-ngao-sakot':
        bind(t, f)
        break
      case 'khluen-song-phop':
        realms(t, f)
        break
      case 'an-choen-phithak':
        for (const side of [-1, 1]) {
          const tint = side < 0 ? gold : violet
          pillar(side * 70, height * out(t * 3), 24, tint)
          waves(t, tint, .27, side * 44)
        }
        wheel(.68 * out(t * 3), -t, ivory, 8)
        if (impact > 0) flare(139 * (1 - out(impact * 2)), 8, gold)
        break
      case 'tua-mom':
        wheel(1.44 * out(t * 2), -t * 2.2, violet, 16)
        wheel(1.15 * out(t * 2), t * 2.1, gold, 8)
        claws((t - .42) * 1.22, 172, violet, ivory)
        sparks((t - .43) * 1.75, 112, gold)
        break
      case 'kwai-thanu':
        arrows(t, height)
        waves(impact * 1.9, flame, .48, 33)
        sparks((t - .45) * 1.8, 72, gold, true)
        break
      case 'naga':
      case 'ling-lom':
        vortex(t, f.id === 'naga')
        break
      case 'garuda':
        wings(t, height)
        break
      case 'suea-saming':
        claws((t - .4) * 1.27, 149, jade, gold)
        sparks((t - .44) * 1.76, 60, flame)
        break
      case 'erawan':
        for (let i = -1; i <= 1; i++) {
          const x = i * 66
          const y = 52 - (height + 52) * (1 - out(t / f.hit))
          c.save()
          c.translate(x, y)
          pillar(0, height + y, 21, '#534fff')
          bolt(0, -height - y, 0, height + y, silver, i * 20 + Math.floor(t * 20))
          c.restore()
        }
        waves(impact * 1.4, silver, .34, 71)
        waves(impact * 1.1, '#796aff', .53, 71)
        break
      case 'boss-strike':
        c.save()
        c.translate((w / 2 - f.x) / f.unit, (h / 2 - f.y) / f.unit)
        c.rotate(Math.atan2(h, w) - .86)
        claws(t, Math.hypot(w,h) / (2 * f.unit), '#a20837', scarlet)
        c.restore()
        break
      case 'boss-parry':
        waves(t, gold)
        glow(0, 0, 79, gold)
        flare(172 * (1 - t), 16, ivory, -.24)
        sparks(t, 48, gold)
        break
      default:
        waves(t, f.color)
        sparks(t, 35, f.color)
    }
  }
  function draw(f, now) {
    const t = clamp((now - f.start) / f.duration)
    const impact = t - f.hit
    const pulse = max(0, 1 - Math.abs(impact) * 6)
    if (impact >= 0 && !f.struck) {
      f.struck = true
      const force = f.power + (f.empowered ? 5 : 0)
      if (impact < .2 && f.target.animate) {
        f.shake = f.target.animate([0, 1, -.82, .6, -.37, .17, 0].map((x, i) => ({
          translate: (x * force) + 'px ' + (x * force * sin(i * 4) * .7) + 'px'
        })), { duration: 130 + force * 10 })
      }
    }
    c.save()
    c.globalAlpha = min(1, t * 15, (1 - t) * 4)
    if (f.id === 'boss-strike') {
      const edge = c.createRadialGradient(w/2, h/2, 0, w/2, h/2, max(w,h) * .56)
      edge.addColorStop(0, 'transparent')
      edge.addColorStop(1, '#ce0038')
      c.fillStyle = edge
      c.save()
      c.globalAlpha *= .28 + pulse * .67
      c.fillRect(0, 0, w, h)
      c.restore()
    }
    c.save()
    c.translate(f.x, f.y)
    c.scale(f.unit, f.unit)
    c.globalCompositeOperation = 'lighter'
    drawMove(f, t)
    if (pulse) {
      glow(0, 0, f.empowered ? 111 : 49, f.empowered ? gold : f.color, pulse)
      if (f.crit) flare(165 * pulse, 24, ivory, -.15)
    }
    if (f.empowered) {
      c.save()
      c.rotate(t)
      ring(114, gold, 2)
      for (let i = 0; i < 12; i++) {
        c.rotate(TAU / 12)
        bolt(0, -114, 57, 15.27, gold, i * 17 + Math.floor(t * 12))
        c.save()
        c.scale(1.32, 1.32)
        stroke(gold, 1.6, finial)
        c.restore()
      }
      c.restore()
      sparks(impact / (1 - f.hit), 76, gold)
    }
    c.restore()
    if (sprites.has(f.id)) cutIn(f, t)
    if (f.empowered && impact >= 0) {
      const size = max(20, min(38, f.unit * 19))
      caption('อาคมสมบูรณ์ ×2', w / 2, max(size, f.y - 82 * f.unit), size, w * .9)
    }
    c.restore()
  }

  function clear() {
    c.clearRect(0, 0, w, h)
  }
  function paint(now) {
    frame = 0
    if (document.hidden || motion.matches) return
    if (queue.length || now - last >= 32) {
      clear()
      last = now
      c.save()
      c.fillStyle = gold
      const sec = now / 1000
      for (let i = 0; i < 70; i++) {
        c.globalAlpha = .38 + .33 * sin(sec * 2 + i)
        const x = w * noise(i) + 17 * sin(sec + i)
        const y = h * (1 - (noise(i + 71) + sec * (.013 + i % 8 * .005)) % 1)
        c.fillRect(x, y, 1 + i % 2, 1 + i % 3)
      }
      c.restore()
      for (let i = queue.length - 1; i >= 0; i--)
        if (now - queue[i].start >= queue[i].duration) queue.splice(i, 1)
      for (const cast of queue) draw(cast, now)
    }
    frame = requestAnimationFrame(paint)
  }
  function restart() {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    for (const cast of queue) cast.shake?.cancel()
    queue.length = 0
    w = innerWidth
    h = innerHeight
    const scale = min(2, devicePixelRatio, Math.sqrt(4000000 / (w * h)))
    canvas.width = Math.ceil(w * scale)
    canvas.height = Math.ceil(h * scale)
    c.setTransform(scale, 0, 0, scale, 0, 0)
    if (!document.hidden && !motion.matches) frame = requestAnimationFrame(paint)
  }
  addEventListener('resize', restart)
  document.addEventListener('visibilitychange', restart)
  motion.addEventListener('change', restart)
  restart()

  return (target, id, label, color = '#F5C451', opts = {}) => {
    if (!target || document.hidden) return
    const rect = target.getBoundingClientRect()
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
    const unit = min(w * .0036, h * .0032, max(.82, rect.height * .0046), 2.8)
    if (motion.matches) {
      clearTimeout(timer)
      clear()
      c.save()
      c.translate(x, y)
      c.scale(unit, unit)
      glow(0, 0, 77, color, .19)
      ring(58, color, 1.5)
      if (fallback.naturalWidth) c.drawImage(fallback, -41, -41, 82, 82)
      c.restore()
      timer = setTimeout(clear, 360)
      return
    }
    if (opts.bossStrike && id !== 'boss-parry') id = 'boss-strike'
    const [duration, hit, power] = cues.get(id) || [640, .15, 3]
    if (queue.length >= 8) queue.shift().shake?.cancel()
    queue.push({ target, id, label, color, x, y, unit, duration, hit, power,
      empowered: opts.empowered, crit: opts.crit, start: performance.now() })
  }
}

// Key the uniform night backdrop only where it connects to the portrait edge.
// Preserve dark metal and interior shadows. The original file stays untouched.
export function compositeBoss(image, containers) {
  const width=image.naturalWidth, height=image.naturalHeight
  const canvas=document.createElement('canvas')
  canvas.width=width
  canvas.height=height
  const context=canvas.getContext('2d')
  if(!context) return
  context.drawImage(image,0,0)
  const pixels=context.getImageData(0,0,width,height)
  const data=pixels.data
  const queue=new Uint32Array(width*height)
  let head=0, tail=0
  const visit=i=>{
    if(i<0 || i>=queue.length) return
    const j=i*4
    if(data[j+3]!==255) return
    const d=Math.max(Math.abs(data[j]-11),Math.abs(data[j+1]-10),Math.abs(data[j+2]-18))
    if(d>22) return
    data[j+3]=Math.max(0,(d-6)*15)
    if(d<12) queue[tail++]=i
  }
  for(let i=0;i<width;i++) { visit(i); visit(width*(height-1)+i) }
  while(head<tail) {
    const i=queue[head++]
    visit(i-1); visit(i+1); visit(i-width); visit(i+width)
  }
  context.putImageData(pixels,0,0)
  for(const host of containers) {
    const layer=canvas.cloneNode()
    layer.getContext('2d').drawImage(canvas,0,0)
    host.replaceChildren(layer)
    host.classList.add('keyed')
  }
}
